import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FileText, CreditCard, CheckCircle, XCircle, ReceiptText, Star, Download, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Quote   = Database["public"]["Tables"]["quotes"]["Row"];
type Invoice = Database["public"]["Tables"]["invoices"]["Row"];
type ProviderReview = Database["public"]["Tables"]["provider_reviews"]["Row"];
type TicketSummary = Pick<Database["public"]["Tables"]["tickets"]["Row"], "id" | "title">;
type PropertySummary = Pick<Database["public"]["Tables"]["properties"]["Row"], "id" | "title" | "address">;
type FinanceSyncRpcClient = {
  rpc: (
    fn: "sync_finance_transaction",
    args: Record<string, unknown>,
  ) => Promise<{ error: { message?: string } | null }>;
};

/* ── Status badge helpers ──────────────────────────────────── */
const QUOTE_BADGE: Record<Quote["status"], { label: string; className: string }> = {
  pending:  { label: "En attente", className: "border-amber-300 bg-amber-50 text-amber-700" },
  accepted: { label: "Accepté",    className: "border-emerald-300 bg-emerald-50 text-emerald-700" },
  rejected: { label: "Refusé",     className: "border-rose-300 bg-rose-50 text-rose-600" },
};

const INVOICE_FINANCE_SOURCE = "maintenance_invoice_workflow";

const INVOICE_BADGE: Record<Invoice["status"], { label: string; className: string }> = {
  awaiting_payment: { label: "À régler", className: "border-blue-300 bg-blue-50 text-blue-700" },
  unpaid: { label: "Paiement envoyé", className: "border-amber-300 bg-amber-50 text-amber-700" },
  paid:   { label: "Virement reçu", className: "border-emerald-300 bg-emerald-50 text-emerald-700" },
};

async function syncInvoiceFinanceStatus(
  invoice: Invoice,
  status: "pending" | "paid",
  options?: {
    paidAt?: string | null;
    description?: string;
    metadata?: Record<string, unknown>;
  },
) {
  const paidAt = options?.paidAt ?? null;
  const financeClient = supabase as unknown as FinanceSyncRpcClient;

  return await financeClient.rpc("sync_finance_transaction", {
    p_external_reference: `invoice:${invoice.id}:maintenance`,
    p_type: "maintenance",
    p_amount: Number(invoice.amount ?? 0),
    p_status: status,
    p_due_date: String(paidAt ?? invoice.due_date ?? invoice.created_at).slice(0, 10),
    p_paid_at: paidAt,
    p_invoice_id: invoice.id,
    p_owner_id: invoice.owner_id,
    p_provider_id: invoice.provider_id,
    p_property_id: invoice.property_id,
    p_source: INVOICE_FINANCE_SOURCE,
    p_description: options?.description ?? `Flux facture maintenance ${invoice.id}`,
    p_metadata: options?.metadata ?? {},
  });
}

function formatEur(value: number) {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value || 0);
}

export default function OwnerFinancePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, profile } = useAuth();
  const [quotes, setQuotes]     = useState<Quote[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading]   = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [paymentInvoiceId, setPaymentInvoiceId] = useState<string | null>(null);
  const [paymentFx, setPaymentFx] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [ticketsById, setTicketsById] = useState<Record<string, TicketSummary>>({});
  const [propertiesById, setPropertiesById] = useState<Record<string, PropertySummary>>({});
  const [providerNameByUserId, setProviderNameByUserId] = useState<Record<string, string>>({});
  const [reviewByTicketId, setReviewByTicketId] = useState<Record<string, ProviderReview>>({});

  const loadFinanceData = useCallback(async () => {
    if (!session?.user?.id) { setLoading(false); return; }

    const [quotesRes, invoicesRes] = await Promise.all([
      supabase
        .from("quotes")
        .select("*")
        .eq("owner_id", session.user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("invoices")
        .select("*")
        .eq("owner_id", session.user.id)
        .order("created_at", { ascending: false }),
    ]);

    if (quotesRes.error) toast.error("Devis: " + quotesRes.error.message);
    if (invoicesRes.error) toast.error("Factures: " + invoicesRes.error.message);

    const loadedQuotes = (quotesRes.data ?? []) as Quote[];
    const loadedInvoices = (invoicesRes.data ?? []) as Invoice[];
    setQuotes(loadedQuotes);
    setInvoices(loadedInvoices);

    const ticketIds = Array.from(new Set(loadedQuotes.map((q) => q.ticket_id).filter(Boolean)));
    const providerIds = Array.from(new Set(loadedInvoices.map((inv) => inv.provider_id).filter(Boolean)));
    const propertyIds = Array.from(new Set(loadedInvoices.map((inv) => inv.property_id).filter(Boolean))) as string[];

    if (ticketIds.length > 0) {
      const { data: ticketRows } = await supabase
        .from("tickets")
        .select("id, title")
        .in("id", ticketIds);
      const map: Record<string, TicketSummary> = {};
      ((ticketRows ?? []) as TicketSummary[]).forEach((row) => {
        map[row.id] = row;
      });
      setTicketsById(map);

      const { data: reviewRows } = await supabase
        .from("provider_reviews")
        .select("*")
        .eq("owner_id", session.user.id)
        .in("ticket_id", ticketIds);
      const reviewMap: Record<string, ProviderReview> = {};
      ((reviewRows ?? []) as ProviderReview[]).forEach((r) => {
        if (r.ticket_id) {
          reviewMap[r.ticket_id] = r;
        }
      });
      setReviewByTicketId(reviewMap);
    } else {
      setTicketsById({});
      setReviewByTicketId({});
    }

    if (providerIds.length > 0) {
      const { data: providerRows } = await supabase
        .from("profiles")
        .select("id, user_id, full_name, business_name")
        .in("user_id", providerIds);
      const map: Record<string, string> = {};
      ((providerRows ?? []) as Array<{ id: string; user_id: string; full_name: string | null; business_name: string | null }>).forEach((row) => {
        map[row.user_id] = row.business_name || row.full_name || "Prestataire";
      });
      setProviderNameByUserId(map);
    } else {
      setProviderNameByUserId({});
    }

    if (propertyIds.length > 0) {
      const { data: propertyRows } = await supabase
        .from("properties")
        .select("id, title, address")
        .in("id", propertyIds);
      const map: Record<string, PropertySummary> = {};
      ((propertyRows ?? []) as PropertySummary[]).forEach((row) => {
        map[row.id] = row;
      });
      setPropertiesById(map);
    } else {
      setPropertiesById({});
    }

    setLoading(false);
  }, [session?.user?.id]);

  /* ── Load ─────────────────────────────────────────────── */
  useEffect(() => {
    const load = async () => {
      await loadFinanceData();
    };
    void load();
  }, [loadFinanceData]);

  useEffect(() => {
    if (!session?.user?.id) {
      return;
    }

    const channel = supabase
      .channel(`owner-finance-sync:${session.user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "invoices", filter: `owner_id=eq.${session.user.id}` },
        () => {
          void loadFinanceData();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "quotes", filter: `owner_id=eq.${session.user.id}` },
        () => {
          void loadFinanceData();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadFinanceData, session?.user?.id]);

  useEffect(() => {
    const paymentState = searchParams.get("payment");
    const invoiceFromQuery = searchParams.get("invoiceId");

    if (!paymentState || !invoiceFromQuery) return;

    if (paymentState === "success") {
      toast.success("Paiement détecté. Le prestataire doit maintenant confirmer la réception du virement.");
      setPaymentFx(true);
      window.setTimeout(() => setPaymentFx(false), 1800);
      void loadFinanceData();
    }

    if (paymentState === "canceled") {
      toast.info("Paiement annulé. La facture reste disponible.");
    }

    const next = new URLSearchParams(searchParams);
    next.delete("payment");
    setSearchParams(next, { replace: true });
  }, [loadFinanceData, searchParams, setSearchParams]);

  const quoteById = useMemo(() => {
    const map: Record<string, Quote> = {};
    quotes.forEach((q) => {
      map[q.id] = q;
    });
    return map;
  }, [quotes]);

  useEffect(() => {
    const invoiceFromQuery = searchParams.get("invoiceId");
    if (!invoiceFromQuery || invoices.length === 0) return;

    const exists = invoices.some((i) => i.id === invoiceFromQuery);
    if (exists) {
      setPaymentInvoiceId(invoiceFromQuery);
    }
  }, [invoices, searchParams]);

  const selectedInvoice = useMemo(
    () => invoices.find((inv) => inv.id === paymentInvoiceId) ?? null,
    [invoices, paymentInvoiceId],
  );

  const selectedQuote = selectedInvoice ? quoteById[selectedInvoice.quote_id] : null;
  const selectedTicket = selectedQuote?.ticket_id ? ticketsById[selectedQuote.ticket_id] : null;
  const existingReview = selectedQuote?.ticket_id ? reviewByTicketId[selectedQuote.ticket_id] : null;

  useEffect(() => {
    if (!selectedInvoice || !selectedQuote?.ticket_id) {
      setRating(0);
      setComment("");
      return;
    }
    const review = reviewByTicketId[selectedQuote.ticket_id];
    if (review) {
      setRating(review.rating);
      setComment(review.comment || "");
    } else {
      setRating(0);
      setComment("");
    }
  }, [selectedInvoice, selectedQuote?.ticket_id, reviewByTicketId]);

  /* ── Accept quote → create invoice ───────────────────── */
  const handleAcceptQuote = async (quote: Quote) => {
    setActingId(quote.id);

    const { error: updateErr } = await supabase
      .from("quotes")
      .update({ status: "accepted" })
      .eq("id", quote.id);

    if (updateErr) {
      toast.error("Impossible d'accepter le devis : " + updateErr.message);
      setActingId(null);
      return;
    }

    // Get property_id from ticket (via quote.ticket_id)
    const { data: ticketForInvoice } = await supabase
      .from("tickets")
      .select("property_id")
      .eq("id", quote.ticket_id)
      .single();

    // Auto-create invoice
    const { data: newInvoice, error: invoiceErr } = await supabase
      .from("invoices")
      .insert({
        quote_id:    quote.id,
        owner_id:    quote.owner_id,
        provider_id: quote.provider_id,
        amount:      quote.amount,
        status:      "awaiting_payment",
        property_id: ticketForInvoice?.property_id ?? null,
      })
      .select("*")
      .single();

    if (invoiceErr) {
      toast.error("Facture non créée : " + invoiceErr.message);
      // Quote already accepted, only invoice failed
    } else {
      setInvoices((prev) => [newInvoice as Invoice, ...prev]);
      const financeSyncResult = await syncInvoiceFinanceStatus(newInvoice as Invoice, "pending", {
        description: `Facture maintenance ${quote.id} en attente de règlement`,
        metadata: {
          workflow: "invoice_created",
          confirmation_required_by: "provider",
        },
      });
      if (financeSyncResult.error) {
        toast.error("Facture créée, mais la transaction finance n'a pas pu être synchronisée.");
      }
    }

    // Notify provider
    await supabase.from("notifications").insert({
      user_id: quote.provider_id,
      title:   "Devis accepté ✅",
      message: `${profile?.full_name ?? "Le propriétaire"} a accepté votre devis de ${Number(quote.amount).toFixed(2)} €. Une facture a été générée et restera en attente jusqu'à confirmation de réception.`,
      type:    "ticket",
      link:    "/provider/finance",
    } as never);

    setQuotes((prev) => prev.map((q) => q.id === quote.id ? { ...q, status: "accepted" as const } : q));
    toast.success("Devis accepté ! Facture générée automatiquement.");
    setActingId(null);
  };

  const handleMarkTransferSent = async (invoice: Invoice, source: "manual_transfer" | "stripe_checkout") => {
    setActingId(invoice.id);

    const { error } = await supabase
      .from("invoices")
      .update({
        status: "unpaid",
        paid_at: null,
      })
      .eq("id", invoice.id)
      .neq("status", "paid");

    if (error) {
      toast.error("Impossible d'enregistrer l'envoi du paiement : " + error.message);
      setActingId(null);
      return;
    }

    const financeSyncResult = await syncInvoiceFinanceStatus({ ...invoice, status: "unpaid", paid_at: null }, "pending", {
      description: `Paiement envoyé pour la facture ${invoice.id}`,
      metadata: {
        workflow: "payment_sent",
        source,
        confirmation_required_by: "provider",
        payment_sent_at: new Date().toISOString(),
      },
    });

    if (financeSyncResult.error) {
      toast.error("Paiement envoyé, mais la transaction finance n'a pas pu être mise à jour.");
    }

    await supabase.from("notifications").insert({
      user_id: invoice.provider_id,
      title: "Paiement à confirmer",
      message: `${profile?.full_name ?? "Le propriétaire"} a marqué la facture ${invoice.id.slice(0, 8)} comme envoyée. Confirmez la réception dès que les fonds sont visibles sur votre compte.`,
      type: "ticket",
      link: "/provider/finance",
    } as never);

    setInvoices((prev) => prev.map((currentInvoice) => currentInvoice.id === invoice.id ? { ...currentInvoice, status: "unpaid", paid_at: null } : currentInvoice));
    toast.success("Paiement envoyé. Le prestataire doit confirmer la réception.");
    setActingId(null);
  };

  /* ── Reject quote ─────────────────────────────────────── */
  const handleRejectQuote = async (quote: Quote) => {
    setActingId(quote.id);

    const { error } = await supabase
      .from("quotes")
      .update({ status: "rejected" })
      .eq("id", quote.id);

    if (error) {
      toast.error("Impossible de refuser le devis : " + error.message);
      setActingId(null);
      return;
    }

    // Notify provider
    await supabase.from("notifications").insert({
      user_id: quote.provider_id,
      title:   "Devis refusé",
      message: `${profile?.full_name ?? "Le propriétaire"} a refusé votre devis de ${Number(quote.amount).toFixed(2)} €.`,
      type:    "ticket",
      link:    "/provider/finance",
    } as never);

    setQuotes((prev) => prev.map((q) => q.id === quote.id ? { ...q, status: "rejected" as const } : q));
    toast.info("Devis refusé.");
    setActingId(null);
  };

  /* ── Start Stripe payment ─────────────────────────────── */
  const handleStartPayment = async (invoiceId: string) => {
    setActingId(invoiceId);

    try {
      const data = await invokeAuthedFunction<{ url?: string }>("create-invoice-checkout", {
        invoiceId,
      });

      if (!data?.url) {
        throw new Error("URL Stripe introuvable pour cette facture.");
      }

      window.location.assign(data.url);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de lancer le paiement Stripe.";
      toast.error(message);
      setActingId(null);
    }
  };

  const handleClosePaymentDialog = () => {
    setPaymentInvoiceId(null);
    const next = new URLSearchParams(searchParams);
    next.delete("invoiceId");
    setSearchParams(next, { replace: true });
  };

  const handleSubmitReview = async () => {
    if (!session?.user?.id || !selectedInvoice || !selectedQuote?.ticket_id) {
      return;
    }

    if (selectedInvoice.provider_id === session.user.id) {
      toast.error("Vous ne pouvez pas vous noter vous-meme.");
      return;
    }

    if (rating < 1 || rating > 5) {
      toast.error("Choisissez une note de 1 à 5 étoiles.");
      return;
    }

    setSubmittingReview(true);

    const payload: Database["public"]["Tables"]["provider_reviews"]["Insert"] = {
      owner_id: session.user.id,
      provider_id: selectedInvoice.provider_id,
      ticket_id: selectedQuote.ticket_id,
      rating,
      comment: comment.trim() || null,
    };

    if (existingReview?.id) {
      const { error } = await supabase
        .from("provider_reviews")
        .update({ rating, comment: comment.trim() || null })
        .eq("id", existingReview.id);

      if (error) {
        toast.error("Impossible de mettre à jour la note: " + error.message);
        setSubmittingReview(false);
        return;
      }

      setReviewByTicketId((prev) => ({
        ...prev,
        [selectedQuote.ticket_id]: {
          ...existingReview,
          rating,
          comment: comment.trim() || null,
        },
      }));
      toast.success("Votre avis a été mis à jour.");
    } else {
      const { data, error } = await supabase
        .from("provider_reviews")
        .insert(payload)
        .select("*")
        .single();

      if (error) {
        toast.error("Impossible d'envoyer la note: " + error.message);
        setSubmittingReview(false);
        return;
      }

      setReviewByTicketId((prev) => ({
        ...prev,
        [selectedQuote.ticket_id]: data as ProviderReview,
      }));
      toast.success("Merci pour votre note ⭐");
    }

    setSubmittingReview(false);
  };

  /* ── Render ────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className="space-y-3 p-4 md:p-8">
        {[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />)}
      </div>
    );
  }

  const pendingQuotes  = quotes.filter((q) => q.status === "pending");
  const resolvedQuotes = quotes.filter((q) => q.status !== "pending");
  const openInvoices = invoices.filter((inv) => inv.status === "awaiting_payment" || inv.status === "unpaid");
  const paidInvoices   = invoices.filter((inv) => inv.status === "paid");

  return (
    <section className="min-h-screen space-y-5 bg-background p-4 text-foreground md:p-8">
      {/* Header */}
      <div className="rounded-3xl border border-border bg-card p-5 text-card-foreground shadow-sm">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
          <ReceiptText className="h-3.5 w-3.5" />
          Factures & Devis
        </div>
        <h1 className="mt-2 text-2xl font-semibold text-foreground">Suivi Financier</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Acceptez ou refusez les devis reçus des prestataires et gérez vos factures.
        </p>
      </div>

      {/* Devis section */}
      <div className="rounded-3xl border border-border bg-card p-5 text-card-foreground shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800">
          <FileText className="h-4 w-4 text-amber-500" />
          Devis reçus
          {pendingQuotes.length > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">
              {pendingQuotes.length} en attente
            </span>
          )}
        </h2>

        {/* Pending quotes — action required */}
        {pendingQuotes.length > 0 && (
          <div className="mt-3 space-y-3">
            {pendingQuotes.map((q) => (
              <div
                key={q.id}
                className="rounded-2xl border-2 border-amber-200 bg-amber-50/60 px-4 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">Devis</span>
                      <Badge variant="outline" className={QUOTE_BADGE.pending.className}>
                        {QUOTE_BADGE.pending.label}
                      </Badge>
                    </div>
                    {q.description && (
                      <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{q.description}</p>
                    )}
                    <p className="mt-0.5 text-xs text-slate-400">
                      Reçu le {new Date(q.created_at).toLocaleDateString("fr-FR")}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-slate-800">{formatEur(Number(q.amount))}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={actingId === q.id}
                    onClick={() => void handleAcceptQuote(q)}
                    className="rounded-full bg-emerald-500 text-white hover:bg-emerald-600"
                  >
                    <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                    {actingId === q.id ? "…" : "Accepter"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actingId === q.id}
                    onClick={() => void handleRejectQuote(q)}
                    className="rounded-full border-rose-200 text-rose-600 hover:bg-rose-50"
                  >
                    <XCircle className="mr-1.5 h-3.5 w-3.5" />
                    Refuser
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Resolved quotes — read-only history */}
        {resolvedQuotes.length > 0 && (
          <div className="mt-3 space-y-2">
            {resolvedQuotes.map((q) => {
              const badge = QUOTE_BADGE[q.status];
              return (
                <div
                  key={q.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/40 px-4 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={badge.className}>{badge.label}</Badge>
                    {q.description && (
                      <span className="text-xs text-slate-500 line-clamp-1">{q.description}</span>
                    )}
                  </div>
                  <span className="text-sm font-semibold text-slate-700">{formatEur(Number(q.amount))}</span>
                </div>
              );
            })}
          </div>
        )}

        {quotes.length === 0 && (
          <p className="mt-4 rounded-xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
            Aucun devis reçu pour le moment.
          </p>
        )}
      </div>

      {/* Factures section */}
      <div className="rounded-3xl border border-border bg-card p-5 text-card-foreground shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800">
          <CreditCard className="h-4 w-4 text-blue-500" />
          Factures
          {openInvoices.length > 0 && (
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">
              {openInvoices.length} en suivi
            </span>
          )}
        </h2>

        <div className="mt-3 space-y-2">
          {openInvoices.map((inv) => (
            <div
              key={inv.id}
              className="rounded-2xl border-2 border-blue-200 bg-white px-4 py-3 dark:border-blue-500/30 dark:bg-slate-950/60"
            >
              {(() => {
                const rowQuote = quoteById[inv.quote_id];
                const rowTicket = rowQuote?.ticket_id ? ticketsById[rowQuote.ticket_id] : null;
                return (
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">Facture</span>
                    <Badge variant="outline" className={INVOICE_BADGE[inv.status].className}>
                      {INVOICE_BADGE[inv.status].label}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {providerNameByUserId[inv.provider_id] ?? "Prestataire"} · {rowTicket?.title || rowQuote?.description || "Intervention"}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Émise le {new Date(inv.created_at).toLocaleDateString("fr-FR")}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {inv.status === "awaiting_payment"
                      ? "En attente du règlement propriétaire."
                      : "Paiement envoyé, en attente de confirmation du prestataire."}
                  </p>
                </div>
                <span className="text-sm font-bold text-slate-800 dark:text-emerald-300">{formatEur(Number(inv.amount))}</span>
              </div>
                );
              })()}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => setPaymentInvoiceId(inv.id)}
                  className="rounded-full bg-slate-900 text-white hover:bg-slate-700 dark:bg-slate-700"
                >
                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                  Ouvrir Paiement
                </Button>
                <a href={`/invoices/${inv.id}/print`} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline" className="rounded-full">
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Télécharger
                  </Button>
                </a>
                {inv.status === "awaiting_payment" ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actingId === inv.id}
                      onClick={() => void handleMarkTransferSent(inv, "manual_transfer")}
                      className="rounded-full border-amber-300 text-amber-700 hover:bg-amber-50"
                    >
                      <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                      {actingId === inv.id ? "Enregistrement..." : "Marquer virement envoyé"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actingId === inv.id}
                      onClick={() => void handleStartPayment(inv.id)}
                      className="rounded-full bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                      {actingId === inv.id ? "Redirection..." : "Payer sur Stripe"}
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          ))}

          {paidInvoices.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-2.5"
            >
              <div className="flex items-center gap-2">
                <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
                <Badge variant="outline" className={INVOICE_BADGE.paid.className}>
                  {INVOICE_BADGE.paid.label}
                </Badge>
                {inv.paid_at && (
                  <span className="text-xs text-slate-400">
                    le {new Date(inv.paid_at).toLocaleDateString("fr-FR")}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <a href={`/invoices/${inv.id}/print`} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline" className="rounded-full">
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    PDF/Print
                  </Button>
                </a>
                <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{formatEur(Number(inv.amount))}</span>
              </div>
            </div>
          ))}

          {invoices.length === 0 && (
            <p className="rounded-xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
              Aucune facture générée pour le moment.
            </p>
          )}
        </div>
      </div>

      <Dialog open={!!paymentInvoiceId} onOpenChange={(open) => !open && handleClosePaymentDialog()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Paiement de la facture</DialogTitle>
            <DialogDescription>
              Vérifiez le récapitulatif puis ouvrez le checkout Stripe sécurisé.
            </DialogDescription>
          </DialogHeader>

          {selectedInvoice ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border bg-card p-4 dark:bg-slate-950/60">
                <p className="text-xs uppercase tracking-wide text-slate-500">Service</p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedTicket?.title || selectedQuote?.description || "Intervention"}
                </p>

                <p className="mt-3 text-xs uppercase tracking-wide text-slate-500">Prestataire</p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {providerNameByUserId[selectedInvoice.provider_id] || "Prestataire"}
                </p>

                <p className="mt-3 text-xs uppercase tracking-wide text-slate-500">Logement</p>
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  {selectedInvoice.property_id ? (propertiesById[selectedInvoice.property_id]?.title || propertiesById[selectedInvoice.property_id]?.address || "Logement") : "Logement"}
                </p>

                <p className="mt-3 text-xs uppercase tracking-wide text-slate-500">Montant TTC</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-emerald-300">{formatEur(Number(selectedInvoice.amount))}</p>

                <div className="mt-3">
                  <Badge variant="outline" className={INVOICE_BADGE[selectedInvoice.status].className}>
                    {INVOICE_BADGE[selectedInvoice.status].label}
                  </Badge>
                </div>
              </div>

              {paymentFx ? (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                  <Sparkles className="h-4 w-4 animate-pulse" />
                  <CheckCircle className="h-5 w-5 animate-bounce" />
                  Paiement détecté
                </div>
              ) : null}

              {selectedInvoice.status === "awaiting_payment" ? (
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">
                  Le règlement peut se faire via Stripe ou par virement manuel. Une fois envoyé, la facture reste en attente jusqu'à confirmation du prestataire.
                </div>
              ) : null}

              {selectedInvoice.status === "unpaid" ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                  Le paiement a été enregistré comme envoyé. Il passera en virement reçu dès validation côté prestataire.
                </div>
              ) : null}

              {selectedInvoice.status === "paid" ? (
                <div className="rounded-2xl border border-border bg-muted/40 p-4 dark:bg-slate-950/60">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Notation du prestataire</p>
                  <div className="mt-2 flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setRating(value)}
                        className="rounded-md p-1"
                        aria-label={`Noter ${value} étoiles`}
                      >
                        <Star className={`h-5 w-5 ${value <= rating ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} />
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={3}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Commentaire (optionnel)"
                    className="mt-3 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground dark:bg-slate-950"
                  />
                  <Button
                    className="mt-3 rounded-full bg-amber-500 text-white hover:bg-amber-600"
                    disabled={submittingReview}
                    onClick={() => void handleSubmitReview()}
                  >
                    {submittingReview ? "Envoi..." : existingReview ? "Mettre à jour la note" : "Envoyer la note"}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-slate-500">Facture introuvable.</p>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={handleClosePaymentDialog}>Fermer</Button>
            {selectedInvoice?.status === "awaiting_payment" ? (
              <>
                <Button
                  variant="outline"
                  disabled={actingId === selectedInvoice.id}
                  onClick={() => void handleMarkTransferSent(selectedInvoice, "manual_transfer")}
                >
                  {actingId === selectedInvoice.id ? "Enregistrement..." : "Marquer virement envoyé"}
                </Button>
                <Button
                  className="bg-blue-600 text-white hover:bg-blue-700"
                  disabled={actingId === selectedInvoice.id}
                  onClick={() => void handleStartPayment(selectedInvoice.id)}
                >
                  {actingId === selectedInvoice.id ? "Redirection..." : "Payer sur Stripe"}
                </Button>
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
