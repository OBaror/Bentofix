import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";
import { useRole } from "@/lib/useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { canAccessProviderWorkspace, getEffectiveSubscriptionTier } from "@/lib/providerAccess";
import { FEATURE_DISPLAY_ORDER, FEATURE_LABELS, getFeatureLimit, getPlanFeatures, isNumericFeatureKey } from "@/lib/subscriptionFeatures";
import type { Database } from "@/integrations/supabase/types";
import {
  Crown,
  User,
  Mail,
  Shield,
  Sparkles,
  ExternalLink,
  Loader2,
  History,
  ChevronRight,
  LogOut,
  Copy,
  Check,
  Zap,
  Clock,
  Lock,
  Bell,
  Eye,
  Sun,
  Moon,
  Globe,
} from "lucide-react";

const bentoFixIcon = new URL("../../Image maquette/image logo titre.png", import.meta.url).href;

type SubscriptionPlan = Database["public"]["Tables"]["subscription_plans"]["Row"];

type AppAuthRole = "locataire" | "proprietaire" | "provider" | "admin";

const isMissingUserIdColumnError = (message: string | undefined) => {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("user_id") && (normalized.includes("column") || normalized.includes("schema cache"));
};

const isMissingIdColumnError = (message: string | undefined) => {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("id") && (normalized.includes("column") || normalized.includes("schema cache"));
};

const isMissingRoleTextColumnError = (message: string | undefined) => {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("role_text") && (normalized.includes("column") || normalized.includes("schema cache"));
};

const getProfileRolePayload = (
  selectedRole: AppAuthRole,
): { role: "locataire" | "proprietaire"; role_text: string | null } => {
  if (selectedRole === "proprietaire") {
    return { role: "proprietaire", role_text: null };
  }

  if (selectedRole === "provider") {
    return { role: "locataire", role_text: "provider" };
  }

  return { role: "locataire", role_text: null };
};

const getLegacyProfileRolePayload = (selectedRole: AppAuthRole) => {
  if (selectedRole === "proprietaire") {
    return { role: "proprietaire" as const };
  }

  return { role: "locataire" as const };
};

export default function Settings() {
  const { user, profile, signOut } = useAuth();
  const { selectedRole, setSelectedRole, availableRoles: switchableRoles, canSwitchRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [subscribed, setSubscribed] = useState(false);
  const [subscriptionEnd, setSubscriptionEnd] = useState<string | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [checkingSubscription, setCheckingSubscription] = useState(true);
  const [upgrading, setUpgrading] = useState(false);
  const [managingPortal, setManagingPortal] = useState(false);
  const [switchingRole, setSwitchingRole] = useState<AppAuthRole | null>(null);
  const subscriptionCheckInFlight = useRef(false);

  const checkSubscription = useCallback(async () => {
    if (!user) {
      setCheckingSubscription(false);
      return;
    }

    if (subscriptionCheckInFlight.current) {
      return;
    }

    subscriptionCheckInFlight.current = true;

    try {
      const data = await invokeAuthedFunction<{ subscribed?: boolean; subscription_end?: string | null }>("check-subscription");
      setSubscribed(data.subscribed);
      setSubscriptionEnd(data.subscription_end);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Vérification d'abonnement impossible";
      if (message.toLowerCase().includes("session expirée")) {
        toast.error(message);
      }
      setSubscribed(false);
      setSubscriptionEnd(null);
    } finally {
      subscriptionCheckInFlight.current = false;
      setCheckingSubscription(false);
    }
  }, [user]);

  const loadPlans = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("subscription_plans")
        .select("*")
        .eq("is_active", true)
        .order("display_order", { ascending: true });

      if (error) {
        throw error;
      }

      setPlans((data ?? []) as SubscriptionPlan[]);
    } catch (error) {
      console.warn("Unable to load subscription plans in settings", error);
      setPlans([]);
    }
  }, []);

  useEffect(() => {
    if (user) {
      checkSubscription();
      void loadPlans();
    } else {
      setCheckingSubscription(false);
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get("success") === "true") {
      toast.success("Bienvenue dans le Plan Pro ! 🎉");
      if (user) {
        checkSubscription();
      }
    }
  }, [checkSubscription, loadPlans, user]);

  const handleUpgrade = async () => {
    setUpgrading(true);
    try {
      const data = await invokeAuthedFunction<{ url?: string }>("create-checkout");
      if (data?.url) window.open(data.url, "_blank");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur lors de la redirection vers le paiement";
      toast.error(message);
    } finally {
      setUpgrading(false);
    }
  };

  const handleManageSubscription = async () => {
    setManagingPortal(true);
    try {
      const data = await invokeAuthedFunction<{ url?: string }>("customer-portal");
      if (data?.url) window.open(data.url, "_blank");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur lors de l'ouverture du portail";
      toast.error(message);
    } finally {
      setManagingPortal(false);
    }
  };

  const activeRole: AppAuthRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const roleLabel =
    activeRole === "admin"
      ? "Administrateur"
      : activeRole === "provider"
      ? "Prestataire"
      : activeRole === "proprietaire"
      ? "Propriétaire"
      : "Locataire";
  const initials =
    profile?.full_name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join("") || "BF";
  const freePlan = plans.find((plan) => Number(plan.price_monthly ?? 0) === 0) ?? null;
  const paidPlans = plans
    .filter((plan) => Number(plan.price_monthly ?? 0) > 0)
    .sort((left, right) => Number(left.display_order ?? 0) - Number(right.display_order ?? 0));
  const featuredPaidPlan = paidPlans.find((plan) => plan.is_popular) ?? paidPlans[0] ?? null;
  const displayedPlan = subscribed ? featuredPaidPlan ?? freePlan : freePlan;
  const comparisonPlans = [freePlan, featuredPaidPlan].filter((plan): plan is SubscriptionPlan => Boolean(plan));
  const comparisonFeatureKeys = FEATURE_DISPLAY_ORDER.filter((featureKey) => comparisonPlans.some((plan) => getPlanFeatures(plan).includes(featureKey)));
  const displayedPlanFeatures = displayedPlan ? getPlanFeatures(displayedPlan).slice(0, 6) : [];
  const effectiveSubscriptionTier = useMemo(() => getEffectiveSubscriptionTier(profile, user), [profile, user]);
  const effectivePlanLabel = checkingSubscription
    ? "..."
    : `${effectiveSubscriptionTier === "free" ? "Plan Gratuit" : effectiveSubscriptionTier === "premium" ? "Plan Premium" : "Plan Pro"}${subscribed ? " (Actif)" : ""}`;

  const formatPlanFeatureValue = (plan: SubscriptionPlan | null, featureKey: keyof typeof FEATURE_LABELS) => {
    if (!plan) {
      return "-";
    }

    const hasFeature = getPlanFeatures(plan).includes(featureKey);
    if (!hasFeature) {
      return "Non";
    }

    if (isNumericFeatureKey(featureKey)) {
      const limit = getFeatureLimit(plan, featureKey);
      if (limit === -1) {
        return "Illimité";
      }

      return String(limit);
    }

    return "Inclus";
  };

  const [copiedEmail, setCopiedEmail] = useState(false);

  type UserMetadata = { role?: string };
  const userMetadataRole = (user?.user_metadata as unknown as UserMetadata)?.role;

  const handleCopyEmail = () => {
    if (user?.email) {
      navigator.clipboard.writeText(user.email);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const availableRoles = Array.from(new Set<AppAuthRole>([
    ...switchableRoles,
    ...(activeRole === "admin" ? ["admin" as const] : []),
  ]));

  const switchRole = async (nextRole: AppAuthRole) => {
    if (!user || nextRole === activeRole) {
      return;
    }

    setSwitchingRole(nextRole);

    try {
      const rolePayload = getProfileRolePayload(nextRole);
      const legacyRolePayload = getLegacyProfileRolePayload(nextRole);

      const updateProfileWithColumnFallback = async (column: "user_id" | "id") => {
        const primary = await supabase
          .from("profiles")
          .update(rolePayload)
          .eq(column, user.id);

        if (!primary.error) {
          return;
        }

        if (!isMissingRoleTextColumnError(primary.error.message)) {
          throw primary.error;
        }

        const legacy = await supabase
          .from("profiles")
          .update(legacyRolePayload)
          .eq(column, user.id);

        if (legacy.error) {
          throw legacy.error;
        }
      };

      try {
        await updateProfileWithColumnFallback("id");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!isMissingUserIdColumnError(message) && !isMissingIdColumnError(message)) {
          throw error;
        }

        await updateProfileWithColumnFallback("user_id");
      }

      await supabase.auth.updateUser({
        data: {
          role: nextRole,
          roles: Array.from(new Set([...availableRoles, nextRole])),
        },
      });

      toast.success("Rôle actif mis à jour.");

      if (nextRole !== "admin") {
        setSelectedRole(nextRole);
      }

      if (nextRole === "provider") {
        navigate(canAccessProviderWorkspace(profile, user) ? "/provider" : "/settings/billing?intent=provider");
      } else {
        navigate("/dashboard");
      }

      window.location.reload();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de changer de rôle";
      toast.error(message);
    } finally {
      setSwitchingRole(null);
    }
  };

  const isLight = theme === "light";

  return (
    <div className={`min-h-screen pb-24 md:pb-8 ${isLight ? "bg-slate-50" : "bg-[#020617]"}`}>
      {/* Entête Principal */}
      <div
        className={`sticky top-0 z-10 border-b backdrop-blur-md ${
          isLight ? "border-slate-200 bg-white/95" : "border-indigo-500/20 bg-[#020617]/95"
        }`}
      >
        <div className="mx-auto max-w-6xl px-4 py-6 md:px-8">
          <h1 className={`text-3xl font-bold ${isLight ? "text-slate-900" : "text-slate-100"}`}>Compte & Paramètres</h1>
          <p className={`mt-1 text-sm ${isLight ? "text-slate-600" : "text-slate-400"}`}>Gérez votre profil, abonnement et préférences</p>
        </div>
      </div>

      {/* Contenu Principal */}
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        
        {/* SECTION 1: PROFIL - En avant */}
        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          {/* Colonne Gauche - Compte & Actions */}
          <div className="space-y-6">
            {/* Carte Compte */}
            <div
              className={`rounded-2xl border p-6 ${
                isLight
                  ? "border-slate-200 bg-white text-slate-900 shadow-sm"
                  : "border-indigo-500/25 bg-gradient-to-br from-[#0f1b47] to-[#071235] text-slate-100"
              }`}
            >
              <h2 className={`text-lg font-semibold flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                <User className="h-5 w-5 text-indigo-400" />
                Profil
              </h2>

              {/* Avatar Principal */}
              <div
                className={`mt-5 flex items-center gap-4 rounded-xl border p-4 backdrop-blur-sm ${
                  isLight ? "border-slate-200 bg-slate-50" : "border-indigo-500/20 bg-[#0c1a47]"
                }`}
              >
                <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-indigo-400/50 bg-gradient-to-br from-indigo-500 to-indigo-700 text-xl font-bold text-indigo-50 shadow-lg">
                  {initials}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-semibold truncate ${isLight ? "text-slate-900" : "text-slate-100"}`}>{profile?.full_name || "Utilisateur BentoFix"}</p>
                  <p className={`text-xs truncate ${isLight ? "text-slate-600" : "text-slate-400"}`}>{user?.email}</p>
                  <Badge className="mt-2 border-indigo-400/50 bg-indigo-500/20 text-indigo-200">
                    {roleLabel}
                  </Badge>
                    {((profile?.role_text === "provider") || userMetadataRole === "provider") && (
                        <div className="mt-3">
                          <button
                            type="button"
                            onClick={() => user?.id ? navigate(`/providers/${user.id}/edit`) : navigate("/onboarding-provider#public-profile")}
                            className="text-sm text-blue-600 hover:underline"
                          >
                            Modifier profil prestataire
                          </button>
                        </div>
                    )}
                </div>
              </div>

              {/* Informations Détaillées */}
              <div className="mt-5 space-y-3">
                <div className={`rounded-lg border p-3 ${isLight ? "border-slate-200 bg-white" : "border-indigo-500/15 bg-[#0a1635]"}`}>
                  <p className={`text-xs mb-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>Email</p>
                  <div className="flex items-center justify-between gap-2">
                    <p className={`text-sm font-medium truncate ${isLight ? "text-slate-800" : "text-slate-200"}`}>{user?.email}</p>
                    <button
                      onClick={handleCopyEmail}
                      className={`p-1.5 rounded-md transition ${isLight ? "hover:bg-slate-100" : "hover:bg-indigo-500/10"}`}
                      title="Copier l'email"
                    >
                      {copiedEmail ? (
                        <Check className="h-4 w-4 text-green-400" />
                      ) : (
                        <Copy className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>

                {profile?.role_text !== "admin" && profile?.role_text !== "super_admin" && (
                  <div className={`rounded-lg border p-3 ${isLight ? "border-slate-200 bg-white" : "border-indigo-500/15 bg-[#0a1635]"}`}>
                    <p className={`text-xs mb-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>Rôle Utilisateur</p>
                    <div className="flex items-center justify-between">
                      <p className={`text-sm font-medium ${isLight ? "text-slate-800" : "text-slate-200"}`}>{roleLabel}</p>
                      <Badge variant="secondary" className="border-amber-500/30 bg-amber-500/10 text-amber-200">
                        {roleLabel === "Propriétaire" && "Gestionnaire"}
                        {roleLabel === "Locataire" && "Occupant"}
                        {roleLabel === "Prestataire" && "Technicien"}
                      </Badge>
                    </div>

                    <div className="mt-3 space-y-2">
                      <p className={`text-xs ${isLight ? "text-slate-600" : "text-slate-400"}`}>Changer de rôle actif</p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={activeRole === "locataire" ? "default" : "outline"}
                          disabled={!availableRoles.includes("locataire") || !!switchingRole}
                          onClick={() => switchRole("locataire")}
                        >
                          {switchingRole === "locataire" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                          Locataire
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={activeRole === "proprietaire" ? "default" : "outline"}
                          disabled={!availableRoles.includes("proprietaire") || !!switchingRole}
                          onClick={() => switchRole("proprietaire")}
                        >
                          {switchingRole === "proprietaire" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                          Propriétaire
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={activeRole === "provider" ? "default" : "outline"}
                          disabled={!availableRoles.includes("provider") || !!switchingRole}
                          onClick={() => switchRole("provider")}
                        >
                          {switchingRole === "provider" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                          Prestataire
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                <div className={`rounded-lg border p-3 ${isLight ? "border-slate-200 bg-white" : "border-indigo-500/15 bg-[#0a1635]"}`}>
                  <p className={`text-xs mb-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>Membre depuis</p>
                  <p className={`text-sm font-medium ${isLight ? "text-slate-800" : "text-slate-200"}`}>
                    {user?.created_at ? new Date(user.created_at).toLocaleDateString("fr-FR", {
                      year: "numeric",
                      month: "long",
                      day: "numeric"
                    }) : "---"}
                  </p>
                </div>
              </div>
            </div>

            {activeRole === "provider" ? (
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  isLight ? "border-slate-200 bg-white shadow-sm" : "border-amber-500/20 bg-gradient-to-br from-[#2b1f07] to-[#171127]"
                }`}
              >
                <div>
                  <p className={`text-sm font-semibold ${isLight ? "text-slate-900" : "text-slate-100"}`}>Profil public prestataire</p>
                  <p className={`mt-1 text-xs ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                    Votre fiche visible par les clients se modifie depuis l'editeur de profil.
                  </p>
                </div>
                <Button type="button" variant="outline" onClick={() => navigate("/profile")} className="w-full justify-between">
                  Modifier mon profil public
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            ) : null}

            {/* Carte Actions Sécurité */}
            <div
              className={`rounded-2xl border p-4 space-y-2 ${
                isLight ? "border-slate-200 bg-white shadow-sm" : "border-indigo-500/20 bg-gradient-to-br from-[#0f1b47] to-[#071235]"
              }`}
            >
              <button
                onClick={() => navigate("/auth?reset=true")}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-sm transition border ${
                  isLight
                    ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    : "border-indigo-500/15 bg-[#0a1635] text-slate-200 hover:bg-indigo-500/10"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Lock className="h-4 w-4 text-indigo-400" />
                  Changer le mot de passe
                </span>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </button>

              <button
                onClick={() => toast.info("Paramètres de notification à implémenter")}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-sm transition border ${
                  isLight
                    ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    : "border-indigo-500/15 bg-[#0a1635] text-slate-200 hover:bg-indigo-500/10"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Bell className="h-4 w-4 text-indigo-400" />
                  Notifications
                </span>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </button>

              <div className={`rounded-xl border px-4 py-3 ${isLight ? "border-slate-200 bg-slate-50" : "border-indigo-500/15 bg-[#0a1635]"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`flex items-center gap-3 text-sm ${isLight ? "text-slate-700" : "text-slate-200"}`}>
                    <Eye className="h-4 w-4 text-indigo-400" />
                    Affichage & Thème
                  </span>
                </div>

                <div className="mt-3 flex gap-2">
                  <Button
                    type="button"
                    variant={theme === "light" ? "default" : "outline"}
                    onClick={() => {
                      setTheme("light");
                      toast.success("Mode clair activé");
                    }}
                    className="h-8 rounded-lg"
                  >
                    <Sun className="mr-1 h-3.5 w-3.5" />
                    Mode clair
                  </Button>

                  <Button
                    type="button"
                    variant={theme === "dark" ? "default" : "outline"}
                    onClick={() => {
                      setTheme("dark");
                      toast.success("Mode sombre activé");
                    }}
                    className="h-8 rounded-lg"
                  >
                    <Moon className="mr-1 h-3.5 w-3.5" />
                    Mode sombre
                  </Button>
                </div>
              </div>
            </div>

            {/* Historique & Sécurité */}
            <div
              className={`rounded-2xl border p-4 space-y-2 ${
                isLight ? "border-slate-200 bg-white shadow-sm" : "border-indigo-500/20 bg-gradient-to-br from-[#0f1b47] to-[#071235]"
              }`}
            >
              <button
                onClick={() => toast.info("Historique de paiement - Accès via Stripe Portal")}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-sm transition border ${
                  isLight
                    ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    : "border-indigo-500/15 bg-[#0a1635] text-slate-200 hover:bg-indigo-500/10"
                }`}
              >
                <span className="flex items-center gap-3">
                  <History className="h-4 w-4 text-indigo-400" />
                  Historique de paiement
                </span>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </button>

              <button
                onClick={() => toast.info("Sécurité du compte - Activité de connexion")}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-sm transition border ${
                  isLight
                    ? "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    : "border-indigo-500/15 bg-[#0a1635] text-slate-200 hover:bg-indigo-500/10"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Shield className="h-4 w-4 text-indigo-400" />
                  Sécurité & Appareils
                </span>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            {/* Bouton Déconnexion */}
            <Button
              onClick={handleSignOut}
              className="w-full rounded-xl border-red-400/30 bg-red-500/5 text-red-200 hover:bg-red-500/10 hover:text-red-100 border transition"
            >
              <LogOut className="mr-2 h-4 w-4" />
              Se déconnecter
            </Button>

            {/* Footer Version */}
            <div
              className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-xs ${
                isLight ? "border-slate-200 bg-white text-slate-500" : "border-slate-700/50 bg-slate-900/30 text-slate-500"
              }`}
            >
              <img src={bentoFixIcon} alt="BentoFix" className="h-3.5 w-3.5 rounded" />
              <span>BENTOFIX v2.4.0</span>
            </div>
          </div>

          {/* Colonne Droite - Abonnement */}
          {profile?.role_text !== "admin" && profile?.role_text !== "super_admin" && (
          <div className="space-y-6">
            {/* Carte Abonnement */}
            <div
              className={`rounded-2xl border p-6 ${
                isLight ? "border-slate-200 bg-white text-slate-900 shadow-sm" : "border-indigo-500/25 bg-gradient-to-br from-[#0f1b47] to-[#071235] text-slate-100"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <h2 className={`text-lg font-semibold flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                  <Crown className="h-5 w-5 text-amber-400" />
                  ABONNEMENT
                </h2>
                <Badge className={isLight ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-indigo-300/30 bg-indigo-400/20 text-indigo-100"}>Mensuel</Badge>
              </div>

              <Separator className={`my-4 ${isLight ? "bg-slate-200" : "bg-indigo-500/20"}`} />

              {/* Plan Card */}
              <div className={`rounded-xl border p-5 ${isLight ? "border-indigo-200 bg-gradient-to-br from-indigo-50 to-white" : "border-indigo-400/30 bg-gradient-to-br from-indigo-500/10 to-indigo-600/5"}`}>
                <div className="flex items-start justify-between">
                  <div>
                    <p className={`text-xs font-semibold uppercase tracking-wide ${isLight ? "text-indigo-600" : "text-indigo-300"}`}>Plan Actuel</p>
                    <h3 className={`mt-1 text-2xl font-bold ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                      {effectivePlanLabel}
                    </h3>
                    {(!checkingSubscription && displayedPlan?.name) ? (
                      <p className={`mt-1 text-sm ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                        {displayedPlan.name}
                      </p>
                    ) : null}
                  </div>
                  {subscribed && <Zap className="h-6 w-6 text-amber-400" />}
                </div>

                {checkingSubscription ? (
                  <div className={`mt-4 flex items-center gap-2 text-sm ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Vérification en cours...
                  </div>
                ) : (
                  <>
                    {/* Avantages */}
                    <div className="mt-5 space-y-2">
                      {displayedPlanFeatures.length > 0 ? displayedPlanFeatures.map((featureKey) => (
                        <div key={featureKey} className={`flex items-center gap-3 text-sm ${isLight ? "text-slate-700" : "text-slate-200"}`}>
                          <Sparkles className={`h-4 w-4 ${isLight ? "text-indigo-500" : "text-indigo-400"}`} />
                          <span>
                            {FEATURE_LABELS[featureKey]}
                            {isNumericFeatureKey(featureKey) ? ` : ${formatPlanFeatureValue(displayedPlan, featureKey)}` : ""}
                          </span>
                        </div>
                      )) : (
                        <p className={`text-sm ${isLight ? "text-slate-500" : "text-slate-400"}`}>Aucune fonctionnalité chargée.</p>
                      )}
                    </div>

                    {/* Renouvellement */}
                    {subscriptionEnd && (
                      <div className={`mt-4 rounded-lg border p-3 flex items-center gap-2 ${isLight ? "border-indigo-200 bg-indigo-950 text-white" : "border-indigo-500/20 bg-[#0a1635]"}`}>
                        <Clock className={`h-4 w-4 ${isLight ? "text-indigo-200" : "text-indigo-400"}`} />
                        <span className={`text-xs ${isLight ? "text-indigo-50" : "text-slate-300"}`}>
                          Renouvellement le <strong>{new Date(subscriptionEnd).toLocaleDateString("fr-FR")}</strong>
                        </span>
                      </div>
                    )}

                    {/* CTA Button */}
                    {subscribed ? (
                      <Button
                        onClick={handleManageSubscription}
                        disabled={managingPortal}
                        className="mt-5 w-full rounded-xl bg-indigo-500 text-indigo-50 hover:bg-indigo-600 transition"
                      >
                        {managingPortal ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <ExternalLink className="mr-2 h-4 w-4" />
                        )}
                        Gérer via Stripe
                      </Button>
                    ) : (
                      <>
                        <Button
                          onClick={handleUpgrade}
                          disabled={upgrading}
                          className="mt-5 w-full rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-600 text-indigo-50 hover:from-indigo-600 hover:to-indigo-700 transition font-medium"
                        >
                          {upgrading ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : (
                            <Crown className="mr-2 h-4 w-4" />
                          )}
                          {featuredPaidPlan ? `Activer ${featuredPaidPlan.name} (${Number(featuredPaidPlan.price_monthly).toFixed(2)}€/mois)` : "Activer une offre payante"}
                        </Button>
                        <p className={`mt-3 text-center text-xs ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                          7 jours d'essai gratuit • Annulation à tout moment
                        </p>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Comparaison Plans */}
            <div
              className={`rounded-2xl border p-6 ${
                isLight ? "border-slate-200 bg-white text-slate-900 shadow-sm" : "border-indigo-500/25 bg-gradient-to-br from-[#0f1b47] to-[#071235] text-slate-100"
              }`}
            >
              <h3 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                <Globe className="h-5 w-5 text-indigo-400" />
                Comparaison des plans
              </h3>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-indigo-500/20">
                      <th className={`text-left py-3 px-2 font-medium ${isLight ? "text-slate-600" : "text-slate-300"}`}>Fonctionnalité</th>
                      {comparisonPlans.map((plan) => (
                        <th key={plan.id} className={`text-center py-3 px-2 font-medium ${isLight ? "text-slate-600" : "text-slate-300"}`}>{plan.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonFeatureKeys.map((featureKey, index) => (
                      <tr key={featureKey} className={index < comparisonFeatureKeys.length - 1 ? "border-b border-indigo-500/15" : ""}>
                        <td className={`py-3 px-2 ${isLight ? "text-slate-800" : "text-slate-200"}`}>{FEATURE_LABELS[featureKey]}</td>
                        {comparisonPlans.map((plan) => (
                          <td key={`${plan.id}-${featureKey}`} className={`py-3 px-2 text-center ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                            <span className={formatPlanFeatureValue(plan, featureKey) !== "Non" ? "font-medium text-indigo-300 dark:text-indigo-300" : ""}>
                              {formatPlanFeatureValue(plan, featureKey)}
                            </span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
