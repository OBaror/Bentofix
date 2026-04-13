import { ReactNode } from "react";
import { Lock } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { checkUserFeatureAccess, FEATURE_LABELS, FeatureKey } from "@/lib/subscriptionFeatures";

interface SubscriptionPlan {
  [key: string]: unknown;
}

interface FeatureGateProps {
  /**
   * The feature to check for access
   */
  feature: FeatureKey;

  /**
   * The user's current plan
   */
  plan: SubscriptionPlan | null | undefined;

  /**
   * Children to render if feature is accessible
   */
  children: ReactNode;

  /**
   * Custom fallback render if feature is not accessible (optional)
   * If not provided, will render with lock icon overlay
   */
  fallback?: ReactNode;

  /**
   * Optional custom label for the tooltip
   */
  tooltipLabel?: string;
}

/**
 * FeatureGate component - Conditionally renders content based on plan feature access
 * Shows a lock icon overlay if feature is not accessible
 */
export function FeatureGate({
  feature,
  plan,
  children,
  fallback,
  tooltipLabel,
}: FeatureGateProps) {
  const hasAccess = checkUserFeatureAccess(plan, feature);

  if (hasAccess) {
    return <>{children}</>;
  }

  if (fallback) {
    return <>{fallback}</>;
  }

  const featureLabel = tooltipLabel || FEATURE_LABELS[feature] || feature;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="relative opacity-50 cursor-not-allowed">
          <div className="absolute inset-0 flex items-center justify-center">
            <Lock className="h-4 w-4 text-red-500" />
          </div>
          <div className="blur-sm pointer-events-none select-none">
            {children}
          </div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-xs">
        <p className="text-sm">
          <strong>{featureLabel}</strong> n'est pas disponible dans votre plan.
        </p>
        <p className="text-xs mt-1 text-slate-300">
          Passez à un plan supérieur pour activer cette fonctionnalité.
        </p>
      </TooltipContent>
    </Tooltip>
  );
}


