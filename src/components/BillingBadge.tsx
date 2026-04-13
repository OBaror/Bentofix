import { cn } from "@/lib/utils";
import { User, Building2 } from "lucide-react";

type Responsibility = "Owner" | "Tenant" | null | undefined;

interface BillingBadgeProps {
  responsibility: Responsibility;
  className?: string;
}

export function BillingBadge({ responsibility, className }: BillingBadgeProps) {
  if (!responsibility) return null;

  if (responsibility === "Owner") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]",
          "bg-indigo-100 text-indigo-700 ring-1 ring-inset ring-indigo-200",
          "dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/25",
          className,
        )}
      >
        <Building2 className="h-3 w-3" />
        Charge Propriétaire
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]",
        "bg-teal-100 text-teal-700 ring-1 ring-inset ring-teal-200",
        "dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-400/25",
        className,
      )}
    >
      <User className="h-3 w-3" />
      Charge Locataire
    </span>
  );
}
