import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, ExternalLink, ShieldAlert, UserRound } from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { ReportAction } from "@/components/ReportAction";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type TicketRow = {
  id: string;
  title: string;
  created_at: string;
  user_id: string;
  owner_id: string | null;
  provider_id: string | null;
  status: string;
};

type ProfileRow = {
  id: string;
  user_id: string | null;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  role_text: string | null;
};

type TenantReportRow = {
  id: string;
  tenant_user_id: string;
  reported_by_user_id: string;
  ticket_id: string | null;
  issue_type: "degradation" | "bruit" | "impaye";
  severity: number;
  details: string | null;
  report_status: "submitted" | "acknowledged" | "resolved" | null;
  created_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
};

type ReportTarget = {
  ticketId: string;
  ticketTitle: string;
  ticketCreatedAt: string;
  targetUserId: string;
  targetRoleLabel: string;
};

function formatDate(date: string) {
  return new Date(date).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function getDisplayName(profile?: ProfileRow) {
  if (!profile) return null;
  return [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.full_name || profile.user_id || profile.id;
}

function getStatusMeta(report: TenantReportRow) {
  if (report.report_status === "resolved") {
    return {
      label: report.resolved_at ? `Resolu le ${formatDate(report.resolved_at)}` : "Resolu",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
      icon: CheckCircle2,
    };
  }

  if (report.report_status === "acknowledged") {
    return {
      label: report.acknowledged_at ? `Pris en compte le ${formatDate(report.acknowledged_at)}` : "Pris en compte",
      className: "border-sky-200 bg-sky-50 text-sky-700",
      icon: Clock3,
    };
  }

  return {
    label: "Envoye",
    className: "border-amber-200 bg-amber-50 text-amber-700",
    icon: AlertTriangle,
  };
}

export default function OwnerReportsPage() {
  const { session, profile } = useAuth();
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [profilesByUserId, setProfilesByUserId] = useState<Record<string, ProfileRow>>({});
  const [sentReports, setSentReports] = useState<TenantReportRow[]>([]);
  const [receivedReports, setReceivedReports] = useState<TenantReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const isAdminLevel = profile?.role_text === "admin" || profile?.role_text === "super_admin" || (profile?.role as unknown as string) === "admin";

  useEffect(() => {
    const loadData = async () => {
      if (!session?.user?.id) {
        setLoading(false);
        return;
      }

      setLoading(true);

      const reportSelect = "id, tenant_user_id, reported_by_user_id, ticket_id, issue_type, severity, details, report_status, created_at, acknowledged_at, resolved_at";

      const [{ data: ticketData, error: ticketError }, { data: sentData, error: sentError }, { data: receivedData, error: receivedError }] = await Promise.all([
        supabase
          .from("tickets")
          .select("id, title, created_at, user_id, owner_id, provider_id, status")
          .or(`user_id.eq.${session.user.id},owner_id.eq.${session.user.id},provider_id.eq.${session.user.id}`)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("tenant_reports")
          .select(reportSelect)
          .eq("reported_by_user_id", session.user.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("tenant_reports")
          .select(reportSelect)
          .eq("tenant_user_id", session.user.id)
          .order("created_at", { ascending: false }),
      ]);

      if (ticketError) {
        toast.error("Erreur chargement tickets: " + ticketError.message);
      }
      if (sentError) {
        toast.error("Erreur chargement signalements envoyes: " + sentError.message);
      }
      if (receivedError) {
        toast.error("Erreur chargement signalements recus: " + receivedError.message);
      }

      const safeTickets = (ticketData ?? []) as TicketRow[];
      const safeSentReports = (sentData ?? []) as unknown as TenantReportRow[];
      const safeReceivedReports = (receivedData ?? []) as unknown as TenantReportRow[];
      setTickets(safeTickets);
      setSentReports(safeSentReports);
      setReceivedReports(safeReceivedReports);

      const userIds = Array.from(
        new Set([
          ...safeTickets.flatMap((ticket) => [ticket.user_id, ticket.owner_id, ticket.provider_id].filter(Boolean) as string[]),
          ...safeSentReports.flatMap((report) => [report.tenant_user_id, report.reported_by_user_id]),
          ...safeReceivedReports.flatMap((report) => [report.tenant_user_id, report.reported_by_user_id]),
        ])
      );

      if (userIds.length > 0) {
        const [{ data: profileRowsByUserId, error: profileByUserIdError }, { data: profileRowsById, error: profileByIdError }] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, user_id, full_name, first_name, last_name, role_text")
            .in("user_id", userIds),
          supabase
            .from("profiles")
            .select("id, user_id, full_name, first_name, last_name, role_text")
            .in("id", userIds),
        ]);

        if (profileByUserIdError && profileByIdError) {
          toast.error("Erreur chargement profils: " + profileByUserIdError.message);
        } else {
          const map: Record<string, ProfileRow> = {};
          [...((profileRowsByUserId ?? []) as ProfileRow[]), ...((profileRowsById ?? []) as ProfileRow[])].forEach((p) => {
            map[p.id] = p;
            if (p.user_id) {
              map[p.user_id] = p;
            }
          });
          setProfilesByUserId(map);
        }
      } else {
        setProfilesByUserId({});
      }

      setLoading(false);
    };

    void loadData();
  }, [session?.user?.id, refreshKey]);

  const ticketsById = useMemo(() => {
    return Object.fromEntries(tickets.map((ticket) => [ticket.id, ticket]));
  }, [tickets]);

  const reportTargets = useMemo(() => {
    if (!session?.user?.id) return [] as ReportTarget[];

    const seen = new Set<string>();
    const targets: ReportTarget[] = [];

    tickets.forEach((ticket) => {
      const candidates = [
        { userId: ticket.user_id, roleLabel: "Locataire" },
        ticket.owner_id ? { userId: ticket.owner_id, roleLabel: "Proprietaire" } : null,
        ticket.provider_id ? { userId: ticket.provider_id, roleLabel: "Prestataire" } : null,
      ].filter(Boolean) as Array<{ userId: string; roleLabel: string }>;

      candidates.forEach((candidate) => {
        if (candidate.userId === session.user.id) return;
        const key = `${ticket.id}:${candidate.userId}`;
        if (seen.has(key)) return;
        seen.add(key);
        targets.push({
          ticketId: ticket.id,
          ticketTitle: ticket.title,
          ticketCreatedAt: ticket.created_at,
          targetUserId: candidate.userId,
          targetRoleLabel: candidate.roleLabel,
        });
      });
    });

    return targets;
  }, [session?.user?.id, tickets]);

  if (isAdminLevel) {
    return <Navigate to="/admin?tab=overview" replace />;
  }

  return (
    <section className="min-h-[calc(100vh-3.5rem)] bg-slate-50 px-4 py-6 text-slate-900 dark:bg-[#04060b] dark:text-slate-100 md:px-8 md:py-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f1929]">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-300">
            <ShieldAlert className="h-3.5 w-3.5" /> Mes signalements
          </span>
          <h1 className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">Suivi des signalements personnes</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Cet onglet suit les signalements de personnes a part des tickets techniques. Vous voyez ici l'envoi, la prise en compte et la resolution.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#0f1929]">
          <h2 className="text-sm font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Signaler une personne</h2>
          {loading ? (
            <div className="mt-3 h-20 animate-pulse rounded-xl bg-white/5" />
          ) : reportTargets.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-500">Aucune personne liee a vos tickets pour le moment.</p>
          ) : (
            <div className="mt-3 grid gap-3">
              {reportTargets.slice(0, 18).map((target) => {
                const targetProfile = profilesByUserId[target.targetUserId];
                const targetName = getDisplayName(targetProfile) || target.targetUserId;

                return (
                <div key={`${target.ticketId}:${target.targetUserId}`} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 md:flex-row md:items-center md:justify-between dark:border-white/10 dark:bg-white/5">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{targetName}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {target.targetRoleLabel} • ticket {target.ticketTitle} • {formatDate(target.ticketCreatedAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" asChild>
                      <Link to={`/u/${target.targetUserId}`}>
                        <ExternalLink className="mr-2 h-4 w-4" /> Voir le profil public
                      </Link>
                    </Button>
                    <ReportAction
                      tenantUserId={target.targetUserId}
                      ticketId={target.ticketId}
                      subjectLabel={targetName}
                      triggerLabel="Signaler"
                      onReported={() => setRefreshKey((value) => value + 1)}
                    />
                  </div>
                </div>
              )})}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#0f1929]">
          <h2 className="text-sm font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Signalements envoyes</h2>
          {sentReports.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-500">Aucun signalement envoye pour le moment.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {sentReports.map((report) => {
                const targetProfile = profilesByUserId[report.tenant_user_id];
                const targetName = getDisplayName(targetProfile) || report.tenant_user_id;
                const status = getStatusMeta(report);
                const StatusIcon = status.icon;
                const relatedTicket = report.ticket_id ? ticketsById[report.ticket_id] : null;

                return (
                <div key={report.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                          <UserRound className="h-4 w-4 text-amber-500" />
                          {targetName}
                        </p>
                        <Badge className={status.className}><StatusIcon className="mr-1 h-3.5 w-3.5" /> {status.label}</Badge>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {report.issue_type} • gravite {String(report.severity)} • envoye le {formatDate(report.created_at)}
                        {relatedTicket ? ` • ticket ${relatedTicket.title}` : ""}
                      </p>
                      {report.details ? <p className="text-sm text-slate-600 dark:text-slate-300">{report.details}</p> : null}
                    </div>
                    <Button type="button" variant="outline" asChild>
                      <Link to={`/u/${report.tenant_user_id}`}>
                        <ExternalLink className="mr-2 h-4 w-4" /> Profil public
                      </Link>
                    </Button>
                  </div>
                </div>
              )})}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#0f1929]">
          <h2 className="text-sm font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Signalements me concernant</h2>
          {receivedReports.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-500">Aucun signalement ne vous concerne pour le moment.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {receivedReports.map((report) => {
                const reporterProfile = profilesByUserId[report.reported_by_user_id];
                const reporterName = getDisplayName(reporterProfile) || report.reported_by_user_id;
                const status = getStatusMeta(report);
                const StatusIcon = status.icon;
                const relatedTicket = report.ticket_id ? ticketsById[report.ticket_id] : null;

                return (
                <div key={report.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                          <AlertTriangle className="h-4 w-4 text-amber-500" />
                          Saisi par {reporterName}
                        </p>
                        <Badge className={status.className}><StatusIcon className="mr-1 h-3.5 w-3.5" /> {status.label}</Badge>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {report.issue_type} • gravite {String(report.severity)} • cree le {formatDate(report.created_at)}
                        {relatedTicket ? ` • ticket ${relatedTicket.title}` : ""}
                      </p>
                      {report.details ? <p className="text-sm text-slate-600 dark:text-slate-300">{report.details}</p> : null}
                    </div>
                    <Button type="button" variant="outline" asChild>
                      <Link to={`/u/${report.reported_by_user_id}`}>
                        <ExternalLink className="mr-2 h-4 w-4" /> Profil public
                      </Link>
                    </Button>
                  </div>
                </div>
              )})}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
