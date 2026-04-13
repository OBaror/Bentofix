import { cn } from "@/lib/utils";

export type BentoStatus =
  | "reported"
  | "rdv_proposed"
  | "validation_required"
  | "in_progress"
  | "completed"
  // legacy statuses still in DB
  | "ouvert"
  | "assigne"
  | "en_cours"
  | "resolu"
  | "waiting_validation"
  | "pending_quote"
  | "cancelled"
  | "reschedule_requested"
  | string;

const STATUS_CONFIG: Record<
  string,
  { label: string; className: string }
> = {
  // ── Bento-Flow canonical statuses ──────────────────────────────────────
  reported: {
    label: "Signalé",
    className:
      "bg-sky-100 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/25",
  },
  rdv_proposed: {
    label: "RDV Proposé",
    className:
      "bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-400/25",
  },
  validation_required: {
    label: "Validation Requise",
    className:
      "bg-orange-500 text-white ring-1 ring-inset ring-orange-600 animate-pulse dark:bg-orange-500 dark:text-white dark:ring-orange-400/50",
  },
  in_progress: {
    label: "En Cours",
    className:
      "bg-blue-100 text-blue-700 ring-1 ring-inset ring-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25",
  },
  completed: {
    label: "Terminé",
    className:
      "bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25",
  },
  // ── Legacy statuses (backward compatibility) ───────────────────────────
  ouvert: {
    label: "Ouvert",
    className:
      "bg-rose-100 text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/25",
  },
  assigne: {
    label: "Assigné",
    className:
      "bg-sky-100 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/25",
  },
  en_cours: {
    label: "En Cours",
    className:
      "bg-amber-100 text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/25",
  },
  resolu: {
    label: "Résolu",
    className:
      "bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25",
  },
  waiting_validation: {
    label: "Validation Requise",
    className:
      "bg-orange-100 text-orange-700 ring-1 ring-inset ring-orange-200 animate-pulse dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/25",
  },
  pending_quote: {
    label: "Devis en Attente",
    className:
      "bg-yellow-100 text-yellow-700 ring-1 ring-inset ring-yellow-200 dark:bg-yellow-500/15 dark:text-yellow-300 dark:ring-yellow-400/25",
  },
  cancelled: {
    label: "Annulé",
    className:
      "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200 dark:bg-slate-500/15 dark:text-slate-400 dark:ring-slate-400/25",
  },
  reschedule_requested: {
    label: "Reprogrammation",
    className:
      "bg-purple-100 text-purple-700 ring-1 ring-inset ring-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-400/25",
  },
};

const FALLBACK = {
  label: "Inconnu",
  className:
    "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200 dark:bg-slate-500/15 dark:text-slate-400",
};

interface StatusBadgeProps {
  status: BentoStatus;
  className?: string;
  /** Show icon dot alongside the label */
  showDot?: boolean;
}

export function StatusBadge({ status, className, showDot = false }: StatusBadgeProps) {
  const config = STATUS_CONFIG[status] ?? FALLBACK;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]",
        config.className,
        className,
      )}
    >
      {showDot && (
        <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />
      )}
      {config.label}
    </span>
  );
}
