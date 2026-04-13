import { useCallback, useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import { DayPicker } from "react-day-picker";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { CalendarDays, CircleDashed, Wallet } from "lucide-react";
import { toast } from "sonner";
import { payTransaction } from "@/lib/payTransaction";

type TransactionRow = {
  id: string;
  booking_id: string;
  type: "loyer" | "acompte" | "caution";
  amount: number;
  status: "pending" | "paid";
  due_date: string;
};

type ProviderEventRow = {
  id: string;
  ticket_id: string;
  title: string;
  start_at: string;
  end_at: string;
  status: "scheduled" | "rescheduled" | "cancelled" | "completed";
  provider_id: string;
};

function isSchemaCompatError(message?: string) {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("does not exist") || normalized.includes("schema cache") || normalized.includes("42p01");
}

function txTone(status: TransactionRow["status"], dueDate: string) {
  if (status === "paid") return "bg-emerald-100 text-emerald-700";
  const overdue = new Date(dueDate) < new Date();
  return overdue ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700";
}

function eventTone(status: ProviderEventRow["status"]) {
  if (status === "completed") return "bg-emerald-100 text-emerald-700";
  if (status === "cancelled") return "bg-rose-100 text-rose-700";
  if (status === "rescheduled") return "bg-amber-100 text-amber-700";
  return "bg-indigo-100 text-indigo-700";
}

export default function RentalExplorerPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [tenantTransactions, setTenantTransactions] = useState<TransactionRow[]>([]);
  const [providerEvents, setProviderEvents] = useState<ProviderEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState<Date>(new Date());
  const [reschedulingEventId, setReschedulingEventId] = useState<string | null>(null);

  const focusDate = selectedDay;

  const rentTransactions = useMemo(
    () => tenantTransactions.filter((transaction) => transaction.type === "loyer"),
    [tenantTransactions],
  );

  const depositTransactions = useMemo(
    () => tenantTransactions.filter((transaction) => transaction.type === "acompte"),
    [tenantTransactions],
  );

  const providerEventsForDay = useMemo(() => {
    return providerEvents.filter((event) => {
      const eventDay = format(parseISO(event.start_at), "yyyy-MM-dd");
      const selectedDayKey = format(focusDate, "yyyy-MM-dd");
      return eventDay === selectedDayKey;
    });
  }, [providerEvents, focusDate]);

  const scheduledDates = useMemo(
    () => providerEvents.filter((event) => event.status === "scheduled").map((event) => parseISO(event.start_at)),
    [providerEvents],
  );

  const rescheduledDates = useMemo(
    () => providerEvents.filter((event) => event.status === "rescheduled").map((event) => parseISO(event.start_at)),
    [providerEvents],
  );

  const completedDates = useMemo(
    () => providerEvents.filter((event) => event.status === "completed").map((event) => parseISO(event.start_at)),
    [providerEvents],
  );

  const cancelledDates = useMemo(
    () => providerEvents.filter((event) => event.status === "cancelled").map((event) => parseISO(event.start_at)),
    [providerEvents],
  );

  const loadTenantPlanning = useCallback(async () => {
    if (!user?.id) {
      setTenantTransactions([]);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const txRes = await (supabase as any)
      .from("transactions")
      .select("id, booking_id, type, amount, status, due_date")
      .order("due_date", { ascending: true });

    if (!txRes.error) {
      setTenantTransactions((txRes.data ?? []) as TransactionRow[]);
    } else if (!isSchemaCompatError(txRes.error.message)) {
      toast.error("Impossible de charger les paiements: " + txRes.error.message);
    }
  }, [user?.id]);

  const loadProviderEvents = useCallback(async () => {
    if (!user?.id) {
      setProviderEvents([]);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from("calendar_events")
      .select("id, ticket_id, title, start_at, end_at, status, provider_id")
      .eq("tenant_id", user.id)
      .order("start_at", { ascending: true });

    if (error) {
      if (!isSchemaCompatError(error.message)) {
        toast.error("Impossible de charger le planning maintenance: " + error.message);
      }
      setProviderEvents([]);
      return;
    }

    setProviderEvents((data ?? []) as ProviderEventRow[]);
  }, [user?.id]);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    await Promise.all([loadTenantPlanning(), loadProviderEvents()]);
    setLoading(false);
  }, [loadTenantPlanning, loadProviderEvents]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`tenant-planning-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => {
        void loadTenantPlanning();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "calendar_events" }, () => {
        void loadProviderEvents();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, loadTenantPlanning, loadProviderEvents]);

  const handleReschedule = async (event: ProviderEventRow) => {
    if (!user?.id) return;

    setReschedulingEventId(event.id);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cancelEventRes = await (supabase as any)
      .from("calendar_events")
      .update({ status: "cancelled" })
      .eq("id", event.id)
      .eq("tenant_id", user.id);

    if (cancelEventRes.error) {
      toast.error("Impossible d'annuler le RDV: " + cancelEventRes.error.message);
      setReschedulingEventId(null);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ticketResetRes = await (supabase as any)
      .from("maintenance_tickets")
      .update({ status: "Ouvert", scheduled_at: null })
      .eq("id", event.ticket_id)
      .eq("tenant_id", user.id);

    if (ticketResetRes.error) {
      toast.error("RDV annulé, mais impossible de réinitialiser le ticket: " + ticketResetRes.error.message);
      setReschedulingEventId(null);
      await loadProviderEvents();
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any)
      .from("provider_slots")
      .update({ is_booked: false, booked_ticket_id: null })
      .eq("booked_ticket_id", event.ticket_id);

    sessionStorage.setItem("activeMaintenanceTicketId", event.ticket_id);

    toast.success("RDV annulé. Choisissez un nouveau prestataire et un nouveau créneau.");
    setReschedulingEventId(null);
    await loadProviderEvents();
    navigate("/tenant/providers/search?flow=bento");
  };

  const handlePay = async (transactionId: string) => {
    const { error } = await payTransaction(transactionId);
    if (error) {
      toast.error("Paiement impossible: " + error.message);
      return;
    }

    toast.success("Paiement enregistré.");
    await loadTenantPlanning();
  };

  if (loading) {
    return (
      <div className="p-4 md:p-8">
        <div className="h-48 animate-pulse rounded-3xl border border-border bg-muted/40" />
      </div>
    );
  }

  return (
    <section className="min-h-[calc(100vh-3.5rem)] space-y-5 overflow-x-hidden bg-slate-50 p-4 dark:bg-slate-900 md:p-8">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">
          <CalendarDays className="h-5 w-5 text-indigo-600" />
          Mon Planning Maintenance
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-300">
          Vue locataire: vous visualisez uniquement vos interventions planifiées. La modification de date annule le RDV actuel et vous oblige à choisir un nouveau prestataire.
        </p>

        <div className="mt-4 grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-indigo-700 dark:border-indigo-700/40 dark:bg-indigo-950/30 dark:text-indigo-300">Indigo: RDV maintenance planifié</div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-700 dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-300">Jaune: RDV replanifié</div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700 dark:border-emerald-700/40 dark:bg-emerald-950/30 dark:text-emerald-300">Vert: Intervention terminée</div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 dark:border-rose-700/40 dark:bg-rose-950/30 dark:text-rose-300">Rouge: RDV annulé</div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
            <DayPicker
              mode="single"
              selected={selectedDay}
              onSelect={(day) => day && setSelectedDay(day)}
              showOutsideDays
              locale={fr}
              className="min-w-[18rem] p-3 text-slate-900 dark:text-slate-100"
              classNames={{
                month: "w-full",
                caption: "mb-3 flex items-center justify-between text-sm font-semibold text-slate-900 dark:text-slate-100",
                nav_button: "h-8 w-8 rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700",
                table: "w-full border-collapse",
                head_cell: "py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400",
                cell: "p-1 text-center",
                day: "h-9 w-9 rounded-full text-sm text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-400 dark:text-slate-200 dark:hover:bg-slate-700",
                day_selected: "bg-indigo-600 text-white hover:bg-indigo-600 dark:bg-indigo-500 dark:text-white dark:hover:bg-indigo-500",
                day_today: "border border-indigo-200 text-indigo-700 dark:border-indigo-500/50 dark:text-indigo-300",
                day_outside: "text-slate-300 dark:text-slate-600",
              }}
              modifiers={{
                scheduled: scheduledDates,
                rescheduled: rescheduledDates,
                completed: completedDates,
                cancelled: cancelledDates,
              }}
              modifiersClassNames={{
                scheduled: "rdp-day_provider",
                rescheduled: "rdp-day_rescheduled",
                completed: "rdp-day_completed",
                cancelled: "rdp-day_cancelled",
              }}
            />
            <style>{`
              .rdp-day_provider { background: #e0e7ff; color: #4338ca; border-radius: 9999px; }
              .rdp-day_rescheduled { background: #fef3c7; color: #b45309; border-radius: 9999px; }
              .rdp-day_completed { background: #dcfce7; color: #047857; border-radius: 9999px; }
              .rdp-day_cancelled { background: #ffe4e6; color: #be123c; border-radius: 9999px; }
              .dark .rdp-day_provider { background: rgba(79, 70, 229, 0.28); color: #c7d2fe; }
              .dark .rdp-day_rescheduled { background: rgba(217, 119, 6, 0.28); color: #fde68a; }
              .dark .rdp-day_completed { background: rgba(5, 150, 105, 0.28); color: #a7f3d0; }
              .dark .rdp-day_cancelled { background: rgba(225, 29, 72, 0.28); color: #fecdd3; }
            `}</style>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Interventions du {format(focusDate, "dd MMM yyyy", { locale: fr })}
            </h2>
            <div className="mt-3 space-y-2">
              {providerEventsForDay.length === 0 ? (
                <>
                  <p className="text-sm text-slate-500 dark:text-slate-300">Aucune intervention planifiée ce jour.</p>
                  <Button type="button" variant="outline" className="rounded-xl" onClick={() => navigate("/tenant/providers/search")}>
                    Choisir un prestataire
                  </Button>
                </>
              ) : (
                providerEventsForDay.map((event) => (
                  <div key={event.id} className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-900/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100">RDV Maintenance</p>
                      <Badge className={`rounded-full ${eventTone(event.status)}`}>{event.status}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Heure: {format(parseISO(event.start_at), "HH:mm", { locale: fr })} - {format(parseISO(event.end_at), "HH:mm", { locale: fr })}
                    </p>
                    {event.status !== "cancelled" && event.status !== "completed" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-3 rounded-xl"
                        onClick={() => void handleReschedule(event)}
                        disabled={reschedulingEventId === event.id}
                      >
                        {reschedulingEventId === event.id ? "Annulation..." : "Modifier la date"}
                      </Button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">Loyers</h2>
          </div>
          <div className="mt-3 space-y-2">
            {rentTransactions.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-300">Aucun loyer en attente.</p>
            ) : (
              rentTransactions.slice(0, 6).map((transaction) => (
                <div key={transaction.id} className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium capitalize text-slate-800 dark:text-slate-100">Loyer</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Échéance: {format(parseISO(transaction.due_date), "dd/MM/yyyy")}</p>
                    </div>
                    <Badge className={`rounded-full ${txTone(transaction.status, transaction.due_date)}`}>
                      {transaction.status === "paid" ? "Payé" : "À payer"}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{Number(transaction.amount).toFixed(2)} EUR</p>
                    {transaction.status === "pending" ? (
                      <Button type="button" size="sm" className="h-8 rounded-xl" onClick={() => void handlePay(transaction.id)}>
                        Payer
                      </Button>
                    ) : (
                      <CircleDashed className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">Acomptes</h2>
          </div>
          <div className="mt-3 space-y-2">
            {depositTransactions.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-300">Aucun acompte en attente.</p>
            ) : (
              depositTransactions.slice(0, 6).map((transaction) => (
                <div key={transaction.id} className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium capitalize text-slate-800 dark:text-slate-100">Acompte</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Échéance: {format(parseISO(transaction.due_date), "dd/MM/yyyy")}</p>
                    </div>
                    <Badge className={`rounded-full ${txTone(transaction.status, transaction.due_date)}`}>
                      {transaction.status === "paid" ? "Payé" : "À payer"}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{Number(transaction.amount).toFixed(2)} EUR</p>
                    {transaction.status === "pending" ? (
                      <Button type="button" size="sm" className="h-8 rounded-xl" onClick={() => void handlePay(transaction.id)}>
                        Payer
                      </Button>
                    ) : (
                      <CircleDashed className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </section>
  );
}
