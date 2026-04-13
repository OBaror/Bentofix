import { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  ShieldCheck,
  Ticket,
  TrendingUp,
  Users,
  XCircle,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { StatusBadge } from "@/components/StatusBadge";
import { BillingBadge } from "@/components/BillingBadge";
import type { Database } from "@/integrations/supabase/types";
import { getUnreadOwnerApplicationsSinceLastView } from "@/lib/ownerApplicationNotifications";

type TicketRow = Database["public"]["Tables"]["tickets"]["Row"];
type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];

type ApplicationRow = {
  id: string;
  property_id: string;
  owner_id: string;
  status: string;
  created_at: string;
  entry_date: string | null;
};

type ApplicationsQueryClient = {
  from: (table: "applications") => {
    select: (query: string) => {
      eq: (field: "owner_id", value: string) => {
        order: (field: "created_at", options: { ascending: boolean }) => Promise<{
          data: ApplicationRow[] | null;
          error: { message?: string } | null;
        }>;
      };
    };
  };
};

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  ouvert: { label: "URGENT", className: "bg-rose-100 text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/12 dark:text-rose-300 dark:ring-rose-400/20" },
  assigne: { label: "ASSIGNÉ", className: "bg-sky-100 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/12 dark:text-sky-300 dark:ring-sky-400/20" },
  en_cours: { label: "IN-PROGRESS", className: "bg-amber-100 text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/12 dark:text-amber-300 dark:ring-amber-400/20" },
  resolu: { label: "RESOLVED", className: "bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/12 dark:text-emerald-300 dark:ring-emerald-400/20" },
};

function formatCompactDate(date: string) {
  return new Date(date).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export default function OwnerDashboard() {
  const navigate = useNavigate();
  const { session } = useAuth();

  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [applicationsTableAvailable, setApplicationsTableAvailable] = useState(true);

  const isApplicationsTableMissing = (message?: string) => {
    const normalized = String(message ?? "").toLowerCase();
    return normalized.includes("public.applications") || normalized.includes("could not find the table");
  };

  const loadData = useCallback(async () => {
    if (!session?.user?.id) {
      setLoading(false);
      return;
    }

    const [{ data: ticketData, error: ticketError }, { data: propertyData, error: propertyError }, applicationsRes] = await Promise.all([
      supabase.from("tickets").select("*").eq("owner_id", session.user.id).order("created_at", { ascending: false }),
      supabase.from("properties").select("*").eq("owner_id", session.user.id),
      (supabase as unknown as ApplicationsQueryClient)
        .from("applications")
        .select("id, property_id, owner_id, status, created_at, entry_date")
        .eq("owner_id", session.user.id)
        .order("created_at", { ascending: false }),
    ]);

    const { data: applicationData, error: applicationsError } = applicationsRes as {
      data: ApplicationRow[] | null;
      error: { message?: string } | null;
    };

    if (ticketError) toast.error("Tickets : " + ticketError.message);
    if (propertyError) toast.error("Propriétés : " + propertyError.message);
    if (applicationsError && !isApplicationsTableMissing(applicationsError.message)) {
      toast.error("Candidatures : " + applicationsError.message);
    }

    setTickets(ticketData ?? []);
    setProperties(propertyData ?? []);
    setApplications(applicationData ?? []);
    setApplicationsTableAvailable(!applicationsError || !isApplicationsTableMissing(applicationsError.message));
    setLoading(false);
  }, [session?.user?.id]);

  // ── Initial load ──────────────────────────────────────────────────────
  useEffect(() => {
    void loadData();
  }, [loadData]);

  // ── Realtime subscription ─────────────────────────────────────────────
  useEffect(() => {
    if (!session?.user?.id) return;

    const channel = supabase
      .channel(`owner-dashboard-${session.user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tickets",
          filter: `owner_id=eq.${session.user.id}`,
        },
        ({ eventType, new: newRow, old: oldRow }) => {
          if (eventType === "INSERT") {
            setTickets((prev) => [newRow as TicketRow, ...prev]);
          } else if (eventType === "UPDATE") {
            setTickets((prev) =>
              prev.map((t) => (t.id === (newRow as TicketRow).id ? (newRow as TicketRow) : t)),
            );
          } else if (eventType === "DELETE") {
            setTickets((prev) => prev.filter((t) => t.id !== (oldRow as TicketRow).id));
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!session?.user?.id || !applicationsTableAvailable) return;

    const channel = supabase
      .channel(`owner-dashboard-applications-${session.user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "applications",
          filter: `owner_id=eq.${session.user.id}`,
        },
        () => {
          void loadData();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [applicationsTableAvailable, loadData, session?.user?.id]);

  // ── Quote actions ─────────────────────────────────────────────────────
  const handleAcceptQuote = async (ticketId: string) => {
    setActionLoading(ticketId + ":accept");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc("owner_accept_quote", { p_ticket_id: ticketId });
    if (error || (data as { ok?: boolean })?.ok === false) {
      toast.error("Erreur : " + (error?.message ?? (data as { error?: string })?.error ?? "inconnue"));
    } else {
      toast.success("Devis accepté — intervention en cours !");
    }
    setActionLoading(null);
  };

  const handleRejectQuote = async (ticketId: string) => {
    setActionLoading(ticketId + ":reject");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc("owner_reject_quote", {
      p_ticket_id: ticketId,
      p_reason: "Révision demandée par le propriétaire",
    });
    if (error || (data as { ok?: boolean })?.ok === false) {
      toast.error("Erreur : " + (error?.message ?? (data as { error?: string })?.error ?? "inconnue"));
    } else {
      toast.info("Devis refusé — retour en proposition de RDV.");
    }
    setActionLoading(null);
  };

  const stats = useMemo(() => {
    const open = tickets.filter((ticket) => ticket.status === "ouvert" || ticket.status === "reported").length;
    const assigned = tickets.filter((ticket) => ticket.status === "assigne" || ticket.status === "rdv_proposed").length;
    const inProgress = tickets.filter((ticket) => ticket.status === "en_cours" || ticket.status === "in_progress").length;
    const resolved = tickets.filter((ticket) => ticket.status === "resolu" || ticket.status === "completed").length;
    const pendingValidation = tickets.filter((ticket) => ticket.status === "validation_required" || ticket.status === "waiting_validation").length;
    const active = open + assigned + inProgress + pendingValidation;
    const rate = tickets.length > 0 ? Math.round((resolved / tickets.length) * 100) : 0;
    const averageDelay = active > 0
      ? Math.max(
          0,
          Number(
            (
              tickets
                .filter((ticket) => ticket.status !== "resolu" && ticket.status !== "completed")
                .reduce((sum, ticket) => sum + (Date.now() - new Date(ticket.created_at).getTime()) / 86400000, 0) /
              active
            ).toFixed(1)
          )
        )
      : 0;

    return {
      open,
      assigned,
      inProgress,
      resolved,
      pendingValidation,
      active,
      rate,
      averageDelay,
    };
  }, [tickets]);

  const ticketChartData = [
    { label: "Ouverts", count: stats.open, color: "#ef4444" },
    { label: "Assignes", count: stats.assigned, color: "#0ea5e9" },
    { label: "En cours", count: stats.inProgress, color: "#f59e0b" },
    { label: "Resolus", count: stats.resolved, color: "#10b981" },
  ];
  const submittedApplications = applications.filter((application) => application.status === "submitted");
  const totalApplications = applications.length;
  const hasUnreadApplicationsSignal = useMemo(
    () => getUnreadOwnerApplicationsSinceLastView(submittedApplications).length > 0,
    [submittedApplications],
  );
  const pendingValidationTickets = tickets.filter(
    (t) => t.status === "validation_required" || t.status === "waiting_validation",
  );
  const recentTickets = tickets.slice(0, 4);

  if (loading) {
    return (
      <section className="w-full bg-slate-50 p-8 dark:bg-[#04060b]">
        <div className="space-y-8">
          <div className="h-20 animate-pulse rounded-[28px] bg-slate-200/80 dark:bg-white/5" />
          <div className="grid gap-4 lg:grid-cols-12 lg:gap-11">
            <div className="h-[260px] animate-pulse rounded-[28px] bg-slate-200/80 dark:bg-white/5 lg:col-span-4" />
            <div className="h-[260px] animate-pulse rounded-[28px] bg-slate-200/80 dark:bg-white/5 lg:col-span-8" />
          </div>
          <div className="grid gap-4 lg:grid-cols-12 lg:gap-11">
            <div className="h-[180px] animate-pulse rounded-[28px] bg-slate-200/80 dark:bg-white/5 lg:col-span-8" />
            <div className="h-[180px] animate-pulse rounded-[28px] bg-slate-200/80 dark:bg-white/5 lg:col-span-4" />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="flex min-h-full w-full flex-col bg-slate-50 text-slate-900 dark:bg-[#04060b] dark:text-slate-100">
      <main className="flex-1 p-8">
        <div className="flex flex-col gap-8">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">Dashboard Overview</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Real-time property maintenance ledger.</p>
          </div>

          <div className="flex items-center justify-between gap-4 lg:justify-end">
            <button
              type="button"
              onClick={() => navigate("/owner/documents")}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
            >
              <span>Candidatures</span>
              {applicationsTableAvailable && hasUnreadApplicationsSignal ? (
                <span className="h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_0_4px_rgba(239,68,68,0.14)]" />
              ) : null}
            </button>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-slate-500 dark:text-slate-500">System Status</p>
              <div className="mt-2 inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_14px_rgba(74,222,128,0.45)] dark:bg-emerald-400 dark:shadow-[0_0_14px_rgba(74,222,128,0.7)]" />
                All Systems Operational
              </div>
            </div>
          </div>

        {/* ── Bento-Flow: Validations en attente ──────────────────────────── */}
        {pendingValidationTickets.length > 0 && (
          <div className="rounded-[24px] border border-orange-200 bg-orange-50 p-5 dark:border-orange-400/25 dark:bg-orange-500/10">
            <div className="mb-4 flex items-center gap-2">
              <Clock3 className="h-4 w-4 text-orange-500" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-orange-700 dark:text-orange-300">
                Approbations en attente ({pendingValidationTickets.length})
              </h2>
            </div>
            <div className="space-y-3">
              {pendingValidationTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="rounded-2xl bg-white p-4 shadow-sm dark:bg-[#171e33]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {ticket.title}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <StatusBadge status={ticket.status} />
                        {ticket.responsibility && (
                          <BillingBadge responsibility={ticket.responsibility} />
                        )}
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                          {ticket.category?.replace(/_/g, " ")}
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={actionLoading !== null}
                        onClick={() => void handleAcceptQuote(ticket.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {actionLoading === ticket.id + ":accept" ? (
                          <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        Accepter Devis
                      </button>
                      <button
                        type="button"
                        disabled={actionLoading !== null}
                        onClick={() => void handleRejectQuote(ticket.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-200 disabled:opacity-60 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600"
                      >
                        {actionLoading === ticket.id + ":reject" ? (
                          <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        Refuser / Révision
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12 lg:gap-11">
          <div className="rounded-[28px] bg-[#ffffff] p-5 shadow-[0_24px_60px_rgba(15,23,42,0.08)] dark:bg-[#171e33] dark:shadow-[0_24px_60px_rgba(0,0,0,0.22)] lg:col-span-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-medium text-slate-900 dark:text-white">Statistiques</h2>
                <p className="mt-6 text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">Performance Metrics</p>
              </div>
              <span className="text-3xl font-semibold text-[#6f72f7] dark:text-[#c9cbff]">{stats.rate}%</span>
            </div>

            <div className="mt-6 h-36 rounded-2xl border border-slate-100 bg-slate-50 p-2 dark:border-white/5 dark:bg-[#12182b]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ticketChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(value: number) => [`${value} ticket(s)`, "Volume"]}
                    contentStyle={{ borderRadius: "0.9rem", border: "1px solid #e2e8f0", fontSize: "12px" }}
                  />
                  <Bar dataKey="count" radius={[8, 8, 0, 0]} fill="#7f83ff" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-8 grid grid-cols-2 gap-5">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Active Tickets</p>
                <p className="mt-2 text-3xl font-semibold text-slate-900 dark:text-white">{stats.active}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Delai moyen</p>
                <p className="mt-2 text-3xl font-semibold text-slate-900 dark:text-white">{stats.averageDelay}d</p>
              </div>
            </div>
          </div>

          <div className="rounded-[28px] bg-[#ffffff] p-5 shadow-[0_24px_60px_rgba(15,23,42,0.08)] dark:bg-[#171e33] dark:shadow-[0_24px_60px_rgba(0,0,0,0.22)] lg:col-span-8">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-medium text-slate-900 dark:text-white">Derniers Tickets</h2>
              <button
                type="button"
                onClick={() => navigate("/tickets")}
                className="text-xs font-medium text-[#6f72f7] transition hover:text-slate-900 dark:text-[#c9cbff] dark:hover:text-white"
              >
                View All Ledger
              </button>
            </div>

            <div className="mt-6 overflow-hidden rounded-2xl bg-white/60 dark:bg-[#12182b]">
              <div className="grid grid-cols-[minmax(0,1.8fr)_120px_130px] gap-3 bg-[#f6f8fd] px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:bg-[#141a2c]">
                <span>Issue Description</span>
                <span>Date Reported</span>
                <span>Priority Status</span>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-white/5">
                {recentTickets.length > 0 ? (
                  recentTickets.map((ticket) => {
                    const status = STATUS_CONFIG[ticket.status] ?? {
                      label: ticket.status.toUpperCase(),
                      className: "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-500/12 dark:text-slate-300 dark:ring-slate-400/20",
                    };

                    return (
                      <div
                        key={ticket.id}
                        className="grid grid-cols-[minmax(0,1.8fr)_120px_130px] gap-3 px-4 py-4 text-sm text-slate-700 dark:text-slate-200"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm text-slate-900 dark:text-slate-100">{ticket.title}</p>
                        </div>
                        <span className="text-sm text-slate-500 dark:text-slate-400">{formatCompactDate(ticket.created_at)}</span>
                        <div>
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] ${status.className}`}>
                            {ticket.is_emergency ? "URGENT" : status.label}
                          </span>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="px-4 py-8 text-sm text-slate-500 dark:text-slate-400">Aucun ticket récent pour le moment.</div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-11">
          <button
            type="button"
            onClick={() => navigate("/owner/stats")}
            className="group flex items-stretch overflow-hidden rounded-[28px] bg-[#ffffff] text-left shadow-[0_24px_60px_rgba(15,23,42,0.08)] transition dark:bg-[#171e33] dark:shadow-[0_24px_60px_rgba(0,0,0,0.22)] lg:col-span-8"
          >
            <div className="hidden w-[150px] shrink-0 bg-[radial-gradient(circle_at_top,_rgba(127,131,255,0.16),_transparent_58%),linear-gradient(180deg,rgba(50,57,84,0.12),rgba(24,31,53,0.04))] dark:bg-[radial-gradient(circle_at_top,_rgba(127,131,255,0.16),_transparent_58%),linear-gradient(180deg,rgba(43,50,80,0.55),rgba(18,24,42,0.9))] lg:block" />
            <div className="flex flex-1 flex-col justify-between p-6">
              <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                <Building2 className="h-5 w-5" />
                <span className="text-[18px] font-semibold text-slate-900 dark:text-white lg:text-[20px]">Portfolio Optimization</span>
              </div>

              <p className="mt-4 text-[15px] leading-8 text-slate-600 dark:text-slate-400">
                Votre portefeuille immobilier fonctionne actuellement à {Math.max(72, Math.min(96, 82 + stats.rate / 8))}% d'efficacité.
                {" "}Vous gérez {properties.length} bien{properties.length > 1 ? "s" : ""} et {stats.active} intervention{stats.active > 1 ? "s" : ""} active{stats.active > 1 ? "s" : ""}.
                {" "}Ouvrez votre vue d'exploitation pour filtrer les biens, répartir les interventions et prioriser les urgences sans passer par les revenus.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-6 text-sm text-slate-500 dark:text-slate-500">
                <span className="inline-flex items-center gap-2"><TrendingUp className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" /> {stats.rate}% résolution</span>
                <span className="inline-flex items-center gap-2"><Ticket className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" /> {tickets.length} tickets total</span>
                <span className="inline-flex items-center gap-2"><BarChart3 className="h-3.5 w-3.5 text-[#6f72f7] dark:text-[#c9cbff]" /> optimisation continue</span>
              </div>
            </div>

            <div className="hidden items-center pr-6 lg:flex">
              <ChevronRight className="h-6 w-6 text-slate-400 transition group-hover:translate-x-1 group-hover:text-slate-700 dark:text-slate-500 dark:group-hover:text-slate-200" />
            </div>
          </button>

          <div className="flex flex-col justify-between rounded-xl bg-[#d7d4ff] p-6 text-left text-[#1b1d50] shadow-[0_24px_60px_rgba(15,23,42,0.12)] dark:bg-[#c7c4ff] dark:shadow-[0_24px_60px_rgba(0,0,0,0.22)] lg:col-span-4">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/60 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-[#3c3f79]">
                <Users className="h-3.5 w-3.5" />
                Candidatures
              </div>
              <h2 className="mt-4 text-lg font-bold leading-tight">Suivi des candidatures</h2>
              <p className="mt-2 text-sm font-medium text-[#3c3f79]">
                Centralisez les dossiers recus, reperez les nouvelles demandes et ouvrez directement les profils a traiter.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-4 text-sm font-semibold text-[#3c3f79]">
                <span className="inline-flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  {totalApplications} candidature{totalApplications > 1 ? "s" : ""}
                </span>
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4" />
                  {submittedApplications.length} en attente
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate("/owner/applications")}
              className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#11172a] px-3 py-4 text-sm font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#18213a] active:scale-95"
            >
              <FileText className="h-5 w-5" /> Voir les candidatures
            </button>
          </div>
        </div>
        </div>
      </main>

    </section>
  );
}
