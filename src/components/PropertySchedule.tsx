import { useCallback, useEffect, useMemo, useState } from "react";
import { format, parseISO, addMonths } from "date-fns";
import { fr } from "date-fns/locale";
import { DayPicker } from "react-day-picker";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CalendarDays, Euro, Wrench, Home } from "lucide-react";

type ActiveApplication = {
  id: string;
  entry_date: string;
  duration_months: number;
  status: string;
};

type UpcomingTransaction = {
  id: string;
  type: string;
  amount: number;
  status: "pending" | "paid";
  due_date: string;
};

type CalendarEventRow = {
  id: string;
  start_at: string;
  end_at: string;
  status: string;
  title: string | null;
};

interface PropertyScheduleProps {
  tenantId: string;
  propertyId?: string | null;
}

export default function PropertySchedule({ tenantId, propertyId }: PropertyScheduleProps) {
  const [application, setApplication] = useState<ActiveApplication | null>(null);
  const [transactions, setTransactions] = useState<UpcomingTransaction[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState<Date>(new Date());

  const loadData = useCallback(async () => {
    setLoading(true);

    // 1. Active lease application (lease_signed)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const appRes = await (supabase as any)
      .from("applications")
      .select("id, entry_date, duration_months, status")
      .eq("tenant_id", tenantId)
      .eq("status", "lease_signed")
      .maybeSingle();

    if (appRes.data) {
      setApplication(appRes.data as ActiveApplication);
    }

    // 2. Upcoming transactions (loyer / acompte) — via bookings tied to this tenant
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bookingsRes = await (supabase as any)
      .from("bookings")
      .select("id")
      .eq("tenant_user_id", tenantId)
      .in("status", ["requested", "confirmed"]);

    if (!bookingsRes.error && bookingsRes.data?.length > 0) {
      const bookingIds = (bookingsRes.data as Array<{ id: string }>).map((b) => b.id);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const txRes = await (supabase as any)
        .from("transactions")
        .select("id, type, amount, status, due_date")
        .in("booking_id", bookingIds)
        .eq("status", "pending")
        .gte("due_date", new Date().toISOString())
        .order("due_date", { ascending: true })
        .limit(12);
      if (!txRes.error) {
        setTransactions((txRes.data ?? []) as UpcomingTransaction[]);
      }
    }

    // 3. Upcoming calendar events (maintenance)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const eventsRes = await (supabase as any)
      .from("calendar_events")
      .select("id, start_at, end_at, status, title")
      .eq("tenant_id", tenantId)
      .gte("start_at", new Date().toISOString())
      .order("start_at", { ascending: true })
      .limit(20);

    if (!eventsRes.error) {
      setCalendarEvents((eventsRes.data ?? []) as CalendarEventRow[]);
    }

    setLoading(false);
  }, [tenantId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Compute lease start / end dates
  const leaseStart = useMemo(() => {
    if (!application) return null;
    return parseISO(application.entry_date);
  }, [application]);

  const leaseEnd = useMemo(() => {
    if (!leaseStart || !application) return null;
    return addMonths(leaseStart, application.duration_months);
  }, [leaseStart, application]);

  // Dates with upcoming rent
  const rentDueDates = useMemo(
    () => transactions.map((tx) => parseISO(tx.due_date)),
    [transactions],
  );

  // Dates with maintenance events
  const maintenanceDates = useMemo(
    () => calendarEvents.map((e) => parseISO(e.start_at)),
    [calendarEvents],
  );

  // Events on the selected day
  const selectedDayStr = format(selectedDay, "yyyy-MM-dd");

  const txForDay = transactions.filter(
    (tx) => format(parseISO(tx.due_date), "yyyy-MM-dd") === selectedDayStr,
  );

  const eventsForDay = calendarEvents.filter(
    (e) => format(parseISO(e.start_at), "yyyy-MM-dd") === selectedDayStr,
  );

  if (loading) {
    return (
      <div className="h-48 animate-pulse rounded-3xl bg-muted/40" />
    );
  }

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      {/* Header */}
      <div className="mb-4 flex items-center gap-2">
        <CalendarDays className="h-4 w-4 text-sky-500" />
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Mon Planning
        </span>
      </div>

      {/* Bail period banner */}
      {leaseStart && leaseEnd ? (
        <div className="mb-4 rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 dark:bg-sky-950/30 dark:border-sky-800">
          <div className="flex items-center gap-2 mb-1">
            <Home className="h-3.5 w-3.5 text-sky-600" />
            <span className="text-xs font-semibold text-sky-700 dark:text-sky-300">Période du bail</span>
          </div>
          <p className="text-sm font-medium text-sky-900 dark:text-sky-100">
            {format(leaseStart, "dd MMM yyyy", { locale: fr })} → {format(leaseEnd, "dd MMM yyyy", { locale: fr })}
          </p>
          <p className="text-xs text-sky-600 dark:text-sky-400 mt-0.5">
            {application!.duration_months} mois
          </p>
        </div>
      ) : (
        <div className="mb-4 rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 dark:bg-slate-800/40 dark:border-slate-700">
          <p className="text-sm text-slate-500 dark:text-slate-400">Aucun bail actif pour le moment.</p>
        </div>
      )}

      {/* Calendar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <DayPicker
          mode="single"
          selected={selectedDay}
          onSelect={(d) => d && setSelectedDay(d)}
          locale={fr}
          showOutsideDays
          modifiers={{
            leasePeriod: leaseStart && leaseEnd
              ? (date) => date >= leaseStart! && date <= leaseEnd!
              : [],
            rentDue: rentDueDates,
            maintenance: maintenanceDates,
          }}
          modifiersClassNames={{
            leasePeriod: "rdp-day_lease",
            rentDue: "rdp-day_rent",
            maintenance: "rdp-day_maintenance",
          }}
        />
        <style>{`
          .rdp-day_lease { background: #e0f2fe; border-radius: 0; }
          .rdp-day_rent { background: #dcfce7; color: #15803d; border-radius: 9999px; font-weight: 700; }
          .rdp-day_maintenance { background: #fef3c7; color: #b45309; border-radius: 9999px; font-weight: 700; }
        `}</style>
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        {leaseStart && (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-sky-700">
            <span className="h-2 w-2 rounded-sm bg-sky-200 inline-block" />
            Période bail
          </span>
        )}
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700">
          <Euro className="h-3 w-3" />
          Loyer dû
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-700">
          <Wrench className="h-3 w-3" />
          Maintenance
        </span>
      </div>

      {/* Day detail panel */}
      {(txForDay.length > 0 || eventsForDay.length > 0) && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {format(selectedDay, "dd MMMM yyyy", { locale: fr })}
          </p>

          {txForDay.map((tx) => (
            <div
              key={tx.id}
              className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-800 dark:bg-emerald-950/20"
            >
              <div className="flex items-center gap-2">
                <Euro className="h-4 w-4 text-emerald-600" />
                <span className="text-sm font-medium capitalize text-slate-800 dark:text-slate-200">{tx.type}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-700 dark:text-slate-300">
                  {Number(tx.amount).toFixed(2)} €
                </span>
                <Badge className="rounded-full bg-amber-100 text-amber-700 text-xs">À payer</Badge>
              </div>
            </div>
          ))}

          {eventsForDay.map((ev) => (
            <div
              key={ev.id}
              className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-800 dark:bg-amber-950/20"
            >
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-amber-600" />
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {ev.title ?? "Intervention de maintenance"}
                </span>
              </div>
              <span className="text-xs text-slate-500">
                {format(parseISO(ev.start_at), "HH:mm", { locale: fr })}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
