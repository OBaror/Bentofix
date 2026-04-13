import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

type SubscriptionPlanRow = {
  id: string;
  name: string;
  price_monthly: number | string | null;
  is_active: boolean;
};

type CheckoutPayload = {
  planId?: string;
  planName?: string;
  providerIntent?: boolean;
};

const TRIAL_PERIOD_DAYS = 7;

const syncSubscriptionTier = async (
  supabaseClient: ReturnType<typeof createClient>,
  userId: string,
  tier: "free" | "pro" | "premium",
) => {
  const updateById = await supabaseClient
    .from("profiles")
    .update({ subscription_tier: tier })
    .eq("id", userId);

  if (!updateById.error) {
    return;
  }

  const updateByUserId = await supabaseClient
    .from("profiles")
    .update({ subscription_tier: tier })
    .eq("user_id", userId);

  if (updateByUserId.error) {
    throw updateByUserId.error;
  }
};

const upsertLocalSubscription = async (
  supabaseClient: ReturnType<typeof createClient>,
  args: {
    userId: string;
    planId: string;
    stripeSubscriptionId: string;
    amountMonthly: number;
    nextBillingDate: string | null;
  },
) => {
  const { data: existingSubscription } = await supabaseClient
    .from("user_subscriptions")
    .select("id")
    .eq("user_id", args.userId)
    .maybeSingle();

  const payload = {
    user_id: args.userId,
    plan_id: args.planId,
    amount_monthly: args.amountMonthly,
    billing_cycle: "monthly",
    status: "trialing",
    stripe_subscription_id: args.stripeSubscriptionId,
    next_billing_date: args.nextBillingDate,
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (existingSubscription?.id) {
    const { error } = await supabaseClient
      .from("user_subscriptions")
      .update(payload)
      .eq("id", existingSubscription.id);

    if (error) {
      throw error;
    }

    return;
  }

  const { error } = await supabaseClient
    .from("user_subscriptions")
    .insert(payload);

  if (error) {
    throw error;
  }
};

const mapPlanNameToTier = (planName: string | null | undefined) => {
  const normalized = (planName ?? "").trim().toLowerCase();

  if (!normalized) return "free" as const;
  if (normalized.includes("premium") || normalized.includes("enterprise")) return "premium" as const;
  if (normalized.includes("pro") || normalized.includes("basic")) return "pro" as const;
  return "free" as const;
};

const buildCorsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin ?? "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

const createCheckoutSession = async (
  stripe: Stripe,
  args: {
    customerId: string;
    email: string;
    userId: string;
    plan: SubscriptionPlanRow & { features?: Record<string, unknown> };
    monthlyPrice: number;
    providerIntent: boolean;
    trialEligible: boolean;
    planTrialDays: number;
    successUrl: string;
    cancelUrl: string;
  },
) => {
  return stripe.checkout.sessions.create({
    customer: args.customerId,
    customer_email: args.customerId ? undefined : args.email,
    payment_method_collection: args.trialEligible ? "if_required" : "always",
    line_items: [{
      price_data: {
        currency: "eur",
        recurring: { interval: "month" },
        product_data: {
          name: `Abonnement ${args.plan.name}`,
          description: args.providerIntent
            ? `Activation du plan ${args.plan.name} avec espace prestataire BentoFix`
            : `Abonnement BentoFix ${args.plan.name}`,
        },
        unit_amount: Math.round(args.monthlyPrice * 100),
      },
      quantity: 1,
    }],
    mode: "subscription",
    client_reference_id: args.userId,
    metadata: {
      finance_type: "abonnement",
      user_id: args.userId,
      plan_id: args.plan.id,
      plan_name: args.plan.name,
      provider_intent: args.providerIntent ? "true" : "false",
      trial_days: args.trialEligible ? String(args.planTrialDays) : "0",
    },
    subscription_data: {
      trial_period_days: args.trialEligible ? args.planTrialDays : undefined,
      trial_settings: args.trialEligible
        ? {
            end_behavior: {
              missing_payment_method: "cancel",
            },
          }
        : undefined,
      metadata: {
        finance_type: "abonnement",
        user_id: args.userId,
        plan_id: args.plan.id,
        plan_name: args.plan.name,
        provider_intent: args.providerIntent ? "true" : "false",
        trial_days: args.trialEligible ? String(args.planTrialDays) : "0",
      },
    },
    success_url: args.successUrl,
    cancel_url: args.cancelUrl,
  });
};

serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req.headers.get("origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders, status: 200 });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 405,
    });
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) throw new Error("Invalid authorization token");
    const { data } = await supabaseClient.auth.getUser(token);
    const user = data.user;
    if (!user?.email) throw new Error("User not authenticated");

    const body = await req.json().catch(() => ({})) as CheckoutPayload;
    const planId = typeof body.planId === "string" ? body.planId : "";
    if (!planId) throw new Error("planId is required");

    const { data: planRow, error: planError } = await supabaseClient
      .from("subscription_plans")
      .select("id, name, price_monthly, is_active, features")
      .eq("id", planId)
      .maybeSingle();

    if (planError) throw planError;
    if (!planRow) throw new Error("Subscription plan not found");

    const plan = planRow as SubscriptionPlanRow & { features?: Record<string, unknown> };
    if (!plan.is_active) throw new Error("Subscription plan is inactive");

    const monthlyPrice = Number(plan.price_monthly ?? 0);
    const planTrialDays = (() => {
      const raw = plan.features && (plan.features["trial_days"] as unknown);
      if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Number(raw);
      if (typeof raw === "string" && raw.trim().length > 0) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      }
      return TRIAL_PERIOD_DAYS;
    })();
    if (!Number.isFinite(monthlyPrice) || monthlyPrice <= 0) {
      throw new Error("Selected plan is not billable");
    }

    const providerIntent = body.providerIntent === true;

    const stripe = new Stripe(stripeKey, {
      apiVersion: "2024-06-20",
    });

    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    let customerId = customers.data[0]?.id;

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: {
          user_id: user.id,
        },
      });
      customerId = customer.id;
    }

    const targetPlanTier = mapPlanNameToTier(plan.name);
    let trialEligible = true;
    if (customerId) {
      const existingSubscriptions = await stripe.subscriptions.list({
        customer: customerId,
        status: "all",
        limit: 100,
      });

      if (targetPlanTier === "premium") {
        const hasPreviousPremiumSubscription = existingSubscriptions.data.some((subscription) => {
          return mapPlanNameToTier(subscription.metadata?.plan_name) === "premium";
        });

        trialEligible = !hasPreviousPremiumSubscription;
      } else {
        trialEligible = existingSubscriptions.data.length === 0;
      }
    }

    const baseUrl = Deno.env.get("SITE_URL") || req.headers.get("origin") || "http://localhost:8080";
    const successUrl = new URL("/settings/billing", baseUrl);
    successUrl.searchParams.set("checkout", "success");
    if (providerIntent) {
      successUrl.searchParams.set("intent", "provider");
    }

    const cancelUrl = new URL("/settings/billing", baseUrl);
    cancelUrl.searchParams.set("checkout", "canceled");
    if (providerIntent) {
      cancelUrl.searchParams.set("intent", "provider");
    }

    if (trialEligible) {
      try {
        const subscription = await stripe.subscriptions.create({
          customer: customerId,
          items: [{
            price_data: {
              currency: "eur",
              recurring: { interval: "month" },
              product_data: {
                name: `Abonnement ${plan.name}`,
                description: providerIntent
                  ? `Activation du plan ${plan.name} avec espace prestataire BentoFix`
                  : `Abonnement BentoFix ${plan.name}`,
              },
              unit_amount: Math.round(monthlyPrice * 100),
            },
            quantity: 1,
          }],
          trial_period_days: planTrialDays,
          trial_settings: {
            end_behavior: {
              missing_payment_method: "cancel",
            },
          },
          metadata: {
            finance_type: "abonnement",
            user_id: user.id,
            plan_id: plan.id,
            plan_name: plan.name,
            provider_intent: providerIntent ? "true" : "false",
            trial_days: String(planTrialDays),
          },
        });

        const nextBillingDate = subscription.current_period_end
          ? new Date(subscription.current_period_end * 1000).toISOString()
          : null;

        await upsertLocalSubscription(supabaseClient, {
          userId: user.id,
          planId: plan.id,
          stripeSubscriptionId: subscription.id,
          amountMonthly: monthlyPrice,
          nextBillingDate,
        });

        await syncSubscriptionTier(supabaseClient, user.id, targetPlanTier);

        return new Response(JSON.stringify({ url: successUrl.toString() }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      } catch (directTrialError) {
        console.error("Direct trial subscription creation failed, falling back to Stripe Checkout", directTrialError);
      }
    }

    const session = await createCheckoutSession(stripe, {
      customerId,
      email: user.email,
      userId: user.id,
      plan,
      monthlyPrice,
      providerIntent,
      trialEligible,
      planTrialDays,
      successUrl: successUrl.toString(),
      cancelUrl: cancelUrl.toString(),
    });

    return new Response(JSON.stringify({ url: session.url }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
