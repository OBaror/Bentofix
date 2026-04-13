import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  ArrowDownRight,
  ArrowUpRight,
  CircleAlert,
  Euro,
  Landmark,
  Wallet,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import {
  type FinanceTransactionRow,
  buildFinanceBreakdown,
  buildFinanceSeries,
  finalizeFinanceSummary,
  formatEuro,
  getFinanceStatusLabel,
  getFinanceTypeLabel,
  getTransactionSignedAmount,
  getWalletTone,
  summarizeFinanceTransactions,
} from "@/lib/finance";

type BookingLite = {
  id: string;
  owner_id: string;
  tenant_user_id: string;
  property_id: string;
};

type PropertyLite = {
  id: string;
  title: string | null;
};

type OwnerTransactionUpdateClient = {
  from: (table: "transactions") => {
    update: (payload: Record<string, unknown>) => {
      eq: (column: "id", value: string) => {
        eq: (column: "owner_id", value: string) => Promise<{ error: { message?: string } | null }>;
      };
    };
  };
};

const PIE_COLORS = ["#0f766e", "#2563eb", "#d97706", "#dc2626", "#7c3aed", "#475569"];

function isOverdue(transaction: FinanceTransactionRow) {
  return transaction.status === "pending" && new Date(transaction.due_date) < new Date();
}

function hasMissingTableError(message: string, table: "bookings" | "transactions" | "user_subscriptions") {
  const normalized = message.toLowerCase();
  return normalized.includes("schema cache") && normalized.includes(table);
}

function hasMissingTransactionColumnError(message: string, column: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("transactions") && normalized.includes(column.toLowerCase()) && normalized.includes("does not exist");
}

function normalizeTransactionRows(
  rows: Array<Record<string, unknown>>,
  missingColumns: string[],
) {
  return rows.map((row) => {
    const normalizedRow = { ...row };

    for (const column of missingColumns) {
      normalizedRow[column] = null;
    }

    return normalizedRow;
  });
}

function FinanceTooltip({ active, payload, label }: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-lg">
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{label}</p>
      <div className="space-y-1.5 text-sm">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="text-slate-600">{entry.name}</span>
            <span className="font-semibold" style={{ color: entry.color }}>{formatEuro(Number(entry.value || 0))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OwnerRevenusPage() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState<BookingLite[]>([]);
  const [transactions, setTransactions] = useState<FinanceTransactionRow[]>([]);
  const [properties, setProperties] = useState<Record<string, PropertyLite>>({});
  const [loading, setLoading] = useState(true);
  const [revenusTableUnavailable, setRevenusTableUnavailable] = useState(false);
  const [walletTone, setWalletTone] = useState<"income" | "expense" | null>(null);
  const [confirmingTransactionId, setConfirmingTransactionId] = useState<string | null>(null);
  const previousBalance = useRef<number | null>(null);

  const loadData = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);

    const propertyRes = await supabase.from("properties").select("id, title").eq("owner_id", user.id);
    if (propertyRes.error) {
      toast.error("Impossible de charger les biens: " + propertyRes.error.message);
      setLoading(false);
      return;
    }

    const propertyRows = (propertyRes.data ?? []) as PropertyLite[];
    setProperties(Object.fromEntries(propertyRows.map((propertyRow) => [propertyRow.id, propertyRow])));

    const bookingRes = await (supabase as unknown as {
      from: (table: string) => {
        select: (columns: string) => {
          eq: (column: string, value: string) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
        };
      };
    })
      .from("bookings")
      .select("id, owner_id, tenant_user_id, property_id")
      .eq("owner_id", user.id);

    if (bookingRes.error) {
      if (hasMissingTableError(bookingRes.error.message, "bookings")) {
        setRevenusTableUnavailable(true);
        setBookings([]);
        setTransactions([]);
        setLoading(false);
        return;
      }

      toast.error("Impossible de charger les reservations: " + bookingRes.error.message);
      setLoading(false);
      return;
    }

    const ownerBookings = (bookingRes.data ?? []) as BookingLite[];
    setBookings(ownerBookings);

    const bookingIds = ownerBookings.map((booking) => booking.id);
    const requiredTransactionColumns = [
      "id",
      "booking_id",
      "owner_id",
      "provider_id",
      "property_id",
      "external_reference",
      "type",
      "amount",
      "commission_amount",
      "status",
      "due_date",
      "paid_at",
      "created_at",
      "source",
      "description",
      "metadata",
    ];
    const optionalTransactionColumns = ["invoice_id", "user_subscription_id", "user_id"];

    const selectTransactions = async (scope: "owner" | "legacy") => {
      const loadWithColumns = async (columns: string, includeUserScope: boolean) => {
        if (scope === "owner") {
          if (includeUserScope) {
            return await (supabase as unknown as {
              from: (table: string) => {
                select: (selectedColumns: string) => {
                  or: (filter: string) => {
                    order: (column: string, options: { ascending: boolean }) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
                  };
                };
              };
            })
              .from("transactions")
              .select(columns)
              .or(`owner_id.eq.${user.id},user_id.eq.${user.id}`)
              .order("created_at", { ascending: false });
          }

          return await (supabase as unknown as {
            from: (table: string) => {
              select: (selectedColumns: string) => {
                eq: (filterColumn: string, filterValue: string) => {
                  order: (column: string, options: { ascending: boolean }) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
                };
              };
            };
          })
            .from("transactions")
            .select(columns)
            .eq("owner_id", user.id)
            .order("created_at", { ascending: false });
        }

        return await (supabase as unknown as {
          from: (table: string) => {
            select: (selectedColumns: string) => {
              in: (column: string, values: string[]) => {
                order: (column: string, options: { ascending: boolean }) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
              };
            };
          };
        })
          .from("transactions")
          .select(columns)
          .in("booking_id", bookingIds)
          .order("created_at", { ascending: false });
      };

      let activeOptionalColumns = [...optionalTransactionColumns];
      const missingColumns: string[] = [];

      while (true) {
        const selectedColumns = [...requiredTransactionColumns, ...activeOptionalColumns].join(", ");
        const includeUserScope = activeOptionalColumns.includes("user_id");
        const result = await loadWithColumns(selectedColumns, includeUserScope);

        if (!result.error) {
          const normalized = normalizeTransactionRows(
            ((result.data ?? []) as Array<Record<string, unknown>>),
            missingColumns,
          );

          return { data: normalized, error: null };
        }

        const missingColumn = activeOptionalColumns.find((column) =>
          hasMissingTransactionColumnError(result.error.message, column),
        );

        if (!missingColumn) {
          return { data: result.data, error: result.error };
        }

        activeOptionalColumns = activeOptionalColumns.filter((column) => column !== missingColumn);
        missingColumns.push(missingColumn);
      }
    };

    let ownerScopedTransactions: FinanceTransactionRow[] = [];
    const ownerScopedRes = await selectTransactions("owner");

    if (!ownerScopedRes.error) {
      ownerScopedTransactions = (ownerScopedRes.data ?? []) as FinanceTransactionRow[];
    } else if (hasMissingTableError(ownerScopedRes.error.message, "transactions")) {
      setRevenusTableUnavailable(true);
      setTransactions([]);
      setLoading(false);
      return;
    }

    let legacyTransactions: FinanceTransactionRow[] = [];
    if (bookingIds.length > 0) {
      const legacyRes = await selectTransactions("legacy");

      if (!legacyRes.error) {
        legacyTransactions = (legacyRes.data ?? []) as FinanceTransactionRow[];
      } else if (hasMissingTableError(legacyRes.error.message, "transactions")) {
        setRevenusTableUnavailable(true);
        setTransactions([]);
        setLoading(false);
        return;
      } else {
        toast.error("Impossible de charger les transactions: " + legacyRes.error.message);
      }
    }

    const mergedTransactions = Array.from(
      new Map(
        [...ownerScopedTransactions, ...legacyTransactions].map((transaction) => [transaction.id, transaction]),
      ).values(),
    );

    setRevenusTableUnavailable(false);
    setTransactions(mergedTransactions);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!user?.id || revenusTableUnavailable) return;

    const transactionsChannel = supabase
      .channel(`owner-revenus-transactions-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => {
        void loadData();
      })
      .subscribe();

    const subscriptionChannel = supabase
      .channel(`owner-revenus-subscriptions-${user.id}`);

    return () => {
      void supabase.removeChannel(transactionsChannel);
      void supabase.removeChannel(subscriptionChannel);
    };
  }, [user?.id, revenusTableUnavailable, loadData]);

  const bookingById = useMemo(() => Object.fromEntries(bookings.map((booking) => [booking.id, booking])), [bookings]);
  const summary = useMemo(() => finalizeFinanceSummary(summarizeFinanceTransactions(transactions, "owner")), [transactions]);
  const financeSeries = useMemo(() => buildFinanceSeries(transactions, "owner"), [transactions]);
  const breakdown = useMemo(() => buildFinanceBreakdown(transactions, "owner"), [transactions]);

  useEffect(() => {
    const tone = getWalletTone(summary.balance, previousBalance.current);
    previousBalance.current = summary.balance;

    if (!tone) return;

    setWalletTone(tone);
    const timeoutId = window.setTimeout(() => setWalletTone(null), 1400);
    return () => window.clearTimeout(timeoutId);
  }, [summary.balance]);

  const handleConfirmReceipt = async (transaction: FinanceTransactionRow) => {
    if (!user?.id) {
      return;
    }

    const paidAt = new Date().toISOString();
    setConfirmingTransactionId(transaction.id);
    const transactionClient = supabase as unknown as OwnerTransactionUpdateClient;

    const { error } = await transactionClient
      .from("transactions")
      .update({
        status: "paid",
        paid_at: paidAt,
        metadata: {
          ...(transaction.metadata ?? {}),
          owner_receipt_confirmed_at: paidAt,
          owner_receipt_confirmed_by: user.id,
        },
      })
      .eq("id", transaction.id)
      .eq("owner_id", user.id);

    if (error) {
      toast.error("Impossible de confirmer la réception: " + error.message);
      setConfirmingTransactionId(null);
      return;
    }

    setTransactions((prev) => prev.map((currentTransaction) => currentTransaction.id === transaction.id ? {
      ...currentTransaction,
      status: "paid",
      paid_at: paidAt,
      metadata: {
        ...(currentTransaction.metadata ?? {}),
        owner_receipt_confirmed_at: paidAt,
        owner_receipt_confirmed_by: user.id,
      },
    } : currentTransaction));
    toast.success("Réception confirmée. Le montant rejoint maintenant vos encaissements.");
    setConfirmingTransactionId(null);
  };

  if (loading) {
    return (
      <div className="p-4 md:p-8">
        <div className="h-40 animate-pulse rounded-3xl border border-border bg-muted/40" />
      </div>
    );
  }

  if (revenusTableUnavailable) {
    return (
      <section className="space-y-6 p-4 md:p-8">
        <Card className="rounded-3xl border border-amber-200 bg-amber-50 p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">Revenus</p>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">Module financier en attente de synchronisation</h1>
          <p className="mt-1 text-sm text-slate-700">
            Les tables bookings/transactions ne sont pas encore disponibles dans cette base. Appliquez les
            dernieres migrations Supabase puis rechargez la page.
          </p>
        </Card>
      </section>
    );
  }

  return (
    <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
      <div>
        <Card className={`overflow-hidden rounded-[2rem] border p-6 shadow-sm transition-all duration-500 ${
          walletTone === "income"
            ? "border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-emerald-100 shadow-emerald-100 dark:border-emerald-500/20 dark:from-[#0a1c18] dark:via-[#08131e] dark:to-[#0e261d] dark:text-emerald-50"
            : walletTone === "expense"
            ? "border-rose-200 bg-gradient-to-br from-rose-50 via-white to-rose-100 shadow-rose-100 dark:border-rose-500/20 dark:from-[#1b1118] dark:via-[#10131f] dark:to-[#2a161d] dark:text-rose-50"
            : "border-slate-200 bg-gradient-to-br from-slate-50 via-white to-emerald-50 text-slate-950 dark:border-slate-800 dark:from-slate-950 dark:via-slate-900 dark:to-emerald-950 dark:text-white"
        }`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] ${
                walletTone
                  ? "bg-white/80 text-slate-800 dark:bg-white/10 dark:text-slate-100"
                  : "border border-emerald-200 bg-white/80 text-emerald-700 dark:border-white/10 dark:bg-white/10 dark:text-emerald-100"
              }`}>
                <Landmark className="h-3.5 w-3.5" />
                Revenus proprietaire
              </div>
              <h1 className={`mt-4 text-3xl font-semibold ${walletTone ? "text-slate-900" : "text-slate-900 dark:text-white"}`}>
                Cashflow du patrimoine
              </h1>
              <p className={`mt-2 max-w-2xl text-sm ${walletTone ? "text-slate-600" : "text-slate-600 dark:text-slate-300"}`}>
                Suivez les encaissements, depenses, commissions et transactions financieres de votre parc sans melanger
                cette vue avec les statistiques d'exploitation.
              </p>
            </div>

            <div className={`rounded-[1.75rem] border px-5 py-4 ${walletTone ? "border-slate-200 bg-white dark:border-white/10 dark:bg-white/10" : "border-slate-200 bg-white/80 dark:border-white/10 dark:bg-white/5"}`}>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-500">
                <Wallet className="h-4 w-4" />
                Wallet net
              </div>
              <p className={`mt-3 text-4xl font-semibold ${walletTone ? "text-slate-950" : "text-slate-950 dark:text-white"}`}>{formatEuro(summary.balance)}</p>
              <div className={`mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
                walletTone === "expense" ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"
              }`}>
                {walletTone === "expense" ? <ArrowDownRight className="h-3.5 w-3.5" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
                {walletTone === "expense" ? "Sortie detectee" : "Flux positif detecte"}
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-3 md:grid-cols-4">
            <div className={`rounded-2xl border px-4 py-3 ${walletTone ? "border-slate-200 bg-white dark:border-white/10 dark:bg-white/10" : "border-slate-200 bg-white/75 dark:border-white/10 dark:bg-white/5"}`}>
              <p className="text-xs uppercase tracking-[0.18em] text-emerald-500">Encaisse</p>
              <p className={`mt-2 text-2xl font-semibold ${walletTone ? "text-slate-900" : "text-slate-900 dark:text-white"}`}>{formatEuro(summary.income)}</p>
            </div>
            <div className={`rounded-2xl border px-4 py-3 ${walletTone ? "border-slate-200 bg-white dark:border-white/10 dark:bg-white/10" : "border-slate-200 bg-white/75 dark:border-white/10 dark:bg-white/5"}`}>
              <p className="text-xs uppercase tracking-[0.18em] text-rose-500">Maintenance</p>
              <p className={`mt-2 text-2xl font-semibold ${walletTone ? "text-slate-900" : "text-slate-900 dark:text-white"}`}>{formatEuro(summary.expenses)}</p>
            </div>
            <div className={`rounded-2xl border px-4 py-3 ${walletTone ? "border-slate-200 bg-white dark:border-white/10 dark:bg-white/10" : "border-slate-200 bg-white/75 dark:border-white/10 dark:bg-white/5"}`}>
              <p className="text-xs uppercase tracking-[0.18em] text-amber-500">Commission 3%</p>
              <p className={`mt-2 text-2xl font-semibold ${walletTone ? "text-slate-900" : "text-slate-900 dark:text-white"}`}>{formatEuro(summary.commission)}</p>
            </div>
            <div className={`rounded-2xl border px-4 py-3 ${walletTone ? "border-slate-200 bg-white dark:border-white/10 dark:bg-white/10" : "border-slate-200 bg-white/75 dark:border-white/10 dark:bg-white/5"}`}>
              <p className="text-xs uppercase tracking-[0.18em] text-sky-500">En attente</p>
              <p className={`mt-2 text-2xl font-semibold ${walletTone ? "text-slate-900" : "text-slate-900 dark:text-white"}`}>{formatEuro(summary.pending)}</p>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <Card className="rounded-[2rem] border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Performance financière</p>
              <h2 className="mt-2 text-lg font-semibold text-slate-900">Revenus, depenses et net</h2>
            </div>
            <Euro className="h-5 w-5 text-emerald-500" />
          </div>
          <div className="mt-5 h-80">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={financeSeries}>
                <defs>
                  <linearGradient id="incomeArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="expenseArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#dc2626" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#dc2626" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 11 }} />
                <Tooltip content={<FinanceTooltip />} />
                <Area type="monotone" dataKey="income" name="Encaissements" stroke="#059669" fill="url(#incomeArea)" strokeWidth={2.5} />
                <Area type="monotone" dataKey="expenses" name="Depenses" stroke="#dc2626" fill="url(#expenseArea)" strokeWidth={2.2} />
                <Area type="monotone" dataKey="net" name="Net" stroke="#0f172a" fill="transparent" strokeWidth={2.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="rounded-[2rem] border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Repartition</p>
              <h2 className="mt-2 text-lg font-semibold text-slate-900">Sources du wallet</h2>
            </div>
            <Wrench className="h-5 w-5 text-slate-400" />
          </div>
          <div className="mt-5 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={breakdown} dataKey="value" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={3}>
                  {breakdown.map((entry, index) => (
                    <Cell key={entry.name} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: number) => formatEuro(Number(value))} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid gap-2">
            {breakdown.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
                Aucune transaction payee a ventiler pour le moment.
              </p>
            ) : (
              breakdown.map((entry, index) => (
                <div key={entry.name} className="flex items-center justify-between rounded-2xl bg-muted/40 px-4 py-3 text-sm">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: PIE_COLORS[index % PIE_COLORS.length] }} />
                    {entry.name}
                  </div>
                  <span className="font-semibold text-slate-900">{formatEuro(entry.value)}</span>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <Card className="rounded-[2rem] border border-border bg-card p-5 text-card-foreground shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Ledger</p>
            <h2 className="mt-2 text-lg font-semibold text-slate-900">Transactions consolidees</h2>
          </div>
          <Badge variant="outline" className="rounded-full border-border bg-muted/40 text-muted-foreground">
            {transactions.length} operation{transactions.length > 1 ? "s" : ""}
          </Badge>
        </div>

        <div className="mt-5 space-y-3">
          {transactions.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
              Aucune transaction finance n'a encore ete synchronisee.
            </p>
          ) : (
            transactions.map((transaction) => {
              const booking = transaction.booking_id ? bookingById[transaction.booking_id] : undefined;
              const property = transaction.property_id
                ? properties[transaction.property_id]
                : booking
                ? properties[booking.property_id]
                : undefined;
              const signedAmount = getTransactionSignedAmount(transaction, "owner");
              const isEscrowTransaction = transaction.type === "caution";
              const overdue = isOverdue(transaction);

              return (
                <div key={transaction.id} className="rounded-[1.75rem] border border-border bg-card/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">{getFinanceTypeLabel(transaction.type)}</p>
                        <Badge
                          variant="outline"
                          className={`rounded-full ${
                            transaction.status === "paid"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : overdue
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : "border-amber-200 bg-amber-50 text-amber-700"
                          }`}
                        >
                          {getFinanceStatusLabel(transaction.status)}
                        </Badge>
                        {transaction.type === "loyer" && Number(transaction.commission_amount || 0) > 0 ? (
                          <Badge variant="outline" className="rounded-full border-border bg-muted text-muted-foreground">
                            Commission {formatEuro(Number(transaction.commission_amount || 0))}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-slate-600">
                        {property?.title || "Bien"}
                        {transaction.description ? ` • ${transaction.description}` : ""}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {transaction.paid_at
                          ? `Reglee le ${format(parseISO(transaction.paid_at), "dd MMM yyyy", { locale: fr })}`
                          : `Echeance ${format(parseISO(transaction.due_date), "dd MMM yyyy", { locale: fr })}`}
                      </p>
                    </div>

                    <div className="text-right">
                      {isEscrowTransaction ? (
                        <>
                          <p className="text-lg font-semibold text-amber-700">{formatEuro(Number(transaction.amount || 0))}</p>
                          <p className="mt-1 text-xs text-amber-700">Depot remboursable hors gains</p>
                        </>
                      ) : (
                        <p className={`text-lg font-semibold ${signedAmount >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {signedAmount >= 0 ? "+" : "-"}
                          {formatEuro(Math.abs(signedAmount))}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-slate-500">source {transaction.source || "manual"}</p>
                    </div>
                  </div>

                  {overdue ? (
                    <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700">
                      <CircleAlert className="h-3.5 w-3.5" />
                      Relance recommandee
                    </div>
                  ) : null}

                  {transaction.status !== "paid" && signedAmount > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleConfirmReceipt(transaction)}
                        disabled={confirmingTransactionId === transaction.id}
                        className="inline-flex items-center rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60"
                      >
                        {confirmingTransactionId === transaction.id ? "Confirmation..." : "Virement reçu"}
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </Card>
    </section>
  );
}
