import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Bolt,
  Droplets,
  KeyRound,
  Flame,
  Paintbrush,
  Wrench,
  Filter,
  MessageCircle,
  Star,
} from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import { geocodeAddress, getDrivingDistancesKm, isOptionalGoogleMapsServiceError } from "@/lib/googleMapsDistance";
import { readMaintenanceTicketDraft } from "@/lib/maintenanceTicketDraft";
import { filterProviders } from "./providerSearchFilters";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";

type ProviderProfile = Database["public"]["Tables"]["profiles"]["Row"];
type ProviderService = Database["public"]["Tables"]["provider_services"]["Row"];

type JobCategory = Database["public"]["Enums"]["provider_job_category"];

const CATEGORY_OPTIONS: Array<{ value: JobCategory | "all"; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: "all", label: "Tous", icon: Filter },
  { value: "electricien", label: "Electricien", icon: Bolt },
  { value: "plombier", label: "Plombier", icon: Droplets },
  { value: "serrurier", label: "Serrurier", icon: KeyRound },
  { value: "chauffagiste", label: "Chauffagiste", icon: Flame },
  { value: "peintre", label: "Peintre", icon: Paintbrush },
  { value: "autre", label: "Autre", icon: Wrench },
];

function reliabilityLabel(score: number | null) {
  if (score === null) return "Nouveau";
  if (score >= 80) return "Excellente";
  if (score >= 60) return "Bonne";
  if (score >= 40) return "Moyenne";
  return "Faible";
}

type PropertyOriginRow = Pick<
  Database["public"]["Tables"]["properties"]["Row"],
  "latitude" | "longitude" | "title" | "formatted_address" | "address"
>;

function getPropertyOriginLabel(property: PropertyOriginRow | null) {
  return property?.title || property?.formatted_address || property?.address || "Votre bien";
}

async function resolveMarketplaceOrigin(property: PropertyOriginRow | null) {
  if (!property) {
    return null;
  }

  if (typeof property.latitude === "number" && typeof property.longitude === "number") {
    return {
      lat: property.latitude,
      lng: property.longitude,
      label: getPropertyOriginLabel(property),
    };
  }

  const addressLabel = property.formatted_address || property.address;
  if (!addressLabel) {
    return null;
  }

  const geocoded = await geocodeAddress(addressLabel);
  return {
    lat: geocoded.lat,
    lng: geocoded.lng,
    label: getPropertyOriginLabel(property),
  };
}

function getMarketplaceDistanceWarning(context: "property" | "ticket" | "provider") {
  if (context === "provider") {
    return "Le calcul de distance est indisponible pour le moment. Les prestataires restent affichés sans filtre de proximité.";
  }

  return "Le filtre de proximité est indisponible pour ce bien pour le moment. Les prestataires restent affichés normalement.";
}

export default function ProviderSearchPage() {
  const navigate = useNavigate();
  const { session, profile } = useAuth();
  const tenantBooking = useTenantActiveBooking(session?.user?.id);
  const [searchParams] = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [providerServices, setProviderServices] = useState<ProviderService[]>([]);
  const [activeCategory, setActiveCategory] = useState<JobCategory | "all">("all");
  const [minRate, setMinRate] = useState(0);
  const [maxRate, setMaxRate] = useState(250);
  const [minScore, setMinScore] = useState(0);
  const [selectedServiceLabel, setSelectedServiceLabel] = useState<string>("all");
  const [marketplaceOrigin, setMarketplaceOrigin] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [distanceLoading, setDistanceLoading] = useState(false);
  const [distanceByProviderId, setDistanceByProviderId] = useState<Record<string, number | null>>({});
  const [distanceFilterActive, setDistanceFilterActive] = useState(false);
  const [isMaintenanceDraftFlow, setIsMaintenanceDraftFlow] = useState(false);
  const [marketplaceAddressWarning, setMarketplaceAddressWarning] = useState<string | null>(null);
  const flowMode = searchParams.get("flow");
  const isTenant = profile?.role === "locataire";
  const tenantCanSearchProviders = !isTenant || tenantBooking.hasLeaseAccess;

  useEffect(() => {
    const loadProviders = async () => {
      let nextCategory: JobCategory | "all" = "all";
      setMarketplaceAddressWarning(null);

      if (isTenant && !tenantBooking.loading && !tenantBooking.hasLeaseAccess) {
        setProviders([]);
        setProviderServices([]);
        setMarketplaceOrigin(null);
        setDistanceFilterActive(false);
        setLoading(false);
        return;
      }

      if (session?.user?.id) {
        const activeMaintenanceTicketId = sessionStorage.getItem("activeMaintenanceTicketId");
        if (activeMaintenanceTicketId) {
          setIsMaintenanceDraftFlow(true);
          const { data: activeTicket } = await supabase
            .from("maintenance_tickets")
            .select("category, property_id")
            .eq("id", activeMaintenanceTicketId)
            .eq("tenant_id", session.user.id)
            .maybeSingle();

          if (activeTicket?.property_id) {
            const { data: propertyData } = await supabase
              .from("properties")
              .select("latitude, longitude, title, formatted_address, address")
              .eq("id", activeTicket.property_id)
              .maybeSingle();

            try {
              const nextOrigin = await resolveMarketplaceOrigin(propertyData as PropertyOriginRow | null);
              if (nextOrigin) {
                setMarketplaceOrigin(nextOrigin);
              } else {
                setMarketplaceOrigin(null);
                setMarketplaceAddressWarning("Adresse du bien incomplete: le filtre de proximite prestataire reste desactive pour ce ticket.");
              }
            } catch (error) {
              setMarketplaceOrigin(null);
              setMarketplaceAddressWarning(
                isOptionalGoogleMapsServiceError(error)
                  ? getMarketplaceDistanceWarning("ticket")
                  : error instanceof Error
                  ? error.message
                  : "Impossible de localiser le bien pour le filtre prestataire.",
              );
            }
          }

          nextCategory =
            activeTicket?.category === "Electricite"
              ? "electricien"
              : activeTicket?.category === "Plomberie"
              ? "plombier"
              : activeTicket?.category === "Serrurerie"
              ? "serrurier"
              : activeTicket?.category === "Chauffage"
              ? "chauffagiste"
              : activeTicket?.category === "Peinture"
              ? "peintre"
              : "all";
        } else {
          const maintenanceDraft = readMaintenanceTicketDraft();
          const directTenantFlow = flowMode === "bento" && profile?.role === "locataire";
          setIsMaintenanceDraftFlow(Boolean(maintenanceDraft) || directTenantFlow);

          if (maintenanceDraft?.propertyId) {
            const { data: propertyData } = await supabase
              .from("properties")
              .select("latitude, longitude, title, formatted_address, address")
              .eq("id", maintenanceDraft.propertyId)
              .maybeSingle();

            try {
              const nextOrigin = await resolveMarketplaceOrigin(propertyData as PropertyOriginRow | null);
              if (nextOrigin) {
                setMarketplaceOrigin(nextOrigin);
              } else {
                setMarketplaceOrigin(null);
                setMarketplaceAddressWarning("Adresse du bien incomplete: le filtre de proximite prestataire reste desactive pour ce ticket.");
              }
            } catch (error) {
              setMarketplaceOrigin(null);
              setMarketplaceAddressWarning(
                isOptionalGoogleMapsServiceError(error)
                  ? getMarketplaceDistanceWarning("ticket")
                  : error instanceof Error
                  ? error.message
                  : "Impossible de localiser le bien pour le filtre prestataire.",
              );
            }
          } else if (directTenantFlow && tenantBooking.propertyId) {
            const { data: propertyData } = await supabase
              .from("properties")
              .select("latitude, longitude, title, formatted_address, address")
              .eq("id", tenantBooking.propertyId)
              .maybeSingle();

            try {
              const nextOrigin = await resolveMarketplaceOrigin(propertyData as PropertyOriginRow | null);
              if (nextOrigin) {
                setMarketplaceOrigin(nextOrigin);
              } else {
                setMarketplaceOrigin(null);
                setMarketplaceAddressWarning("Adresse du logement incomplete: le filtre de proximite prestataire reste desactive.");
              }
            } catch (error) {
              setMarketplaceOrigin(null);
              setMarketplaceAddressWarning(
                isOptionalGoogleMapsServiceError(error)
                  ? getMarketplaceDistanceWarning("property")
                  : error instanceof Error
                  ? error.message
                  : "Impossible de localiser le logement pour le filtre prestataire.",
              );
            }
          }

          nextCategory =
            maintenanceDraft?.category === "Electricite"
              ? "electricien"
              : maintenanceDraft?.category === "Plomberie"
              ? "plombier"
              : maintenanceDraft?.category === "Serrurerie"
              ? "serrurier"
              : maintenanceDraft?.category === "Chauffage"
              ? "chauffagiste"
              : maintenanceDraft?.category === "Peinture"
              ? "peintre"
              : "all";
        }
      }

      const [profilesRes, servicesRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("*")
          .eq("role_text", "provider")
          .order("bento_score", { ascending: false, nullsFirst: false }),
        supabase
          .from("provider_services")
          .select("*")
          .order("service_label", { ascending: true }),
      ]);

      if (profilesRes.error) {
        toast.error("Impossible de charger les prestataires: " + profilesRes.error.message);
        setProviders([]);
      } else {
        setProviders((profilesRes.data ?? []) as ProviderProfile[]);
      }

      if (servicesRes.error) {
        toast.error("Impossible de charger les services prestataires: " + servicesRes.error.message);
        setProviderServices([]);
      } else {
        setProviderServices((servicesRes.data ?? []) as ProviderService[]);
      }

      setActiveCategory((current) => (current === "all" ? nextCategory : current));

      setLoading(false);
    };

    void loadProviders();
  }, [flowMode, isTenant, profile?.role, session?.user?.id, tenantBooking.hasLeaseAccess, tenantBooking.loading, tenantBooking.propertyId]);

  useEffect(() => {
    const computeDistances = async () => {
      if (!marketplaceOrigin) {
        setDistanceByProviderId({});
        setDistanceFilterActive(false);
        return;
      }

      const eligibleProviders = (
        await Promise.all(
          providers.map(async (provider) => {
            if (
              typeof provider.provider_hq_latitude === "number" &&
              typeof provider.provider_hq_longitude === "number"
            ) {
              return {
                provider,
                coords: {
                  lat: provider.provider_hq_latitude,
                  lng: provider.provider_hq_longitude,
                },
              };
            }

            if (!provider.provider_hq_address?.trim()) {
              return null;
            }

            try {
              const geocoded = await geocodeAddress(provider.provider_hq_address);
              return { provider, coords: geocoded };
            } catch {
              return null;
            }
          }),
        )
      ).filter((entry): entry is { provider: ProviderProfile; coords: { lat: number; lng: number } } => entry !== null);

      if (eligibleProviders.length === 0) {
        setDistanceByProviderId({});
        setDistanceFilterActive(false);
        setMarketplaceAddressWarning("Aucun siege prestataire exploitable n'a pu etre localise. Le filtre de proximite reste desactive tant que les adresses prestataires ne sont pas completes.");
        return;
      }

      setDistanceLoading(true);

      try {
        const distances = await getDrivingDistancesKm(
          { lat: marketplaceOrigin.lat, lng: marketplaceOrigin.lng },
          eligibleProviders.map((entry) => entry.coords),
        );

        const next: Record<string, number | null> = {};
        eligibleProviders.forEach((entry, index) => {
          next[entry.provider.id] = distances[index] ?? null;
        });
        setDistanceByProviderId(next);
        setDistanceFilterActive(true);
        setMarketplaceAddressWarning(null);
      } catch (error) {
        setDistanceByProviderId({});
        setDistanceFilterActive(false);
        setMarketplaceAddressWarning(
          isOptionalGoogleMapsServiceError(error)
            ? getMarketplaceDistanceWarning("provider")
            : error instanceof Error
            ? `${error.message} Les résultats restent affichés sans filtre de proximité.`
            : "Impossible de calculer la distance. Les résultats restent affichés sans filtre de proximité.",
        );
      } finally {
        setDistanceLoading(false);
      }
    };

    void computeDistances();
  }, [marketplaceOrigin, providers]);

  const serviceOptions = useMemo(() => {
    const labels = Array.from(new Set(providerServices.map((s) => s.service_label))).filter(Boolean);
    return ["all", ...labels];
  }, [providerServices]);

  const filtered = useMemo(() => {
    return filterProviders({
      providers,
      providerServices,
      activeCategory,
      minRate,
      maxRate,
      minScore,
      selectedServiceLabel,
      distanceByProviderId,
      distanceFilterEnabled: Boolean(marketplaceOrigin) && distanceFilterActive,
    });
  }, [providers, providerServices, activeCategory, minRate, maxRate, minScore, selectedServiceLabel, distanceByProviderId, marketplaceOrigin, distanceFilterActive]);

  if (isTenant && tenantBooking.loading) {
    return null;
  }

  if (!tenantCanSearchProviders) {
    return (
      <section className="min-h-screen space-y-6 bg-background p-4 text-foreground md:p-8">
        <div className="mx-auto max-w-3xl rounded-3xl border border-border bg-card p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-700">Marketplace prestataire</p>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900">Acces indisponible</h1>
          <p className="mt-2 text-sm text-slate-600">
            {tenantBooking.hasPendingDepositPayment
              ? "La recherche de prestataires sera ouverte une fois la caution de votre logement reglee."
              : "La recherche de prestataires est ouverte uniquement une fois votre bail signe pour un bien actif."}
          </p>
          <Button className="mt-4" onClick={() => navigate(tenantBooking.hasPendingDepositPayment ? "/dashboard" : tenantBooking.pendingApplicationId ? `/tenant/applications/${tenantBooking.pendingApplicationId}` : "/tenant/applications")}>
            {tenantBooking.hasPendingDepositPayment ? "Regler la caution" : "Voir ma candidature"}
          </Button>
        </div>
      </section>
    );
  }

  const handleContact = async (providerUserId: string) => {
    if (!session?.user?.id) return;
    try {
      const conversationId = await getOrCreateDirectConversation(session.user.id, providerUserId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation.";
      toast.error(message);
    }
  };

  return (
    <section className="min-h-[calc(100vh-3.5rem)] space-y-5 bg-slate-50 p-4 dark:bg-slate-900 md:p-8">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Recherche prestataire</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Trouvez le bon artisan selon le métier, le tarif et la fiabilite.
        </p>
        {marketplaceOrigin ? (
          <p className="mt-2 text-xs font-semibold text-emerald-600 dark:text-emerald-300">
            Filtre marketplace actif: adresse du bien prise en compte autour de {marketplaceOrigin.label}. Seuls les prestataires dans leur propre rayon d'action sont proposes.
          </p>
        ) : null}
        {marketplaceAddressWarning ? (
          <p className="mt-2 text-xs font-semibold text-amber-600 dark:text-amber-300">
            {marketplaceAddressWarning}
          </p>
        ) : null}
        {distanceLoading ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Calcul des distances routières en cours...</p>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          {CATEGORY_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = activeCategory === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setActiveCategory(option.value)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-300">
              <span>Tarif</span>
              <span>Entre {Math.min(minRate, maxRate)} et {Math.max(minRate, maxRate)} EUR</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-300">Min</span>
                <Input
                  type="number"
                  min={0}
                  step={5}
                  value={minRate}
                  onChange={(e) => setMinRate(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-300">Max</span>
                <Input
                  type="number"
                  min={0}
                  step={5}
                  value={maxRate}
                  onChange={(e) => setMaxRate(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            </div>
          </div>

          {!isMaintenanceDraftFlow ? (
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-300">
                <span>Fiabilite min</span>
                <span>{minScore}/100</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={minScore}
                onChange={(e) => setMinScore(Number(e.target.value))}
                className="w-full"
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300">
              Le BentoScore est masqué pendant la création du ticket.
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-300">
              <span>Service</span>
            </div>
            <select
              value={selectedServiceLabel}
              onChange={(e) => setSelectedServiceLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200"
            >
              <option value="all">Tous les services</option>
              {serviceOptions.filter((opt) => opt !== "all").map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-56 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Aucun prestataire ne correspond aux filtres.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((provider) => {
            const displayName =
              [provider.first_name, provider.last_name].filter(Boolean).join(" ") ||
              provider.full_name ||
              provider.business_name ||
              "Prestataire";

            const categoryLabel = CATEGORY_OPTIONS.find((c) => c.value === provider.job_category)?.label ?? "Autre";

            const selectedService =
              selectedServiceLabel !== "all"
                ? providerServices.find(
                    (s) =>
                      s.provider_id === provider.id &&
                      s.service_label === selectedServiceLabel,
                  )
                : null;

            const autoPriceService =
              selectedService && selectedService.is_standard
                ? selectedService
                : null;

            const showSurDevis = selectedServiceLabel !== "all" && !autoPriceService;
            const distanceKm = distanceByProviderId[provider.id];

            return (
              <article
                key={provider.id}
                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <div className="flex items-center gap-3">
                  <div className="h-14 w-14 overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-700">
                    {provider.avatar_url ? (
                      <img src={provider.avatar_url} alt={displayName} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-lg font-bold text-slate-500 dark:text-slate-200">
                        {displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-semibold text-slate-900 dark:text-white">{displayName}</h3>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-300">{provider.business_name || "Independant"}</p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <Badge className="border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    {categoryLabel}
                  </Badge>
                  {!isMaintenanceDraftFlow ? (
                    <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      Fiabilite {reliabilityLabel(provider.bento_score)}
                    </Badge>
                  ) : null}
                  {typeof distanceKm === "number" ? (
                    <Badge className="border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-300">
                      {distanceKm.toFixed(1)} km
                    </Badge>
                  ) : null}
                </div>

                <p className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
                  A partir de {Number(provider.base_rate ?? 0).toFixed(0)} EUR
                </p>

                {selectedServiceLabel !== "all" ? (
                  <div className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${autoPriceService ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300"}`}>
                    {autoPriceService ? `Auto devis: ${Number(autoPriceService.price ?? 0).toFixed(0)} EUR` : "Sur devis"}
                  </div>
                ) : null}

                {showSurDevis ? (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Ce prestataire devra chiffrer le devis avant validation du payeur.
                  </p>
                ) : null}

                {!isMaintenanceDraftFlow ? (
                  <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-300">
                    <Star className="h-3.5 w-3.5 text-amber-500" />
                    BentoScore: {provider.bento_score ?? 0}/100
                  </p>
                ) : null}

                <div className="mt-4 line-clamp-2 min-h-[2.5rem] text-sm text-slate-600 dark:text-slate-300">
                  {provider.bio || "Ce prestataire n'a pas encore ajoute de presentation."}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => navigate(`/providers/${provider.user_id}`)}
                  >
                    Voir le profil
                  </Button>
                  <Button
                    type="button"
                    className="rounded-xl bg-indigo-600 text-white hover:bg-indigo-700"
                    onClick={() => void handleContact(provider.user_id)}
                  >
                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                    Contacter
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
