import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Clock3, Plus } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type AvailabilitySlot = {
  id: string;
  provider_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_recurring: boolean;
};

const WEEK_DAYS = [
  { value: 1, label: "Lun" },
  { value: 2, label: "Mar" },
  { value: 3, label: "Mer" },
  { value: 4, label: "Jeu" },
  { value: 5, label: "Ven" },
  { value: 6, label: "Sam" },
  { value: 0, label: "Dim" },
];

const HOUR_SLOTS = ["08:00", "09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00", "18:00"];

const toEndTime = (start: string) => {
  const [hourStr, minuteStr] = start.split(":");
  const hour = Number(hourStr);
  const next = Math.min(23, hour + 1);
  return `${String(next).padStart(2, "0")}:${minuteStr}:00`;
};

export default function ProviderCalendar() {
  const { user, profile } = useAuth();
  const [selectedDay, setSelectedDay] = useState<number>(new Date().getDay());
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [availabilityMissing, setAvailabilityMissing] = useState(false);

  const rawRole = profile?.role as unknown as string | undefined;
  const canManageCalendar = profile?.role_text === "provider" || rawRole === "provider";

  const daySlots = useMemo(
    () => slots.filter((slot) => slot.day_of_week === selectedDay).sort((a, b) => a.start_time.localeCompare(b.start_time)),
    [selectedDay, slots]
  );

  const refreshSlots = useCallback(async () => {
    if (!user?.id || !canManageCalendar) {
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from("provider_availability")
      .select("id, provider_id, day_of_week, start_time, end_time, is_recurring")
      .eq("provider_id", user.id)
      .order("day_of_week", { ascending: true })
      .order("start_time", { ascending: true });

    if (error) {
      if (error.message.includes("provider_availability")) {
        setAvailabilityMissing(true);
        toast.error("Le planning prestataire n'est pas encore active en base. Appliquez les migrations Supabase.");
      } else {
        toast.error("Impossible de charger vos disponibilites: " + error.message);
      }
      setSlots([]);
      setLoading(false);
      return;
    }

    setAvailabilityMissing(false);
    setSlots((data ?? []) as AvailabilitySlot[]);
    setLoading(false);
  }, [canManageCalendar, user?.id]);

  useEffect(() => {
    refreshSlots();
  }, [refreshSlots]);

  const hasSlot = (dayOfWeek: number, startTime: string) =>
    slots.some((slot) => slot.day_of_week === dayOfWeek && slot.start_time.slice(0, 5) === startTime);

  const handleToggleSlot = async (dayOfWeek: number, startTime: string) => {
    if (!user?.id) return;

    const key = `${dayOfWeek}-${startTime}`;
    setSavingKey(key);

    const existing = slots.find((slot) => slot.day_of_week === dayOfWeek && slot.start_time.slice(0, 5) === startTime);

    if (existing) {
      const { error } = await supabase.from("provider_availability").delete().eq("id", existing.id);
      if (error) {
        if (error.message.includes("provider_availability")) {
          setAvailabilityMissing(true);
        }
        toast.error("Suppression impossible: " + error.message);
      } else {
        toast.success("Créneau fermé.");
        await refreshSlots();
      }
      setSavingKey(null);
      return;
    }

    const payload = {
      provider_id: user.id,
      day_of_week: dayOfWeek,
      start_time: `${startTime}:00`,
      end_time: toEndTime(startTime),
      is_recurring: true,
    };

    const { error } = await supabase.from("provider_availability").insert(payload);

    if (error) {
      if (error.message.includes("provider_availability")) {
        setAvailabilityMissing(true);
      }
      toast.error("Création impossible: " + error.message);
      setSavingKey(null);
      return;
    }

    toast.success("Créneau ouvert.");
    await refreshSlots();
    setSavingKey(null);
  };

  if (!canManageCalendar) {
    return null;
  }

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-amber-500" />
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Mon calendrier de disponibilités</h2>
        </div>
        <Badge className="border-amber-200 bg-amber-50 text-amber-700">Pure Light</Badge>
      </div>

      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Vue hebdomadaire intelligente: ouvrez ou fermez vos slots en 1 clic, visibles par les locataires lors de la réservation.
      </p>

      {availabilityMissing ? (
        <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          La table planning provider_availability est absente de la base cible. Lancez les migrations Supabase pour activer l'agenda.
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2 md:hidden">
        {WEEK_DAYS.map((day) => (
          <Button
            key={day.value}
            type="button"
            variant={selectedDay === day.value ? "default" : "outline"}
            onClick={() => setSelectedDay(day.value)}
            className={selectedDay === day.value ? "bg-amber-500 text-white hover:bg-amber-600" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}
          >
            {day.label}
          </Button>
        ))}
      </div>

      <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 md:hidden">
        {loading
          ? [1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />)
          : HOUR_SLOTS.map((hour) => {
              const active = !!daySlots.find((slot) => slot.start_time.slice(0, 5) === hour);
              const actionKey = `${selectedDay}-${hour}`;
              return (
                <button
                  key={hour}
                  type="button"
                  onClick={() => handleToggleSlot(selectedDay, hour)}
                  disabled={savingKey === actionKey}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition-colors ${
                    active
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <Clock3 className="h-4 w-4" />
                    {hour}
                  </span>
                  <span className="text-xs font-semibold">{savingKey === actionKey ? "..." : active ? "Ouvert" : "Fermé"}</span>
                </button>
              );
            })}
      </div>

      <div className="mt-5 hidden overflow-x-auto rounded-2xl border border-slate-200 md:block">
        <div className="min-w-[860px] bg-white">
          <div className="grid grid-cols-8 border-b border-slate-200 bg-slate-50">
            <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Heure</div>
            {WEEK_DAYS.map((day) => (
              <div key={day.value} className="px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
                {day.label}
              </div>
            ))}
          </div>

          {HOUR_SLOTS.map((hour) => (
            <div key={hour} className="grid grid-cols-8 border-b border-slate-100 last:border-b-0">
              <div className="px-3 py-3 text-sm font-medium text-slate-700">{hour}</div>
              {WEEK_DAYS.map((day) => {
                const active = hasSlot(day.value, hour);
                const actionKey = `${day.value}-${hour}`;
                return (
                  <button
                    key={`${day.value}-${hour}`}
                    type="button"
                    onClick={() => handleToggleSlot(day.value, hour)}
                    disabled={savingKey === actionKey || loading}
                    className={`m-1 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? "border-amber-300 bg-amber-100 text-amber-800"
                        : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100"
                    }`}
                  >
                    {savingKey === actionKey ? "..." : active ? "Ouvert" : "Ferme"}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50 p-3">
        <p className="text-xs text-slate-600">
          <Plus className="mr-1 inline-block h-3.5 w-3.5 text-amber-500" />
          Créneaux actifs cette journée: <span className="font-semibold text-slate-800">{daySlots.length}</span>
        </p>
      </div>
    </Card>
  );
}
