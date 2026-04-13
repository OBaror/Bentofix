import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, MessageCircle } from "lucide-react";
import { DayPicker, type DateRange } from "react-day-picker";
import "react-day-picker/dist/style.css";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { supabase } from "@/integrations/supabase/client";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getOrCreateDirectConversation } from "@/lib/directMessages";

type CalendarState = "pending" | "confirmed" | "cancelled" | "reschedule";

type CalendarEvent = {
  id: string;
  ticketId: string;
  title: string;
  propertyLabel: string;
  description: string | null;
  at: string;
  endAt: string;
  ownerId: string;
  providerId: string;
  state: CalendarState;
  source: "calendar" | "ticket" | "application";
  isFloating?: boolean;
  detailPath?: string;
  actionLabel?: string;
};

type OwnerApplicationCalendarRow = {
  id: string;
  property_id: string;
  owner_id: string;
  key_handover_date: string | null;
  lease_start_date: string | null;
  lease_end_date: string | null;
  lease_terminated_at: string | null;
  lease_termination_reason: string | null;
  entry_date: string | null;
  status: string;
  properties?: {
    title?: string | null;
    address?: string | null;
  } | null;
};

type OwnerOccupancySummary = {
  id: string;
  propertyLabel: string;
  startDate: string;
  endDate: string | null;
  status: "occupied" | "upcoming" | "ended";
  detailPath: string;
  note: string | null;
};

type OwnerCalendarEventsClient = {
  from: (table: "calendar_events") => {
    select: (columns: string) => {
      gte: (column: "start_at", value: string) => {
        limit: (value: number) => {
          eq: (column: "owner_id", value: string) => {
            order: (column: "start_at", options: { ascending: boolean }) => Promise<{
              data: Array<Record<string, unknown>> | null;
              error: { message?: string } | null;
            }>;
          };
        };
      };
    };
  };
};

function eventState(status: string): CalendarState {
  if (status === "cancelled") return "cancelled";
  if (status === "rescheduled") return "reschedule";
  if (status === "scheduled" || status === "completed") return "confirmed";
  return "pending";
}

function stateLabel(state: CalendarState): string {
  if (state === "pending") return "En attente";
  if (state === "confirmed") return "Confirme";
  if (state === "cancelled") return "Annule / Refuse";
  return "A reporter";
}

function stateClass(state: CalendarState): string {
  if (state === "pending") return "border-blue-200 bg-blue-50 text-blue-700";
  if (state === "confirmed") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (state === "cancelled") return "border-rose-200 bg-rose-50 text-rose-700";
  return "border-orange-200 bg-orange-50 text-orange-700";
}

function dayKey(value: string): string {
  return new Date(value).toISOString().slice(0, 10);
}

function isMissingCalendarEventsTable(message?: string): boolean {
  const normalized = (message ?? "").toLowerCase();
  return (
    normalized.includes("calendar_events") &&
    (normalized.includes("could not find the table") || normalized.includes("schema cache") || normalized.includes("42p01"))
  );
}

function isMissingMaintenanceProviderColumn(message?: string): boolean {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("maintenance_tickets.provider_id") && (normalized.includes("does not exist") || normalized.includes("schema cache"));
}

function mapCalendarEvent(event: Record<string, unknown>, roleKey: "owner" | "provider"): CalendarEvent {
  const property = event.properties as { title?: string | null; address?: string | null } | null;
  const propertyLabel = property?.address || property?.title || "Bien";
  const roleTitle = roleKey === "provider" ? `Mission - ${propertyLabel}` : "RDV Maintenance";

  return {
    id: String(event.id),
    ticketId: String(event.ticket_id),
    title: roleTitle,
    propertyLabel,
    description: String(event.title || "RDV maintenance synchronise"),
    at: String(event.start_at),
    endAt: String(event.end_at),
    ownerId: String(event.owner_id || ""),
    providerId: String(event.provider_id || ""),
    state: eventState(String(event.status || "scheduled")),
    source: "calendar",
  };
}

function mapProviderTicketEvent(ticket: Record<string, unknown>): CalendarEvent {
  const property = ticket.properties as { title?: string | null; address?: string | null } | null;
  const propertyLabel = property?.address || property?.title || "Bien";
  const scheduledAt = typeof ticket.scheduled_at === "string" ? ticket.scheduled_at : null;
  const fallbackAt = String(ticket.created_at || new Date().toISOString());
  const at = scheduledAt ?? fallbackAt;
  const endAt = scheduledAt
    ? new Date(new Date(scheduledAt).getTime() + 60 * 60 * 1000).toISOString()
    : at;
  const status = String(ticket.status || "assigne");

  return {
    id: String(ticket.id),
    ticketId: String(ticket.id),
    title: String(ticket.title || `Intervention - ${propertyLabel}`),
    propertyLabel,
    description: typeof ticket.description === "string" ? ticket.description : null,
    at,
    endAt,
    ownerId: String(ticket.owner_id || ""),
    providerId: String(ticket.provider_id || ""),
    state: eventState(status === "assigne" || status === "pending_quote" ? "pending" : status),
    source: "ticket",
    isFloating: !scheduledAt,
  };
}

function mapProviderMaintenanceTicketEvent(ticket: Record<string, unknown>): CalendarEvent {
  const property = ticket.properties as { title?: string | null; address?: string | null; owner_id?: string | null } | null;
  const propertyLabel = property?.address || property?.title || "Bien";
  const scheduledAt = typeof ticket.scheduled_at === "string" ? ticket.scheduled_at : null;
  const fallbackAt = String(ticket.created_at || new Date().toISOString());
  const at = scheduledAt ?? fallbackAt;
  const durationMinutes = typeof ticket.duration_minutes === "number" ? ticket.duration_minutes : 60;
  const endAt = new Date(new Date(at).getTime() + durationMinutes * 60 * 1000).toISOString();
  const status = String(ticket.status || "Assigné");
  const state: CalendarState = status === "Changement prestataire demandé"
    ? "cancelled"
    : status === "RDV Fixé" || status === "Terminé"
    ? "confirmed"
    : "pending";

  return {
    id: String(ticket.id),
    ticketId: String(ticket.id),
    title: String(ticket.title || `Intervention - ${propertyLabel}`),
    propertyLabel,
    description: typeof ticket.description === "string" ? ticket.description : null,
    at,
    endAt,
    ownerId: String(property?.owner_id || ""),
    providerId: String(ticket.provider_id || ""),
    state,
    source: "ticket",
    isFloating: !scheduledAt,
    detailPath: `/provider/maintenance/${ticket.id}`,
    actionLabel: "Ouvrir le ticket",
  };
}

function buildDayTimeIso(dateValue: string, hours: number, minutes: number): string {
  const nextDate = new Date(`${dateValue}T00:00:00`);
  nextDate.setHours(hours, minutes, 0, 0);
  return nextDate.toISOString();
}

function addOneDay(dateValue: string): string {
  const nextDate = new Date(`${dateValue}T00:00:00`);
  nextDate.setDate(nextDate.getDate() + 1);
  return nextDate.toISOString().slice(0, 10);
}

function getApplicationOccupancyStartDate(application: OwnerApplicationCalendarRow): string | null {
  return application.lease_start_date ?? application.key_handover_date ?? application.entry_date;
}

function getApplicationOccupancyEndDate(application: OwnerApplicationCalendarRow): string | null {
  return application.lease_terminated_at?.slice(0, 10) ?? application.lease_end_date;
}

function buildOwnerOccupancySummary(application: OwnerApplicationCalendarRow): OwnerOccupancySummary | null {
  const startDate = getApplicationOccupancyStartDate(application);
  if (!startDate) return null;

  const endDate = getApplicationOccupancyEndDate(application);
  const today = new Date().toISOString().slice(0, 10);
  const propertyLabel = application.properties?.address || application.properties?.title || "Bien";
  const status: OwnerOccupancySummary["status"] = startDate > today ? "upcoming" : endDate && endDate < today ? "ended" : "occupied";

  return {
    id: application.id,
    propertyLabel,
    startDate,
    endDate,
    status,
    detailPath: `/owner/applications/${application.id}`,
    note: application.lease_termination_reason ?? null,
  };
}

function mapOwnerApplicationEvent(application: OwnerApplicationCalendarRow): CalendarEvent[] {
  const handoverDate = application.key_handover_date ?? application.entry_date;
  const occupancyStartDate = getApplicationOccupancyStartDate(application);
  const occupancyEndDate = getApplicationOccupancyEndDate(application);
  const propertyLabel = application.properties?.address || application.properties?.title || "Bien";
  const events: CalendarEvent[] = [];

  if (occupancyStartDate) {
    events.push({
      id: `${application.id}:occupancy-start`,
      ticketId: application.id,
      title: `Occupation du logement - ${propertyLabel}`,
      propertyLabel,
      description: `Logement occupé à partir du ${new Date(occupancyStartDate).toLocaleDateString("fr-FR")}.`,
      at: buildDayTimeIso(occupancyStartDate, 9, 0),
      endAt: buildDayTimeIso(occupancyStartDate, 10, 0),
      ownerId: application.owner_id,
      providerId: "",
      state: application.status === "accepted" || application.status === "under_review" ? "pending" : "confirmed",
      source: "application",
      detailPath: `/owner/applications/${application.id}`,
      actionLabel: "Voir la candidature",
    });
  }

  if (handoverDate) {
    events.push({
      id: `${application.id}:handover`,
      ticketId: application.id,
      title: `Remise des clés - ${propertyLabel}`,
      propertyLabel,
      description: `Candidature ${application.status}. Remise des clés prévue le ${new Date(handoverDate).toLocaleDateString("fr-FR")}.`,
      at: buildDayTimeIso(handoverDate, 10, 0),
      endAt: buildDayTimeIso(handoverDate, 11, 0),
      ownerId: application.owner_id,
      providerId: "",
      state: application.status === "lease_signed" || application.status === "fully_accepted" ? "confirmed" : "pending",
      source: "application",
      detailPath: `/owner/applications/${application.id}`,
      actionLabel: "Voir la candidature",
    });
  }

  if (occupancyEndDate) {
    events.push({
      id: `${application.id}:lease-end`,
      ticketId: application.id,
      title: `${application.lease_terminated_at ? "Sortie du logement" : "Fin de bail"} - ${propertyLabel}`,
      propertyLabel,
      description: application.lease_terminated_at
        ? `Sortie enregistrée le ${new Date(occupancyEndDate).toLocaleDateString("fr-FR")}${application.lease_termination_reason ? ` • Motif: ${application.lease_termination_reason}` : ""}.`
        : `Fin de bail prévue le ${new Date(occupancyEndDate).toLocaleDateString("fr-FR")}.`,
      at: buildDayTimeIso(occupancyEndDate, 17, 0),
      endAt: buildDayTimeIso(occupancyEndDate, 18, 0),
      ownerId: application.owner_id,
      providerId: "",
      state: application.lease_terminated_at ? "cancelled" : "reschedule",
      source: "application",
      detailPath: `/owner/applications/${application.id}`,
      actionLabel: "Voir la candidature",
    });

    const nextAvailableDate = addOneDay(occupancyEndDate);
    events.push({
      id: `${application.id}:availability`,
      ticketId: application.id,
      title: `Bien disponible - ${propertyLabel}`,
      propertyLabel,
      description: `Le bien redevient disponible à partir du ${new Date(nextAvailableDate).toLocaleDateString("fr-FR")}.`,
      at: buildDayTimeIso(nextAvailableDate, 9, 0),
      endAt: buildDayTimeIso(nextAvailableDate, 10, 0),
      ownerId: application.owner_id,
      providerId: "",
      state: "confirmed",
      source: "application",
      detailPath: `/owner/applications/${application.id}`,
      actionLabel: "Voir la candidature",
    });
  }

  return events;
}

export default function InterventionCalendarPage() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [calendarUnavailable, setCalendarUnavailable] = useState(false);
  const [calendarSource, setCalendarSource] = useState<"calendar" | "owner-applications" | "provider-tickets" | "unavailable">("calendar");
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [ownerOccupancies, setOwnerOccupancies] = useState<OwnerOccupancySummary[]>([]);

  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const roleKey = activeRole === "provider" ? "provider" : activeRole === "proprietaire" ? "owner" : "other";

  const loadEvents = useCallback(async () => {
    if (!user?.id || roleKey === "other") {
      setEvents([]);
      setOwnerOccupancies([]);
      setCalendarUnavailable(false);
      setLoading(false);
      return;
    }

    setLoading(true);

    if (roleKey === "provider") {
      const maintenanceRes = await supabase
        .from("maintenance_tickets")
        .select("id,title,description,status,scheduled_at,created_at,tenant_id,provider_id,property_id,duration_minutes,properties:property_id(title,address,owner_id)")
        .eq("provider_id", user.id)
        .in("status", ["Prestataire assigné", "Assigné", "Devis à Valider", "RDV Fixé", "Terminé", "Changement prestataire demandé"])
        .order("scheduled_at", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false });

      if (!maintenanceRes.error) {
        setCalendarUnavailable(false);
        setCalendarSource("provider-tickets");
        setOwnerOccupancies([]);
        setEvents(((maintenanceRes.data ?? []) as Array<Record<string, unknown>>).map(mapProviderMaintenanceTicketEvent));
        setLoading(false);
        return;
      }

      if (!isMissingMaintenanceProviderColumn(maintenanceRes.error.message)) {
        toast.error("Impossible de charger le planning prestataire: " + maintenanceRes.error.message);
        setEvents([]);
        setOwnerOccupancies([]);
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from("tickets")
        .select("id,title,description,status,scheduled_at,created_at,owner_id,provider_id,properties:property_id(title,address)")
        .eq("provider_id", user.id)
        .in("status", ["assigne", "pending_quote", "waiting_validation", "en_cours", "completed", "reschedule_requested"])
        .order("scheduled_at", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false });

      if (error) {
        toast.error("Impossible de charger le planning prestataire: " + error.message);
        setEvents([]);
        setOwnerOccupancies([]);
        setLoading(false);
        return;
      }

      setCalendarUnavailable(false);
      setCalendarSource("provider-tickets");
      setOwnerOccupancies([]);
      setEvents(((data ?? []) as Array<Record<string, unknown>>).map(mapProviderTicketEvent));
      setLoading(false);
      return;
    }

    const planningStart = new Date();
    planningStart.setMonth(planningStart.getMonth() - 3);

    const applicationClient = supabase as unknown as {
      from: (table: "applications") => {
        select: (columns: string) => {
          eq: (column: "owner_id", value: string) => {
            in: (column: "status", values: string[]) => {
              order: (column: "lease_start_date", options: { ascending: boolean; nullsFirst: boolean }) => Promise<{
                data: OwnerApplicationCalendarRow[] | null;
                error: { message?: string } | null;
              }>;
            };
          };
        };
      };
    };

    const calendarClient = supabase as unknown as OwnerCalendarEventsClient;

    const [calendarRes, applicationRes] = await Promise.all([
      calendarClient
        .from("calendar_events")
        .select("id, ticket_id, title, start_at, end_at, owner_id, provider_id, status, properties:property_id(title, address)")
        .gte("start_at", planningStart.toISOString())
        .limit(250)
        .eq("owner_id", user.id)
        .order("start_at", { ascending: true }),
      applicationClient
        .from("applications")
        .select("id, property_id, owner_id, key_handover_date, lease_start_date, lease_end_date, lease_terminated_at, lease_termination_reason, entry_date, status, properties:property_id(title, address)")
        .eq("owner_id", user.id)
        .in("status", ["accepted", "fully_accepted", "lease_signed", "under_review", "rejected"])
        .order("lease_start_date", { ascending: true, nullsFirst: false }),
    ]);

    if (applicationRes.error) {
      toast.error("Impossible de charger l'occupation des logements: " + (applicationRes.error.message ?? "erreur inconnue"));
      setCalendarUnavailable(Boolean(calendarRes.error && !isMissingCalendarEventsTable(calendarRes.error.message)));
      setCalendarSource(calendarRes.error ? "unavailable" : "calendar");
      setOwnerOccupancies([]);
      setEvents(calendarRes.error ? [] : ((calendarRes.data ?? []) as Array<Record<string, unknown>>).map((event) => mapCalendarEvent(event, roleKey)));
      setLoading(false);
      return;
    }

    const occupancyRows = (applicationRes.data ?? []).filter((application) => Boolean(getApplicationOccupancyStartDate(application) || getApplicationOccupancyEndDate(application)));
    const occupancyEvents = occupancyRows.flatMap(mapOwnerApplicationEvent);
    const occupancySummaries = occupancyRows
      .map(buildOwnerOccupancySummary)
      .filter((summary): summary is OwnerOccupancySummary => Boolean(summary))
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

    setOwnerOccupancies(occupancySummaries);

    if (calendarRes.error) {
      if (!isMissingCalendarEventsTable(calendarRes.error.message)) {
        toast.error("Impossible de charger les rendez-vous du planning: " + calendarRes.error.message);
      }
      setCalendarUnavailable(false);
      setCalendarSource("owner-applications");
      setEvents(occupancyEvents);
      setLoading(false);
      return;
    }

    setCalendarUnavailable(false);
    setCalendarSource("calendar");
    setEvents([
      ...((calendarRes.data ?? []) as Array<Record<string, unknown>>).map((event) => mapCalendarEvent(event, roleKey)),
      ...occupancyEvents,
    ]);
    setLoading(false);
  }, [roleKey, user?.id]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (!user?.id || roleKey === "other" || calendarUnavailable) return;

    const table = roleKey === "provider"
      ? calendarSource === "provider-tickets"
        ? "maintenance_tickets"
        : "tickets"
      : calendarSource === "owner-applications"
      ? "applications"
      : "calendar_events";

    const channel = supabase
      .channel(`calendar-events-${roleKey}-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table }, () => {
        void loadEvents();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [calendarSource, calendarUnavailable, loadEvents, roleKey, user?.id]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      if (event.isFloating) continue;
      const key = dayKey(event.at);
      if (!map.has(key)) map.set(key, []);
      map.get(key)?.push(event);
    }
    return map;
  }, [events]);

  const floatingEvents = useMemo(() => events.filter((event) => event.isFloating), [events]);

  const selectedEvents = useMemo(() => {
    const key = dayKey(selectedDate.toISOString());
    return (eventsByDay.get(key) ?? []).sort((a, b) => a.at.localeCompare(b.at));
  }, [eventsByDay, selectedDate]);

  const pendingDates = useMemo(() => events.filter((e) => e.state === "pending").map((e) => new Date(e.at)), [events]);
  const confirmedDates = useMemo(() => events.filter((e) => e.state === "confirmed").map((e) => new Date(e.at)), [events]);
  const cancelledDates = useMemo(() => events.filter((e) => e.state === "cancelled").map((e) => new Date(e.at)), [events]);
  const rescheduleDates = useMemo(() => events.filter((e) => e.state === "reschedule").map((e) => new Date(e.at)), [events]);
  const occupiedRanges = useMemo<DateRange[]>(() => ownerOccupancies
    .filter((occupancy) => Boolean(occupancy.endDate))
    .map((occupancy) => ({
      from: new Date(occupancy.startDate),
      to: new Date(occupancy.endDate ?? occupancy.startDate),
    })), [ownerOccupancies]);

  const openMessage = async (event: CalendarEvent) => {
    if (!user?.id) return;
    const peerId = roleKey === "provider" ? event.ownerId : event.providerId;
    if (!peerId) {
      toast.error("Interlocuteur introuvable.");
      return;
    }

    try {
      const conversationId = await getOrCreateDirectConversation(user.id, peerId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation.";
      toast.error(message);
    }
  };

  if (loading) {
    return <section className="p-4 md:p-8"><div className="h-60 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800" /></section>;
  }

  if (roleKey === "other") {
    return (
      <section className="p-4 md:p-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Le planning global est reserve aux proprietaires et prestataires.
        </div>
      </section>
    );
  }

  if (calendarUnavailable) {
    return (
      <section className="p-4 md:p-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Le planning global n'est pas encore actif sur cette base. Le raccourci reste disponible, mais la table `calendar_events` manque cote Supabase.
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-[calc(100vh-3.5rem)] space-y-5 bg-slate-50 p-4 dark:bg-slate-900 md:p-8">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900 dark:text-white">
          <CalendarDays className="h-5 w-5 text-indigo-600" />
          Mon Planning
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-300">
          {roleKey === "owner"
            ? calendarSource === "owner-applications"
              ? "Lecture seule: occupations, remises des clés, sorties et disponibilités reconstruites depuis les candidatures propriétaires."
              : "Lecture seule: suivi des occupations locatives et des RDV maintenance de vos biens en temps réel."
            : "Vue mois des missions avec synchronisation instantanée."}
        </p>

        {roleKey === "owner" && calendarSource === "owner-applications" ? (
          <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
            Les rendez-vous manuels ne sont pas disponibles sur cette base. Le planning reste utile grâce aux candidatures: occupation en cours, entrées, sorties et retours à la disponibilité.
          </div>
        ) : null}

        <div className="mt-4 grid gap-2 text-xs md:grid-cols-4">
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-blue-700">Bleu: En attente</div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700">Vert: Confirme</div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">Rouge: Annule / Refuse</div>
          <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-orange-700">Orange: A reporter</div>
        </div>
      </div>

      {roleKey === "owner" ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">Occupation des logements</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ownerOccupancies.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-5 text-sm text-slate-500 dark:bg-slate-700/50 dark:text-slate-300">
                Aucune période d'occupation connue pour le moment.
              </p>
            ) : (
              ownerOccupancies.map((occupancy) => (
                <button
                  key={occupancy.id}
                  type="button"
                  onClick={() => navigate(occupancy.detailPath)}
                  className={`rounded-2xl border px-4 py-4 text-left transition hover:shadow-sm ${occupancy.status === "occupied" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : occupancy.status === "upcoming" ? "border-sky-200 bg-sky-50 text-sky-900" : "border-orange-200 bg-orange-50 text-orange-900"}`}
                >
                  <p className="text-sm font-semibold">{occupancy.propertyLabel}</p>
                  <p className="mt-1 text-xs">
                    {occupancy.status === "occupied" ? "Occupé" : occupancy.status === "upcoming" ? "Occupation à venir" : "Occupation clôturée"}
                  </p>
                  <p className="mt-2 text-sm font-medium">
                    {new Date(occupancy.startDate).toLocaleDateString("fr-FR")}
                    {occupancy.endDate ? ` → ${new Date(occupancy.endDate).toLocaleDateString("fr-FR")}` : " → date libre"}
                  </p>
                  {occupancy.endDate ? (
                    <p className="mt-1 text-xs opacity-80">
                      Prochaine disponibilité: {new Date(new Date(occupancy.endDate).getTime() + 24 * 60 * 60 * 1000).toLocaleDateString("fr-FR")}
                    </p>
                  ) : null}
                  {occupancy.note ? <p className="mt-2 text-xs opacity-80">{occupancy.note}</p> : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <DayPicker
            mode="single"
            selected={selectedDate}
            onSelect={(date) => date && setSelectedDate(date)}
            showOutsideDays
            modifiers={{
              occupied: occupiedRanges,
              pending: pendingDates,
              confirmed: confirmedDates,
              cancelled: cancelledDates,
              reschedule: rescheduleDates,
            }}
            modifiersClassNames={{
              occupied: "rdp-day_occupied",
              pending: "rdp-day_pending",
              confirmed: "rdp-day_confirmed",
              cancelled: "rdp-day_cancelled",
              reschedule: "rdp-day_reschedule",
            }}
          />
          <style>{`
            .rdp-day_occupied { background: #e5e7eb; color: #334155; border-radius: 9999px; }
            .rdp-day_pending { background: #dbeafe; color: #1d4ed8; border-radius: 9999px; }
            .rdp-day_confirmed { background: #dcfce7; color: #047857; border-radius: 9999px; }
            .rdp-day_cancelled { background: #ffe4e6; color: #be123c; border-radius: 9999px; }
            .rdp-day_reschedule { background: #ffedd5; color: #c2410c; border-radius: 9999px; }
          `}</style>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">{roleKey === "owner" ? "Activité du jour" : "Interventions du jour"}</h2>
          <div className="mt-3 space-y-2">
            {selectedEvents.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-5 text-center text-sm text-slate-500 dark:bg-slate-700/50 dark:text-slate-300">
                {roleKey === "owner" ? "Aucun rendez-vous ni changement d'occupation ce jour." : "Aucune intervention."}
              </p>
            ) : (
              selectedEvents.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  className={`w-full rounded-xl border px-3 py-2 text-left ${stateClass(event.state)}`}
                  onClick={() => {
                    if (roleKey === "provider") {
                      navigate(event.detailPath ?? `/requests/${event.ticketId}`);
                      return;
                    }
                    setSelectedEvent(event);
                  }}
                >
                  <p className="text-sm font-semibold">{event.title}</p>
                  <p className="mt-0.5 text-xs">{new Date(event.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} - {new Date(event.endAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · {stateLabel(event.state)}</p>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {roleKey === "provider" ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">Demandes non planifiées</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {floatingEvents.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-5 text-sm text-slate-500 dark:bg-slate-700/50 dark:text-slate-300">Aucune demande assignée sans créneau.</p>
            ) : (
              floatingEvents.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => navigate(event.detailPath ?? `/requests/${event.ticketId}`)}
                  className={`rounded-2xl border px-4 py-4 text-left transition hover:shadow-sm ${stateClass(event.state)}`}
                >
                  <p className="text-sm font-semibold">{event.title}</p>
                  <p className="mt-1 text-xs">{event.propertyLabel} · {stateLabel(event.state)}</p>
                  <p className="mt-2 text-xs opacity-80">Ouvrir la demande pour générer le devis.</p>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}

      <Dialog open={!!selectedEvent} onOpenChange={(open) => !open && setSelectedEvent(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedEvent?.title}</DialogTitle>
            <DialogDescription>
              {selectedEvent ? `${new Date(selectedEvent.at).toLocaleString("fr-FR")} · ${stateLabel(selectedEvent.state)}` : ""}
            </DialogDescription>
          </DialogHeader>

          <p className="text-sm text-slate-600 dark:text-slate-300">{selectedEvent?.description || "Aucune description detaillee."}</p>

          <DialogFooter>
            <Button variant="outline" onClick={() => selectedEvent && navigate(selectedEvent.detailPath ?? `/tickets/${selectedEvent.ticketId}`)}>
              {selectedEvent?.actionLabel ?? "Voir le ticket"}
            </Button>
            {selectedEvent?.source !== "application" ? (
              <Button onClick={() => selectedEvent && void openMessage(selectedEvent)} className="bg-indigo-600 text-white hover:bg-indigo-700">
                <MessageCircle className="mr-1.5 h-4 w-4" />
                Envoyer un message
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
