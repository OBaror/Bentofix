import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Building2, CheckCircle2, Clock3, FileText, MessageCircle, Search, User, Wallet, Wrench } from "lucide-react";
import { getStatusConfig } from "@/lib/ticketStatus";
import IntegrationLandingZone from "./IntegrationLandingZone";
import type { Database } from "@/integrations/supabase/types";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";
import { payTransaction } from "@/lib/payTransaction";
import { toast } from "sonner";

type Ticket = Database["public"]["Tables"]["tickets"]["Row"];

type TransactionLite = {
  id: string;
  type: "loyer" | "acompte" | "caution";
  amount: number;
  status: "pending" | "paid";
  due_date: string;
};

type DocRow = {
  id: string;
  doc_type: string;
  document_type: string | null;
  status: "pending" | "verified" | "rejected";
};

interface Property {
  id: string;
  title: string | null;
  address: string | null;
  owner_id: string;
  monthly_rent: number | null;
}

const REQUIRED_DOC_KEYS = ["identite", "revenus", "quittance"] as const;
type DocKey = (typeof REQUIRED_DOC_KEYS)[number];

function normalizePermanentDocKey(doc: DocRow): DocKey | null {
  const dt = (doc.document_type ?? "").toLowerCase();
  const lt = (doc.doc_type ?? "").toLowerCase();
  if (dt === "identite" || lt === "identity") return "identite";
  if (dt === "revenus" || lt === "payslip") return "revenus";
  if (dt === "quittance" || lt === "tax_notice") return "quittance";
  return null;
}

function rentProgress(dueDateStr: string): number {
  const due = new Date(dueDateStr);
  const start = new Date(due);
  start.setDate(start.getDate() - 30);
  const total = due.getTime() - start.getTime();
  const elapsed = Date.now() - start.getTime();
  return Math.min(100, Math.max(0, (elapsed / total) * 100));
}

function daysUntil(dueDateStr: string): number {
  const due = new Date(dueDateStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.max(0, Math.ceil((due.getTime() - today.getTime()) / 86_400_000));
}

function CircleProgress({ pct, size = 88 }: { pct: number; size?: number }) {
  const strokeWidth = 8;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - pct / 100);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{ transform: "rotate(-90deg)" }}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#6366f1"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1.2, ease: "easeOut", delay: 0.3 }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-base font-bold text-foreground">{pct}%</span>
      </div>
    </div>
  );
}

export default function TenantDashboard() {
  const { profile, session } = useAuth();
  const navigate = useNavigate();
  const [property, setProperty] = useState<Property | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [transactions, setTransactions] = useState<TransactionLite[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [payingTransactionId, setPayingTransactionId] = useState<string | null>(null);
  const tenantBooking = useTenantActiveBooking(session?.user?.id);

  const activePropertyId = tenantBooking.propertyId;
  const isIntegrated = tenantBooking.hasLeaseAccess && !!activePropertyId;
  const firstName = profile?.full_name?.trim().split(" ")[0] ?? "";

  // Closest pending loyer transaction
  const nextRent = useMemo(
    () => transactions.find((tx) => tx.type === "loyer" && tx.status === "pending") ?? null,
    [transactions],
  );
  const activeStayLabel = useMemo(() => {
    if (!tenantBooking.startDate) {
      return null;
    }

    const startLabel = new Date(tenantBooking.startDate).toLocaleDateString("fr-FR");
    const endLabel = tenantBooking.endDate ? new Date(tenantBooking.endDate).toLocaleDateString("fr-FR") : null;

    if (tenantBooking.isUpcoming) {
      return endLabel ? `Entree prevue le ${startLabel} · bail jusqu'au ${endLabel}` : `Entree prevue le ${startLabel}`;
    }

    return endLabel ? `Occupation en cours depuis le ${startLabel} · bail jusqu'au ${endLabel}` : `Occupation en cours depuis le ${startLabel}`;
  }, [tenantBooking.endDate, tenantBooking.isUpcoming, tenantBooking.startDate]);

  // Latest ticket (most recent)
  const latestTicket = tickets[0] ?? null;

  // Document dossier completion
  const verifiedCount = useMemo(() => {
    const verified = new Set<DocKey>();
    for (const doc of docs) {
      const key = normalizePermanentDocKey(doc);
      if (key && doc.status === "verified") verified.add(key);
    }
    return verified.size;
  }, [docs]);
  const docPct = Math.round((verifiedCount / REQUIRED_DOC_KEYS.length) * 100);

  const handlePayRent = async (transactionId: string) => {
    setPayingTransactionId(transactionId);

    const { error } = await payTransaction(transactionId);

    if (error) {
      toast.error("Paiement impossible: " + error.message);
      setPayingTransactionId(null);
      return;
    }

    setTransactions((prev) =>
      prev.map((transaction) =>
        transaction.id === transactionId
          ? { ...transaction, status: "paid" }
          : transaction,
      ),
    );
    toast.success("Loyer enregistre comme paye.");
    setPayingTransactionId(null);
  };

  const handlePayDeposit = async () => {
    if (!tenantBooking.depositTransactionId) {
      toast.error("Aucune caution en attente n'a ete trouvee.");
      return;
    }

    setPayingTransactionId(tenantBooking.depositTransactionId);
    const { error } = await payTransaction(tenantBooking.depositTransactionId);

    if (error) {
      toast.error("Paiement impossible: " + error.message);
      setPayingTransactionId(null);
      return;
    }

    await tenantBooking.refresh();
    toast.success("Caution enregistree comme payee.");
    setPayingTransactionId(null);

    if (tenantBooking.propertyId) {
      navigate("/dashboard", { replace: true });
    }
  };

  useEffect(() => {
    if (tenantBooking.loading) {
      return;
    }

    if (!isIntegrated || !session?.user?.id) {
      setLoading(false);
      return;
    }
    const load = async () => {
      const [propRes, ticketRes] = await Promise.all([
        supabase
          .from("properties")
          .select("id, title, address, owner_id, monthly_rent")
          .eq("id", activePropertyId!)
          .maybeSingle(),
        supabase
          .from("tickets")
          .select("*")
          .eq("user_id", session.user.id)
          .order("created_at", { ascending: false })
          .limit(5),
      ]);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bookingsRes = await (supabase as any)
        .from("bookings")
        .select("id")
        .eq("tenant_user_id", session.user.id)
        .in("status", ["requested", "confirmed"]);

      let txRows: TransactionLite[] = [];
      if (!bookingsRes.error) {
        const bookingIds = ((bookingsRes.data ?? []) as Array<{ id: string }>).map((r) => r.id);
        if (bookingIds.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const txRes = await (supabase as any)
            .from("transactions")
            .select("id, type, amount, status, due_date")
            .in("booking_id", bookingIds)
            .order("due_date", { ascending: true })
            .limit(4);
          if (!txRes.error) txRows = (txRes.data ?? []) as TransactionLite[];
        }
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const docsRes = await (supabase as any)
        .from("rental_documents")
        .select("id, doc_type, document_type, status")
        .eq("tenant_user_id", session.user.id);

      setProperty((propRes.data as Property) ?? null);
      setTickets((ticketRes.data as Ticket[]) ?? []);
      setTransactions(txRows);
      setDocs(!docsRes.error ? ((docsRes.data ?? []) as DocRow[]) : []);
      setLoading(false);
    };
    load();
  }, [activePropertyId, isIntegrated, session?.user?.id, tenantBooking.loading]);

  if (tenantBooking.loading) {
    return null;
  }

  if (!isIntegrated && tenantBooking.hasPendingLeaseSignature) {
    return (
      <div className="min-h-screen bg-background p-6 text-foreground md:p-8">
        <div className="rounded-3xl border border-amber-200 bg-white p-6 text-card-foreground shadow-sm">
          <div className="inline-flex rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">
            Étape suivante
          </div>
          <h1 className="mt-5 text-2xl font-bold text-slate-900">Votre bail est pret a etre signe</h1>
          <p className="mt-2 text-sm text-slate-600">
            Le proprietaire a valide votre candidature. Signez maintenant le bail pour debloquer les tickets logement et la recherche de prestataires.
          </p>
          {activeStayLabel ? (
            <p className="mt-3 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
              {activeStayLabel}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button onClick={() => navigate(tenantBooking.pendingApplicationId ? `/tenant/applications/${tenantBooking.pendingApplicationId}` : "/tenant/applications")}>
              Signer le bail
            </Button>
            <Button variant="outline" onClick={() => navigate("/tenant/applications")}>
              Voir mes candidatures
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!isIntegrated && tenantBooking.hasSignedLease && tenantBooking.hasPendingDepositPayment) {
    return (
      <div className="min-h-screen bg-background p-6 text-foreground md:p-8">
        <div className="rounded-3xl border border-amber-200 bg-white p-6 text-card-foreground shadow-sm">
          <div className="inline-flex rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">
            Activation en attente
          </div>
          <h1 className="mt-5 text-2xl font-bold text-slate-900">La caution doit maintenant etre reglee</h1>
          <p className="mt-2 text-sm text-slate-600">
            Votre bail est bien signe. Le logement et les acces maintenance seront actives des que la caution sera payee.
          </p>
          {tenantBooking.depositAmount ? (
            <p className="mt-3 text-lg font-semibold text-slate-900">
              Montant de la caution: {tenantBooking.depositAmount.toLocaleString("fr-FR")} €
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button onClick={() => void handlePayDeposit()} disabled={payingTransactionId === tenantBooking.depositTransactionId}>
              {payingTransactionId === tenantBooking.depositTransactionId ? "Paiement..." : "Payer la caution"}
            </Button>
            <Button variant="outline" onClick={() => navigate("/tenant/applications")}>
              Voir mes candidatures
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!isIntegrated) {
    return (
      <div className="min-h-screen bg-background p-6 text-foreground md:p-8">
        <div className="rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-sm">
          <div className="inline-flex rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-sky-600">
            État: Non intégré
          </div>
          <div className="mt-6">
            <IntegrationLandingZone onIntegrationComplete={() => {}} />
          </div>
        </div>
      </div>
    );
  }

  const card =
    "rounded-3xl border border-border bg-card p-5 text-card-foreground shadow-sm transition-shadow hover:shadow-md";

  return (
    <div className="min-h-screen bg-background p-6 text-foreground md:p-8">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">

        {/* ── Bienvenue ── col-span-3 */}
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className={`md:col-span-3 ${card} flex items-center justify-between gap-4`}
        >
          <div className="flex items-center gap-4">
            <div className="grid place-items-center rounded-2xl bg-sky-100 p-3">
              <User className="h-6 w-6 text-sky-600" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-600">
                Espace Locataire
              </p>
              <h1 className="mt-0.5 text-2xl font-bold text-foreground">
                Bonjour{firstName ? ` ${firstName}` : ""}  👋
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Voici l&apos;état de votre logement.
              </p>
              {activeStayLabel ? (
                <p className="mt-2 inline-flex rounded-full bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700">
                  {activeStayLabel}
                </p>
              ) : null}
            </div>
          </div>
          {property && (
            <div className="hidden flex-col items-end text-right md:flex">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Building2 className="h-4 w-4 shrink-0 text-sky-400" />
                {property.title || "Résidence"}
              </div>
              {property.address && (
                <p className="mt-0.5 text-xs text-slate-400">{property.address}</p>
              )}
            </div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.04 }}
          className="md:col-span-3 rounded-3xl border border-border bg-card p-5 text-card-foreground shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
                Logement obtenu
              </p>
              <h2 className="mt-1 text-xl font-bold text-foreground">
                Votre espace logement est actif
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Retrouvez ici l&apos;accès rapide aux tickets, aux prestataires et aux échanges liés à votre location.
              </p>
            </div>
            <Badge className={`rounded-full ${tenantBooking.isUpcoming ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}>
              {tenantBooking.isUpcoming ? "Emmenagement planifie" : "Logement occupe"}
            </Badge>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-4">
            <button
              type="button"
              onClick={() => navigate("/tenant/providers/search?flow=bento")}
              className="rounded-2xl border border-border bg-muted/40 px-4 py-4 text-left transition hover:bg-accent/40"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Wrench className="h-4 w-4 text-amber-600" />
                Nouveau ticket
              </div>
              <p className="mt-2 text-xs text-slate-500">Commencer par la marketplace prestataire autour de votre logement.</p>
            </button>

            <button
              type="button"
              onClick={() => navigate("/tickets")}
              className="rounded-2xl border border-border bg-muted/40 px-4 py-4 text-left transition hover:bg-accent/40"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Clock3 className="h-4 w-4 text-sky-600" />
                Suivi tickets
              </div>
              <p className="mt-2 text-xs text-slate-500">Voir les interventions ouvertes et leur avancement.</p>
            </button>

            <button
              type="button"
              onClick={() => navigate("/tenant/providers/search")}
              className="rounded-2xl border border-border bg-muted/40 px-4 py-4 text-left transition hover:bg-accent/40"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Search className="h-4 w-4 text-indigo-600" />
                Reserver un presta
              </div>
              <p className="mt-2 text-xs text-slate-500">Trouver un artisan et lancer une prise de contact.</p>
            </button>

            <button
              type="button"
              onClick={() => navigate("/messages")}
              className="rounded-2xl border border-border bg-muted/40 px-4 py-4 text-left transition hover:bg-accent/40"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <MessageCircle className="h-4 w-4 text-emerald-600" />
                Messages
              </div>
              <p className="mt-2 text-xs text-slate-500">Echanger avec le proprietaire ou un prestataire.</p>
            </button>
          </div>
        </motion.div>

        {/* ── Widget Loyer ── */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.08 }}
          className={card}
        >
          <div className="mb-4 flex items-center gap-2">
            <div className="grid place-items-center rounded-xl bg-emerald-100 p-2">
              <Wallet className="h-4 w-4 text-emerald-600" />
            </div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Mon Loyer
            </span>
          </div>

          {loading ? (
            <div className="space-y-3">
              <div className="h-10 animate-pulse rounded-2xl bg-muted" />
              <div className="h-3 animate-pulse rounded-full bg-muted" />
            </div>
          ) : nextRent ? (
            <>
              <p className="text-4xl font-bold tracking-tight text-foreground">
                {Number(nextRent.amount).toLocaleString("fr-FR", { minimumFractionDigits: 0 })}
                <span className="ml-1 text-lg font-normal text-slate-400">€</span>
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Échéance dans{" "}
                <span className="font-semibold text-slate-700">
                  {daysUntil(nextRent.due_date)}&nbsp;jour
                  {daysUntil(nextRent.due_date) !== 1 ? "s" : ""}
                </span>
              </p>
              {/* Progress bar */}
              <div className="relative mt-4 h-2.5 w-full overflow-hidden rounded-full bg-muted">
                <motion.div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600"
                  initial={{ width: 0 }}
                  animate={{ width: `${rentProgress(nextRent.due_date)}%` }}
                  transition={{ duration: 1.0, ease: "easeOut", delay: 0.1 }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-slate-400">
                <span>Début de période</span>
                <span>
                  {new Date(nextRent.due_date).toLocaleDateString("fr-FR", {
                    day: "numeric",
                    month: "short",
                  })}
                </span>
              </div>
              <Button
                type="button"
                className="mt-4 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700"
                onClick={() => void handlePayRent(nextRent.id)}
                disabled={payingTransactionId === nextRent.id}
              >
                {payingTransactionId === nextRent.id ? "Paiement en cours..." : "Payer le loyer"}
              </Button>
            </>
          ) : (
            <div className="mt-2 rounded-2xl border border-dashed border-border p-4 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
              <p className="mt-2 text-sm font-medium text-slate-600">Aucun loyer en attente</p>
            </div>
          )}
        </motion.div>

        {/* ── Widget Maintenance ── */}
        <motion.button
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.16 }}
          className={`${card} w-full text-left`}
          onClick={() => navigate("/tickets")}
        >
          <div className="mb-4 flex items-center gap-2">
            <div className="grid place-items-center rounded-xl bg-amber-100 p-2">
              <Wrench className="h-4 w-4 text-amber-600" />
            </div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Maintenance
            </span>
          </div>

          {loading ? (
            <div className="h-20 animate-pulse rounded-2xl bg-muted" />
          ) : latestTicket ? (
            (() => {
              const cfg = getStatusConfig(latestTicket.status);
              return (
                <div>
                  <p className="line-clamp-2 font-semibold leading-snug text-foreground">
                    {latestTicket.title}
                  </p>
                  <p className="mt-1 text-xs capitalize text-slate-400">
                    {latestTicket.category}
                    {latestTicket.is_emergency && (
                      <span className="ml-2 font-semibold text-red-500">• Urgent</span>
                    )}
                  </p>
                  <Badge className={`mt-3 rounded-full border text-xs ${cfg.className}`}>
                    {cfg.label}
                  </Badge>
                </div>
              );
            })()
          ) : (
            <div className="mt-2 rounded-2xl border border-dashed border-border p-4 text-center">
              <Clock3 className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm text-slate-500">Aucun ticket en cours</p>
            </div>
          )}

          <p className="mt-4 text-xs text-sky-500 transition-colors hover:text-sky-600">
            Voir tous les tickets →
          </p>
        </motion.button>

        {/* ── Widget Documents ── */}
        <motion.button
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.24 }}
          className={`${card} w-full text-left`}
          onClick={() => navigate("/tenant/dossier")}
        >
          <div className="mb-4 flex items-center gap-2">
            <div className="grid place-items-center rounded-xl bg-indigo-100 p-2">
              <FileText className="h-4 w-4 text-indigo-600" />
            </div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Dossier Locatif
            </span>
          </div>

          <div className="flex items-center gap-5">
            <CircleProgress pct={docPct} size={88} />
            <div>
              <p className="text-2xl font-bold text-foreground">
                {verifiedCount}
                <span className="text-base font-normal text-slate-400">
                  /{REQUIRED_DOC_KEYS.length}
                </span>
              </p>
              <p className="text-sm text-slate-500">documents vérifiés</p>
              {verifiedCount === REQUIRED_DOC_KEYS.length ? (
                <Badge className="mt-2 rounded-full bg-emerald-100 text-xs text-emerald-700">
                  ✓ Dossier complet
                </Badge>
              ) : (
                <Badge className="mt-2 rounded-full bg-amber-100 text-xs text-amber-700">
                  En cours…
                </Badge>
              )}
            </div>
          </div>

          <p className="mt-4 text-xs text-sky-500 transition-colors hover:text-sky-600">
            Gérer mon dossier →
          </p>
        </motion.button>

      </div>
    </div>
  );
}