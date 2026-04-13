import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ProviderHome from "./ProviderHome";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

vi.mock("@/lib/useAuth", () => ({
  useAuth: vi.fn(() => ({
    loading: false,
    user: { id: "provider-user", user_metadata: { provider_onboarding_completed: true } },
    profile: { full_name: "Demo Prestataire", business_name: "Demo Prestataire", bento_score: 82 },
  })),
}));

vi.mock("@/lib/useRole", () => ({
  useRole: vi.fn(() => ({ selectedRole: "provider", canSwitchRole: false })),
}));

vi.mock("@/hooks/useOwnerProgram", () => ({
  useOwnerProgram: vi.fn(() => ({ ownerProgramEnabled: false, loading: false })),
}));

vi.mock("@/lib/providerAccess", () => ({
  canAccessProviderWorkspace: vi.fn(() => true),
}));

vi.mock("@/lib/accessRoles", () => ({
  getEffectiveAppRole: vi.fn(() => "provider"),
  getEffectiveAccessRoles: vi.fn(() => ["provider"]),
}));

vi.mock("@/components/AccessDenied", () => ({ default: () => <div>AccessDenied</div> }));
vi.mock("@/components/provider/ProviderMissionQueue", () => ({ default: () => <div>MissionQueue</div> }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn((table: string) => {
      if (table === "tickets") {
        const chain: Record<string, ReturnType<typeof vi.fn>> = {};
        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.order = vi.fn(() => Promise.resolve({ data: [], error: null }));
        return chain;
      }

      if (table === "profiles") {
        const chain: Record<string, ReturnType<typeof vi.fn>> = {};
        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.maybeSingle = vi.fn(() => Promise.resolve({ data: { provider_service_radius_km: 30 }, error: null }));
        return chain;
      }

      if (table === "properties") {
        const chain: Record<string, ReturnType<typeof vi.fn>> = {};
        chain.select = vi.fn(() => chain);
        chain.in = vi.fn(() => Promise.resolve({ data: [], error: null }));
        return chain;
      }

      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn(() => Promise.resolve({ data: [], error: null })),
        maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
        in: vi.fn(() => Promise.resolve({ data: [], error: null })),
      };
    }),
  },
}));

describe("ProviderHome welcome tour", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("affiche le welcome tour prestataire depuis le query param", async () => {
    render(
      <MemoryRouter initialEntries={["/provider?tour=welcome-provider"]}>
        <Routes>
          <Route path="/provider" element={<ProviderHome />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Bienvenue dans votre espace prestataire")).toBeInTheDocument();
    expect(screen.getByText(/dashboard: suivez vos demandes entrantes/i)).toBeInTheDocument();
    expect(screen.getByText(/planning: organisez vos créneaux/i)).toBeInTheDocument();
    expect(screen.getByText(/profil public: mettez à jour votre fiche prestataire/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(localStorage.getItem("bentofix_provider_welcome_seen_provider-user")).toBe("1");
    });
  });
});