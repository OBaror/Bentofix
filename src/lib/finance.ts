export type FinanceLedgerType =
  | "loyer"
  | "acompte"
  | "caution"
  | "abonnement"
  | "maintenance"
  | "commission"
  | "remboursement";

export type FinanceLedgerStatus = "pending" | "paid" | "failed" | "cancelled" | "refunded";

export type FinancePerspective = "owner" | "provider";

export type FinanceTransactionRow = {
  id: string;
  booking_id: string | null;
  invoice_id: string | null;
  user_subscription_id: string | null;
  user_id: string | null;
  owner_id: string | null;
  provider_id: string | null;
  property_id: string | null;
  external_reference: string | null;
  type: FinanceLedgerType;
  amount: number;
  commission_amount: number | null;
  status: FinanceLedgerStatus;
  due_date: string;
  paid_at: string | null;
  created_at: string;
  source: string | null;
  description: string | null;
  metadata: Record<string, unknown> | null;
};

export type FinanceSummary = {
  income: number;
  expenses: number;
  commission: number;
  pending: number;
  balance: number;
};

export function formatEuro(value: number) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(value || 0);
}

export function getFinanceTypeLabel(type: FinanceLedgerType) {
  switch (type) {
    case "loyer":
      return "Loyer";
    case "acompte":
      return "Acompte";
    case "caution":
      return "Caution";
    case "abonnement":
      return "Abonnement";
    case "maintenance":
      return "Maintenance";
    case "commission":
      return "Commission";
    case "remboursement":
      return "Remboursement";
    default:
      return type;
  }
}

export function getFinanceStatusLabel(status: FinanceLedgerStatus) {
  switch (status) {
    case "paid":
      return "Paye";
    case "pending":
      return "En attente";
    case "failed":
      return "Echoue";
    case "cancelled":
      return "Annule";
    case "refunded":
      return "Rembourse";
    default:
      return status;
  }
}

function isPaid(tx: FinanceTransactionRow) {
  return tx.status === "paid";
}

function isOwnerIncomeType(type: FinanceLedgerType) {
  return type === "loyer" || type === "acompte" || type === "remboursement";
}

function isOwnerEscrowType(type: FinanceLedgerType) {
  return type === "caution";
}

function isProviderIncomeType(type: FinanceLedgerType) {
  return type === "maintenance" || type === "remboursement";
}

function isExpenseType(type: FinanceLedgerType) {
  return type === "maintenance" || type === "abonnement" || type === "commission";
}

export function getTransactionSignedAmount(tx: FinanceTransactionRow, perspective: FinancePerspective) {
  const amount = Number(tx.amount || 0);
  const commission = Number(tx.commission_amount || 0);

  if (perspective === "owner") {
    if (isOwnerEscrowType(tx.type)) return 0;
    if (tx.type === "commission") return -amount;
    if (tx.type === "loyer") return amount - commission;
    if (isOwnerIncomeType(tx.type)) return amount;
    if (isExpenseType(tx.type)) return -amount;
    return amount;
  }

  if (tx.type === "abonnement" || tx.type === "commission") {
    return -amount;
  }

  if (isProviderIncomeType(tx.type)) {
    return amount;
  }

  return amount;
}

export function summarizeFinanceTransactions(
  transactions: FinanceTransactionRow[],
  perspective: FinancePerspective,
): FinanceSummary {
  return transactions.reduce<FinanceSummary>(
    (summary, tx) => {
      const amount = Number(tx.amount || 0);
      const commission = Number(tx.commission_amount || 0);
      const signedAmount = getTransactionSignedAmount(tx, perspective);

      if (tx.status === "pending") {
        if (perspective === "owner" && isOwnerEscrowType(tx.type)) {
          return summary;
        }

        summary.pending += Math.max(signedAmount, 0);
        return summary;
      }

      if (!isPaid(tx)) {
        return summary;
      }

      if (perspective === "owner") {
        if (isOwnerIncomeType(tx.type)) {
          summary.income += amount;
        }
        if (tx.type === "maintenance" || tx.type === "abonnement") {
          summary.expenses += amount;
        }
        summary.commission += tx.type === "commission" ? amount : commission;
      } else {
        if (isProviderIncomeType(tx.type)) {
          summary.income += amount;
        }
        if (tx.type === "abonnement" || tx.type === "commission") {
          summary.expenses += amount;
        }
        summary.commission += tx.type === "commission" ? amount : 0;
      }

      return summary;
    },
    { income: 0, expenses: 0, commission: 0, pending: 0, balance: 0 },
  );
}

export function finalizeFinanceSummary(summary: FinanceSummary): FinanceSummary {
  return {
    ...summary,
    balance: summary.income - summary.expenses - summary.commission,
  };
}

export function buildFinanceSeries(
  transactions: FinanceTransactionRow[],
  perspective: FinancePerspective,
) {
  const buckets = new Map<string, { label: string; income: number; expenses: number; commission: number; net: number }>();

  for (const tx of transactions) {
    const dateSource = tx.paid_at ?? tx.created_at ?? tx.due_date;
    const date = new Date(dateSource);

    if (Number.isNaN(date.getTime())) {
      continue;
    }

    const bucketKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const current = buckets.get(bucketKey) ?? {
      label: date.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" }),
      income: 0,
      expenses: 0,
      commission: 0,
      net: 0,
    };

    if (tx.status === "paid") {
      const signedAmount = getTransactionSignedAmount(tx, perspective);
      const commission = Number(tx.commission_amount || 0);

      if (signedAmount >= 0) {
        current.income += signedAmount;
      } else {
        current.expenses += Math.abs(signedAmount);
      }

      if (perspective === "owner") {
        current.commission += tx.type === "commission" ? Number(tx.amount || 0) : commission;
      }

      current.net += signedAmount - (perspective === "owner" ? commission : 0);
    }

    buckets.set(bucketKey, current);
  }

  return Array.from(buckets.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, value]) => value);
}

export function buildFinanceBreakdown(
  transactions: FinanceTransactionRow[],
  perspective: FinancePerspective,
) {
  const totals = new Map<FinanceLedgerType, number>();

  transactions
    .filter((tx) => tx.status === "paid")
    .forEach((tx) => {
      if (perspective === "owner" && isOwnerEscrowType(tx.type)) {
        return;
      }

      const value = Math.abs(getTransactionSignedAmount(tx, perspective));
      if (value === 0) {
        return;
      }

      totals.set(tx.type, (totals.get(tx.type) ?? 0) + value);
    });

  return Array.from(totals.entries()).map(([type, value]) => ({
    name: getFinanceTypeLabel(type),
    value,
    type,
  }));
}

export function getWalletTone(nextBalance: number, previousBalance: number | null) {
  if (previousBalance === null || previousBalance === nextBalance) {
    return null;
  }

  return nextBalance > previousBalance ? "income" : "expense";
}

export function getSubscriptionBadge(status: string | null | undefined) {
  const normalized = (status ?? "inactive").toLowerCase();

  if (normalized === "active") {
    return {
      label: "Actif",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }

  if (normalized === "past_due") {
    return {
      label: "A regulariser",
      className: "border-amber-200 bg-amber-50 text-amber-700",
    };
  }

  return {
    label: "Inactif",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  };
}