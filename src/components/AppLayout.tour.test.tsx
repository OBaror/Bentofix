import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AppLayout } from "./AppLayout";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn() } }));

vi.mock("@/lib/useAuth", () => ({
  useAuth: vi.fn(() => ({
    profile: { full_name: "Demo User", avatar_url: null, role: "locataire", role_text: null },
    user: { id: "user-1", user_metadata: {} },
  })),
}));

vi.mock("@/lib/useRole", () => ({
  useRole: vi.fn(() => ({
    selectedRole: "locataire",
    setSelectedRole: vi.fn(),
    availableRoles: ["locataire", "proprietaire", "provider"],
    canSwitchRole: true,
    hasLocataireRole: true,
    hasProprietaireRole: true,
    hasProviderRole: true,
  })),
}));

vi.mock("@/hooks/useOwnerProgram", () => ({
  useOwnerProgram: vi.fn(() => ({ ownerProgramEnabled: true })),
}));

vi.mock("@/lib/providerAccess", () => ({
  canAccessProviderWorkspace: vi.fn(() => true),
  hasPaidProfessionalSubscription: vi.fn(() => true),
}));

vi.mock("@/lib/accessRoles", () => ({
  getEffectiveAppRole: vi.fn(() => "locataire"),
}));

vi.mock("@/components/AppSidebar", () => ({ AppSidebar: () => <div>Sidebar</div> }));
vi.mock("@/components/MobileBottomBar", () => ({ MobileBottomBar: () => <div>MobileBottomBar</div> }));
vi.mock("@/components/ThemeToggle", () => ({ ThemeToggle: () => <button type="button">Theme</button> }));
vi.mock("@/components/NotificationBell", () => ({ NotificationBell: () => <div>Notifications</div> }));
vi.mock("@/components/landing/Footer", () => ({ Footer: () => <div>Footer</div> }));

describe("AppLayout role tours", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  const renderLayout = () =>
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<div>Dashboard</div>} />
            <Route path="/provider" element={<div>Provider</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

  it("affiche le tutoriel locataire au premier switch de role", async () => {
    renderLayout();

    window.dispatchEvent(new CustomEvent("bentofix:role-switched", { detail: { role: "locataire" } }));

    expect(await screen.findByText("Mode locataire activé")).toBeInTheDocument();
    expect(screen.getByText(/vos onglets et votre dashboard viennent d'etre adaptes a ce mode/i)).toBeInTheDocument();
    expect(screen.getByText(/badge de rôle en haut/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /compris/i }));
    expect(screen.queryByText("Mode locataire activé")).not.toBeInTheDocument();
  });

  it("affiche le tutoriel proprietaire au premier switch de role", async () => {
    renderLayout();

    window.dispatchEvent(new CustomEvent("bentofix:role-switched", { detail: { role: "proprietaire" } }));

    expect(await screen.findByText("Mode propriétaire activé")).toBeInTheDocument();
    expect(screen.getByText(/bienvenue dans votre espace proprietaire/i)).toBeInTheDocument();
    expect(screen.getByText(/rebasculer de mode à tout moment/i)).toBeInTheDocument();
  });

  it("affiche le tutoriel prestataire au premier switch de role", async () => {
    renderLayout();

    window.dispatchEvent(new CustomEvent("bentofix:role-switched", { detail: { role: "provider" } }));

    expect(await screen.findByText("Mode prestataire activé")).toBeInTheDocument();
    expect(screen.getByText(/accueil prestataire: voyez vos interventions/i)).toBeInTheDocument();
    expect(screen.getByText(/profil public: finalisez votre fiche prestataire/i)).toBeInTheDocument();
  });
});