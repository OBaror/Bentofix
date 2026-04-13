import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BillingPage from "./BillingPage";

// ── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("@/lib/useAuth", () => ({
  useAuth: vi.fn(),
}));

vi.mock("@/lib/subscriptionFeatures", () => ({
  getPlanFeatures: vi.fn(() => ["feature_a", "feature_b"]),
  FEATURE_LABELS: {
    feature_a: "Fonctionnalité A",
    feature_b: "Fonctionnalité B",
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(),
  },
}));

vi.mock("@/lib/invokeAuthedFunction", () => ({
  invokeAuthedFunction: vi.fn(async () => ({})),
}));

// ── Helpers ──────────────────────────────────────────────────────────────────

import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";

const mockUser = { id: "user-1", email: "test@test.com" };
const mockProfile = { id: "profile-1", role: "tenant" };

const planFree = {
  id: "plan-free",
  name: "Gratuit",
  price_monthly: "0.00",
  price_yearly: "0.00",
  is_active: true,
  is_popular: false,
  display_order: 1,
  features: {},
};

const planPro = {
  id: "plan-pro",
  name: "Pro",
  price_monthly: "9.99",
  price_yearly: "99.99",
  is_active: true,
  is_popular: true,
  display_order: 2,
  features: {},
};

const mockSubscription = {
  id: "sub-1",
  user_id: "user-1",
  plan_id: "plan-free",
  status: "active",
  billing_cycle: "monthly",
  amount_monthly: 0,
  amount_yearly: 0,
  started_at: new Date().toISOString(),
  next_billing_date: "2026-04-01",
};

/**
 * Setup complet du mock supabase pour le flux normal :
 *  1. subscription_plans list
 *  2. user_subscriptions single
 *  3. subscription_plans single (plan détail)
 */
function setupSupabase({
  plansData = [planFree, planPro],
  plansError = null,
  subData = mockSubscription as typeof mockSubscription | null,
  subError = null as Error | null,
  currentPlanData = planFree as typeof planFree | null,
  updateError = null as Error | null,
  insertError = null as Error | null,
} = {}) {
  let callIndex = 0;

  (supabase.from as ReturnType<typeof vi.fn>).mockImplementation(
    (table: string) => {
      callIndex++;

      if (table === "subscription_plans") {
        // First call → list ; subsequent calls → single detail
        const isPlansList = callIndex === 1;
        const chain: Record<string, ReturnType<typeof vi.fn>> = {};

        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.order = vi.fn(() =>
          Promise.resolve({ data: plansData, error: plansError })
        );
        chain.single = vi.fn(() =>
          Promise.resolve({ data: currentPlanData, error: null })
        );
        return chain;
      }

      if (table === "user_subscriptions") {
        const chain: Record<string, ReturnType<typeof vi.fn>> = {};
        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.in = vi.fn(() => chain);
        chain.order = vi.fn(() => chain);
        chain.limit = vi.fn(() => chain);
        chain.maybeSingle = vi.fn(() =>
          Promise.resolve({ data: subData, error: subError })
        );
        chain.update = vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: updateError })),
        }));
        chain.insert = vi.fn(() => Promise.resolve({ error: insertError }));
        return chain;
      }

      // fallback
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        order: vi.fn(() => Promise.resolve({ data: [], error: null })),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
        single: vi.fn(() => Promise.resolve({ data: null, error: null })),
      };
    }
  );
}

function renderPage() {
  return render(
    <MemoryRouter>
      <BillingPage />
    </MemoryRouter>
  );
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("BillingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
      user: mockUser,
      profile: mockProfile,
    });
  });

  // 1. Skeleton de chargement
  it("affiche le skeleton animate-pulse pendant le chargement", () => {
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      const chain: Record<string, ReturnType<typeof vi.fn>> = {};
      chain.select = vi.fn(() => chain);
      chain.eq = vi.fn(() => chain);
      chain.in = vi.fn(() => chain);
      chain.limit = vi.fn(() => chain);
      chain.single = vi.fn(() => new Promise(() => {}));

      if (table === "subscription_plans") {
        chain.order = vi.fn(() => new Promise(() => {}));
      } else {
        chain.order = vi.fn(() => chain);
        chain.maybeSingle = vi.fn(() => new Promise(() => {}));
      }

      return chain;
    });

    const { container } = renderPage();
    const pulses = container.querySelectorAll(".animate-pulse");
    expect(pulses.length).toBeGreaterThan(0);
  });

  // 2. Utilisateur non connecté
  it("affiche un message si l'utilisateur n'est pas connecté", async () => {
    (useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
      user: null,
      profile: null,
    });
    renderPage();
    // user null → setLoading(false) immédiatement sans requête
    expect(
      await screen.findByText(/veuillez vous connecter/i)
    ).toBeInTheDocument();
  });

  // 3. Plans affichés après chargement
  it("affiche les plans après le fetch Supabase", async () => {
    setupSupabase();
    renderPage();

    // "Gratuit" apparaît dans le bandeau plan actuel ET dans la grille → getAllByText
    await waitFor(() => {
      expect(screen.getAllByText("Gratuit").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Pro").length).toBeGreaterThan(0);
    });
  });

  // 4. Titre de la page
  it("affiche le titre 'Votre Abonnement'", async () => {
    setupSupabase();
    renderPage();
    expect(await screen.findByText(/Votre Abonnement/i)).toBeInTheDocument();
  });

  // 5. Badge plan actuel
  it("affiche le badge ✓ Plan Actuel dans le bandeau supérieur", async () => {
    setupSupabase({ currentPlanData: planFree });
    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText(/plan actuel/i).length).toBeGreaterThan(0);
    });
  });

  // 6. Prochaine date de facturation
  it("affiche la prochaine date de facturation", async () => {
    setupSupabase();
    renderPage();
    expect(await screen.findByText(/prochaine facturation/i)).toBeInTheDocument();
  });

  // 7. Badge Populaire
  it("affiche le badge ⭐ Populaire sur le plan Pro", async () => {
    setupSupabase({
      subData: null,
      subError: new Error("no sub"),
      currentPlanData: null,
    });
    renderPage();
    expect(await screen.findByText(/populaire/i)).toBeInTheDocument();
  });

  // 8. Prix mensuel affiché
  it("affiche le prix mensuel €9.99 pour le plan Pro", async () => {
    setupSupabase();
    renderPage();
    expect(await screen.findByText("€9.99")).toBeInTheDocument();
  });

  // 9. Bouton désactivé sur plan actuel
  it("désactive le bouton d'action sur le plan actuel de l'utilisateur", async () => {
    setupSupabase({ currentPlanData: planFree });
    renderPage();

    await waitFor(() => {
      const planActuelBtns = screen
        .getAllByRole("button")
        .filter((btn) => /plan actuel/i.test(btn.textContent ?? ""));
      expect(planActuelBtns.length).toBeGreaterThan(0);
      planActuelBtns.forEach((btn) => expect(btn).toBeDisabled());
    });
  });

  // 10. Bouton upgrade actif sur autres plans
  it("active les boutons 'Passer à ce plan' sur les plans non actifs", async () => {
    setupSupabase({ currentPlanData: planFree });
    renderPage();

    await waitFor(() => {
      const upgradeBtns = screen.getAllByRole("button", {
        name: /démarrer l'essai gratuit|passer à ce plan/i,
      });
      expect(upgradeBtns.length).toBeGreaterThan(0);
      upgradeBtns.forEach((btn) => expect(btn).not.toBeDisabled());
    });
  });

  // 11. Upgrade → checkout Stripe
  it("appelle create-checkout quand l'utilisateur choisit un plan payant", async () => {
    setupSupabase({ currentPlanData: planFree });
    (invokeAuthedFunction as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      url: "https://checkout.stripe.test/session",
    });
    renderPage();

    await waitFor(() => screen.getByText("Pro"));

    fireEvent.click(
      screen.getByRole("button", { name: /démarrer l'essai gratuit|passer à ce plan/i })
    );

    await waitFor(() => {
      expect(invokeAuthedFunction).toHaveBeenCalledWith("create-checkout", {
        planId: planPro.id,
        planName: planPro.name,
        providerIntent: false,
      });
    });
  });

  // 12. Pas de CTA prestataire parasite avec un plan gratuit actuel
  it("n'affiche pas l'activation prestataire quand l'utilisateur est sur un plan gratuit", async () => {
    setupSupabase({ currentPlanData: planFree });
    renderPage();

    await waitFor(() => screen.getByText("Pro"));
    expect(screen.queryByText(/abonnement compatible détecté/i)).not.toBeInTheDocument();
  });

  // 13. Toast erreur si le checkout échoue
  it("affiche toast.error si la création du checkout échoue", async () => {
    setupSupabase({ currentPlanData: planFree });
    (invokeAuthedFunction as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("checkout error"));
    renderPage();
    await waitFor(() => screen.getByText("Pro"));
    fireEvent.click(
      screen.getByRole("button", { name: /démarrer l'essai gratuit|passer à ce plan/i })
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("checkout error");
    });
  });

  // 14. Toast erreur si chargement des plans échoue
  it("affiche toast.error si le chargement des plans Supabase échoue", async () => {
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn(() =>
        Promise.resolve({ data: null, error: new Error("load error") })
      ),
      single: vi.fn(() => Promise.resolve({ data: null, error: null })),
    }));

    renderPage();

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Erreur lors du chargement des données"
      );
    });
  });

  // 15. Lien support email
  it("affiche le lien mailto:support@bentofix.com", async () => {
    setupSupabase({ subData: null, subError: new Error("none"), currentPlanData: null });
    renderPage();

    const link = await screen.findByRole("link", {
      name: /support@bentofix\.com/i,
    });
    expect(link).toHaveAttribute("href", "mailto:support@bentofix.com");
  });

  // 16. Section "Tous les Plans"
  it("affiche la section Tous les Plans", async () => {
    setupSupabase();
    renderPage();
    expect(await screen.findByText(/tous les plans/i)).toBeInTheDocument();
  });
});
