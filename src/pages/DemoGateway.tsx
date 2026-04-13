import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { canAccessProviderWorkspace, isPublicProviderProfileComplete } from "@/lib/providerAccess";
import { Building2, Home, Wrench, ArrowRight } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Footer } from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDemoCredentials, type DemoRole } from "@/lib/demoMode";
import { useRole } from "@/lib/useRole";

const roleCards: Array<{
  role: DemoRole;
  title: string;
  subtitle: string;
  accentClass: string;
  icon: typeof Home;
  buttonLabel: string;
}> = [
  {
    role: "tenant",
    title: "Tester comme Locataire",
    subtitle: "Parcours dossier, paiements, tickets et reputation locataire.",
    accentClass: "from-cyan-500/25 to-sky-500/10 border-cyan-300/40",
    icon: Home,
    buttonLabel: "Connecter au compte demo-tenant@bentofix.com",
  },
  {
    role: "owner",
    title: "Tester comme Proprietaire",
    subtitle: "Vue portefeuille immobilier, arbitrage des interventions et revenus.",
    accentClass: "from-amber-500/25 to-orange-500/10 border-amber-300/40",
    icon: Building2,
    buttonLabel: "Connecter au compte demo-owner@bentofix.com",
  },
  {
    role: "provider",
    title: "Tester comme Prestataire",
    subtitle: "Agenda, execution des interventions, devis et facturation terrain.",
    accentClass: "from-emerald-500/25 to-teal-500/10 border-emerald-300/40",
    icon: Wrench,
    buttonLabel: "Connecter au compte demo-pro@bentofix.com",
  },
];

export default function DemoGateway() {
  const navigate = useNavigate();
  const { setSelectedRole } = useRole();
  const { profile, user } = useAuth();
  const [loadingRole, setLoadingRole] = useState<DemoRole | null>(null);

  const loginAsDemo = async (role: DemoRole) => {
    setLoadingRole(role);

    try {
      const credentials = getDemoCredentials(role);
      const candidateEmails = [credentials.email, ...(credentials.fallbackEmails ?? [])];

      let authError: string | null = null;
      let authenticated = false;

      for (const email of candidateEmails) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password: credentials.password,
        });

        if (!error && data?.user) {
          authenticated = true;
          break;
        }

        authError = error?.message ?? "Identifiants demo invalides.";
      }

      if (!authenticated) {
        throw new Error(authError ?? "Connexion demo impossible");
      }

      const nextRole = role === "tenant" ? "locataire" : role === "owner" ? "proprietaire" : "provider";
      setSelectedRole(nextRole);

      toast.success("Mode demo active", {
        description: "Ce compte est protege en lecture seule.",
      });

      if (role === "provider") {
        const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);
        const providerOnboardingCompleted = isPublicProviderProfileComplete(profile);
        if (!providerWorkspaceEnabled) {
          navigate("/settings/billing?intent=provider", { replace: true });
        } else if (!providerOnboardingCompleted) {
          navigate("/onboarding-provider", { replace: true });
        } else {
          navigate("/provider", { replace: true });
        }
      } else {
        navigate("/dashboard", { replace: true });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur inattendue";
      toast.error("Connexion demo impossible", { description: message });
    } finally {
      setLoadingRole(null);
    }
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(1100px_480px_at_10%_0%,rgba(59,130,246,0.14),transparent),radial-gradient(900px_420px_at_95%_20%,rgba(245,158,11,0.16),transparent),linear-gradient(180deg,#f8fafc_0%,#eef2ff_100%)] text-slate-900">
      <div className="mx-auto max-w-6xl px-6 py-10">
        <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800">
          Mode demo : les modifications ne sont pas enregistrees et le role choisi est applique des la connexion.
        </div>

        <header className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight md:text-5xl">Selectionnez votre role de demonstration</h1>
          <p className="mt-3 max-w-3xl text-slate-600">
            Explorez l application comme un vrai utilisateur metier. Chaque compte demo est precharge avec des donnees vitrines.
          </p>
        </header>

        <section className="grid gap-5 md:grid-cols-3">
          {roleCards.map((card) => {
            const Icon = card.icon;
            const isLoading = loadingRole === card.role;

            return (
              <Card
                key={card.role}
                className={`relative overflow-hidden border bg-gradient-to-br ${card.accentClass} text-slate-900 backdrop-blur-sm`}
              >
                <div className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full bg-white/10 blur-3xl" />
                <CardHeader>
                  <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white/15">
                    <Icon className="h-6 w-6" />
                  </div>
                  <CardTitle className="text-xl">{card.title}</CardTitle>
                  <CardDescription className="text-slate-700">{card.subtitle}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    type="button"
                    disabled={loadingRole !== null}
                    onClick={() => loginAsDemo(card.role)}
                    className="h-auto w-full justify-between whitespace-normal bg-white text-slate-900 hover:bg-slate-100"
                  >
                    <span className="text-left">{isLoading ? "Connexion en cours..." : card.buttonLabel}</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </section>
      </div>

      <Footer />
    </div>
  );
}
