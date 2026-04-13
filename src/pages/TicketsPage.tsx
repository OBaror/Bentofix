import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { getStatusLabel } from "@/lib/ticketStatus";
import { Button } from "@/components/ui/button";
import { ReportAction } from "@/components/ReportAction";
import { toast } from "sonner";
import { MessageSquare } from "lucide-react";
import { type Database } from "@/integrations/supabase/types";
import { getTicketLastReadAt } from "@/lib/ticketReadState";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";

type Ticket = Pick<
  Database["public"]["Tables"]["tickets"]["Row"],
  "id" | "user_id" | "property_id" | "owner_id" | "provider_id" | "title" | "description" | "category" | "status" | "is_emergency" | "photo_url" | "created_at"
> & {
  updated_at?: string;
};
type ProviderQueryMode = "unknown" | "role_text" | "none";
type LastMessageMeta = { sender_id: string; created_at: string };
type ProviderOption = { id: string; full_name: string | null; bento_score: number | null };

const PROVIDER_QUERY_MODE_KEY = "bentofix_provider_query_mode";

let providerQueryMode: ProviderQueryMode = (() => {
  const saved = localStorage.getItem(PROVIDER_QUERY_MODE_KEY);
  if (saved === "role_text" || saved === "none") {
    return saved;
  }
  return "unknown";
})();

export default function TicketsPage() {
  const { user, profile } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const navigate = useNavigate();
  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const canCreateTicket = activeRole === "locataire";
  const tenantBooking = useTenantActiveBooking(user?.id);
  const tenantHasLinkedProperty = tenantBooking.hasLeaseAccess;
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);
  const [scoreRefreshKey, setScoreRefreshKey] = useState(0);
  const [lastMessagesByTicket, setLastMessagesByTicket] = useState<Record<string, LastMessageMeta>>({});

  const loadLatestMessages = async (ticketIds: string[]) => {
    if (ticketIds.length === 0) {
      setLastMessagesByTicket({});
      return;
    }

    const { data, error } = await supabase
      .from("ticket_messages" as never)
      .select("ticket_id, sender_id, created_at")
      .in("ticket_id", ticketIds)
      .order("created_at", { ascending: false });

    if (error) {
      if (error.code !== "42P01") {
        toast.error("Impossible de charger les derniers messages: " + error.message);
      }
      setLastMessagesByTicket({});
      return;
    }

    const map: Record<string, LastMessageMeta> = {};
    for (const row of ((data ?? []) as unknown as Array<{ ticket_id: string; sender_id: string; created_at: string }>)) {
      if (!map[row.ticket_id]) {
        map[row.ticket_id] = { sender_id: row.sender_id, created_at: row.created_at };
      }
    }

    setLastMessagesByTicket(map);
  };

  const hasNewMessage = (ticket: Ticket) => {
    const lastMsg = lastMessagesByTicket[ticket.id];
    if (!lastMsg || !user) {
      return false;
    }

    // Ignore les messages envoyes par l'utilisateur lui-meme.
    if (lastMsg.sender_id === user.id) {
      return false;
    }

    const lastReadAt = getTicketLastReadAt(ticket.id);
    if (lastReadAt && new Date(lastMsg.created_at) <= new Date(lastReadAt)) {
      return false;
    }

    // Sans marqueur de lecture, considere recent dans les 24h comme nouveau.
    if (!lastReadAt) {
      return Date.now() - new Date(lastMsg.created_at).getTime() <= 24 * 60 * 60 * 1000;
    }

    return true;
  };

  useEffect(() => {
    const fetchTickets = async () => {
      try {
        if (!user || !profile) {
          return;
        }

        const ticketSelect = "id, user_id, property_id, owner_id, provider_id, title, description, category, status, is_emergency, photo_url, created_at";
        let query;

        if (activeRole === "proprietaire") {
          query = supabase.from("tickets").select(ticketSelect).eq("owner_id", user.id).order("created_at", { ascending: false });
        } else if (activeRole === "provider") {
          query = supabase.from("tickets").select(ticketSelect).eq("provider_id", user.id).order("created_at", { ascending: false });
        } else {
          query = supabase.from("tickets").select(ticketSelect).eq("user_id", user.id).order("created_at", { ascending: false });
        }

        const { data, error } = await query;
        if (error) {
          if (error.code === "400") {
            console.error("Erreur Supabase 400 (TicketsPage):", {
              message: error.message,
              code: error.code,
              details: error.details,
              hint: error.hint,
            });
          } else {
            console.error("Erreur Supabase (TicketsPage):", {
              message: error.message,
              code: error.code,
              details: error.details,
              hint: error.hint,
            });
          }
          toast.error("Erreur de récupération des tickets : " + error.message);
          setTickets([]);
        } else {
          const rows = ((data ?? []) as Ticket[]).sort((a, b) => {
            if (activeRole === "proprietaire") {
              if (a.is_emergency !== b.is_emergency) {
                return a.is_emergency ? -1 : 1;
              }
            }

            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
          });

          setTickets(rows);
          await loadLatestMessages(rows.map((t) => t.id));
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("Erreur inattendue (TicketsPage):", error);
        toast.error("Erreur inattendue de chargement : " + message);
        setTickets([]);
      } finally {
        setLoading(false);
      }
    };

    const fetchProviders = async () => {
      if (activeRole !== "proprietaire") {
        setProviders([]);
        return;
      }

      if (providerQueryMode === "none") {
        setProviders([]);
        return;
      }

      const byUserId = await supabase.from("profiles")
        .select("user_id, full_name, bento_score")
        .eq("role_text", "provider");

      if (!byUserId.error) {
        providerQueryMode = "role_text";
        localStorage.setItem(PROVIDER_QUERY_MODE_KEY, "role_text");
        setProviders((byUserId.data ?? []).map((provider) => ({ id: provider.user_id, full_name: provider.full_name, bento_score: provider.bento_score ?? null })));
        return;
      }

      const errorBlob = `${byUserId.error.message ?? ""} ${byUserId.error.hint ?? ""} ${byUserId.error.details ?? ""}`.toLowerCase();
      const missingUserIdColumn = byUserId.error.code === "42703" || (errorBlob.includes("user_id") && errorBlob.includes("does not exist"));

      if (!missingUserIdColumn) {
        toast.error("Erreur de chargement des prestataires : " + byUserId.error.message);
        setProviders([]);
        return;
      }

      const byId = await supabase.from("profiles")
        .select("id, full_name, bento_score")
        .eq("role_text", "provider");

      if (byId.error) {
        if (byId.error.code === "42703") {
          providerQueryMode = "none";
          localStorage.setItem(PROVIDER_QUERY_MODE_KEY, "none");
          setProviders([]);
          return;
        }

        toast.error("Erreur de chargement des prestataires : " + byId.error.message);
        setProviders([]);
        return;
      }

      providerQueryMode = "role_text";
      localStorage.setItem(PROVIDER_QUERY_MODE_KEY, "role_text");
      setProviders((byId.data ?? []).map((provider) => ({ id: provider.id, full_name: provider.full_name, bento_score: provider.bento_score ?? null })));
    };

    if (user && profile) {
      fetchTickets();
      fetchProviders();
    } else {
      setLoading(false);
      setTickets([]);
      setProviders([]);
    }
  }, [user, profile, activeRole]);

  useEffect(() => {
    if (!user || tickets.length === 0) {
      return;
    }

    const channel = supabase
      .channel(`tickets-page-messages-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "ticket_messages",
        },
        async (payload) => {
          const incoming = payload.new as { ticket_id?: string; sender_id?: string; created_at?: string };
          if (!incoming.ticket_id || !incoming.sender_id || !incoming.created_at) {
            return;
          }

          if (!tickets.some((t) => t.id === incoming.ticket_id)) {
            return;
          }

          setLastMessagesByTicket((prev) => {
            const current = prev[incoming.ticket_id];
            if (current && new Date(current.created_at) >= new Date(incoming.created_at)) {
              return prev;
            }

            return {
              ...prev,
              [incoming.ticket_id]: {
                sender_id: incoming.sender_id,
                created_at: incoming.created_at,
              },
            };
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, tickets]);

  const assignProvider = async (ticketId: string) => {
    if (!selectedProvider) {
      toast.error("Veuillez sélectionner un prestataire avant d'assigner.");
      return;
    }

    const { error } = await supabase
      .from("tickets")
      .update({ provider_id: selectedProvider, status: "assigne" })
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible d'associer le prestataire : " + error.message);
      return;
    }

    toast.success("Prestataire assigné avec succès");
    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticketId ? { ...t, provider_id: selectedProvider, status: "assigne" } : t
      )
    );
  };

  const CATEGORY_ICON: Record<string, string> = {
    plomberie: "🔧", electricite: "⚡", serrurerie: "🔑",
    peinture: "🎨", chauffage: "🔥", autre: "📋",
  };

  const STATUS_DOT: Record<string, string> = {
    ouvert: "bg-rose-400", assigne: "bg-blue-400",
    en_cours: "bg-amber-400", resolu: "bg-emerald-400",
  };

  return (
    <div className="min-h-screen bg-background p-5 text-foreground">
      <div className="mx-auto max-w-5xl space-y-4">

        {/* Header */}
        <div className="flex items-center justify-between rounded-2xl border border-border bg-card p-6 text-card-foreground">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 border border-indigo-500/20 px-3 py-1 text-xs font-semibold text-indigo-400 uppercase tracking-widest mb-3">
              <MessageSquare className="h-3 w-3" /> Tickets
            </span>
            <h1 className="text-2xl font-bold text-foreground">Gestion des Incidents</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {tickets.length === 0 ? "Aucun ticket pour le moment." : `${tickets.length} ticket${tickets.length > 1 ? "s" : ""} enregistré${tickets.length > 1 ? "s" : ""}`}
            </p>
          </div>
          {canCreateTicket ? (
            <button
              onClick={() => navigate("/tickets/new")}
              className="hidden md:flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              + Nouveau ticket
            </button>
          ) : null}
        </div>

        {activeRole === "locataire" && !tenantHasLinkedProperty && !tenantBooking.loading ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
            <p className="text-sm font-semibold">Aucun logement rattaché</p>
            <p className="mt-1 text-sm text-amber-800">
              Les tickets locataire restent bloqués tant que votre compte n'est pas rattaché à un logement.
            </p>
            <Button className="mt-3 rounded-xl" variant="outline" onClick={() => navigate("/dashboard")}>
              Retour au dashboard
            </Button>
          </div>
        ) : null}

        {/* Content */}
        {activeRole === "locataire" && !tenantHasLinkedProperty && !tenantBooking.loading ? null : loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />
            ))}
          </div>
        ) : tickets.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-12 text-muted-foreground">
            <MessageSquare className="h-10 w-10" />
            <p className="text-sm">Aucun ticket trouvé.</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {tickets.map((ticket) => (
              <div
                key={ticket.id}
                className={`rounded-2xl border bg-card p-4 text-card-foreground transition-all hover:bg-accent/30 ${
                  ticket.is_emergency ? "border-rose-500/30" : "border-border"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Left: icon + info */}
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-lg">
                      {CATEGORY_ICON[ticket.category ?? "autre"] ?? "📋"}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold leading-snug text-foreground">{ticket.title}</p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[ticket.status] ?? "bg-slate-500"}`} />
                          {getStatusLabel(ticket.status)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-500 capitalize">{ticket.category}</span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-600">{new Date(ticket.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}</span>
                      </div>
                      {ticket.description && (
                        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-500 line-clamp-2 leading-relaxed">{ticket.description}</p>
                      )}
                    </div>
                  </div>

                  {/* Right: badges + chat */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {hasNewMessage(ticket) && (
                      <span className="rounded-full bg-orange-500/10 border border-orange-500/30 px-2.5 py-1 text-xs font-semibold text-orange-400 animate-pulse">
                        Nouveau msg
                      </span>
                    )}
                    {ticket.is_emergency && (
                      <span className="rounded-full bg-rose-500/10 border border-rose-500/30 px-2.5 py-1 text-xs font-semibold text-rose-400 animate-pulse">
                        Urgent
                      </span>
                    )}
                    <button
                      onClick={() => navigate(`/tickets/${ticket.id}`)}
                      title="Ouvrir le chat"
                      className="h-8 w-8 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-500 dark:text-indigo-400 hover:bg-indigo-500/20 transition-colors"
                    >
                      <MessageSquare className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Owner section */}
                {profile?.role === "proprietaire" && (
                  <div className="mt-4 space-y-3 border-t border-border pt-4">
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedProvider ?? ""}
                        onChange={(e) => setSelectedProvider(e.target.value || null)}
                        className="flex-1 rounded-xl border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:border-indigo-500/50 focus:outline-none"
                      >
                        <option value="" className="bg-background text-foreground">Sélectionner un prestataire</option>
                        {providers.map((provider) => (
                          <option key={provider.id} value={provider.id} className="bg-background text-foreground">
                            {(provider.full_name || provider.id)} · BentoScore {provider.bento_score ?? 60}
                          </option>
                        ))}
                      </select>
                      <Button
                        onClick={() => assignProvider(ticket.id)}
                        className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm px-4 whitespace-nowrap"
                      >
                        Assigner
                      </Button>
                    </div>

                    {selectedProvider ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {(() => {
                          const selectedProviderOption = providers.find((provider) => provider.id === selectedProvider) ?? null;
                          if (!selectedProviderOption) return "Prestataire sélectionné";
                          return `Prestataire sélectionné: ${selectedProviderOption.full_name || selectedProviderOption.id} · BentoScore ${selectedProviderOption.bento_score ?? 60}/100`;
                        })()}
                      </p>
                    ) : null}

                    {providers.length === 0 && (
                      <p className="text-xs text-amber-500/80">
                        Aucun prestataire chargé. Vérifiez la migration profils (role_text).
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-500">Signalement (Malus)</p>
                      <ReportAction
                        tenantUserId={ticket.user_id}
                        ticketId={ticket.id}
                        onReported={() => setScoreRefreshKey((v) => v + 1)}
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
