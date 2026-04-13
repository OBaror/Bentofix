import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

type SubscriptionRow = {
  id: string;
  user_id: string;
  plan_id: string | null;
};

type InvoiceRow = {
  id: string;
  owner_id: string;
  provider_id: string;
  maintenance_ticket_id?: string | null;
  property_id: string | null;
  amount: number | string | null;
  status: string;
};

const jsonHeaders = {
  "Content-Type": "application/json",
};

function getStripeClient() {
  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) {
    throw new Error("STRIPE_SECRET_KEY is not set");
  }

  return new Stripe(stripeKey, { apiVersion: "2024-06-20" });
}

function getSupabaseAdmin() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
}

function centsToAmount(value: number | null | undefined) {
  return Number(((value ?? 0) / 100).toFixed(2));
}

function mapPlanNameToTier(planName: string | null | undefined) {
  const normalized = (planName ?? "").trim().toLowerCase();
  if (!normalized) return "free";
  if (normalized.includes("premium") || normalized.includes("enterprise")) return "premium";
  if (normalized.includes("pro")) return "pro";
  return "free";
}

async function resolveUserId(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  candidateUserId: string | null | undefined,
  customerEmail: string | null | undefined,
) {
  if (candidateUserId) {
    return candidateUserId;
  }

  if (!customerEmail) {
    return null;
  }

  const { data } = await supabaseAdmin.auth.admin.listUsers();
  const matched = data.users.find((user) => user.email?.toLowerCase() === customerEmail.toLowerCase());
  return matched?.id ?? null;
}

async function upsertUserSubscription(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  stripeSubscriptionId: string,
  amountMonthly: number,
  status: string,
  nextBillingDate: string | null,
  planId: string | null,
) {
  const { data: existing } = await supabaseAdmin
    .from("user_subscriptions")
    .select("id, user_id")
    .eq("user_id", userId)
    .maybeSingle();

  const payload = {
    user_id: userId,
    plan_id: planId,
    amount_monthly: amountMonthly,
    status,
    billing_cycle: "monthly",
    stripe_subscription_id: stripeSubscriptionId,
    next_billing_date: nextBillingDate,
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    const { data, error } = await supabaseAdmin
      .from("user_subscriptions")
      .update(payload)
      .eq("id", existing.id)
      .select("id, user_id")
      .single();

    if (error) {
      throw error;
    }

    return data as SubscriptionRow;
  }

  const { data, error } = await supabaseAdmin
    .from("user_subscriptions")
    .insert(payload)
    .select("id, user_id")
    .single();

  if (error) {
    throw error;
  }

  return data as SubscriptionRow;
}

async function syncProfileSubscriptionTier(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  tier: "free" | "pro" | "premium",
) {
  const updatePayload = { subscription_tier: tier };

  const byId = await supabaseAdmin.from("profiles").update(updatePayload).eq("id", userId);
  if (!byId.error) {
    return;
  }

  const byUserId = await supabaseAdmin.from("profiles").update(updatePayload).eq("user_id", userId);
  if (byUserId.error) {
    throw byUserId.error;
  }
}

async function handleSubscriptionStateChange(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  subscription: Stripe.Subscription,
) {
  const userId = await resolveUserId(
    supabaseAdmin,
    subscription.metadata?.user_id,
    null,
  );

  if (!userId) {
    return;
  }

  const planId = subscription.metadata?.plan_id ?? null;
  const planName = subscription.metadata?.plan_name ?? null;
  const nextBillingDate = subscription.current_period_end
    ? new Date(subscription.current_period_end * 1000).toISOString()
    : null;

  await upsertUserSubscription(
    supabaseAdmin,
    userId,
    subscription.id,
    centsToAmount(subscription.items.data[0]?.price.unit_amount),
    subscription.status,
    nextBillingDate,
    planId,
  );

  const nextTier = subscription.status === "active" || subscription.status === "trialing"
    ? mapPlanNameToTier(planName)
    : "free";
  await syncProfileSubscriptionTier(supabaseAdmin, userId, nextTier);
}

async function syncSubscriptionTransaction(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  args: {
    invoiceId: string;
    amount: number;
    userId: string;
    subscriptionId: string;
    paidAt: string;
    source: string;
    description: string;
    nextBillingDate?: string | null;
  },
) {
  const { data: subscriptionRow } = await supabaseAdmin
    .from("user_subscriptions")
    .select("id")
    .eq("stripe_subscription_id", args.subscriptionId)
    .maybeSingle();

  const { error } = await supabaseAdmin.rpc("sync_finance_transaction", {
    p_external_reference: `stripe:invoice:${args.invoiceId}`,
    p_type: "abonnement",
    p_amount: args.amount,
    p_status: "paid",
    p_due_date: args.nextBillingDate ? args.nextBillingDate.slice(0, 10) : args.paidAt.slice(0, 10),
    p_paid_at: args.paidAt,
    p_user_subscription_id: subscriptionRow?.id ?? null,
    p_user_id: args.userId,
    p_source: args.source,
    p_description: args.description,
    p_metadata: {
      provider: "stripe",
      category: "abonnement",
      subscription_id: args.subscriptionId,
      next_billing_date: args.nextBillingDate ?? null,
    },
  });

  if (error) {
    throw error;
  }
}

async function syncMaintenanceInvoiceTransaction(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  args: {
    invoiceId: string;
    amount: number;
    ownerId: string;
    providerId: string;
    propertyId?: string | null;
    status: "pending" | "paid";
    paidAt?: string | null;
    description: string;
    metadata?: Record<string, unknown>;
  },
) {
  const { error } = await supabaseAdmin.rpc("sync_finance_transaction", {
    p_external_reference: `invoice:${args.invoiceId}:maintenance`,
    p_type: "maintenance",
    p_amount: args.amount,
    p_status: args.status,
    p_due_date: String(args.paidAt ?? new Date().toISOString()).slice(0, 10),
    p_paid_at: args.paidAt ?? null,
    p_invoice_id: args.invoiceId,
    p_owner_id: args.ownerId,
    p_provider_id: args.providerId,
    p_property_id: args.propertyId ?? null,
    p_source: "maintenance_invoice_workflow",
    p_description: args.description,
    p_metadata: {
      provider: "stripe",
      category: "maintenance",
      invoice_id: args.invoiceId,
      ...(args.metadata ?? {}),
    },
  });

  if (error) {
    throw error;
  }
}

async function handleMaintenanceInvoiceCheckout(
  stripe: Stripe,
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  session: Stripe.Checkout.Session,
) {
  const invoiceId = session.metadata?.invoice_id;
  if (!invoiceId) {
    return;
  }

  const { data: invoice, error: invoiceError } = await supabaseAdmin
    .from("invoices")
    .select("id, owner_id, provider_id, maintenance_ticket_id, property_id, amount, status")
    .eq("id", invoiceId)
    .maybeSingle();

  if (invoiceError) {
    throw invoiceError;
  }

  if (!invoice) {
    throw new Error(`Invoice ${invoiceId} not found`);
  }

  const typedInvoice = invoice as InvoiceRow;
  if (typedInvoice.status === "paid") {
    return;
  }

  const paymentDetectedAt = new Date().toISOString();
  let stripeReceiptUrl: string | null = null;

  if (typeof session.payment_intent === "string") {
    const paymentIntent = await stripe.paymentIntents.retrieve(session.payment_intent, {
      expand: ["latest_charge"],
    });

    const latestCharge = paymentIntent.latest_charge;
    if (latestCharge && typeof latestCharge !== "string") {
      stripeReceiptUrl = latestCharge.receipt_url ?? null;
    }
  }

  const { error: updateError } = await supabaseAdmin
    .from("invoices")
    .update({
      status: "unpaid",
      paid_at: null,
      stripe_receipt_url: stripeReceiptUrl,
    })
    .eq("id", invoiceId);

  if (updateError) {
    throw updateError;
  }

  if (typedInvoice.maintenance_ticket_id) {
    const [ticketUpdateResult, calendarUpdateResult] = await Promise.all([
      supabaseAdmin
        .from("maintenance_tickets")
        .update({ status: "Terminé" })
        .eq("id", typedInvoice.maintenance_ticket_id),
      supabaseAdmin
        .from("calendar_events")
        .update({ status: "completed" })
        .eq("ticket_id", typedInvoice.maintenance_ticket_id),
    ]);

    if (ticketUpdateResult.error) {
      throw ticketUpdateResult.error;
    }

    if (calendarUpdateResult.error) {
      throw calendarUpdateResult.error;
    }
  }

  const paidAmount = Number(typedInvoice.amount ?? centsToAmount(session.amount_total));

  await syncMaintenanceInvoiceTransaction(supabaseAdmin, {
    invoiceId,
    amount: Number.isFinite(paidAmount) ? paidAmount : 0,
    ownerId: typedInvoice.owner_id,
    providerId: typedInvoice.provider_id,
    propertyId: typedInvoice.property_id,
    status: "pending",
    paidAt: null,
    description: `Paiement Stripe détecté pour la facture maintenance ${invoiceId}`,
    metadata: {
      workflow: "stripe_payment_detected",
      payment_detected_at: paymentDetectedAt,
      confirmation_required_by: "provider",
      stripe_receipt_url: stripeReceiptUrl,
    },
  });

  await supabaseAdmin.from("notifications").insert({
    user_id: typedInvoice.provider_id,
    title: "Paiement à confirmer",
    message: `La facture ${invoiceId.slice(0, 8)} a été réglée via Stripe. Confirmez la réception dès que les fonds sont visibles sur votre compte.`,
    type: "ticket",
    link: "/provider/finance",
  } as never);
}

serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: jsonHeaders,
    });
  }

  try {
    const stripe = getStripeClient();
    const supabaseAdmin = getSupabaseAdmin();
    const signature = req.headers.get("Stripe-Signature");
    const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");

    if (!signature || !webhookSecret) {
      throw new Error("Stripe webhook secret is not configured");
    }

    const body = await req.text();
    const event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "subscription" && typeof session.subscription === "string") {
        const userId = await resolveUserId(
          supabaseAdmin,
          session.metadata?.user_id ?? session.client_reference_id,
          session.customer_details?.email,
        );

        if (userId) {
          const subscription = await stripe.subscriptions.retrieve(session.subscription);
          const amountMonthly = centsToAmount(subscription.items.data[0]?.price.unit_amount ?? session.amount_total);
          const nextBillingDate = subscription.current_period_end
            ? new Date(subscription.current_period_end * 1000).toISOString()
            : null;

          await upsertUserSubscription(
            supabaseAdmin,
            userId,
            session.subscription,
            amountMonthly,
            subscription.status,
            nextBillingDate,
            subscription.metadata?.plan_id ?? session.metadata?.plan_id ?? null,
          );

          await syncProfileSubscriptionTier(
            supabaseAdmin,
            userId,
            subscription.status === "active" || subscription.status === "trialing"
              ? mapPlanNameToTier(subscription.metadata?.plan_name ?? session.metadata?.plan_name)
              : "free",
          );
        }
      }

      if (session.mode === "payment" && session.metadata?.finance_type === "maintenance_invoice") {
        await handleMaintenanceInvoiceCheckout(stripe, supabaseAdmin, session);
      }
    }

    if (event.type === "invoice.payment_succeeded") {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = typeof invoice.subscription === "string" ? invoice.subscription : null;
      const userId = await resolveUserId(
        supabaseAdmin,
        invoice.parent?.subscription_details?.metadata?.user_id
          ?? invoice.lines.data[0]?.metadata?.user_id
          ?? invoice.metadata?.user_id,
        invoice.customer_email,
      );

      if (subscriptionId && userId) {
        const nextBillingDate = invoice.lines.data[0]?.period?.end
          ? new Date(invoice.lines.data[0].period.end * 1000).toISOString()
          : null;

        await upsertUserSubscription(
          supabaseAdmin,
          userId,
          subscriptionId,
          centsToAmount(invoice.amount_paid),
          "active",
          nextBillingDate,
          invoice.parent?.subscription_details?.metadata?.plan_id
            ?? invoice.lines.data[0]?.metadata?.plan_id
            ?? invoice.metadata?.plan_id
            ?? null,
        );

        await syncProfileSubscriptionTier(
          supabaseAdmin,
          userId,
          mapPlanNameToTier(
            invoice.parent?.subscription_details?.metadata?.plan_name
              ?? invoice.lines.data[0]?.metadata?.plan_name
              ?? invoice.metadata?.plan_name,
          ),
        );

        await syncSubscriptionTransaction(supabaseAdmin, {
          invoiceId: invoice.id,
          amount: centsToAmount(invoice.amount_paid),
          userId,
          subscriptionId,
          paidAt: new Date((invoice.status_transitions.paid_at ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
          source: "stripe_webhook",
          description: "Paiement Stripe abonnement professionnel",
          nextBillingDate,
        });
      }
    }

    if (event.type === "invoice.payment_failed") {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = typeof invoice.subscription === "string" ? invoice.subscription : null;
      const userId = await resolveUserId(
        supabaseAdmin,
        invoice.parent?.subscription_details?.metadata?.user_id
          ?? invoice.lines.data[0]?.metadata?.user_id
          ?? invoice.metadata?.user_id,
        invoice.customer_email,
      );

      if (subscriptionId && userId) {
        await upsertUserSubscription(
          supabaseAdmin,
          userId,
          subscriptionId,
          centsToAmount(invoice.amount_due),
          "past_due",
          null,
          invoice.parent?.subscription_details?.metadata?.plan_id
            ?? invoice.lines.data[0]?.metadata?.plan_id
            ?? invoice.metadata?.plan_id
            ?? null,
        );
      }
    }

    if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      const subscription = event.data.object as Stripe.Subscription;
      await handleSubscriptionStateChange(supabaseAdmin, subscription);
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: jsonHeaders,
    });
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      {
        status: 400,
        headers: jsonHeaders,
      },
    );
  }
});