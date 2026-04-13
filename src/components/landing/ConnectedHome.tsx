import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Building2,
  CalendarDays,
  Home,
  LifeBuoy,
  LogOut,
  Settings,
  ShieldAlert,
  Ticket,
  Wrench,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { useTheme } from "next-themes";
import { getStatusConfig } from "@/lib/ticketStatus";
import { toast } from "sonner";
import type { UserProfile } from "@/lib/auth";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";

interface ConnectedHomeProps {
  profile: UserProfile;
}

type TicketRow = {
  id: string;
  title: string;
  status: string;
  created_at: string;
};

export function ConnectedHome({ profile }: ConnectedHomeProps) {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { theme } = useTheme();
  const tenantBooking = useTenantActiveBooking(user?.id);
  const [loading, setLoading] = useState(true);
  const [recentTickets, setRecentTickets] = useState<TicketRow[]>([]);
  const [propertiesCount, setPropertiesCount] = useState(0);

  const isOwner = profile.role === "proprietaire";
  const isProvider = profile.role_text === "provider";
  const isTenant = profile.role === "locataire";
  const isLight = theme === "light";
  const roleLabel = isOwner ? "Propriétaire" : isProvider ? "Prestataire" : "Locataire";

  const handleCreateIncident = () => {
    if (isTenant && !tenantBooking.hasLeaseAccess) {
      toast.error(
        tenantBooking.hasPendingDepositPayment
          ? "La caution doit etre reglee avant de creer un incident."
          : "Le bail doit etre signe avant de creer un incident.",
      );
      navigate(tenantBooking.hasPendingDepositPayment ? "/dashboard" : "/tenant/applications");
      return;
    }
    navigate("/tickets/new");
  };

  useEffect(() => {
    const loadData = async () => {
      if (!user) {
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        let query = supabase
          .from("tickets")
          .select("id, title, status, created_at")
          .order("created_at", { ascending: false })
          .limit(4);

        if (isOwner) {
          query = query.eq("owner_id", user.id);
        } else if (isProvider) {
          query = query.eq("provider_id", user.id);
        } else {
          query = query.eq("user_id", user.id);
        }

        const [ticketsResult, propertiesResult] = await Promise.all([
          query,
          isOwner
            ? supabase.from("properties").select("id", { count: "exact", head: true }).eq("owner_id", user.id)
            : Promise.resolve({ count: isTenant && tenantBooking.hasLeaseAccess ? 1 : 0, error: null }),
        ]);

        if (!ticketsResult.error) {
          setRecentTickets((ticketsResult.data || []) as TicketRow[]);
        }

        if (!propertiesResult.error && typeof propertiesResult.count === "number") {
          setPropertiesCount(propertiesResult.count);
        }
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [isOwner, isProvider, isTenant, tenantBooking.hasLeaseAccess, user]);

  const activeTickets = useMemo(
    () => recentTickets.filter((ticket) => ticket.status !== "resolu").length,
    [recentTickets]
  );

  const resolutionRate = useMemo(() => {
    if (recentTickets.length === 0) {
      return "--";
    }
    const resolved = recentTickets.filter((ticket) => ticket.status === "resolu").length;
    return `${Math.round((resolved / recentTickets.length) * 100)}%`;
  }, [recentTickets]);

  const formatDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("fr-FR");
  };

  return (
    <section className={`min-h-screen ${isLight ? "bg-slate-50 text-slate-900" : "bg-[#0b1328] text-[#dce1fb]"}`}>
      <div className="mx-auto flex w-full max-w-[1500px] flex-col md:min-h-screen md:flex-row">
        <aside
          className={`border-b p-4 md:w-64 md:border-r md:border-b-0 md:p-5 ${
            isLight ? "border-slate-200 bg-white" : "border-[#464554]/15 bg-[#0c1324]"
          }`}
        >
          <div className="mb-6">
            <h2 className={`text-xl font-bold tracking-tight ${isLight ? "text-indigo-700" : "text-[#c0c1ff]"}`}>BentoFix</h2>
            <p className={`text-xs ${isLight ? "text-slate-500" : "text-[#c7c4d7]"}`}>Property Management</p>
            <p
              className={`mt-2 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                isLight
                  ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                  : "border-[#8083ff]/40 bg-[#8083ff]/15 text-[#c0c1ff]"
              }`}
            >
              {roleLabel}
            </p>
          </div>

          <nav className="hidden space-y-1 md:block">
            <button
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium ${
                isLight ? "bg-indigo-50 text-indigo-700" : "bg-[#2e3447] text-[#c0c1ff]"
              }`}
              onClick={() => navigate("/")}
            >
              <Home className="h-4 w-4" />
              Home
            </button>
            <button
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                isLight ? "text-slate-600 hover:bg-slate-100" : "text-[#c7c4d7] hover:bg-[#191f31]"
              }`}
              onClick={() => navigate("/tickets")}
            >
              <Ticket className="h-4 w-4" />
              Tickets
            </button>
            {isOwner && (
              <button
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                  isLight ? "text-slate-600 hover:bg-slate-100" : "text-[#c7c4d7] hover:bg-[#191f31]"
                }`}
                onClick={() => navigate("/properties")}
              >
                <Building2 className="h-4 w-4" />
                Properties
              </button>
            )}
            {isProvider && (
              <button
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                  isLight ? "text-slate-600 hover:bg-slate-100" : "text-[#c7c4d7] hover:bg-[#191f31]"
                }`}
                onClick={() => navigate("/provider")}
              >
                <Wrench className="h-4 w-4" />
                Interventions
              </button>
            )}
            <button
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                isLight ? "text-slate-600 hover:bg-slate-100" : "text-[#c7c4d7] hover:bg-[#191f31]"
              }`}
              onClick={() => navigate("/settings")}
            >
              <Settings className="h-4 w-4" />
              Settings
            </button>
          </nav>

          <div className="mt-5 flex gap-2 overflow-x-auto pb-1 md:hidden">
            <button className="rounded-full border border-[#464554]/40 bg-[#2e3447] px-3 py-1.5 text-xs font-medium text-[#c0c1ff]" onClick={() => navigate("/")}>Home</button>
            <button className="rounded-full border border-[#464554]/40 bg-[#191f31] px-3 py-1.5 text-xs font-medium text-[#c7c4d7]" onClick={() => navigate("/tickets")}>Tickets</button>
            <button className="rounded-full border border-[#464554]/40 bg-[#191f31] px-3 py-1.5 text-xs font-medium text-[#c7c4d7]" onClick={() => navigate("/settings")}>Settings</button>
          </div>

          <div className="mt-6 space-y-2 md:mt-8">
            <button
              className={`w-full rounded-xl px-3 py-2.5 text-xs font-bold uppercase tracking-[0.15em] transition ${
                isLight
                  ? "bg-indigo-100 text-indigo-700 hover:bg-indigo-200"
                  : "bg-[#8083ff]/15 text-[#c0c1ff] hover:bg-[#8083ff]/25"
              }`}
              onClick={handleCreateIncident}
            >
              Signaler un incident
            </button>
            <button
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                isLight ? "text-slate-600 hover:bg-slate-100" : "text-[#c7c4d7] hover:bg-[#191f31]"
              }`}
              onClick={() => navigate("/settings")}
            >
              <LifeBuoy className="h-4 w-4" />
              Support
            </button>
            <button
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm transition ${
                isLight ? "text-slate-600 hover:bg-slate-100" : "text-[#c7c4d7] hover:bg-[#191f31]"
              }`}
              onClick={async () => {
                await signOut();
                navigate("/");
              }}
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </aside>

        <div className="flex-1 p-4 md:p-8 lg:p-10">
          <header
            className={`mb-6 flex flex-col gap-3 border-b pb-5 md:mb-8 md:flex-row md:items-end md:justify-between ${
              isLight ? "border-slate-200" : "border-[#464554]/15"
            }`}
          >
            <div>
              <h1 className={`text-2xl font-bold tracking-tight md:text-4xl ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>Dashboard Overview</h1>
              <p className={`mt-1 text-sm ${isLight ? "text-slate-600" : "text-[#c7c4d7]"}`}>Real-time property maintenance ledger.</p>
            </div>
            <div className={`rounded-xl border p-3 ${isLight ? "border-slate-200 bg-white" : "border-[#464554]/20 bg-[#191f31]/60"}`}>
              <p className={`text-[10px] font-bold uppercase tracking-[0.2em] ${isLight ? "text-indigo-600" : "text-[#9ea5ff]"}`}>System Status</p>
              <div className={`mt-1 flex items-center gap-2 text-sm ${isLight ? "text-slate-800" : "text-[#dce1fb]"}`}>
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.7)]" />
                All Systems Operational
              </div>
            </div>
          </header>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className={`rounded-xl border p-5 lg:col-span-4 ${isLight ? "border-slate-200 bg-white" : "border-[#464554]/15 bg-[#191f31]"}`}>
              <h3 className={`text-base font-semibold ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>Statistiques</h3>
              <div className="mt-5 flex items-end justify-between">
                <span className={`text-[10px] uppercase tracking-[0.2em] ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`}>Performance</span>
                <span className={`text-3xl font-bold ${isLight ? "text-indigo-700" : "text-[#c0c1ff]"}`}>{resolutionRate}</span>
              </div>
              <div className="mt-4 flex h-24 items-end gap-1.5">
                {[35, 55, 75, 50, 90, 60, 45].map((h, idx) => (
                  <div
                    key={`${h}-${idx}`}
                    className={`flex-1 rounded-t-sm ${
                      idx === 2 || idx === 4
                        ? isLight
                          ? "bg-indigo-500"
                          : "bg-[#8083ff]"
                        : isLight
                        ? "bg-slate-300"
                        : "bg-[#2e3447]"
                    }`}
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
              <div className={`mt-5 grid grid-cols-2 gap-4 border-t pt-4 ${isLight ? "border-slate-200" : "border-[#464554]/15"}`}>
                <div>
                  <p className={`text-[10px] uppercase tracking-[0.2em] ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`}>Active Tickets</p>
                  <p className={`mt-1 text-2xl font-bold ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>{activeTickets}</p>
                </div>
                <div>
                  <p className={`text-[10px] uppercase tracking-[0.2em] ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`}>Properties</p>
                  <p className={`mt-1 text-2xl font-bold ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>{propertiesCount}</p>
                </div>
              </div>
            </div>

            <div className={`rounded-xl border lg:col-span-8 ${isLight ? "border-slate-200 bg-white" : "border-[#464554]/15 bg-[#191f31]"}`}>
              <div className={`flex items-center justify-between border-b px-5 py-4 ${isLight ? "border-slate-200" : "border-[#464554]/15"}`}>
                <h3 className={`text-base font-semibold ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>Derniers Tickets</h3>
                <button className={`text-xs font-semibold transition hover:underline ${isLight ? "text-indigo-600" : "text-[#9ea5ff]"}`} onClick={() => navigate("/tickets")}>View All Ledger</button>
              </div>

              <div className="hidden md:block">
                <table className="w-full text-left">
                  <thead>
                    <tr className={`text-[10px] uppercase tracking-[0.2em] ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`}>
                      <th className="px-5 py-3">Issue Description</th>
                      <th className="px-5 py-3">Date Reported</th>
                      <th className="px-5 py-3">Priority Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentTickets.map((ticket) => {
                      const cfg = getStatusConfig(ticket.status);
                      return (
                        <tr key={ticket.id} className={`border-t text-sm ${isLight ? "border-slate-100" : "border-[#464554]/10"}`}>
                          <td className={`px-5 py-3 font-medium ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>{ticket.title}</td>
                          <td className={`px-5 py-3 ${isLight ? "text-slate-600" : "text-[#c7c4d7]"}`}>{formatDate(ticket.created_at)}</td>
                          <td className="px-5 py-3">
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${cfg.className}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${cfg.dotClass}`} />
                              {cfg.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {!loading && recentTickets.length === 0 && (
                      <tr>
                        <td className={`px-5 py-6 text-sm ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`} colSpan={3}>Aucun ticket pour le moment.</td>
                      </tr>
                    )}
                    {loading && (
                      <tr>
                        <td className={`px-5 py-6 text-sm ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`} colSpan={3}>Chargement des tickets...</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 p-4 md:hidden">
                {recentTickets.map((ticket) => {
                  const cfg = getStatusConfig(ticket.status);
                  return (
                    <div key={ticket.id} className={`rounded-lg border p-3 ${isLight ? "border-slate-200 bg-slate-50" : "border-[#464554]/20 bg-[#23293c]"}`}>
                      <p className={`text-sm font-semibold ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>{ticket.title}</p>
                      <div className={`mt-2 flex items-center justify-between text-xs ${isLight ? "text-slate-600" : "text-[#c7c4d7]"}`}>
                        <span>{formatDate(ticket.created_at)}</span>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-bold uppercase tracking-wider ${cfg.className}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${cfg.dotClass}`} />
                          {cfg.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {!loading && recentTickets.length === 0 && <p className={`text-sm ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`}>Aucun ticket pour le moment.</p>}
                {loading && <p className={`text-sm ${isLight ? "text-slate-500" : "text-[#a4a7bc]"}`}>Chargement des tickets...</p>}
              </div>
            </div>

            <div className={`rounded-xl border p-5 lg:col-span-8 ${isLight ? "border-slate-200 bg-white" : "border-[#464554]/15 bg-[#191f31]"}`}>
              <div className="flex items-start gap-4">
                <div className={`hidden h-24 w-40 rounded-lg md:block ${isLight ? "bg-gradient-to-br from-indigo-100 to-slate-100" : "bg-gradient-to-br from-[#2f2ebe]/30 to-[#191f31]"}`} />
                <div>
                  <h3 className={`text-2xl font-semibold tracking-tight ${isLight ? "text-slate-900" : "text-[#dce1fb]"}`}>Portfolio Optimization</h3>
                  <p className={`mt-2 max-w-2xl text-sm leading-relaxed ${isLight ? "text-slate-600" : "text-[#c7c4d7]"}`}>
                    Votre portefeuille est surveillé en continu. Consultez l’historique des tickets et ajustez vos interventions
                    pour optimiser le temps de résolution.
                  </p>
                </div>
              </div>
            </div>

            <div className={`rounded-xl p-5 lg:col-span-4 ${isLight ? "bg-indigo-100" : "bg-[#c0c1ff]"}`}>
              <h3 className={`text-xl font-bold leading-tight ${isLight ? "text-indigo-900" : "text-[#0d0096]"}`}>Emergency Incident Protocol</h3>
              <p className={`mt-2 text-sm ${isLight ? "text-indigo-900/80" : "text-[#0d0096]/80"}`}>Instantly notify the facility management team.</p>
              <button
                className={`mt-8 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold uppercase tracking-widest transition hover:opacity-95 ${
                  isLight ? "bg-indigo-700 text-indigo-50" : "bg-[#0c1324] text-[#c0c1ff]"
                }`}
                onClick={handleCreateIncident}
              >
                <ShieldAlert className="h-4 w-4" />
                Signaler un incident
              </button>
            </div>
          </div>

          <footer className={`mt-8 border-t pt-6 text-xs ${isLight ? "border-slate-200 text-slate-500" : "border-[#464554]/15 text-[#a4a7bc]"}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span className={`font-semibold ${isLight ? "text-indigo-700" : "text-[#c0c1ff]"}`}>BentoFix</span>
              <span>© 2026 BentoFix Architectural Ledger</span>
              <div className="flex items-center gap-4">
                <button className="transition hover:text-white" onClick={() => navigate("/settings")}>Privacy Policy</button>
                <button className="transition hover:text-white" onClick={() => navigate("/settings")}>Terms of Service</button>
                <button className="transition hover:text-white" onClick={() => navigate("/settings")}>Contact</button>
              </div>
            </div>
          </footer>
        </div>
      </div>
    </section>
  );
}