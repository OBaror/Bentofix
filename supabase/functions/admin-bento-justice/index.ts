declare const Deno: {
  env: {
    get: (key: string) => string | undefined;
  };
};

// @ts-expect-error Loaded by Deno runtime for Supabase Edge Functions.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
// @ts-expect-error Loaded by Deno runtime for Supabase Edge Functions.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import Stripe from "https://esm.sh/stripe@18.5.0";

type Payload =
  | {
      action: "force_payment";
      invoiceId: string;
      ticketId?: string | null;
      note?: string | null;
    }
  | {
      action: "cancel_and_refund";
      invoiceId: string;
      ticketId?: string | null;
      note?: string | null;
    }
  | {
      action: "review_document";
      tenantUserId: string;
      documentIds: string[];
      decision: "verified" | "rejected";
      reason?: string | null;
      applicationId?: string | null;
    }
  | {
      action: "manual_malus";
      targetProfileId: string;
      reason?: string | null;
    };

type InvoiceRow = {
  id: string;
  amount: number | string | null;
  owner_id: string;
  provider_id: string;
  property_id: string | null;
  quote_id: string | null;
  maintenance_ticket_id: string | null;
  status: string;
  stripe_receipt_url: string | null;
};

type QuoteRow = {
  id: string;
  ticket_id: string;
};

type InterventionReportRow = {
  id: string;
  ticket_id: string;
  provider_id: string;
  before_photos: string[] | null;
  after_photos: string[] | null;
  observations: string;
  report_status: string;
  created_at: string;
};

type ProfileRow = {
  id: string;
  user_id: string;
  full_name: string | null;
  bento_score: number | null;
  document_status?: string | null;
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });

const buildCorsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin ?? "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

function getSupabaseAdmin() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
}

function getStripeClient() {
  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) {
    throw new Error("STRIPE_SECRET_KEY is not set");
  }

  return new Stripe(stripeKey, { apiVersion: "2024-06-20" });
}

function normalizeAdminRole(user: {
  app_metadata?: Record<string, unknown>;
  raw_app_metadata?: Record<string, unknown>;
  raw_app_meta_data?: Record<string, unknown>;
}) {
  const rawRole =
    user.raw_app_metadata?.role ??
    user.raw_app_meta_data?.role ??
    user.app_metadata?.role;

  return typeof rawRole === "string" ? rawRole.toLowerCase() : "";
}

async function resolveActorProfile(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
) {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id, user_id, full_name")
    .or(`id.eq.${userId},user_id.eq.${userId}`)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? null) as Pick<ProfileRow, "id" | "user_id" | "full_name"> | null;
}

async function resolveProfileByUserId(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
) {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id, user_id, full_name, bento_score, document_status")
    .or(`id.eq.${userId},user_id.eq.${userId}`)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? null) as ProfileRow | null;
}

async function insertAdminLog(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  args: {
    actorUserId: string;
    actorProfileId?: string | null;
    targetUserId?: string | null;
    targetProfileId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
  },
) {
  const { data, error } = await supabaseAdmin
    .from("admin_logs")
    .insert({
      actor_user_id: args.actorUserId,
      actor_profile_id: args.actorProfileId ?? null,
      target_user_id: args.targetUserId ?? null,
      target_profile_id: args.targetProfileId ?? null,
      action: args.action,
      entity_type: args.entityType,
      entity_id: args.entityId ?? null,
      details: args.details ?? {},
    })
    .select("id")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data.id as string;
}

async function resolveTicketIdFromInvoice(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  invoice: InvoiceRow,
  providedTicketId?: string | null,
) {
  if (providedTicketId) {
    return providedTicketId;
  }

  if (invoice.quote_id) {
    const { data, error } = await supabaseAdmin
      .from("quotes")
      .select("id, ticket_id")
      .eq("id", invoice.quote_id)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return (data as QuoteRow | null)?.ticket_id ?? null;
  }

  return invoice.maintenance_ticket_id ?? null;
}

async function syncMaintenanceFinance(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  args: {
    invoice: InvoiceRow;
    status: "pending" | "paid" | "refunded";
    paidAt?: string | null;
    description: string;
    metadata?: Record<string, unknown>;
  },
) {
  const amount = Number(args.invoice.amount ?? 0);
  const { error } = await supabaseAdmin.rpc("sync_finance_transaction", {
    p_external_reference: `invoice:${args.invoice.id}:maintenance`,
    p_type: "maintenance",
    p_amount: Number.isFinite(amount) ? amount : 0,
    p_status: args.status,
    p_due_date: new Date().toISOString().slice(0, 10),
    p_paid_at: args.status === "paid" ? args.paidAt ?? new Date().toISOString() : null,
    p_invoice_id: args.invoice.id,
    p_owner_id: args.invoice.owner_id,
    p_provider_id: args.invoice.provider_id,
    p_property_id: args.invoice.property_id,
    p_source: "admin_bento_justice",
    p_description: args.description,
    p_metadata: {
      workflow: "bento_justice",
      ...(args.metadata ?? {}),
    },
  });

  if (error) {
    throw new Error(error.message);
  }
}

async function forcePayment(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  actor: { id: string; email?: string | null },
  actorProfile: Pick<ProfileRow, "id" | "full_name"> | null,
  payload: Extract<Payload, { action: "force_payment" }>,
) {
  const { data: invoiceData, error: invoiceError } = await supabaseAdmin
    .from("invoices")
    .select("id, amount, owner_id, provider_id, property_id, quote_id, maintenance_ticket_id, status, stripe_receipt_url")
    .eq("id", payload.invoiceId)
    .maybeSingle();

  if (invoiceError) {
    throw new Error(invoiceError.message);
  }

  if (!invoiceData) {
    throw new Error("Facture introuvable.");
  }

  const invoice = invoiceData as InvoiceRow;
  const ticketId = await resolveTicketIdFromInvoice(supabaseAdmin, invoice, payload.ticketId);
  if (!ticketId) {
    throw new Error("Aucun ticket lie a cette facture pour verifier la preuve photo.");
  }

  const { data: reportData, error: reportError } = await supabaseAdmin
    .from("intervention_reports")
    .select("id, ticket_id, provider_id, before_photos, after_photos, observations, report_status, created_at")
    .eq("ticket_id", ticketId)
    .eq("provider_id", invoice.provider_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (reportError) {
    throw new Error(reportError.message);
  }

  const report = reportData as InterventionReportRow | null;
  const proofCount = (report?.before_photos?.length ?? 0) + (report?.after_photos?.length ?? 0);
  if (!report || proofCount === 0) {
    throw new Error("Le paiement ne peut pas etre force sans preuve photo d'intervention.");
  }

  const paidAt = new Date().toISOString();

  const { error: invoiceUpdateError } = await supabaseAdmin
    .from("invoices")
    .update({
      status: "paid",
      paid_at: paidAt,
    })
    .eq("id", invoice.id);

  if (invoiceUpdateError) {
    throw new Error(invoiceUpdateError.message);
  }

  await syncMaintenanceFinance(supabaseAdmin, {
    invoice,
    status: "paid",
    paidAt,
    description: `Paiement force par l'administration pour la facture ${invoice.id}`,
    metadata: {
      ticket_id: ticketId,
      intervention_report_id: report.id,
      proof_count: proofCount,
      note: payload.note ?? null,
    },
  });

  await supabaseAdmin.from("notifications").insert({
    user_id: invoice.provider_id,
    title: "Paiement debloque par l'administration",
    message: `La facture ${invoice.id.slice(0, 8)} a ete forcee au paiement apres verification des preuves d'intervention.`,
    type: "ticket",
    link: "/provider/finance",
  } as never);

  const logId = await insertAdminLog(supabaseAdmin, {
    actorUserId: actor.id,
    actorProfileId: actorProfile?.id ?? null,
    targetUserId: invoice.provider_id,
    action: "force_payment",
    entityType: "invoice",
    entityId: invoice.id,
    details: {
      actor_email: actor.email ?? null,
      actor_name: actorProfile?.full_name ?? null,
      ticket_id: ticketId,
      intervention_report_id: report.id,
      proof_count: proofCount,
      note: payload.note ?? null,
      previous_status: invoice.status,
      next_status: "paid",
    },
  });

  return {
    success: true,
    message: "Paiement force avec succes.",
    logId,
    invoice: {
      id: invoice.id,
      status: "paid",
      paid_at: paidAt,
    },
  };
}

async function cancelAndRefund(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  actor: { id: string; email?: string | null },
  actorProfile: Pick<ProfileRow, "id" | "full_name"> | null,
  payload: Extract<Payload, { action: "cancel_and_refund" }>,
) {
  const { data: invoiceData, error: invoiceError } = await supabaseAdmin
    .from("invoices")
    .select("id, amount, owner_id, provider_id, property_id, quote_id, maintenance_ticket_id, status, stripe_receipt_url")
    .eq("id", payload.invoiceId)
    .maybeSingle();

  if (invoiceError) {
    throw new Error(invoiceError.message);
  }

  if (!invoiceData) {
    throw new Error("Facture introuvable.");
  }

  const invoice = invoiceData as InvoiceRow;
  const stripe = getStripeClient();
  const sessions = await stripe.checkout.sessions.list({ limit: 100 });
  const session = sessions.data.find(
    (item) => item.metadata?.invoice_id === invoice.id && item.payment_status === "paid",
  );

  if (!session || typeof session.payment_intent !== "string") {
    throw new Error("Aucune transaction Stripe remboursable n'a ete trouvee pour cette facture.");
  }

  const paymentIntent = await stripe.paymentIntents.retrieve(session.payment_intent, {
    expand: ["latest_charge"],
  });

  let latestChargeId: string | null = null;
  if (typeof paymentIntent.latest_charge === "string") {
    latestChargeId = paymentIntent.latest_charge;
  } else if (paymentIntent.latest_charge?.id) {
    latestChargeId = paymentIntent.latest_charge.id;
    if (paymentIntent.latest_charge.refunded) {
      throw new Error("Cette transaction Stripe a deja ete remboursee.");
    }
  }

  const refund = await stripe.refunds.create({
    payment_intent: paymentIntent.id,
    reason: "requested_by_customer",
    metadata: {
      invoice_id: invoice.id,
      admin_user_id: actor.id,
      note: payload.note ?? "",
    },
  });

  const { error: invoiceUpdateError } = await supabaseAdmin
    .from("invoices")
    .update({
      status: "awaiting_payment",
      paid_at: null,
    })
    .eq("id", invoice.id);

  if (invoiceUpdateError) {
    throw new Error(invoiceUpdateError.message);
  }

  if (invoice.maintenance_ticket_id) {
    await supabaseAdmin
      .from("maintenance_tickets")
      .update({ status: "Changement prestataire demandé" })
      .eq("id", invoice.maintenance_ticket_id);
  }

  const ticketId = await resolveTicketIdFromInvoice(supabaseAdmin, invoice, payload.ticketId);
  if (ticketId) {
    await supabaseAdmin
      .from("tickets")
      .update({ status: "cancelled" })
      .eq("id", ticketId);
  }

  await syncMaintenanceFinance(supabaseAdmin, {
    invoice,
    status: "refunded",
    paidAt: null,
    description: `Remboursement admin pour la facture ${invoice.id}`,
    metadata: {
      stripe_session_id: session.id,
      stripe_payment_intent: paymentIntent.id,
      stripe_refund_id: refund.id,
      note: payload.note ?? null,
      ticket_id: ticketId,
    },
  });

  await supabaseAdmin.from("notifications").insert({
    user_id: invoice.owner_id,
    title: "Remboursement admin execute",
    message: `La facture ${invoice.id.slice(0, 8)} a ete annulee et remboursee par l'administration.`,
    type: "ticket",
    link: "/owner/finance",
  } as never);

  const logId = await insertAdminLog(supabaseAdmin, {
    actorUserId: actor.id,
    actorProfileId: actorProfile?.id ?? null,
    targetUserId: invoice.owner_id,
    action: "cancel_and_refund",
    entityType: "invoice",
    entityId: invoice.id,
    details: {
      actor_email: actor.email ?? null,
      actor_name: actorProfile?.full_name ?? null,
      ticket_id: ticketId,
      stripe_session_id: session.id,
      stripe_payment_intent: paymentIntent.id,
      stripe_latest_charge_id: latestChargeId,
      stripe_refund_id: refund.id,
      note: payload.note ?? null,
      previous_status: invoice.status,
      next_status: "awaiting_payment",
    },
  });

  return {
    success: true,
    message: "Transaction annulee et remboursement Stripe declenche.",
    logId,
    refund: {
      id: refund.id,
      status: refund.status,
    },
  };
}

async function reviewDocument(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  actor: { id: string; email?: string | null },
  actorProfile: Pick<ProfileRow, "id" | "full_name"> | null,
  payload: Extract<Payload, { action: "review_document" }>,
) {
  const uniqueDocumentIds = Array.from(new Set(payload.documentIds.filter(Boolean)));
  if (uniqueDocumentIds.length === 0) {
    throw new Error("Aucun document cible fourni.");
  }

  const { data: documents, error: documentsError } = await supabaseAdmin
    .from("rental_documents")
    .select("id, tenant_user_id, application_id, property_id, doc_type, status")
    .in("id", uniqueDocumentIds);

  if (documentsError) {
    throw new Error(documentsError.message);
  }

  if (!documents || documents.length === 0) {
    throw new Error("Documents introuvables.");
  }

  const foreignTenantDocument = documents.find((row) => row.tenant_user_id !== payload.tenantUserId);
  if (foreignTenantDocument) {
    throw new Error("Tous les documents selectionnes doivent appartenir au meme locataire.");
  }

  const reviewedAt = new Date().toISOString();
  const reason = payload.reason?.trim() || null;

  const { error: documentsUpdateError } = await supabaseAdmin
    .from("rental_documents")
    .update({
      status: payload.decision,
      reviewed_by: actor.id,
      reviewed_at: reviewedAt,
      rejection_reason: payload.decision === "rejected" ? reason ?? "Profil rejete par l'administration" : null,
    })
    .in("id", uniqueDocumentIds);

  if (documentsUpdateError) {
    throw new Error(documentsUpdateError.message);
  }

  const targetProfile = await resolveProfileByUserId(supabaseAdmin, payload.tenantUserId);

  if (!targetProfile) {
    throw new Error("Profil locataire introuvable.");
  }

  const nextProfileStatus = payload.decision === "verified" ? "active" : "pending_verification";
  const nextDocumentStatus = payload.decision === "verified" ? "verified" : "rejected";

  const { error: profileUpdateError } = await supabaseAdmin
    .from("profiles")
    .update({
      document_status: nextDocumentStatus,
      status: nextProfileStatus,
    })
    .eq("id", targetProfile.id);

  if (profileUpdateError) {
    throw new Error(profileUpdateError.message);
  }

  if (payload.applicationId) {
    await supabaseAdmin
      .from("applications")
      .update({ status: payload.decision === "verified" ? "under_review" : "rejected" })
      .eq("id", payload.applicationId);
  }

  await supabaseAdmin.from("notifications").insert({
    user_id: payload.tenantUserId,
    title: payload.decision === "verified" ? "Profil valide" : "Document a corriger",
    message:
      payload.decision === "verified"
        ? "Votre profil locataire a ete valide par l'administration BentoFix."
        : `Votre dossier locataire a ete rejete par l'administration. ${reason ? `Motif: ${reason}` : ""}`,
    type: "document_status",
    link: payload.applicationId ? `/tenant/applications/${payload.applicationId}` : "/tenant/dossier",
  } as never);

  const logId = await insertAdminLog(supabaseAdmin, {
    actorUserId: actor.id,
    actorProfileId: actorProfile?.id ?? null,
    targetUserId: payload.tenantUserId,
    targetProfileId: targetProfile.id,
    action: payload.decision === "verified" ? "validate_profile" : "reject_profile",
    entityType: "rental_document",
    entityId: uniqueDocumentIds[0],
    details: {
      actor_email: actor.email ?? null,
      actor_name: actorProfile?.full_name ?? null,
      application_id: payload.applicationId ?? null,
      document_ids: uniqueDocumentIds,
      reason,
      next_document_status: nextDocumentStatus,
      next_profile_status: nextProfileStatus,
    },
  });

  return {
    success: true,
    message: payload.decision === "verified" ? "Profil valide." : "Profil rejete.",
    logId,
    profile: {
      id: targetProfile.id,
      user_id: targetProfile.user_id,
      document_status: nextDocumentStatus,
      status: nextProfileStatus,
    },
  };
}

async function manualMalus(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  actor: { id: string; email?: string | null },
  actorProfile: Pick<ProfileRow, "id" | "full_name"> | null,
  payload: Extract<Payload, { action: "manual_malus" }>,
) {
  const targetProfile = await resolveProfileByUserId(supabaseAdmin, payload.targetProfileId);
  if (!targetProfile) {
    throw new Error("Profil cible introuvable.");
  }

  const reason = payload.reason?.trim() || "Fraude averee - malus manuel Bento-Justice";
  const currentScore = Number(targetProfile.bento_score ?? 60);
  const nextScore = Math.max(0, currentScore - 50);

  const { error: profileError } = await supabaseAdmin
    .from("profiles")
    .update({ bento_score: nextScore })
    .eq("id", targetProfile.id);

  if (profileError) {
    throw new Error(profileError.message);
  }

  const { error: historyError } = await supabaseAdmin.from("score_history").insert({
    user_id: targetProfile.id,
    change_amount: -50,
    reason,
    source: "admin_override",
    admin_id: actorProfile?.id ?? null,
  });

  if (historyError) {
    throw new Error(historyError.message);
  }

  const logId = await insertAdminLog(supabaseAdmin, {
    actorUserId: actor.id,
    actorProfileId: actorProfile?.id ?? null,
    targetUserId: targetProfile.user_id,
    targetProfileId: targetProfile.id,
    action: "manual_malus",
    entityType: "profile",
    entityId: targetProfile.id,
    details: {
      actor_email: actor.email ?? null,
      actor_name: actorProfile?.full_name ?? null,
      previous_score: currentScore,
      next_score: nextScore,
      delta: -50,
      reason,
    },
  });

  return {
    success: true,
    message: "Malus manuel applique.",
    logId,
    profile: {
      id: targetProfile.id,
      user_id: targetProfile.user_id,
      bento_score: nextScore,
    },
  };
}

serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req.headers.get("origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders, status: 200 });
  }

  try {
    if (req.method !== "POST") {
      return json({ error: "Method not allowed" }, 405, corsHeaders);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "No authorization header" }, 401, corsHeaders);
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return json({ error: "Invalid authorization token" }, 401, corsHeaders);
    }

    const supabaseAdmin = getSupabaseAdmin();
    const {
      data: { user },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return json({ error: authError?.message ?? "Unauthorized" }, 401, corsHeaders);
    }

    if (normalizeAdminRole(user as unknown as { app_metadata?: Record<string, unknown>; raw_app_metadata?: Record<string, unknown>; raw_app_meta_data?: Record<string, unknown> }) !== "admin") {
      return json({ error: "Acces reserve aux admins" }, 403, corsHeaders);
    }

    const payload = (await req.json()) as Payload;
    const actorProfile = await resolveActorProfile(supabaseAdmin, user.id);

    let result: unknown;
    switch (payload.action) {
      case "force_payment":
        result = await forcePayment(supabaseAdmin, user, actorProfile, payload);
        break;
      case "cancel_and_refund":
        result = await cancelAndRefund(supabaseAdmin, user, actorProfile, payload);
        break;
      case "review_document":
        result = await reviewDocument(supabaseAdmin, user, actorProfile, payload);
        break;
      case "manual_malus":
        result = await manualMalus(supabaseAdmin, user, actorProfile, payload);
        break;
      default:
        return json({ error: "Unsupported action" }, 400, corsHeaders);
    }

    return json(result, 200, corsHeaders);
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      500,
      corsHeaders,
    );
  }
});