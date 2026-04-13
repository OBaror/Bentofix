import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarClock, CircleAlert, Euro, MessageSquareText, RefreshCcw, Wrench } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import { acceptMaintenanceAssignment, isMaintenanceAssignmentPending, rejectMaintenanceAssignment } from "@/lib/maintenanceAssignments";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];
type LegacyTicket = Database["public"]["Tables"]["tickets"]["Row"];

type PropertyLite = {
  id: string;
  title: string | null;
  address: string | null;
  owner_id: string;
};

type ProfileLite = {
  id: string;
  user_id: string | null;
  full_name: string | null;
  business_name: string | null;
};

type ProviderQueueSourceMode = "unknown" | "maintenance" | "calendar" | "legacy";

const STATUS_TONE: Record<MaintenanceTicket["status"], string> = {
  Ouvert: "border-slate-200 bg-slate-50 text-slate-700",
  "Prestataire assigné": "border-sky-200 bg-sky-50 text-sky-700",
  Assigné: "border-indigo-200 bg-indigo-50 text-indigo-700",
  "Devis à Valider": "border-amber-200 bg-amber-50 text-amber-700",
  "RDV Fixé": "border-emerald-200 bg-emerald-50 text-emerald-700",
  "Changement prestataire demandé": "border-rose-200 bg-rose-50 text-rose-700",
  Terminé: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

const PRIORITY_TONE: Record<MaintenanceTicket["priority"], string> = {
  Basse: "bg-slate-100 text-slate-600",
  Normale: "bg-blue-100 text-blue-700",
  Haute: "bg-orange-100 text-orange-700",
  Urgente: "bg-rose-100 text-rose-700",
};

function formatDateTime(value: string | null) {
  if (!value) return "À planifier";
  return new Date(value).toLocaleString("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatCurrency(value: number | null) {
  if (!value || value <= 0) return null;
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value);
}

function isMissingMaintenanceProviderColumn(message?: string) {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("maintenance_tickets.provider_id") && (normalized.includes("does not exist") || normalized.includes("schema cache"));
}

function isMissingCalendarEventsTable(message?: string) {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("calendar_events") && (normalized.includes("could not find the table") || normalized.includes("schema cache") || normalized.includes("42p01"));
}

function isMissingLegacyTicketField(message?: string, fieldName?: string) {
  const normalized = (message ?? "").toLowerCase();
  const normalizedField = (fieldName ?? "").toLowerCase();
  return normalizedField.length > 0 && normalized.includes(`tickets.${normalizedField}`) && (normalized.includes("does not exist") || normalized.includes("schema cache"));
}

function mapCalendarStatusToMissionStatus(status: string): MaintenanceTicket["status"] {
  if (status === "completed") return "Terminé";
  if (status === "cancelled") return "Changement prestataire demandé";
  if (status === "rescheduled") return "Prestataire assigné";
  return "RDV Fixé";
}

function mapCalendarEventToMissionTicket(event: Record<string, unknown>): MaintenanceTicket {
  const startAt = String(event.start_at ?? new Date().toISOString());
  const createdAt = String(event.created_at ?? startAt);
  const updatedAt = String(event.updated_at ?? createdAt);

  return {
    id: String(event.ticket_id ?? event.id),
    tenant_id: String(event.tenant_id ?? ""),
    property_id: String(event.property_id ?? ""),
    title: String(event.title ?? "Mission maintenance"),
    description: String(event.title ?? "Mission planifiée"),
    category: "Autre",
    status: mapCalendarStatusToMissionStatus(String(event.status ?? "scheduled")),
    priority: "Normale",
    image_url: null,
    quote_amount: null,
    owner_threshold: 250,
    created_at: createdAt,
    updated_at: updatedAt,
    scheduled_at: startAt,
    duration_minutes: 60,
    responsibility: "owner",
    quote_pdf_url: null,
    finance_updated_at: updatedAt,
    provider_id: String(event.provider_id ?? ""),
    provider_slot_id: null,
    quote_status: "pending",
    presta_accepts: true,
    provider_assigned_at: createdAt,
    provider_change_requested_at: null,
    provider_fast_accept_scored_at: null,
    payer_quote_validated_scored_at: null,
    abusive_quote_refused_scored_at: null,
    provider_change_penalized_at: null,
  } as MaintenanceTicket;
}

function mapLegacyTicketStatusToMissionStatus(status: LegacyTicket["status"]): MaintenanceTicket["status"] {
  if (status === "completed") return "Terminé";
  if (status === "reported") return "Changement prestataire demandé";
  if (status === "pending_quote" || status === "validation_required") return "Devis à Valider";
  if (status === "en_cours") return "RDV Fixé";
  if (status === "assigne") return "Assigné";
  return "Prestataire assigné";
}

function mapLegacyTicketToMissionTicket(ticket: LegacyTicket): MaintenanceTicket {
  const createdAt = ticket.created_at;
  const updatedAt = ticket.updated_at ?? createdAt;
  const assignmentStatus = ticket.assignment_status;
  const responsibility = ticket.responsibility === "Tenant" ? "tenant" : "owner";

  return {
    id: ticket.id,
    tenant_id: ticket.user_id,
    property_id: ticket.property_id ?? "",
    title: ticket.title,
    description: ticket.description ?? ticket.title,
    category: "Autre",
    status: mapLegacyTicketStatusToMissionStatus(ticket.status),
    priority: ticket.is_emergency ? "Urgente" : "Normale",
    image_url: ticket.photo_url,
    quote_amount: null,
    owner_threshold: 250,
    created_at: createdAt,
    updated_at: updatedAt,
    scheduled_at: ticket.scheduled_at,
    duration_minutes: 60,
    responsibility,
    quote_pdf_url: null,
    finance_updated_at: updatedAt,
    provider_id: ticket.provider_id ?? providerIdPlaceholder,
    provider_slot_id: null,
    quote_status: ticket.status === "validation_required" ? "pending" : "pending",
    presta_accepts: assignmentStatus === "accepted" || ticket.status === "assigne" || ticket.status === "en_cours",
    provider_assigned_at: createdAt,
    provider_change_requested_at: ticket.status === "reported" ? updatedAt : null,
    provider_fast_accept_scored_at: null,
    payer_quote_validated_scored_at: null,
    abusive_quote_refused_scored_at: null,
    provider_change_penalized_at: null,
  } as MaintenanceTicket;
}

const providerIdPlaceholder = "legacy-provider";

const PROVIDER_QUEUE_SOURCE_MODE_KEY = "bentofix_provider_queue_source_mode";
const PROVIDER_LEGACY_TICKET_SELECT_MODE_KEY = "bentofix_provider_legacy_ticket_select_mode";

let providerQueueSourceMode: ProviderQueueSourceMode = (() => {
  const saved = localStorage.getItem(PROVIDER_QUEUE_SOURCE_MODE_KEY);
  if (saved === "maintenance" || saved === "calendar" || saved === "legacy") {
    return saved;
  }
  return "unknown";
})();

function setProviderQueueSourceMode(mode: ProviderQueueSourceMode) {
  providerQueueSourceMode = mode;
  localStorage.setItem(PROVIDER_QUEUE_SOURCE_MODE_KEY, mode);
}

function setLegacyTicketSelectMode(index: number) {
  legacyTicketSelectMode = index;
  localStorage.setItem(PROVIDER_LEGACY_TICKET_SELECT_MODE_KEY, String(index));
}

const LEGACY_TICKET_SELECT_CANDIDATES = [
  "id, title, description, status, is_emergency, photo_url, created_at, updated_at, user_id, owner_id, provider_id, property_id, responsibility, assignment_status, scheduled_at",
  "id, title, description, status, is_emergency, photo_url, created_at, user_id, owner_id, provider_id, property_id, responsibility, assignment_status, scheduled_at",
  "id, title, description, status, is_emergency, photo_url, created_at, user_id, owner_id, provider_id, property_id, assignment_status, scheduled_at",
  "id, title, description, status, is_emergency, photo_url, created_at, user_id, owner_id, provider_id, property_id, responsibility, scheduled_at",
  "id, title, description, status, is_emergency, photo_url, created_at, user_id, owner_id, provider_id, property_id, scheduled_at",
] as const;

let legacyTicketSelectMode: number | null = (() => {
  const saved = localStorage.getItem(PROVIDER_LEGACY_TICKET_SELECT_MODE_KEY);
  if (!saved) return null;

  const parsed = Number(saved);
  if (Number.isInteger(parsed) && parsed >= 0 && parsed < LEGACY_TICKET_SELECT_CANDIDATES.length) {
    return parsed;
  }

  return null;
})();

async function loadLegacyProviderTickets(providerId: string) {
  const candidateIndexes = legacyTicketSelectMode == null
    ? LEGACY_TICKET_SELECT_CANDIDATES.map((_, index) => index)
    : [
        legacyTicketSelectMode,
        ...LEGACY_TICKET_SELECT_CANDIDATES.map((_, index) => index).filter((index) => index !== legacyTicketSelectMode),
      ];

  for (const candidateIndex of candidateIndexes) {
    const selectClause = LEGACY_TICKET_SELECT_CANDIDATES[candidateIndex];
    const primaryOrderColumn = selectClause.includes("scheduled_at") ? "scheduled_at" : "created_at";
    let query = supabase
      .from("tickets")
      .select(selectClause)
      .eq("provider_id", providerId)
      .in("status", ["assigne", "pending_quote", "validation_required", "en_cours", "completed", "reported"])
      .order(primaryOrderColumn, { ascending: primaryOrderColumn === "scheduled_at", nullsFirst: false });

    if (selectClause.includes("updated_at")) {
      query = query.order("updated_at", { ascending: false });
    }

    const { data, error } = await query;
    if (!error) {
      setLegacyTicketSelectMode(candidateIndex);
      return { data: (data ?? []) as LegacyTicket[], error: null };
    }

    if (
      !isMissingLegacyTicketField(error.message, "updated_at") &&
      !isMissingLegacyTicketField(error.message, "assignment_status") &&
      !isMissingLegacyTicketField(error.message, "scheduled_at") &&
      !isMissingLegacyTicketField(error.message, "responsibility")
    ) {
      return { data: [], error };
    }
  }

  const { data, error } = await supabase
    .from("tickets")
    .select("id, title, description, status, is_emergency, photo_url, created_at, user_id, owner_id, provider_id, property_id")
    .eq("provider_id", providerId)
    .in("status", ["assigne", "pending_quote", "validation_required", "en_cours", "completed", "reported"])
    .order("created_at", { ascending: false });

  return { data: (data ?? []) as LegacyTicket[], error };
}

export default function ProviderMissionQueue({ providerId }: { providerId: string }) {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [propertiesById, setPropertiesById] = useState<Record<string, PropertyLite>>({});
  const [profilesByKey, setProfilesByKey] = useState<Record<string, ProfileLite>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [messagingTicketId, setMessagingTicketId] = useState<string | null>(null);
  const [ticketActionKey, setTicketActionKey] = useState<string | null>(null);

  const hydrateMissionRelations = useCallback(async (nextTickets: MaintenanceTicket[]) => {
    const propertyIds = Array.from(new Set(nextTickets.map((ticket) => ticket.property_id).filter(Boolean)));
    const tenantIds = Array.from(new Set(nextTickets.map((ticket) => ticket.tenant_id).filter(Boolean)));

    if (propertyIds.length === 0) {
      setPropertiesById({});
      setProfilesByKey({});
      return;
    }

    const { data: propertyRows, error: propertyError } = await supabase
      .from("properties")
      .select("id, title, address, owner_id")
      .in("id", propertyIds);

    if (propertyError) {
      toast.error("Impossible de charger les biens liés : " + propertyError.message);
      return;
    }

    const nextProperties = ((propertyRows ?? []) as PropertyLite[]).reduce<Record<string, PropertyLite>>((accumulator, property) => {
      accumulator[property.id] = property;
      return accumulator;
    }, {});
    setPropertiesById(nextProperties);

    const ownerIds = Array.from(new Set(Object.values(nextProperties).map((property) => property.owner_id).filter(Boolean)));
    const contactIds = Array.from(new Set([...tenantIds, ...ownerIds]));

    if (contactIds.length === 0) {
      setProfilesByKey({});
      return;
    }

    const { data: profileRows, error: profileError } = await supabase
      .from("profiles")
      .select("id, user_id, full_name, business_name")
      .in("user_id", contactIds);

    if (profileError) {
      toast.error("Impossible de charger les contacts de mission : " + profileError.message);
      return;
    }

    const nextProfiles = ((profileRows ?? []) as ProfileLite[]).reduce<Record<string, ProfileLite>>((accumulator, profile) => {
      if (profile.user_id) {
        accumulator[profile.user_id] = profile;
      }
      accumulator[profile.id] = profile;
      return accumulator;
    }, {});
    setProfilesByKey(nextProfiles);
  }, []);

  const loadQueue = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }

    const finalize = async (nextTickets: MaintenanceTicket[]) => {
      setTickets(nextTickets);
      await hydrateMissionRelations(nextTickets);
      setLoading(false);
      setRefreshing(false);
    };

    const fail = (message: string) => {
      toast.error("Impossible de charger la file de missions : " + message);
      setTickets([]);
      setLoading(false);
      setRefreshing(false);
    };

    if (providerQueueSourceMode !== "calendar" && providerQueueSourceMode !== "legacy") {
      const ticketsRes = await supabase
        .from("maintenance_tickets")
        .select("*")
        .eq("provider_id", providerId)
        .order("scheduled_at", { ascending: true, nullsFirst: false })
        .order("updated_at", { ascending: false });

      if (!ticketsRes.error) {
        setProviderQueueSourceMode("maintenance");
        await finalize((ticketsRes.data ?? []) as MaintenanceTicket[]);
        return;
      }

      if (!isMissingMaintenanceProviderColumn(ticketsRes.error.message)) {
        fail(ticketsRes.error.message);
        return;
      }

      setProviderQueueSourceMode("calendar");
    }

    if (providerQueueSourceMode !== "legacy") {
      const legacyEventsRes = await supabase
        .from("calendar_events")
        .select("id, ticket_id, tenant_id, provider_id, property_id, title, start_at, end_at, status, created_at, updated_at")
        .eq("provider_id", providerId)
        .order("start_at", { ascending: true });

      if (!legacyEventsRes.error) {
        setProviderQueueSourceMode("calendar");
        await finalize(((legacyEventsRes.data ?? []) as Array<Record<string, unknown>>).map(mapCalendarEventToMissionTicket));
        return;
      }

      if (!isMissingCalendarEventsTable(legacyEventsRes.error.message)) {
        fail(legacyEventsRes.error.message);
        return;
      }

      setProviderQueueSourceMode("legacy");
    }

    const legacyTicketsRes = await loadLegacyProviderTickets(providerId);

    if (legacyTicketsRes.error) {
      fail(legacyTicketsRes.error.message);
      return;
    }

    setProviderQueueSourceMode("legacy");
    const fallbackLegacyTickets = ((legacyTicketsRes.data ?? []) as LegacyTicket[]).map((ticket) => mapLegacyTicketToMissionTicket({
      ...ticket,
      provider_id: ticket.provider_id ?? providerId,
    } as LegacyTicket));
    await finalize(fallbackLegacyTickets);
  }, [hydrateMissionRelations, providerId]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    const channel = supabase
      .channel(`provider-maintenance-queue-${providerId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "maintenance_tickets" }, () => {
        void loadQueue(true);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadQueue, providerId]);

  const activeTickets = useMemo(
    () => tickets.filter((ticket) => ticket.status !== "Terminé" && ticket.status !== "Changement prestataire demandé"),
    [tickets],
  );
  const attentionCount = useMemo(
    () => activeTickets.filter((ticket) => ticket.priority === "Urgente" || ticket.status === "Devis à Valider" || isMaintenanceAssignmentPending(ticket)).length,
    [activeTickets],
  );

  const handleAcceptAssignment = async (ticketId: string) => {
    setTicketActionKey(`${ticketId}:accept`);
    try {
      await acceptMaintenanceAssignment(ticketId);
      toast.success("Mission confirmée.");
      await loadQueue(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de confirmer la mission.";
      toast.error(message);
    } finally {
      setTicketActionKey(null);
    }
  };

  const handleRejectAssignment = async (ticketId: string) => {
    setTicketActionKey(`${ticketId}:reject`);
    try {
      await rejectMaintenanceAssignment(ticketId);
      toast.success("Mission refusée. Le ticket repart au marketplace.");
      await loadQueue(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de refuser la mission.";
      toast.error(message);
    } finally {
      setTicketActionKey(null);
    }
  };

  const handleOpenConversation = async (ticket: MaintenanceTicket) => {
    const property = propertiesById[ticket.property_id];
    const recipientId = ticket.responsibility === "tenant" ? ticket.tenant_id : property?.owner_id ?? ticket.tenant_id;

    if (!recipientId) {
      toast.error("Impossible d'identifier le contact de cette mission.");
      return;
    }

    setMessagingTicketId(ticket.id);
    try {
      const conversationId = await getOrCreateDirectConversation(providerId, recipientId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur de messagerie.";
      toast.error("Messagerie indisponible : " + message);
    } finally {
      setMessagingTicketId(null);
    }
  };

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-sky-700">
            <Wrench className="h-3.5 w-3.5" />
            File maintenance prestataire
          </div>
          <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">Missions orientées BentoFix</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Vos tickets maintenance assignés, avec priorité, validation devis et prochains rendez-vous.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge className="border-slate-200 bg-slate-50 text-slate-700">{activeTickets.length} active(s)</Badge>
          <Badge className="border-amber-200 bg-amber-50 text-amber-700">{attentionCount} à traiter</Badge>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadQueue(true)} disabled={refreshing}>
            <RefreshCcw className={`mr-1.5 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Actualiser
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {[1, 2].map((item) => (
            <div key={item} className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      ) : activeTickets.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          Aucune mission maintenance active pour le moment.
        </div>
      ) : (
        <div className="mt-4 grid gap-3 xl:grid-cols-2">
          {activeTickets.map((ticket) => {
            const property = propertiesById[ticket.property_id];
            const tenant = profilesByKey[ticket.tenant_id];
            const owner = property ? profilesByKey[property.owner_id] : null;
            const quoteAmount = formatCurrency(ticket.quote_amount);
            const assignmentPending = isMaintenanceAssignmentPending(ticket);

            return (
              <div key={ticket.id} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-900/40">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">{ticket.title}</h3>
                      <Badge variant="outline" className={STATUS_TONE[ticket.status]}>
                        {ticket.status}
                      </Badge>
                      <Badge className={PRIORITY_TONE[ticket.priority]}>{ticket.priority}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{ticket.description}</p>
                  </div>

                  {(ticket.priority === "Urgente" || ticket.status === "Devis à Valider" || assignmentPending) ? (
                    <div className="rounded-full border border-amber-200 bg-amber-50 p-2 text-amber-700">
                      <CircleAlert className="h-4 w-4" />
                    </div>
                  ) : null}
                </div>

                {assignmentPending ? (
                  <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-800 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-100">
                    Ce diagnostic est en attente de votre réponse. Acceptez ou refusez la mission pour débloquer la suite.
                  </div>
                ) : null}

                <div className="mt-4 grid gap-2 text-sm text-slate-600 dark:text-slate-300 sm:grid-cols-2">
                  <div className="rounded-xl border border-white bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                    <p className="text-xs uppercase tracking-wide text-slate-400">Bien</p>
                    <p className="mt-1 font-medium text-slate-800 dark:text-slate-100">{property?.title || property?.address || "Bien non renseigné"}</p>
                  </div>
                  <div className="rounded-xl border border-white bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                    <p className="text-xs uppercase tracking-wide text-slate-400">Donneur d'ordre</p>
                    <p className="mt-1 font-medium text-slate-800 dark:text-slate-100">
                      {ticket.responsibility === "tenant"
                        ? tenant?.full_name || "Locataire"
                        : owner?.business_name || owner?.full_name || "Propriétaire"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                    <p className="text-xs uppercase tracking-wide text-slate-400">Créneau</p>
                    <p className="mt-1 inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                      <CalendarClock className="h-4 w-4 text-sky-500" />
                      {formatDateTime(ticket.scheduled_at)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                    <p className="text-xs uppercase tracking-wide text-slate-400">Budget</p>
                    <p className="mt-1 inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                      <Euro className="h-4 w-4 text-emerald-500" />
                      {quoteAmount || "En attente de devis"}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {assignmentPending ? (
                    <>
                      <Button type="button" size="sm" disabled={ticketActionKey !== null} onClick={() => void handleAcceptAssignment(ticket.id)}>
                        {ticketActionKey === `${ticket.id}:accept` ? "Confirmation..." : "Accepter la mission"}
                      </Button>
                      <Button type="button" size="sm" variant="outline" disabled={ticketActionKey !== null} onClick={() => void handleRejectAssignment(ticket.id)}>
                        {ticketActionKey === `${ticket.id}:reject` ? "Refus..." : "Refuser la mission"}
                      </Button>
                    </>
                  ) : null}
                  <Button type="button" size="sm" onClick={() => navigate(`/provider/maintenance/${ticket.id}`)}>
                    Ouvrir le ticket
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => navigate("/provider/schedule")}>
                    Voir mon planning
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={messagingTicketId === ticket.id}
                    onClick={() => void handleOpenConversation(ticket)}
                  >
                    <MessageSquareText className="mr-1.5 h-4 w-4" />
                    {messagingTicketId === ticket.id ? "Ouverture..." : "Contacter"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}