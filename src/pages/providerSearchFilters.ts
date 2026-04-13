import type { Database } from "@/integrations/supabase/types";

type ProviderProfile = Database["public"]["Tables"]["profiles"]["Row"];
type ProviderService = Database["public"]["Tables"]["provider_services"]["Row"];
type JobCategory = Database["public"]["Enums"]["provider_job_category"];

type FilterProvidersParams = {
  providers: ProviderProfile[];
  providerServices: ProviderService[];
  activeCategory: JobCategory | "all";
  minRate: number;
  maxRate: number;
  minScore: number;
  selectedServiceLabel: string;
  distanceByProviderId: Record<string, number | null>;
  distanceFilterEnabled: boolean;
};

export function filterProviders({
  providers,
  providerServices,
  activeCategory,
  minRate,
  maxRate,
  minScore,
  selectedServiceLabel,
  distanceByProviderId,
  distanceFilterEnabled,
}: FilterProvidersParams) {
  return providers.filter((provider) => {
    const categoryOk = activeCategory === "all" || provider.job_category === activeCategory;
    const rate = provider.base_rate ?? 0;
    const normalizedMinRate = Math.min(minRate, maxRate);
    const normalizedMaxRate = Math.max(minRate, maxRate);
    const rateOk = rate >= normalizedMinRate && rate <= normalizedMaxRate;
    const score = provider.bento_score ?? 0;
    const scoreOk = score >= minScore;
    const serviceOk =
      selectedServiceLabel === "all" ||
      providerServices.some(
        (service) => service.provider_id === provider.id && service.service_label === selectedServiceLabel,
      );
    const providerDistance = distanceByProviderId[provider.id];
    const configuredRadius = Number(provider.provider_service_radius_km ?? 30);
    const maxAllowedDistance = Number.isFinite(configuredRadius) && configuredRadius > 0 ? configuredRadius : 30;
    const distanceOk =
      !distanceFilterEnabled ||
      (typeof providerDistance === "number" && providerDistance <= maxAllowedDistance);

    return categoryOk && rateOk && scoreOk && serviceOk && distanceOk;
  });
}