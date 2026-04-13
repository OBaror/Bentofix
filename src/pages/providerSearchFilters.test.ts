import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { filterProviders } from "./providerSearchFilters";

type ProviderProfile = Database["public"]["Tables"]["profiles"]["Row"];
type ProviderService = Database["public"]["Tables"]["provider_services"]["Row"];

function createProvider(overrides: Partial<ProviderProfile>): ProviderProfile {
  return {
    avatar_url: null,
    bento_score: 80,
    business_name: "Demo Services",
    base_rate: 90,
    bio: null,
    company_name: null,
    created_at: "2026-04-07T00:00:00Z",
    document_status: "approved",
    first_name: "Demo",
    full_name: "Demo Provider",
    id: "provider-1",
    job_category: "plombier",
    last_name: "User",
    owner_id: null,
    provider_hq_address: "Paris",
    provider_hq_latitude: 48.8566,
    provider_hq_longitude: 2.3522,
    provider_service_radius_km: 30,
    phone: null,
    property_id: null,
    role: "locataire",
    role_text: "provider",
    skills: null,
    subscription_tier: "pro",
    updated_at: "2026-04-07T00:00:00Z",
    user_id: "user-1",
    ...overrides,
  };
}

function createService(overrides: Partial<ProviderService>): ProviderService {
  return {
    category: "plombier",
    created_at: "2026-04-07T00:00:00Z",
    id: "service-1",
    is_standard: true,
    price: 120,
    provider_id: "provider-1",
    service_label: "Depannage express",
    updated_at: "2026-04-07T00:00:00Z",
    ...overrides,
  };
}

describe("filterProviders", () => {
  it("applique catégorie, tarif, score, service et rayon cumulatifs", () => {
    const matchingProvider = createProvider({ id: "provider-ok", user_id: "user-ok" });
    const tooExpensive = createProvider({ id: "provider-expensive", user_id: "user-expensive", base_rate: 180 });
    const wrongCategory = createProvider({ id: "provider-electric", user_id: "user-electric", job_category: "electricien" });
    const lowScore = createProvider({ id: "provider-low-score", user_id: "user-low-score", bento_score: 35 });
    const outOfRadius = createProvider({ id: "provider-far", user_id: "user-far", provider_service_radius_km: 10 });

    const filtered = filterProviders({
      providers: [matchingProvider, tooExpensive, wrongCategory, lowScore, outOfRadius],
      providerServices: [
        createService({ provider_id: "provider-ok" }),
        createService({ provider_id: "provider-expensive" }),
        createService({ provider_id: "provider-electric" }),
        createService({ provider_id: "provider-low-score" }),
        createService({ provider_id: "provider-far" }),
      ],
      activeCategory: "plombier",
      minRate: 0,
      maxRate: 120,
      minScore: 50,
      selectedServiceLabel: "Depannage express",
      distanceByProviderId: {
        "provider-ok": 8,
        "provider-expensive": 8,
        "provider-electric": 8,
        "provider-low-score": 8,
        "provider-far": 18,
      },
      distanceFilterEnabled: true,
    });

    expect(filtered.map((provider) => provider.id)).toEqual(["provider-ok"]);
  });

  it("ne bloque pas sur la distance quand aucun bien n'est sélectionné", () => {
    const filtered = filterProviders({
      providers: [createProvider({ id: "provider-ok", user_id: "user-ok", provider_service_radius_km: 5 })],
      providerServices: [],
      activeCategory: "all",
      minRate: 0,
      maxRate: 250,
      minScore: 0,
      selectedServiceLabel: "all",
      distanceByProviderId: { "provider-ok": 42 },
      distanceFilterEnabled: false,
    });

    expect(filtered).toHaveLength(1);
  });

  it("garde les prestataires affichés quand le filtre distance est indisponible", () => {
    const filtered = filterProviders({
      providers: [createProvider({ id: "provider-ok", user_id: "user-ok" })],
      providerServices: [],
      activeCategory: "all",
      minRate: 0,
      maxRate: 250,
      minScore: 0,
      selectedServiceLabel: "all",
      distanceByProviderId: {},
      distanceFilterEnabled: false,
    });

    expect(filtered).toHaveLength(1);
  });

  it("respecte le vrai rayon configure quand il depasse 30 km", () => {
    const filtered = filterProviders({
      providers: [createProvider({ id: "provider-wide", user_id: "user-wide", provider_service_radius_km: 60 })],
      providerServices: [],
      activeCategory: "all",
      minRate: 0,
      maxRate: 250,
      minScore: 0,
      selectedServiceLabel: "all",
      distanceByProviderId: { "provider-wide": 42 },
      distanceFilterEnabled: true,
    });

    expect(filtered).toHaveLength(1);
  });
});