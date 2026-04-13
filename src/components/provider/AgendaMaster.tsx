import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarRange, CalendarDays, MoveHorizontal, Ban, Clock3 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type ProviderSlot = {
  id: string;
  provider_id: string;
  start_at: string;
  end_at: string;
  is_booked: boolean;
  booked_ticket_id: string | null;
};

type TicketLite = {
  id: string;
  title: string;
  owner_id: string;
  user_id: string;
};

type Props = {
  providerId: string;
};

const SLOT_HOURS = [8, 9, 10, 11, 12, 14, 15, 16, 17, 18];

function startOfWeek(date: Date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(base: Date, offset: number) {
  const d = new Date(base);
  d.setDate(d.getDate() + offset);
  return d;
}

function toIsoCell(weekStart: Date, dayOffset: number, hour: number) {
  const d = addDays(weekStart, dayOffset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function endIso(startIso: string, minutes = 60) {
  const d = new Date(startIso);
  d.setMinutes(d.getMinutes() + minutes);
  return d.toISOString();
}

export default function AgendaMaster({ providerId }: Props) {
  const [view, setView] = useState<"week" | "month">("week");
  const [anchorDate, setAnchorDate] = useState(new Date());
  const [slots, setSlots] = useState<ProviderSlot[]>([]);
  const [tickets, setTickets] = useState<Record<string, TicketLite>>({});
  const [loading, setLoading] = useState(true);
  const [dragSlotId, setDragSlotId] = useState<string | null>(null);
  const [proposalSlotId, setProposalSlotId] = useState<string | null>(null);
  const [proposalDateTime, setProposalDateTime] = useState("");

  const weekStart = useMemo(() => startOfWeek(anchorDate), [anchorDate]);

  const weekDays = useMemo(
    () => [0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(weekStart, offset)),
    [weekStart],
  );

  const monthCells = useMemo(() => {
    const start = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const end = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0);
    const cells: Date[] = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      cells.push(new Date(d));
    }
    return cells;
  }, [anchorDate]);

  const load = useCallback(async () => {
    setLoading(true);

    const from = new Date(anchorDate.getFullYear(), anchorDate.getMonth() - 1, 1).toISOString();
    const to = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 2, 0, 23, 59, 59).toISOString();

    const { data, error } = await supabase
      .from("provider_slots")
      .select("id, provider_id, start_at, end_at, is_booked, booked_ticket_id")
      .eq("provider_id", providerId)
      .gte("start_at", from)
      .lte("start_at", to)
      .order("start_at", { ascending: true });

    if (error) {
      toast.error("Agenda: " + error.message);
      setSlots([]);
      setLoading(false);
      return;
    }

    const nextSlots = (data ?? []) as ProviderSlot[];
    setSlots(nextSlots);

    const bookedTicketIds = Array.from(new Set(nextSlots.map((s) => s.booked_ticket_id).filter(Boolean))) as string[];
    if (bookedTicketIds.length > 0) {
      const { data: ticketRows } = await supabase
        .from("tickets")
        .select("id,title,owner_id,user_id")
        .in("id", bookedTicketIds);

      const map: Record<string, TicketLite> = {};
      for (const row of (ticketRows ?? []) as TicketLite[]) {
        map[row.id] = row;
      }
      setTickets(map);
    } else {
      setTickets({});
    }

    setLoading(false);
  }, [anchorDate, providerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const slotByCell = (dayOffset: number, hour: number) => {
    const cellIso = toIsoCell(weekStart, dayOffset, hour);
    return slots.find((slot) => {
      const t = new Date(slot.start_at);
      return t.getTime() === new Date(cellIso).getTime();
    });
  };

  const createSlot = async (dayOffset: number, hour: number) => {
    const start = toIsoCell(weekStart, dayOffset, hour);
    const end = endIso(start);
    const { error } = await supabase.from("provider_slots").insert({
      provider_id: providerId,
      start_at: start,
      end_at: end,
      is_booked: false,
    });

    if (error) {
      toast.error("Creation impossible: " + error.message);
      return;
    }

    toast.success("Slot cree.");
    await load();
  };

  const deleteSlot = async (slot: ProviderSlot) => {
    const { error } = await supabase.from("provider_slots").delete().eq("id", slot.id);
    if (error) {
      toast.error("Suppression impossible: " + error.message);
      return;
    }
    toast.success("Slot supprime.");
    await load();
  };

  const cancelMission = async (slot: ProviderSlot) => {
    if (!slot.booked_ticket_id) return;

    const ticket = tickets[slot.booked_ticket_id];

    const [{ error: slotError }, { error: ticketError }] = await Promise.all([
      supabase.from("provider_slots").update({ is_booked: false, booked_ticket_id: null }).eq("id", slot.id),
      supabase
        .from("tickets")
        .update({ scheduled_at: null, status: "reschedule_requested" } as never)
        .eq("id", slot.booked_ticket_id),
    ]);

    if (slotError || ticketError) {
      toast.error("Annulation impossible.");
      return;
    }

    if (ticket) {
      await supabase.from("notifications").insert([
        {
          user_id: ticket.owner_id,
          title: "Intervention annulee",
          message: `Le prestataire a annule un creneau sur « ${ticket.title} ». Validation d'un nouveau planning requise.`,
          type: "ticket",
          link: `/tickets/${ticket.id}`,
        },
        {
          user_id: ticket.user_id,
          title: "Intervention annulee",
          message: `Le prestataire a annule un creneau sur « ${ticket.title} ». Un nouveau rdv sera propose.`,
          type: "ticket",
          link: `/tickets/${ticket.id}`,
        },
      ] as never);
    }

    toast.success("Mission annulee et notifications envoyees.");
    await load();
  };

  const proposeNewSchedule = async () => {
    if (!proposalSlotId || !proposalDateTime) return;
    const slot = slots.find((s) => s.id === proposalSlotId);
    if (!slot?.booked_ticket_id) return;

    const ticket = tickets[slot.booked_ticket_id];
    const proposedIso = new Date(proposalDateTime).toISOString();

    const { error } = await supabase
      .from("tickets")
      .update({
        proposed_scheduled_at: proposedIso,
        status: "reschedule_requested",
      } as never)
      .eq("id", slot.booked_ticket_id);

    if (error) {
      toast.error("Proposition impossible: " + error.message);
      return;
    }

    if (ticket) {
      await supabase.from("notifications").insert([
        {
          user_id: ticket.owner_id,
          title: "Nouveau creneau propose",
          message: `Le prestataire propose ${new Date(proposedIso).toLocaleString("fr-FR")} pour « ${ticket.title} ».`,
          type: "ticket",
          link: `/tickets/${ticket.id}`,
        },
        {
          user_id: ticket.user_id,
          title: "Nouveau creneau propose",
          message: `Le prestataire propose ${new Date(proposedIso).toLocaleString("fr-FR")} pour « ${ticket.title} ».`,
          type: "ticket",
          link: `/tickets/${ticket.id}`,
        },
      ] as never);
    }

    setProposalSlotId(null);
    setProposalDateTime("");
    toast.success("Nouveau creneau propose et notifications envoyees.");
    await load();
  };

  const moveSlot = async (slotId: string, dayOffset: number, hour: number) => {
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) return;

    const durationMs = new Date(slot.end_at).getTime() - new Date(slot.start_at).getTime();
    const start = toIsoCell(weekStart, dayOffset, hour);
    const end = new Date(new Date(start).getTime() + durationMs).toISOString();

    const { error } = await supabase
      .from("provider_slots")
      .update({ start_at: start, end_at: end })
      .eq("id", slotId);

    if (error) {
      toast.error("Deplacement impossible: " + error.message);
      return;
    }

    if (slot.booked_ticket_id) {
      const ticket = tickets[slot.booked_ticket_id];
      await supabase
        .from("tickets")
        .update({ proposed_scheduled_at: start, status: "reschedule_requested" } as never)
        .eq("id", slot.booked_ticket_id);

      if (ticket) {
        await supabase.from("notifications").insert([
          {
            user_id: ticket.owner_id,
            title: "Creneau deplace par le prestataire",
            message: `Nouveau creneau propose: ${new Date(start).toLocaleString("fr-FR")}.`,
            type: "ticket",
            link: `/tickets/${ticket.id}`,
          },
          {
            user_id: ticket.user_id,
            title: "Creneau deplace par le prestataire",
            message: `Nouveau creneau propose: ${new Date(start).toLocaleString("fr-FR")}.`,
            type: "ticket",
            link: `/tickets/${ticket.id}`,
          },
        ] as never);
      }
    }

    toast.success("Slot deplace.");
    await load();
  };

  const shiftPeriod = (delta: number) => {
    const d = new Date(anchorDate);
    if (view === "week") d.setDate(d.getDate() + delta * 7);
    else d.setMonth(d.getMonth() + delta);
    setAnchorDate(d);
  };

  const slotsByDateKey = useMemo(() => {
    const map: Record<string, ProviderSlot[]> = {};
    for (const slot of slots) {
      const key = new Date(slot.start_at).toLocaleDateString("fr-CA");
      if (!map[key]) map[key] = [];
      map[key].push(slot);
    }
    return map;
  }, [slots]);

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-indigo-700">
            <CalendarRange className="h-3.5 w-3.5" />
            Agenda Master
          </p>
          <h3 className="mt-2 text-lg font-semibold text-slate-900 dark:text-slate-100">Full CRUD semaine/mois + drag and drop</h3>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => shiftPeriod(-1)}>Prec.</Button>
          <Button variant={view === "week" ? "default" : "outline"} onClick={() => setView("week")}>Semaine</Button>
          <Button variant={view === "month" ? "default" : "outline"} onClick={() => setView("month")}>Mois</Button>
          <Button variant="outline" onClick={() => shiftPeriod(1)}>Suiv.</Button>
        </div>
      </div>

      {loading ? <div className="mt-4 h-32 animate-pulse rounded-2xl bg-slate-100" /> : null}

      {!loading && view === "week" ? (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200">
          <div className="min-w-[900px] bg-white">
            <div className="grid grid-cols-8 border-b border-slate-200 bg-slate-50">
              <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Heure</div>
              {weekDays.map((day) => (
                <div key={day.toISOString()} className="px-2 py-2 text-center text-xs font-semibold text-slate-600">
                  {day.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" })}
                </div>
              ))}
            </div>

            {SLOT_HOURS.map((hour) => (
              <div key={hour} className="grid grid-cols-8 border-b border-slate-100 last:border-b-0">
                <div className="px-3 py-2 text-sm font-medium text-slate-700">{String(hour).padStart(2, "0")}:00</div>
                {weekDays.map((_, dayOffset) => {
                  const slot = slotByCell(dayOffset, hour);
                  return (
                    <div
                      key={`${dayOffset}-${hour}`}
                      className="p-1"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={async () => {
                        if (!dragSlotId) return;
                        await moveSlot(dragSlotId, dayOffset, hour);
                        setDragSlotId(null);
                      }}
                    >
                      {!slot ? (
                        <button
                          type="button"
                          onClick={() => void createSlot(dayOffset, hour)}
                          className="w-full rounded-lg border border-dashed border-slate-200 px-2 py-2 text-xs text-slate-400 hover:border-indigo-300 hover:text-indigo-600"
                        >
                          + Slot
                        </button>
                      ) : (
                        <div
                          draggable
                          onDragStart={() => setDragSlotId(slot.id)}
                          className={`rounded-lg border px-2 py-2 text-xs ${slot.is_booked ? "border-amber-300 bg-amber-50" : "border-emerald-300 bg-emerald-50"}`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-slate-700">{slot.is_booked ? "Reserve" : "Libre"}</span>
                            <span className="inline-flex items-center gap-1 text-slate-500"><MoveHorizontal className="h-3 w-3" />Drag</span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-1">
                            <button className="text-rose-600" onClick={() => void deleteSlot(slot)}>
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                            {slot.booked_ticket_id ? (
                              <button
                                className="text-indigo-600"
                                onClick={() => {
                                  setProposalSlotId(slot.id);
                                  setProposalDateTime(slot.start_at.slice(0, 16));
                                }}
                              >
                                Proposer
                              </button>
                            ) : null}
                          </div>
                          {slot.booked_ticket_id ? (
                            <button className="mt-1 w-full rounded bg-rose-100 py-0.5 text-[10px] font-semibold text-rose-700" onClick={() => void cancelMission(slot)}>
                              Annuler mission
                            </button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {!loading && view === "month" ? (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {monthCells.map((day) => {
            const key = day.toLocaleDateString("fr-CA");
            const daySlots = slotsByDateKey[key] ?? [];
            return (
              <div key={key} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                <p className="text-xs font-semibold text-slate-600">{day.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}</p>
                <p className="mt-1 text-lg font-bold text-slate-900">{daySlots.length}</p>
                <p className="text-[11px] text-slate-500">slot(s)</p>
              </div>
            );
          })}
        </div>
      ) : null}

      {proposalSlotId ? (
        <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Proposer un nouvel horaire</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input type="datetime-local" value={proposalDateTime} onChange={(e) => setProposalDateTime(e.target.value)} className="max-w-xs bg-white" />
            <Button onClick={() => void proposeNewSchedule()}>Envoyer proposition</Button>
            <Button variant="outline" onClick={() => setProposalSlotId(null)}>Annuler</Button>
          </div>
          <p className="mt-1 text-xs text-indigo-700">Notification automatique locataire + proprietaire pour validation.</p>
        </div>
      ) : null}

      <div className="mt-3 flex items-center gap-3 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />Clique sur une case vide: creation</span>
        <span className="inline-flex items-center gap-1"><MoveHorizontal className="h-3.5 w-3.5" />Glisser-deposer pour deplacer</span>
        <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />Annuler ou proposer un nouveau rdv</span>
      </div>
    </Card>
  );
}
