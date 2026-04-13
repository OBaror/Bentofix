import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const buildCorsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin ?? "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

type InvoiceRow = {
  id: string;
  owner_id: string;
  provider_id: string;
  recipient_id: string | null;
  property_id: string | null;
  amount: number | string | null;
  status: string;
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

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");

    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } },
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) throw new Error("Invalid authorization token");

    const { data: authData } = await supabaseClient.auth.getUser(token);
    const user = authData.user;
    if (!user?.id || !user.email) throw new Error("User not authenticated");

    const body = await req.json().catch(() => ({}));
    const invoiceId = typeof body?.invoiceId === "string" ? body.invoiceId : "";
    const returnPath = typeof body?.returnPath === "string" && body.returnPath.startsWith("/")
      ? body.returnPath
      : "/tickets/new";
    if (!invoiceId) throw new Error("invoiceId is required");

    const { data: invoice, error: invoiceError } = await supabaseClient
      .from("invoices")
      .select("id, owner_id, provider_id, recipient_id, property_id, amount, status")
      .eq("id", invoiceId)
      .maybeSingle();

    if (invoiceError) throw invoiceError;
    if (!invoice) throw new Error("Invoice not found");

    const typedInvoice = invoice as InvoiceRow;
    const allowedPayerId = typedInvoice.recipient_id ?? typedInvoice.owner_id;
    if (allowedPayerId !== user.id) {
      throw new Error("You are not allowed to pay this invoice");
    }

    if (typedInvoice.status === "paid") {
      throw new Error("Invoice is already paid");
    }

    const amount = Number(typedInvoice.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Invoice amount is invalid");
    }

    const stripe = new Stripe(stripeKey, {
      apiVersion: "2024-06-20",
    });

    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    const customerId = customers.data[0]?.id;
    const baseUrl = Deno.env.get("SITE_URL") || req.headers.get("origin") || "http://localhost:8080";
    const joiner = returnPath.includes("?") ? "&" : "?";
    const successUrl = `${baseUrl}${returnPath}${joiner}invoiceId=${typedInvoice.id}&payment=success`;
    const cancelUrl = `${baseUrl}${returnPath}${joiner}invoiceId=${typedInvoice.id}&payment=canceled`;

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      customer_email: customerId ? undefined : user.email,
      mode: "payment",
      client_reference_id: user.id,
      metadata: {
        finance_type: "maintenance_invoice",
        invoice_id: typedInvoice.id,
        owner_id: typedInvoice.owner_id,
        provider_id: typedInvoice.provider_id,
        recipient_id: typedInvoice.recipient_id ?? "",
        property_id: typedInvoice.property_id ?? "",
        user_id: user.id,
      },
      line_items: [
        {
          price_data: {
            currency: "eur",
            product_data: {
              name: `Facture BentoFix ${typedInvoice.id.slice(0, 8)}`,
              description: "Paiement d'une réservation de prestataire BentoFix",
            },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
      ],
      success_url: successUrl,
      cancel_url: cancelUrl,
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