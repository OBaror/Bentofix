import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, Clock3, MessageCircle, UserRoundCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import { getOrCreateDirectConversation } from "@/lib/directMessages";

type Ticket = Database["public"]["Tables"]["tickets"]["Row"];

type ProviderProfile = {
  id: string;
  user_id: string;
  full_name: string | null;
  business_name: string | null;
  skills: string[] | null;
};

type ProviderAvailability = {
  id: string;
  provider_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
};

type OwnerSchedulerProps = {
  ownerUserId: string;
  openTickets: Ticket[];
  onAssigned?: (ticketId: string, providerId: string) => void;
};

const SKILL_OPTIONS = ["Plomberie", "Électricité", "Serrurerie", "Peinture", "Chauffage", "Autre"];

const formatDateInput = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const parseDay = (dateInput: string) => {
  const date = new Date(`${dateInput}T00:00:00`);
  return date.getDay();
};

export default function OwnerScheduler({ ownerUserId, openTickets, onAssigned }: OwnerSchedulerProps) {
  const navigate = useNavigate();

  const [targetDate, setTargetDate] = useState(formatDateInput(new Date()));
  const [skillFilter, setSkillFilter] = useState<string>("");
  const [selectedTicketId, setSelectedTicketId] = useState<string>(openTickets[0]?.id ?? "");

  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [availabilities, setAvailabilities] = useState<ProviderAvailability[]>([]);
  const [loading, setLoading] = useState(true);
  const [assigningKey, setAssigningKey] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedTicketId && openTickets.length > 0) {
      setSelectedTicketId(openTickets[0].id);
    }
  }, [openTickets, selectedTicketId]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);

      const dayOfWeek = parseDay(targetDate);
      const [{ data: providerData, error: providerError }, { data: availabilityData, error: availabilityError }] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, user_id, full_name, business_name, skills")
          .eq("role_text", "provider"),
        supabase
          .from("provider_availability")
          .select("id, provider_id, day_of_week, start_time, end_time")
          .eq("day_of_week", dayOfWeek)
          .order("start_time", { ascending: true }),
      ]);

      if (providerError) {
        toast.error("Impossible de charger les prestataires: " + providerError.message);
      }
      if (availabilityError) {
        toast.error("Impossible de charger les disponibilités: " + availabilityError.message);
      }

      setProviders((providerData ?? []) as ProviderProfile[]);
      setAvailabilities((availabilityData ?? []) as ProviderAvailability[]);
      setLoading(false);
    };

    load();
  }, [targetDate]);

  const providersById = useMemo(() => {
    const map = new Map<string, ProviderProfile>();
    for (const provider of providers) {
      map.set(provider.user_id, provider);
    }
    return map;
  }, [providers]);

  const providerRows = useMemo(() => {
    const grouped = new Map<string, ProviderAvailability[]>();

    for (const slot of availabilities) {
      if (!grouped.has(slot.provider_id)) {
        grouped.set(slot.provider_id, []);
      }
      grouped.get(slot.provider_id)?.push(slot);
    }

    let rows = Array.from(grouped.entries()).map(([providerId, slots]) => ({
      providerId,
      provider: providersById.get(providerId),
      slots: slots.sort((a, b) => a.start_time.localeCompare(b.start_time)),
    }));

    if (skillFilter) {
      const lower = skillFilter.toLowerCase();
      rows = rows.filter((row) => (row.provider?.skills ?? []).some((skill) => skill.toLowerCase().includes(lower)));
    }

    return rows;
  }, [availabilities, providersById, skillFilter]);

  const reserveSlot = async (providerId: string, startTime: string) => {
    if (!selectedTicketId) {
      toast.error("Sélectionnez un ticket ouvert pour réserver un créneau.");
      return;
    }

    const key = `${selectedTicketId}-${providerId}-${startTime}`;
    setAssigningKey(key);

    const scheduledAt = `${targetDate}T${startTime}`;

    // Step 1: set ticket as pending assignment (don't change status yet)
    const { error } = await supabase
      .from("tickets")
      .update({
        provider_id: providerId,
        assignment_status: "pending",
        scheduled_at: scheduledAt,
      } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", selectedTicketId);

    if (error) {
      toast.error("Réservation impossible: " + error.message);
      setAssigningKey(null);
      return;
    }

    // Step 2: send notification to the provider
    const selectedTicket = openTickets.find((t) => t.id === selectedTicketId);
    const [ownerRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("full_name")
        .eq("user_id", ownerUserId)
        .single(),
    ]);

    await supabase.from("notifications").insert({
      user_id: providerId,
      title: "Nouvelle mission proposée",
      message: `Le propriétaire ${ownerRes.data?.full_name ?? "inconnu"} vous propose une mission : « ${selectedTicket?.title ?? "Ticket"} »`,
      type: "ticket",
      link: `/tickets/${selectedTicketId}`,
    } as never);

    toast.success("Demande envoyée au prestataire. Il devra accepter la mission.");
    onAssigned?.(selectedTicketId, providerId);
    setAssigningKey(null);
  };

  const contactProvider = async (providerId: string) => {
    if (!ownerUserId || !providerId) {
      toast.error("Prestataire introuvable.");
      return;
    }

    try {
      const conversationId = await getOrCreateDirectConversation(ownerUserId, providerId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation.";
      toast.error(message);
    }
  };

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Trouver un Prestataire</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300">Vue planning style Bento Light avec match automatique par disponibilités.</p>
        </div>
        <Badge className="border-slate-200 bg-slate-50 text-slate-700">
          <CalendarDays className="mr-1 h-3.5 w-3.5" />
          Planning
        </Badge>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Date</label>
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Compétence</label>
          <select
            value={skillFilter}
            onChange={(e) => setSkillFilter(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Toutes</option>
            {SKILL_OPTIONS.map((skill) => (
              <option key={skill} value={skill}>
                {skill}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Ticket à assigner</label>
          <select
            value={selectedTicketId}
            onChange={(e) => setSelectedTicketId(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Sélectionner un ticket</option>
            {openTickets.map((ticket) => (
              <option key={ticket.id} value={ticket.id}>
                {ticket.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-5 space-y-3">
        {loading ? (
          [1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)
        ) : providerRows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">
            Aucun prestataire disponible pour cette date et ce filtre.
          </div>
        ) : (
          providerRows.map((row) => (
            <div key={row.providerId} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">{row.provider?.full_name || "Prestataire"}</p>
                  <p className="text-xs text-slate-600">{row.provider?.business_name || "Indépendant"}</p>
                </div>
                <div className="flex items-center gap-1 text-xs text-slate-600">
                  <UserRoundCheck className="h-3.5 w-3.5 text-emerald-500" />
                  {row.slots.length} créneau(x)
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {row.slots.map((slot) => {
                  const slotTime = slot.start_time.slice(0, 5);
                  const key = `${selectedTicketId}-${row.providerId}-${slotTime}`;
                  return (
                    <div key={slot.id} className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                      <p className="flex items-center gap-1 text-sm font-semibold text-amber-800">
                        <Clock3 className="h-3.5 w-3.5" />
                        {slot.start_time.slice(0, 5)} - {slot.end_time.slice(0, 5)}
                      </p>
                      <div className="mt-2 flex gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => void contactProvider(row.providerId)}>
                          <MessageCircle className="mr-1 h-3.5 w-3.5" />
                          Envoyer un message
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => reserveSlot(row.providerId, slot.start_time)}
                          disabled={!selectedTicketId || assigningKey === key}
                          className="bg-amber-500 text-white hover:bg-amber-600"
                        >
                          {assigningKey === key ? "..." : "Proposer la mission"}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}
