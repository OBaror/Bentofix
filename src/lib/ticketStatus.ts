/**
 * Mapping unifié pour affichage des statuts de tickets
 * Utilisé dans Dashboard et TicketsPage
 */

export type TicketStatus =
  | "ouvert"
  | "assigne"
  | "en_cours"
  | "resolu"
  | "completed"
  | "waiting_validation"
  | "pending_quote"
  | "cancelled"
  | "reschedule_requested";

export interface StatusConfig {
  label: string;
  className: string;
  dotClass: string;
  color: string;
}

export const statusConfig: Record<TicketStatus, StatusConfig> = {
  ouvert: {
    label: "Nouveau",
    className: "bg-[#fee2e2] text-[#b91c1c] border-[#fecaca]",
    dotClass: "bg-[#ef4444]",
    color: "text-red-500",
  },
  assigne: {
    label: "Assigné",
    className: "bg-[#dbeafe] text-[#1e40af] border-[#bfdbfe]",
    dotClass: "bg-[#3b82f6]",
    color: "text-blue-500",
  },
  en_cours: {
    label: "En cours",
    className: "bg-[#fff7ed] text-[#92400e] border-[#fdba74]",
    dotClass: "bg-[#f59e0b]",
    color: "text-amber-500",
  },
  resolu: {
    label: "Terminé",
    className: "bg-[#ecfdf5] text-[#065f46] border-[#6ee7b7]",
    dotClass: "bg-[#10b981]",
    color: "text-emerald-500",
  },
  completed: {
    label: "Terminé",
    className: "bg-[#ecfdf5] text-[#065f46] border-[#6ee7b7]",
    dotClass: "bg-[#10b981]",
    color: "text-emerald-500",
  },
  waiting_validation: {
    label: "En attente validation",
    className: "bg-[#dbeafe] text-[#1e40af] border-[#93c5fd]",
    dotClass: "bg-[#3b82f6]",
    color: "text-blue-500",
  },
  pending_quote: {
    label: "En attente devis",
    className: "bg-[#ffedd5] text-[#9a3412] border-[#fdba74]",
    dotClass: "bg-[#f97316]",
    color: "text-orange-500",
  },
  cancelled: {
    label: "Annule",
    className: "bg-[#fee2e2] text-[#b91c1c] border-[#fca5a5]",
    dotClass: "bg-[#ef4444]",
    color: "text-red-500",
  },
  reschedule_requested: {
    label: "A reporter",
    className: "bg-[#ffedd5] text-[#9a3412] border-[#fdba74]",
    dotClass: "bg-[#f97316]",
    color: "text-orange-500",
  },
};

const legacyStatusAliases: Record<string, TicketStatus> = {
  urgent: "ouvert",
};

const fallbackConfig: StatusConfig = {
  label: "Nouveau",
  className: "bg-[#fee2e2] text-[#b91c1c] border-[#fecaca]",
  dotClass: "bg-[#ef4444]",
  color: "text-red-500",
};

function normalizeStatus(status: string): TicketStatus | null {
  if (status in statusConfig) {
    return status as TicketStatus;
  }

  if (status in legacyStatusAliases) {
    return legacyStatusAliases[status];
  }

  return null;
}

/**
 * Get status config pour affichage unifié
 */
export function getStatusConfig(status: string): StatusConfig {
  const normalized = normalizeStatus(status);
  if (!normalized) {
    return fallbackConfig;
  }
  return statusConfig[normalized];
}

/**
 * Get label friendly pour un statut
 */
export function getStatusLabel(status: string): string {
  const normalized = normalizeStatus(status);
  if (!normalized) {
    return status;
  }
  return statusConfig[normalized].label;
}
