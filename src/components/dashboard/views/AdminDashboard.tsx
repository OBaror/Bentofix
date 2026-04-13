import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Users, Ticket, AlertTriangle, MessageSquare, ExternalLink } from "lucide-react";
import { getStatusConfig } from "@/lib/ticketStatus";

interface Stats {
  totalUsers: number;
  openTickets: number;
  providers: number;
  resolvedTickets: number;
}

interface RecentTicket {
  id: string;
  title: string;
  status: string;
  is_emergency: boolean;
  created_at: string;
}

interface SupportMsg {
  id: string;
  message: string;
  sender_user_id: string;
  created_at: string;
}

export default function AdminDashboardView() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<Stats>({ totalUsers: 0, openTickets: 0, providers: 0, resolvedTickets: 0 });
  const [recentTickets, setRecentTickets] = useState<RecentTicket[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMsg[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      const [profilesRes, openRes, resolvedRes, providersRes, ticketsRes, supportRes] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("tickets").select("id", { count: "exact", head: true }).eq("status", "ouvert"),
        supabase.from("tickets").select("id", { count: "exact", head: true }).eq("status", "resolu"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role_text", "provider"),
        supabase.from("tickets").select("*").limit(25),
        supabase.from("support_messages").select("id, message, sender_user_id, created_at").order("created_at", { ascending: false }).limit(10),
      ]);

      setStats({
        totalUsers: profilesRes.count ?? 0,
        openTickets: openRes.count ?? 0,
        resolvedTickets: resolvedRes.count ?? 0,
        providers: providersRes.count ?? 0,
      });
      const mappedTickets = ((ticketsRes.data ?? []) as Array<Record<string, unknown>>)
        .map((ticket) => ({
          id: String(ticket.id ?? ""),
          title: String(ticket.title ?? "Ticket"),
          status: String(ticket.status ?? "ouvert"),
          is_emergency: Boolean(ticket.is_emergency ?? false),
          created_at: String(ticket.created_at ?? new Date().toISOString()),
        }))
        .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime())
        .slice(0, 5);

      setRecentTickets(mappedTickets);
      if (!supportRes.error) {
        setSupportMessages((supportRes.data as SupportMsg[]) ?? []);
      }
      setLoading(false);
    };
    load();
  }, []);

  const statCards = [
    { label: "Utilisateurs", value: stats.totalUsers, icon: Users, color: "text-rose-500", bg: "bg-rose-500/10 border-rose-500/30" },
    { label: "Tickets ouverts", value: stats.openTickets, icon: Ticket, color: "text-amber-500", bg: "bg-amber-500/10 border-amber-500/30" },
    { label: "Prestataires", value: stats.providers, icon: Users, color: "text-indigo-500", bg: "bg-indigo-500/10 border-indigo-500/30" },
    { label: "Tickets résolus", value: stats.resolvedTickets, icon: Ticket, color: "text-emerald-500", bg: "bg-emerald-500/10 border-emerald-500/30" },
  ];

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
        <div className="inline-flex rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-rose-500">
          Vue admin
        </div>
        <h1 className="mt-3 text-2xl font-bold text-slate-900 dark:text-slate-100">Tableau de Bord Admin</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Supervision de la plateforme, statistiques et support technique.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-4 border-rose-500/40 text-rose-600 hover:bg-rose-500/10 gap-2"
          onClick={() => navigate("/admin")}
        >
          <ExternalLink className="h-4 w-4" />
          Ouvrir le panneau admin complet
        </Button>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {loading
          ? [1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
            ))
          : statCards.map((s) => (
              <Card key={s.label} className="rounded-3xl border border-slate-100 bg-white p-4 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
                <s.icon className={`h-5 w-5 ${s.color}`} />
                <p className={`mt-2 text-2xl font-bold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">{s.label}</p>
              </Card>
            ))}
      </div>

      {/* Tickets récents */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Tickets récents
        </h2>
        {loading ? (
          <div className="space-y-2">
            {[1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-muted" />)}
          </div>
        ) : recentTickets.length === 0 ? (
          <Card className="rounded-2xl border-dashed p-4 text-center text-sm text-muted-foreground">
            Aucun ticket.
          </Card>
        ) : (
          <div className="space-y-2">
            {recentTickets.map((ticket) => {
              const cfg = getStatusConfig(ticket.status);
              return (
                <button
                  key={ticket.id}
                  onClick={() => navigate(`/tickets/${ticket.id}`)}
                  className="w-full rounded-3xl border border-slate-100 bg-white p-3 text-left shadow-sm transition-all hover:border-rose-200 hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:hover:border-rose-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {ticket.is_emergency && (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                      )}
                      <p className="font-medium text-slate-900 truncate text-sm dark:text-slate-100">{ticket.title}</p>
                    </div>
                    <Badge className={`${cfg.className} border text-xs shrink-0 rounded-full`}>
                      {cfg.label}
                    </Badge>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Support technique */}
      {supportMessages.length > 0 && (
        <div className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            <MessageSquare className="h-4 w-4 text-rose-500" />
            Support technique
          </h2>
          <div className="space-y-2">
            {supportMessages.map((msg) => (
              <Card key={msg.id} className="rounded-3xl border border-slate-100 bg-white p-3 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
                <p className="text-sm text-slate-900 line-clamp-2 dark:text-slate-100">{msg.message}</p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {new Date(msg.created_at).toLocaleString("fr-FR")}
                </p>
              </Card>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}