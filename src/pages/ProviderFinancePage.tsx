import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FileText, CreditCard, CheckCircle, Plus, Wallet, Zap, X } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import {
  type FinanceTransactionRow,
  buildFinanceSeries,
  finalizeFinanceSummary,
  formatEuro,
  getSubscriptionBadge,
  getWalletTone,
  summarizeFinanceTransactions,
} from "@/lib/finance";
import { launchConfettiBurst } from "@/lib/confetti";

type Quote = Database["public"]["Tables"]["quotes"]["Row"];
type Invoice = Database["public"]["Tables"]["invoices"]["Row"];
type Ticket = Database["public"]["Tables"]["tickets"]["Row"];
type FinanceSyncRpcClient = {
  rpc: (
    fn: "sync_finance_transaction",
    args: Record<string, unknown>,
  ) => Promise<{ error: { message?: string } | null }>;
};

function deriveProviderLedgerRows(
  invoices: Invoice[],
  userSubscription: { status: string; next_billing_date: string | null; amount_monthly: number | null } | null,
): FinanceTransactionRow[] {
  const invoiceRows: FinanceTransactionRow[] = invoices.map((invoice) => ({
    id: `invoice-${invoice.id}`,
    booking_id: null,
    invoice_id: invoice.id,
    user_subscription_id: null,
    user_id: null,
    owner_id: invoice.owner_id,
    provider_id: invoice.provider_id,
    property_id: invoice.property_id,
    external_reference: null,
    type: "maintenance",
    amount: Number(invoice.amount ?? 0),
    commission_amount: 0,
    status: invoice.status === "paid" ? "paid" : "pending",
    due_date: invoice.paid_at ?? invoice.created_at,
    paid_at: invoice.paid_at,
    created_at: invoice.created_at,
    source: "invoice",
    description: "Facture maintenance",
    metadata: null,
  }));

  if (!userSubscription?.amount_monthly) {
    return invoiceRows;
  }

  const nextBillingDate = userSubscription.next_billing_date ?? new Date().toISOString();
  const subscriptionRow: FinanceTransactionRow = {
    id: `subscription-${nextBillingDate}`,
    booking_id: null,
    invoice_id: null,
    user_subscription_id: null,
    user_id: null,
    owner_id: null,
    provider_id: null,
    property_id: null,
    external_reference: null,
    type: "abonnement",
    amount: Number(userSubscription.amount_monthly ?? 0),
    commission_amount: 0,
    status: userSubscription.status === "active" ? "pending" : "pending",
    due_date: nextBillingDate,
    paid_at: null,
    created_at: nextBillingDate,
    source: "subscription",
    description: "Abonnement prestataire",
    metadata: null,
  };

  return [...invoiceRows, subscriptionRow];
}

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

export default function ProviderFinancePage() {
  const [searchParams] = useSearchParams();
  const { session, profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [userSubscription, setUserSubscription] = useState<{ status: string; next_billing_date: string | null; amount_monthly: number | null } | null>(null);
  const [walletTone, setWalletTone] = useState<"income" | "expense" | null>(null);
  const previousBalance = useRef<number | null>(null);
  const initialPaidInvoiceSnapshot = useRef(false);
  const paidInvoiceIdsRef = useRef<Set<string>>(new Set());

  // Dialog state
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ ticketId: "", amount: "", description: "" });

  /* ── Load data ─────────────────────────────────────────── */
  const loadFinanceData = useCallback(async (silent = false) => {
    if (!session?.user?.id) {
      setLoading(false);
      return;
    }

    if (!silent) {
      setLoading(true);
    }

    const [ticketsRes, quotesRes, invoicesRes, subscriptionRes] = await Promise.all([
      supabase
        .from("tickets")
        .select("id, title, owner_id")
        .eq("provider_id", session.user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("quotes")
        .select("*")
        .eq("provider_id", session.user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("invoices")
        .select("*")
        .eq("provider_id", session.user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("user_subscriptions")
        .select("status, next_billing_date, amount_monthly")
        .eq("user_id", session.user.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (ticketsRes.error && !silent) toast.error("Tickets: " + ticketsRes.error.message);
    if (quotesRes.error && !silent) toast.error("Devis: " + quotesRes.error.message);
    if (invoicesRes.error && !silent) toast.error("Factures: " + invoicesRes.error.message);

    setTickets((ticketsRes.data ?? []) as Ticket[]);
    setQuotes((quotesRes.data ?? []) as Quote[]);
    setInvoices((invoicesRes.data ?? []) as Invoice[]);
    if (!subscriptionRes.error) {
      setUserSubscription(subscriptionRes.data ?? null);
    }

    const preselectedTicketId = searchParams.get("ticketId");
    if (preselectedTicketId) {
      setForm((prev) => ({ ...prev, ticketId: preselectedTicketId }));
      setOpen(true);
    }

    setLoading(false);
  }, [searchParams, session?.user?.id]);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

  const ledgerRows = useMemo(
    () => deriveProviderLedgerRows(invoices, userSubscription),
    [invoices, userSubscription],
  );

  const financeSummary = useMemo(
    () => finalizeFinanceSummary(summarizeFinanceTransactions(ledgerRows, "provider")),
    [ledgerRows],
  );
  const financeSeries = useMemo(() => buildFinanceSeries(ledgerRows, "provider"), [ledgerRows]);
  const subscriptionBadge = getSubscriptionBadge(userSubscription?.status);

  useEffect(() => {
    const tone = getWalletTone(financeSummary.balance, previousBalance.current);
    previousBalance.current = financeSummary.balance;

    if (!tone) return;

    setWalletTone(tone);
    const timeoutId = window.setTimeout(() => setWalletTone(null), 1400);
    return () => window.clearTimeout(timeoutId);
  }, [financeSummary.balance]);

  useEffect(() => {
    const currentPaidIds = new Set(invoices.filter((invoice) => invoice.status === "paid").map((invoice) => invoice.id));

    if (!initialPaidInvoiceSnapshot.current) {
      paidInvoiceIdsRef.current = currentPaidIds;
      initialPaidInvoiceSnapshot.current = true;
      return;
    }

    const newlyPaid = Array.from(currentPaidIds).filter((invoiceId) => !paidInvoiceIdsRef.current.has(invoiceId));
    if (newlyPaid.length > 0) {
      launchConfettiBurst();
      toast.success(
        newlyPaid.length === 1
          ? "Paiement reçu, revenu prestataire mis à jour."
          : `${newlyPaid.length} paiements reçus, revenu mis à jour.`,
      );
    }

    paidInvoiceIdsRef.current = currentPaidIds;
  }, [invoices]);

  useEffect(() => {
    if (!session?.user?.id) return;

    const invoiceChannel = supabase
      .channel(`provider-finance-invoices-${session.user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "invoices" }, () => {
        void loadFinanceData(true);
      })
      .subscribe();

    const subscriptionChannel = supabase
      .channel(`provider-finance-subscriptions-${session.user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "user_subscriptions" }, () => {
        void loadFinanceData(true);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(invoiceChannel);
      void supabase.removeChannel(subscriptionChannel);
    };
  }, [loadFinanceData, session?.user?.id]);

  /* ── Submit quote ──────────────────────────────────────── */
  const handleCreateQuote = async () => {
    if (!session?.user?.id) return;
    const amountNum = Number(form.amount.replace(",", "."));
    if (!form.ticketId) { toast.error("Sélectionne un ticket."); return; }
    if (!form.amount || Number.isNaN(amountNum) || amountNum <= 0) { toast.error("Montant invalide."); return; }

    const ticket = tickets.find((t) => t.id === form.ticketId);
    if (!ticket) { toast.error("Ticket introuvable."); return; }

    setSaving(true);

    const { data, error } = await supabase
      .from("quotes")
      .insert({
        ticket_id:   ticket.id,
        provider_id: session.user.id,
        owner_id:    ticket.owner_id,
        amount:      amountNum,
        description: form.description.trim() || null,
        status:      "pending",
      })
      .select("*")
      .single();

    if (error) {
      toast.error("Impossible de créer le devis : " + error.message);
      setSaving(false);
      return;
    }

    // Notify the owner
    await supabase.from("notifications").insert({
      user_id: ticket.owner_id,
      title:   "Nouveau devis reçu",
      message: `Le prestataire ${profile?.full_name ?? "inconnu"} vous a envoyé un devis de ${amountNum.toFixed(2)} € pour le ticket « ${ticket.title} »`,
      type:    "ticket",
      link:    "/owner/finance",
    } as never);

    setQuotes((prev) => [data as Quote, ...prev]);
    setForm({ ticketId: "", amount: "", description: "" });
    setOpen(false);
    toast.success("Devis envoyé au propriétaire ✅");
    setSaving(false);
  };

  const handleConfirmReceipt = async (invoice: Invoice) => {
    if (!session?.user?.id) {
      return;
    }

    const paidAt = new Date().toISOString();
    setSaving(true);

    const { error } = await supabase
      .from("invoices")
      .update({
        status: "paid",
        paid_at: paidAt,
      })
      .eq("id", invoice.id)
      .eq("provider_id", session.user.id);

    if (error) {
      toast.error("Impossible de confirmer la réception : " + error.message);
      setSaving(false);
      return;
    }

    const financeSyncResult = await syncInvoiceFinanceStatus({ ...invoice, status: "paid", paid_at: paidAt }, "paid", {
      paidAt,
      description: `Virement reçu pour la facture ${invoice.id}`,
      metadata: {
        workflow: "receipt_confirmed",
        confirmed_by: session.user.id,
        confirmed_at: paidAt,
      },
    });

    if (financeSyncResult.error) {
      toast.error("Réception confirmée, mais la transaction finance n'a pas pu être mise à jour.");
    }

    await supabase.from("notifications").insert({
      user_id: invoice.owner_id,
      title: "Virement reçu",
      message: `${profile?.full_name ?? "Le prestataire"} a confirmé la réception de la facture ${invoice.id.slice(0, 8)}.`,
      type: "ticket",
      link: "/owner/finance",
    } as never);

    setInvoices((prev) => prev.map((currentInvoice) => currentInvoice.id === invoice.id ? { ...currentInvoice, status: "paid", paid_at: paidAt } : currentInvoice));
    toast.success("Réception confirmée. Le montant rejoint maintenant vos encaissements.");
    setSaving(false);
  };

  /* ── Render ────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className="space-y-3 p-4 md:p-8">
        {[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}
      </div>
    );
  }

  return (
    <section className="min-h-screen space-y-5 bg-slate-50 p-4 md:p-8">
      {/* Header */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              <FileText className="h-3.5 w-3.5" />
              Devis & Factures
            </div>
            <h1 className="mt-2 text-2xl font-semibold text-slate-900">Mes Documents Financiers</h1>
            <p className="mt-0.5 text-sm text-slate-600">Créez vos devis, suivez les paiements envoyés et confirmez les virements réellement reçus.</p>
          </div>
          <Button
            className="rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
            onClick={() => setOpen(true)}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Créer un devis
          </Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card className={`rounded-[2rem] border p-5 shadow-sm transition-all duration-500 ${
          walletTone === "income"
            ? "border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-emerald-100"
            : walletTone === "expense"
            ? "border-rose-200 bg-gradient-to-br from-rose-50 via-white to-rose-100"
            : "border-slate-200 bg-white"
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Wallet prestataire</p>
              <h2 className="mt-2 text-2xl font-semibold text-slate-900">Vision revenus / charges</h2>
              <p className="mt-1 text-sm text-slate-600">Vert sur encaissement maintenance, rouge sur debit d'abonnement.</p>
            </div>
            <div className="rounded-[1.5rem] border border-slate-200 bg-white px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-600">
                <Wallet className="h-4 w-4" />
                Net
              </div>
              <p className="mt-2 text-3xl font-semibold text-slate-900">{formatEuro(financeSummary.balance)}</p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
              <p className="text-xs uppercase tracking-[0.18em] text-emerald-700">Encaisse</p>
              <p className="mt-2 text-2xl font-semibold text-emerald-900">{formatEuro(financeSummary.income)}</p>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3">
              <p className="text-xs uppercase tracking-[0.18em] text-rose-700">Charges</p>
              <p className="mt-2 text-2xl font-semibold text-rose-900">{formatEuro(financeSummary.expenses)}</p>
            </div>
            <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3">
              <p className="text-xs uppercase tracking-[0.18em] text-sky-700">En attente</p>
              <p className="mt-2 text-2xl font-semibold text-sky-900">{formatEuro(financeSummary.pending)}</p>
            </div>
          </div>

          <div className="mt-5 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={financeSeries}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 11 }} />
                <Tooltip formatter={(value: number) => formatEuro(Number(value))} />
                <Area type="monotone" dataKey="income" name="Encaissements" stroke="#059669" fill="#a7f3d0" fillOpacity={0.45} strokeWidth={2.2} />
                <Area type="monotone" dataKey="expenses" name="Charges" stroke="#dc2626" fill="#fecaca" fillOpacity={0.35} strokeWidth={2} />
                <Area type="monotone" dataKey="net" name="Net" stroke="#0f172a" fillOpacity={0} strokeWidth={2.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Abonnement</p>
              <h2 className="mt-2 text-lg font-semibold text-slate-900">Statut professionnel</h2>
            </div>
            <Zap className="h-5 w-5 text-amber-500" />
          </div>
          <Badge variant="outline" className={`mt-4 rounded-full ${subscriptionBadge.className}`}>
            {subscriptionBadge.label}
          </Badge>
          <p className="mt-4 text-sm text-slate-600">
            {userSubscription?.amount_monthly ? `${formatEuro(Number(userSubscription.amount_monthly))} / mois` : "Aucune charge detectee"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {userSubscription?.next_billing_date
              ? `Prochaine echeance ${new Date(userSubscription.next_billing_date).toLocaleDateString("fr-FR")}`
              : "Pas de prochaine echeance connue"}
          </p>
        </Card>
      </div>

      {/* Quotes list */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800">
          <FileText className="h-4 w-4 text-amber-500" />
          Mes Devis
          <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{quotes.length}</span>
        </h2>

        <div className="mt-4 space-y-2">
          {quotes.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
              Aucun devis envoyé pour le moment. Créez votre premier devis.
            </p>
          ) : (
            quotes.map((q) => {
              const badge = QUOTE_BADGE[q.status];
              const ticketTitle = tickets.find((t) => t.id === q.ticket_id)?.title;
              return (
                <div
                  key={q.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {ticketTitle ?? "Ticket"}
                      </span>
                      <Badge variant="outline" className={badge.className}>{badge.label}</Badge>
                    </div>
                    {q.description && (
                      <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">{q.description}</p>
                    )}
                    <p className="mt-0.5 text-xs text-slate-400">
                      {new Date(q.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-slate-700">{Number(q.amount).toFixed(2)} €</span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Invoices list (read-only for provider) */}
      {invoices.length > 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800">
            <CreditCard className="h-4 w-4 text-blue-500" />
            Mes Factures
            <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{invoices.length}</span>
          </h2>
          <div className="mt-4 space-y-2">
            {invoices.map((inv) => {
              const badge = INVOICE_BADGE[inv.status];
              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
                      <span className="text-sm font-semibold text-slate-900">Facture générée</span>
                      <Badge variant="outline" className={badge.className}>{badge.label}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Émise le {new Date(inv.created_at).toLocaleDateString("fr-FR")}
                      {inv.paid_at && ` · Payée le ${new Date(inv.paid_at).toLocaleDateString("fr-FR")}`}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {inv.status === "awaiting_payment"
                        ? "Le propriétaire n'a pas encore déclaré l'envoi du paiement."
                        : inv.status === "unpaid"
                        ? "Paiement envoyé. Confirmez-le quand il apparaît sur votre compte."
                        : "Paiement confirmé et intégré à vos encaissements."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {inv.status === "unpaid" ? (
                      <Button
                        size="sm"
                        className="rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                        disabled={saving}
                        onClick={() => void handleConfirmReceipt(inv)}
                      >
                        <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                        {saving ? "Confirmation..." : "Virement reçu"}
                      </Button>
                    ) : null}
                    <span className="text-sm font-bold text-slate-700">{Number(inv.amount).toFixed(2)} €</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create quote dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="rounded-3xl border border-slate-200 bg-white shadow-xl sm:max-w-md">
          <DialogHeader>
            <div className="flex items-start justify-between">
              <div>
                <DialogTitle className="text-lg font-semibold text-slate-900">Nouveau Devis</DialogTitle>
                <DialogDescription className="mt-0.5 text-sm text-slate-500">
                  Envoyez un devis au propriétaire pour un ticket assigné.
                </DialogDescription>
              </div>
              <DialogClose asChild>
                <button className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                  <X className="h-4 w-4" />
                </button>
              </DialogClose>
            </div>
          </DialogHeader>

          <div className="mt-2 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Ticket concerné *
              </label>
              <select
                value={form.ticketId}
                onChange={(e) => setForm((p) => ({ ...p, ticketId: e.target.value }))}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-400 focus:outline-none"
              >
                <option value="">Sélectionner un ticket…</option>
                {tickets.map((t) => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Montant (€) *
              </label>
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="Ex : 250.00"
                value={form.amount}
                onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                className="rounded-xl"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Description
              </label>
              <Textarea
                placeholder="Détails de la prestation, matériaux, délais…"
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                rows={3}
                className="resize-none rounded-xl"
              />
            </div>
          </div>

          <DialogFooter className="mt-4 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline" className="rounded-full">Annuler</Button>
            </DialogClose>
            <Button
              onClick={handleCreateQuote}
              disabled={saving}
              className="rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {saving ? "Envoi…" : "Envoyer le devis"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
