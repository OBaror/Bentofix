import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import SubscriptionManager from "../components/SubscriptionManager";

type TicketLite = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  category: string;
  user_id: string;
  owner_id: string | null;
  provider_id: string | null;
  property_id: string | null;
  is_emergency: boolean | null;
  created_at: string;
  updated_at: string | null;
};

type TenantReportLite = {
  id: string;
  tenant_user_id: string;
  reported_by_user_id: string;
  issue_type: "degradation" | "bruit" | "impaye";
  severity: number;
  details: string | null;
  report_status: "submitted" | "acknowledged" | "resolved";
  created_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
};

type ReservationLite = {
  id: string;
  tenant_user_id: string;
  service_type: "salle_sport" | "parking" | "local_velo";
  reservation_date: string;
  status: string;
};

export default function AdminDashboard() {
  const { profile, user, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tickets, setTickets] = useState<TicketLite[]>([]);
  const [tenantReports, setTenantReports] = useState<TenantReportLite[]>([]);
  const [reservations, setReservations] = useState<ReservationLite[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [updatingReportId, setUpdatingReportId] = useState<string | null>(null);
  const [updatingTicketId, setUpdatingTicketId] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<"tickets" | "overview" | "subscriptions">("tickets");

  const sectionMeta: Record<"tickets" | "overview" | "subscriptions", { title: string; subtitle: string }> = {
    tickets: {
      title: "Gouvernance Tickets",
      subtitle: "Pilotage des tickets, charge ouverte et activité terrain de la plateforme",
    },
    overview: {
      title: "Signalements & moderation",
      subtitle: "Traitement des signalements utilisateurs, suivi des malus et resolution admin",
    },
    subscriptions: {
      title: "Gestion des Offres",
      subtitle: "Plans, promotions et suivi des abonnements",
    },
  };

  const openTicketCount = useMemo(
    () => tickets.filter((ticket) => !["resolu", "completed", "cancelled"].includes(ticket.status)).length,
    [tickets],
  );

  const isAdmin = profile?.role_text === "admin" || profile?.role_text === "super_admin" || (profile?.role as unknown as string) === "admin";

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "tickets") {
      setActiveSection("tickets");
      return;
    }
    if (tab === "subscriptions") {
      setActiveSection("subscriptions");
      return;
    }
    setActiveSection("overview");
  }, [searchParams]);

  const handleSectionChange = (section: "tickets" | "overview" | "subscriptions") => {
    setActiveSection(section);
    const next = new URLSearchParams(searchParams);
    if (section === "subscriptions") {
      next.set("tab", "subscriptions");
    } else if (section === "tickets") {
      next.set("tab", "tickets");
    } else {
      next.delete("tab");
    }
    setSearchParams(next);
  };

  useEffect(() => {
    const loadData = async () => {
      const isSchemaCompatError = (error: { message?: string | null; code?: string | null } | null | undefined) => {
        const msg = (error?.message ?? "").toLowerCase();
        return error?.code === "42703" || msg.includes("querying schema") || msg.includes("schema cache");
      };

      const ticketsQuery = async () => {
        const result = await supabase.from("tickets").select("*").limit(300);
        if (result.error) {
          return { data: [] as TicketLite[], error: result.error };
        }

        const mapped = ((result.data ?? []) as Array<Record<string, unknown>>)
          .map((r) => ({
            id: String(r.id ?? ""),
            title: String(r.title ?? "Ticket"),
            description: (r.description as string | null) ?? null,
            status: String(r.status ?? "ouvert"),
            category: String(r.category ?? "autre"),
            user_id: String(r.user_id ?? ""),
            owner_id: (r.owner_id as string | null) ?? null,
            provider_id: (r.provider_id as string | null) ?? null,
            property_id: (r.property_id as string | null) ?? null,
            is_emergency: (r.is_emergency as boolean | null) ?? false,
            created_at: String(r.created_at ?? new Date().toISOString()),
            updated_at: (r.updated_at as string | null) ?? null,
          }))
          .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime());

        return { data: mapped as TicketLite[], error: null };
      };

      const tenantReportsQuery = async () => {
        const primary = await supabase.from("tenant_reports")
          .select("id, tenant_user_id, reported_by_user_id, issue_type, severity, details, report_status, created_at, acknowledged_at, resolved_at")
          .order("created_at", { ascending: false });

        if (!primary.error) {
          return { data: (primary.data ?? []) as unknown as TenantReportLite[], error: null as typeof primary.error };
        }

        const fallback = await supabase.from("tenant_reports").select("*").limit(300);
        if (!fallback.error) {
          const mapped = ((fallback.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
            id: String(r.id ?? ""),
            tenant_user_id: String(r.tenant_user_id ?? ""),
            reported_by_user_id: String(r.reported_by_user_id ?? ""),
            issue_type: (String(r.issue_type ?? "degradation") as TenantReportLite["issue_type"]),
            severity: Number(r.severity ?? 1),
            details: (r.details as string | null) ?? null,
            report_status: (String(r.report_status ?? "submitted") as TenantReportLite["report_status"]),
            created_at: String(r.created_at ?? new Date().toISOString()),
            acknowledged_at: (r.acknowledged_at as string | null) ?? null,
            resolved_at: (r.resolved_at as string | null) ?? null,
          }));
          return { data: mapped as TenantReportLite[], error: null as typeof fallback.error };
        }

        return { data: [] as TenantReportLite[], error: fallback.error ?? primary.error };
      };

      const reservationsQuery = async () => {
        const primary = await supabase.from("reservations")
          .select("id, tenant_user_id, service_type, reservation_date, status")
          .order("reservation_date", { ascending: false });

        if (!primary.error) {
          return { data: (primary.data ?? []) as ReservationLite[], error: null as typeof primary.error };
        }

        const fallback = await supabase.from("reservations").select("*").limit(300);
        if (!fallback.error) {
          const mapped = ((fallback.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
            id: String(r.id ?? ""),
            tenant_user_id: String(r.tenant_user_id ?? ""),
            service_type: (String(r.service_type ?? "parking") as ReservationLite["service_type"]),
            reservation_date: String(r.reservation_date ?? new Date().toISOString()),
            status: String(r.status ?? "pending"),
          }));
          return { data: mapped as ReservationLite[], error: null as typeof fallback.error };
        }

        return { data: [] as ReservationLite[], error: fallback.error ?? primary.error };
      };

      const [ticketRes, reportRes, reservationRes] = await Promise.all([
        ticketsQuery(),
        tenantReportsQuery(),
        reservationsQuery(),
      ]);

      if (ticketRes.error) {
        if (!isSchemaCompatError(ticketRes.error)) {
          toast.error("Impossible de charger les tickets: " + ticketRes.error.message);
        }
      } else {
        setTickets((ticketRes.data ?? []) as TicketLite[]);
      }

      if (reportRes.error) {
        if (reportRes.error.code !== "42P01" && !isSchemaCompatError(reportRes.error)) {
          toast.error("Impossible de charger les malus: " + reportRes.error.message);
        }
      } else {
        setTenantReports((reportRes.data ?? []) as TenantReportLite[]);
      }

      if (reservationRes.error) {
        if (reservationRes.error.code !== "42P01" && !isSchemaCompatError(reservationRes.error)) {
          toast.error("Impossible de charger les reservations: " + reservationRes.error.message);
        }
      } else {
        setReservations((reservationRes.data ?? []) as ReservationLite[]);
      }

      setPageLoading(false);
    };

    if (isAdmin) {
      loadData();
    } else {
      setPageLoading(false);
    }
  }, [isAdmin]);

  if (loading || pageLoading) {
    return <div className="p-6 text-sm text-muted-foreground">Chargement admin...</div>;
  }

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const updateReportStatus = async (reportId: string, nextStatus: TenantReportLite["report_status"]) => {
    setUpdatingReportId(reportId);

    const payload = nextStatus === "resolved"
      ? {
          report_status: "resolved",
          acknowledged_at: new Date().toISOString(),
          resolved_at: new Date().toISOString(),
          acknowledged_by_user_id: user?.id ?? null,
          resolved_by_user_id: user?.id ?? null,
        }
      : {
          report_status: "acknowledged",
          acknowledged_at: new Date().toISOString(),
          acknowledged_by_user_id: user?.id ?? null,
        };

    const { error } = await (supabase as unknown as {
      from: (table: string) => {
        update: (value: Record<string, unknown>) => {
          eq: (field: string, value2: string) => Promise<{ error: { message: string } | null }>;
        };
      };
    })
      .from("tenant_reports")
      .update(payload)
      .eq("id", reportId);

    if (error) {
      toast.error("Impossible de mettre a jour le signalement: " + error.message);
      setUpdatingReportId(null);
      return;
    }

    setTenantReports((current) => current.map((report) => {
      if (report.id !== reportId) return report;
      return {
        ...report,
        report_status: nextStatus,
        acknowledged_at: payload.acknowledged_at as string | null,
        resolved_at: (payload.resolved_at as string | null) ?? report.resolved_at,
      };
    }));
    toast.success(nextStatus === "resolved" ? "Signalement marque comme resolu." : "Signalement pris en compte.");
    setUpdatingReportId(null);
  };

  const getTicketStatusMeta = (status: string) => {
    switch (status) {
      case "ouvert":
        return { label: "Nouveau", className: "bg-rose-100 text-rose-700" };
      case "reported":
        return { label: "Qualifie admin", className: "bg-orange-100 text-orange-700" };
      case "assigne":
      case "rdv_proposed":
        return { label: "Affectation en cours", className: "bg-sky-100 text-sky-700" };
      case "validation_required":
        return { label: "Validation requise", className: "bg-amber-100 text-amber-700" };
      case "in_progress":
      case "en_cours":
        return { label: "En cours", className: "bg-indigo-100 text-indigo-700" };
      case "resolu":
      case "completed":
        return { label: "Resolue", className: "bg-emerald-100 text-emerald-700" };
      default:
        return { label: status, className: "bg-slate-100 text-slate-700" };
    }
  };

  const updateTicketStatus = async (ticketId: string, nextStatus: string) => {
    setUpdatingTicketId(ticketId);

    const { error } = await (supabase as unknown as {
      from: (table: string) => {
        update: (value: Record<string, unknown>) => {
          eq: (field: string, value2: string) => Promise<{ error: { message: string } | null }>;
        };
      };
    })
      .from("tickets")
      .update({ status: nextStatus })
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible de mettre a jour le ticket: " + error.message);
      setUpdatingTicketId(null);
      return;
    }

    setTickets((current) =>
      current.map((ticket) =>
        ticket.id === ticketId
          ? { ...ticket, status: nextStatus, updated_at: new Date().toISOString() }
          : ticket,
      ),
    );
    toast.success("Statut ticket mis a jour.");
    setUpdatingTicketId(null);
  };

  return (
    <div className="space-y-6 p-4 md:p-8">
      <div className="rounded-3xl border border-slate-100 bg-white p-6 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{sectionMeta[activeSection].title}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{sectionMeta[activeSection].subtitle}</p>
      </div>

      {activeSection === "tickets" && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-3xl border border-slate-100 bg-white p-4 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
              <p className="text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">Total tickets</p>
              <p className="mt-2 text-3xl font-bold">{tickets.length}</p>
            </div>
            <div className="rounded-3xl border border-slate-100 bg-white p-4 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
              <p className="text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">Ouverts / en cours</p>
              <p className="mt-2 text-3xl font-bold">{tickets.filter((t) => t.status !== "resolu").length}</p>
            </div>
            <div className="rounded-3xl border border-slate-100 bg-white p-4 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
              <p className="text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">Reservations</p>
              <p className="mt-2 text-3xl font-bold">{reservations.length}</p>
            </div>
          </div>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Tickets plateforme et terrain</h2>
              <Badge variant="secondary" className="rounded-full px-3 py-1 text-xs">
                {openTicketCount} ouverts
              </Badge>
            </div>
            {tickets.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Aucun ticket pour le moment.</p>
            ) : (
              tickets.map((ticket) => (
                <div key={ticket.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-slate-900">{ticket.title}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>Ticket: {ticket.id}</span>
                        <span>Type: {ticket.category}</span>
                        <span>Locataire: {ticket.user_id}</span>
                        {ticket.owner_id ? <span>Proprietaire: {ticket.owner_id}</span> : null}
                        {ticket.provider_id ? <span>Prestataire: {ticket.provider_id}</span> : null}
                        {ticket.property_id ? <span>Bien: {ticket.property_id}</span> : null}
                        {ticket.is_emergency ? <span className="font-semibold text-rose-600">Urgence</span> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={`rounded-full px-3 py-1 text-xs ${getTicketStatusMeta(ticket.status).className}`}>
                        {getTicketStatusMeta(ticket.status).label}
                      </Badge>
                    </div>
                  </div>
                  {ticket.description ? <p className="mt-3 text-sm text-slate-600">{ticket.description}</p> : null}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-500">
                      <p>Cree le {new Date(ticket.created_at).toLocaleString("fr-FR")}</p>
                      {ticket.updated_at ? <p>Mis a jour le {new Date(ticket.updated_at).toLocaleString("fr-FR")}</p> : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(ticket.status === "ouvert" || ticket.status === "reported") && (
                        <Button size="sm" variant="outline" disabled={updatingTicketId === ticket.id} onClick={() => void updateTicketStatus(ticket.id, "reported")}>
                          Qualifier
                        </Button>
                      )}
                      {!["in_progress", "en_cours", "resolu", "completed"].includes(ticket.status) && (
                        <Button size="sm" variant="outline" disabled={updatingTicketId === ticket.id} onClick={() => void updateTicketStatus(ticket.id, "in_progress")}>
                          Passer en cours
                        </Button>
                      )}
                      {!["resolu", "completed"].includes(ticket.status) && (
                        <Button size="sm" disabled={updatingTicketId === ticket.id} onClick={() => void updateTicketStatus(ticket.id, "resolu")}>
                          Marquer resolu
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/tickets/${ticket.id}`)}>
                        Ouvrir le ticket
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {activeSection === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-3xl border border-slate-100 bg-white p-4 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
              <p className="text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">Signalements (malus)</p>
              <p className="mt-2 text-3xl font-bold">{tenantReports.length}</p>
            </div>
            <div className="rounded-3xl border border-slate-100 bg-white p-4 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
              <p className="text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">A traiter</p>
              <p className="mt-2 text-3xl font-bold">{tenantReports.filter((report) => report.report_status === "submitted").length}</p>
            </div>
            <div className="rounded-3xl border border-slate-100 bg-white p-4 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
              <p className="text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">Resolus</p>
              <p className="mt-2 text-3xl font-bold">{tenantReports.filter((report) => report.report_status === "resolved").length}</p>
            </div>
          </div>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Signalements Personnes (automatique)</h2>
            {tenantReports.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Aucun signalement pour le moment.</p>
            ) : (
              tenantReports.map((r) => (
                <div key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-sm font-semibold">Type: {r.issue_type} • Gravité {r.severity}/5</p>
                  <p className="text-xs text-slate-500">Locataire: {r.tenant_user_id}</p>
                  <p className="text-xs text-slate-500">Reporter: {r.reported_by_user_id}</p>
                  <p className="text-xs text-slate-500">{new Date(r.created_at).toLocaleString("fr-FR")}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge variant={r.report_status === "resolved" ? "default" : "secondary"}>
                      {r.report_status === "resolved"
                        ? "Resolu"
                        : r.report_status === "acknowledged"
                        ? "Pris en compte"
                        : "Envoye"}
                    </Badge>
                    {r.report_status === "submitted" ? (
                      <Button size="sm" variant="outline" disabled={updatingReportId === r.id} onClick={() => void updateReportStatus(r.id, "acknowledged")}>
                        Prendre en compte
                      </Button>
                    ) : null}
                    {r.report_status !== "resolved" ? (
                      <Button size="sm" disabled={updatingReportId === r.id} onClick={() => void updateReportStatus(r.id, "resolved")}>
                        Marquer resolu
                      </Button>
                    ) : null}
                  </div>
                  {r.details ? <p className="mt-2 text-sm text-slate-600">{r.details}</p> : null}
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {/* SUBSCRIPTIONS SECTION */}
      {activeSection === "subscriptions" && <SubscriptionManager />}
    </div>
  );
}
