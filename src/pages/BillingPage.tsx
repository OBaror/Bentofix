import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Check,
  X,
  Crown,
  ArrowRight,
  Loader2,
  AlertCircle,
  Zap,
} from "lucide-react";
import { getPlanFeatures, FEATURE_LABELS } from "@/lib/subscriptionFeatures";

// Modal for plan details (copied/adapted from PricingGrid)
function PlanDetailModal({ open, onClose, plan, featureList, friendlyNames }) {
  if (!open || !plan) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl max-w-lg w-full p-8 relative">
        <button onClick={onClose} className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 text-xl">×</button>
        <h2 className="text-2xl font-bold mb-2 text-slate-900 dark:text-white">Détail du plan {plan.name}</h2>
        {plan.description && <p className="mb-4 text-slate-600 dark:text-slate-300">{plan.description}</p>}
        <ul className="space-y-3 mb-4">
          {featureList.map((featureKey) => (
            <li key={featureKey} className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mt-2" />
              <span>{friendlyNames[featureKey] || featureKey}</span>
            </li>
          ))}
        </ul>
        <div className="text-xs text-slate-400">ID du plan : {plan.id}</div>
      </div>
    </div>
  );
}
import type { Database } from "@/integrations/supabase/types";
import { canAccessProviderWorkspace, getEffectiveSubscriptionTier, hasProviderRole, isPaidPlanName, mapPlanNameToSubscriptionTier } from "@/lib/providerAccess";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";

type SubscriptionPlan = Database["public"]["Tables"]["subscription_plans"]["Row"];
type UserSubscription = Database["public"]["Tables"]["user_subscriptions"]["Row"];
type CheckSubscriptionResponse = {
  subscribed?: boolean;
  subscription_end?: string | null;
  subscription_status?: string | null;
  plan_id?: string | null;
  plan_name?: string | null;
};

function findCurrentPlanFromTier(plans: SubscriptionPlan[], tier: "free" | "pro" | "premium") {
  const matches = plans
    .filter((plan) => mapPlanNameToSubscriptionTier(plan.name) === tier)
    .sort((left, right) => Number(left.display_order ?? 0) - Number(right.display_order ?? 0));

  if (matches.length > 0) {
    return matches[0];
  }

  if (tier === "premium") {
    return [...plans]
      .filter((plan) => Number(plan.price_monthly ?? 0) > 0)
      .sort((left, right) => Number(right.price_monthly ?? 0) - Number(left.price_monthly ?? 0))[0] ?? null;
  }

  if (tier === "pro") {
    return [...plans]
      .filter((plan) => Number(plan.price_monthly ?? 0) > 0)
      .sort((left, right) => Number(left.price_monthly ?? 0) - Number(right.price_monthly ?? 0))[0] ?? null;
  }

  return plans.find((plan) => Number(plan.price_monthly ?? 0) === 0) ?? null;
}

function findPlanFromStripeState(
  plans: SubscriptionPlan[],
  stripePlanId: string | null | undefined,
  stripePlanName: string | null | undefined,
  fallbackTier: "free" | "pro" | "premium",
) {
  if (stripePlanId) {
    const directMatch = plans.find((plan) => plan.id === stripePlanId);
    if (directMatch) {
      return directMatch;
    }
  }

  const normalizedPlanName = typeof stripePlanName === "string" ? stripePlanName.trim().toLowerCase() : "";
  if (normalizedPlanName) {
    const directMatch = plans.find((plan) => plan.name.trim().toLowerCase() === normalizedPlanName);
    if (directMatch) {
      return directMatch;
    }

    return findCurrentPlanFromTier(plans, mapPlanNameToSubscriptionTier(stripePlanName));
  }

  const paidFallbackTier = fallbackTier === "free" ? "pro" : fallbackTier;
  return findCurrentPlanFromTier(plans, paidFallbackTier);
}

function findPlanById(plans: SubscriptionPlan[], planId: string | null | undefined) {
  if (!planId) {
    return null;
  }

  return plans.find((plan) => plan.id === planId) ?? null;
}

function resolveProviderActivationTier(
  currentPlan: SubscriptionPlan | null,
  stripePlanName: string | null | undefined,
  effectiveSubscriptionTier: "free" | "pro" | "premium",
) {
  if (currentPlan) {
    const tier = mapPlanNameToSubscriptionTier(currentPlan.name);
    return tier === "premium" ? "premium" : "pro";
  }

  if (stripePlanName) {
    const tier = mapPlanNameToSubscriptionTier(stripePlanName);
    return tier === "premium" ? "premium" : "pro";
  }

  return effectiveSubscriptionTier === "premium" ? "premium" : "pro";
}

export default function BillingPage() {
  // Modal state for plan details
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailPlan, setDetailPlan] = useState(null);
  const [detailFeatures, setDetailFeatures] = useState([]);
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [userSubscription, setUserSubscription] = useState<UserSubscription | null>(null);
  const [currentPlan, setCurrentPlan] = useState<SubscriptionPlan | null>(null);
  const [stripeSubscription, setStripeSubscription] = useState<CheckSubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState<string | null>(null);
  const [managingPortal, setManagingPortal] = useState(false);
  const providerAutoActivationInFlight = useRef(false);

  const preselectedPlanId = searchParams.get("plan");
  const providerIntent = searchParams.get("intent") === "provider";
  const checkoutState = searchParams.get("checkout");
  const providerRoleActive = hasProviderRole(profile, user);
  const providerWorkspaceActive = canAccessProviderWorkspace(profile, user);
  const providerOnboardingCompleted = user?.user_metadata?.provider_onboarding_completed === true;
  const effectiveSubscriptionTier = useMemo(
    () => getEffectiveSubscriptionTier(profile, user),
    [profile, user],
  );
  const currentPlanUnlocksProvider = Boolean(currentPlan && isPaidPlanName(currentPlan.name));
  const stripeSubscriptionUnlocksProvider = useMemo(() => {
    if (!stripeSubscription?.subscribed) {
      return false;
    }

    if (stripeSubscription.plan_name) {
      return isPaidPlanName(stripeSubscription.plan_name);
    }

    if (stripeSubscription.plan_id) {
      const remotePlan = findPlanById(plans, stripeSubscription.plan_id);
      return Boolean(remotePlan && isPaidPlanName(remotePlan.name));
    }

    return effectiveSubscriptionTier === "pro" || effectiveSubscriptionTier === "premium";
  }, [effectiveSubscriptionTier, plans, stripeSubscription]);
  const alreadyPaidProfessional = useMemo(() => {
    const tier = effectiveSubscriptionTier;
    return tier === "pro" || tier === "premium" || currentPlanUnlocksProvider || stripeSubscriptionUnlocksProvider;
  }, [currentPlanUnlocksProvider, effectiveSubscriptionTier, stripeSubscriptionUnlocksProvider]);

  const syncSubscriptionTier = useCallback(async (targetTier: "free" | "pro" | "premium") => {
    if (!user) {
      throw new Error("Utilisateur non connecté");
    }

    const updateById = await supabase
      .from("profiles")
      .update({ subscription_tier: targetTier })
      .eq("id", user.id);

    if (!updateById.error) {
      return;
    }

    const updateByUserId = await supabase
      .from("profiles")
      .update({ subscription_tier: targetTier })
      .eq("user_id", user.id);

    if (updateByUserId.error) {
      throw updateByUserId.error;
    }
  }, [user]);

  useEffect(() => {
    const loadData = async () => {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        const [plansResult, subscriptionResult] = await Promise.all([
          supabase
            .from("subscription_plans")
            .select("*")
            .eq("is_active", true)
            .order("display_order", { ascending: true }),
          supabase
            .from("user_subscriptions")
            .select("*")
            .eq("user_id", user.id)
            .in("status", ["active", "trialing"])
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        if (plansResult.error) {
          throw plansResult.error;
        }

        const resolvedPlans = (plansResult.data || []) as SubscriptionPlan[];
        setPlans(resolvedPlans);

        const inferredCurrentPlan = findCurrentPlanFromTier(resolvedPlans, effectiveSubscriptionTier);
        const localSubscription = subscriptionResult.error ? null : subscriptionResult.data as UserSubscription | null;
        setUserSubscription(localSubscription);

        if (localSubscription) {
          // Only resolve a local plan if it actually exists in our current list of plans.
          // Do NOT fallback to an inferred plan here — that caused newly created plans
          // to become everyone's active plan when `plan_id` didn't match any known plan.
          const localPlan = findPlanById(resolvedPlans, localSubscription.plan_id);
          if (localPlan) {
            setCurrentPlan(localPlan);

            const nextTier = mapPlanNameToSubscriptionTier(localPlan.name);
            if (profile?.subscription_tier !== nextTier) {
              void syncSubscriptionTier(nextTier)
                .then(() => refreshProfile())
                .catch((syncError) => {
                  console.warn("Unable to sync local subscription tier", syncError);
                });
            }
          } else {
            // If the user's subscription references an unknown plan id, don't autoset
            // the current plan to an inferred plan — leave currentPlan as-is so we
            // don't mistakenly assign the newest created plan to all users.
            console.warn("User subscription references unknown plan id:", localSubscription.plan_id);
          }
        } else if (inferredCurrentPlan) {
          // Only set an inferred current plan when the user has no explicit
          // subscription or stored subscription_tier. Prevents newly created
          // plans from becoming everyone's active plan unexpectedly.
          if (!localSubscription && !profile?.subscription_tier) {
            setCurrentPlan(inferredCurrentPlan);
          }
        }

        void (async () => {
          try {
            const response = await invokeAuthedFunction<CheckSubscriptionResponse>("check-subscription");
            const remoteSubscription = response?.subscribed ? response : null;
            setStripeSubscription(remoteSubscription);

            if (!remoteSubscription?.subscribed) {
              return;
            }

            const remotePlan = findPlanFromStripeState(
              resolvedPlans,
              remoteSubscription.plan_id,
              remoteSubscription.plan_name,
              effectiveSubscriptionTier,
            );

            if (remotePlan) {
              setCurrentPlan((previousPlan) => previousPlan ?? remotePlan);
              const nextTier = mapPlanNameToSubscriptionTier(remotePlan.name);
              if (profile?.subscription_tier !== nextTier) {
                await syncSubscriptionTier(nextTier);
                await refreshProfile();
              }
            }
          } catch (remoteError) {
            console.warn("Unable to confirm Stripe subscription state", remoteError);
            setStripeSubscription(null);
          }
        })();
      } catch (error) {
        toast.error("Erreur lors du chargement des données");
        console.error(error);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [effectiveSubscriptionTier, profile?.subscription_tier, refreshProfile, syncSubscriptionTier, user]);

  useEffect(() => {
    if (!providerIntent || !providerWorkspaceActive || !user) {
      return;
    }

    navigate(providerOnboardingCompleted ? "/provider" : "/onboarding-provider", { replace: true });
  }, [navigate, providerIntent, providerOnboardingCompleted, providerWorkspaceActive, user]);

  useEffect(() => {
    if (checkoutState === "success") {
      toast.success(providerIntent ? "Essai prestataire activé." : "Abonnement activé.");
      return;
    }

    if (checkoutState === "canceled") {
      toast.error("Paiement annulé.");
    }
  }, [checkoutState, providerIntent]);

  const activateProviderWorkspace = useCallback(async (targetTier: "free" | "pro" | "premium") => {
    if (!user) {
      throw new Error("Utilisateur non connecté");
    }

    const updateById = await supabase
      .from("profiles")
      .update({ role_text: "provider", subscription_tier: targetTier })
      .eq("id", user.id);

    if (updateById.error) {
      const updateByUserId = await supabase
        .from("profiles")
        .update({ role_text: "provider", subscription_tier: targetTier })
        .eq("user_id", user.id);

      if (updateByUserId.error) {
        throw updateByUserId.error;
      }
    }

    const existingRoles = Array.isArray(user.user_metadata?.roles)
      ? user.user_metadata.roles.filter((entry): entry is string => typeof entry === "string")
      : [];

    const { error: authUpdateError } = await supabase.auth.updateUser({
      data: {
        ...user.user_metadata,
        role: "provider",
        roles: Array.from(new Set(["provider", ...existingRoles])),
        subscription_tier: targetTier,
        provider_subscription_tier: targetTier,
        provider_subscription_active: targetTier === "pro" || targetTier === "premium",
        provider_onboarding_completed: false,
      },
    });

    if (authUpdateError) {
      throw authUpdateError;
    }

    const { error: notificationError } = await supabase.from("notifications").insert({
      user_id: user.id,
      title: "Espace prestataire activé",
      message: "Votre abonnement professionnel est actif. Finalisez votre profil prestataire, votre planning et vos préférences de mission.",
      type: "systeme",
      link: "/onboarding-provider",
    });

    if (notificationError) {
      console.warn("Failed to create provider activation notification:", notificationError.message);
    }

    await refreshProfile();
  }, [refreshProfile, user]);

  useEffect(() => {
    if (
      !providerIntent ||
      loading ||
      !user ||
      providerRoleActive ||
      providerWorkspaceActive ||
      !alreadyPaidProfessional ||
      providerAutoActivationInFlight.current
    ) {
      return;
    }

    providerAutoActivationInFlight.current = true;
    const targetTier = resolveProviderActivationTier(
      currentPlan,
      stripeSubscription?.plan_name,
      effectiveSubscriptionTier,
    );
    let active = true;

    void (async () => {
      try {
        await syncSubscriptionTier(targetTier);
        await activateProviderWorkspace(targetTier);
        if (active) {
          toast.success("Mode prestataire activé.");
        }
      } catch (error) {
        providerAutoActivationInFlight.current = false;
        if (active) {
          console.error("Automatic provider activation failed", error);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [
    activateProviderWorkspace,
    alreadyPaidProfessional,
    currentPlan,
    effectiveSubscriptionTier,
    loading,
    providerIntent,
    providerRoleActive,
    providerWorkspaceActive,
    stripeSubscription?.plan_name,
    syncSubscriptionTier,
    user,
  ]);

  const handleUpgradePlan = async (targetPlan: SubscriptionPlan) => {
    if (!user || targetPlan.id === currentPlan?.id) return;

    if (providerIntent && !isPaidPlanName(targetPlan.name)) {
      toast.error("Le mode prestataire nécessite un abonnement payant.");
      return;
    }

    setUpgrading(targetPlan.id);

    try {
      if (Number(targetPlan.price_monthly ?? 0) === 0) {
        toast.info("Le plan gratuit est déjà disponible par défaut.");
        return;
      }

      const data = await invokeAuthedFunction<{ url?: string }>("create-checkout", {
        planId: targetPlan.id,
        planName: targetPlan.name,
        providerIntent,
      });

      if (!data?.url) {
        throw new Error("Aucune URL de paiement Stripe n'a été retournée.");
      }

      window.location.assign(data.url);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Impossible de changer le plan"
      );
    } finally {
      setUpgrading(null);
    }
  };

  const handleActivateProviderFromCurrentPlan = async () => {
    if (!currentPlan || !alreadyPaidProfessional) {
      toast.error("Choisissez d'abord un abonnement professionnel actif.");
      return;
    }

    setUpgrading("activate-provider");

    try {
      const nextTier = mapPlanNameToSubscriptionTier(currentPlan.name);
      await syncSubscriptionTier(nextTier);
      await activateProviderWorkspace(nextTier);
      toast.success("Mode prestataire activé.");
      navigate("/onboarding-provider", { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d'activer le mode prestataire");
    } finally {
      setUpgrading(null);
    }
  };

  const handleManageSubscription = async () => {
    setManagingPortal(true);
    try {
      const data = await invokeAuthedFunction<{ url?: string }>("customer-portal");
      if (!data?.url) {
        throw new Error("Aucune URL de portail Stripe n'a été retournée.");
      }

      window.location.assign(data.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d'ouvrir le portail d'abonnement");
    } finally {
      setManagingPortal(false);
    }
  };

  const displayedSubscriptionStatus = userSubscription?.status ?? stripeSubscription?.subscription_status ?? null;
  const displayedSubscriptionEnd = userSubscription?.next_billing_date ?? stripeSubscription?.subscription_end ?? null;
  const isTrialing = displayedSubscriptionStatus === "trialing";

  if (loading) {
    return (
      <div className="space-y-6 p-6 md:p-8">
        <div className="h-10 w-48 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-700" />
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-96 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-700"
          />
        ))}
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-700 dark:bg-slate-800">
        <p className="text-slate-600 dark:text-slate-300">
          Veuillez vous connecter pour gérer votre abonnement.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 p-4 md:p-8">
      {/* Header */}
      <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
        <h1 className="flex items-center gap-3 text-3xl font-bold text-slate-900 dark:text-white">
          <Crown className="h-8 w-8 text-amber-500" />
          {providerIntent ? "Devenir prestataire" : "Votre Abonnement"}
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-400">
          {providerIntent
            ? "Le mode prestataire est réservé aux comptes avec abonnement professionnel actif. Choisissez un plan payant puis finalisez votre profil métier."
            : "Gérez votre plan et accédez à l'ensemble des fonctionnalités"}
        </p>
        {providerIntent ? (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            Le plan Pro est le point d'entree recommande pour debloquer l'espace prestataire, le planning professionnel et les notifications liees aux interventions.
            Le premier abonnement payant demarre avec <strong>7 jours d'essai gratuit</strong>. Le passage vers Enterprise declenche aussi 7 jours d'essai lors de la premiere montee sur cette offre, annulable a tout moment depuis le portail client Stripe.
          </div>
        ) : null}
      </div>

      <div className="rounded-3xl border border-indigo-200 bg-indigo-50 p-5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
        <p className="text-sm font-semibold text-indigo-900 dark:text-indigo-100">Essai gratuit de 7 jours</p>
        <p className="mt-1 text-sm text-indigo-700 dark:text-indigo-300">
          Le premier abonnement payant démarre avec 7 jours d'essai gratuit. Le premier passage vers Enterprise bénéficie aussi d'un essai de 7 jours. Vous pouvez annuler à tout moment et conserver les fonctionnalités jusqu'à la fin de l'essai.
        </p>
      </div>

      {(providerIntent || currentPlanUnlocksProvider || alreadyPaidProfessional) && currentPlan && alreadyPaidProfessional && !providerRoleActive ? (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">Abonnement compatible détecté</p>
              <p className="mt-1 text-sm text-emerald-700 dark:text-emerald-300">
                Votre plan actuel permet déjà d'activer votre compte prestataire sans changer d'offre.
              </p>
              <p className="mt-2 text-xs text-emerald-700/90 dark:text-emerald-300/90">
                Vous complèterez ensuite votre profil public prestataire, modifiable à tout moment.
              </p>
            </div>
            <Button
              onClick={() => void handleActivateProviderFromCurrentPlan()}
              disabled={upgrading === "activate-provider"}
              className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {upgrading === "activate-provider" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Activer mon compte prestataire
            </Button>
          </div>
        </div>
      ) : null}

      {currentPlan && providerRoleActive ? (
        <div className="rounded-3xl border border-sky-200 bg-sky-50 p-5 dark:border-sky-500/30 dark:bg-sky-500/10">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-sm font-semibold text-sky-800 dark:text-sky-200">Compte prestataire actif</p>
              <p className="mt-1 text-sm text-sky-700 dark:text-sky-300">
                {providerOnboardingCompleted
                  ? "Votre compte prestataire est actif. Vous pouvez ouvrir directement votre espace professionnel."
                  : "Votre compte prestataire est activé. Finalisez maintenant votre profil métier pour commencer."}
              </p>
            </div>
            <Button
              onClick={() => navigate(providerOnboardingCompleted ? "/provider" : "/onboarding-provider", { replace: false })}
              className="rounded-xl bg-sky-600 text-white hover:bg-sky-700"
            >
              {providerOnboardingCompleted ? "Ouvrir mon compte prestataire" : "Finaliser mon compte prestataire"}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Current Plan Info */}
      {currentPlan && (
        <div className="rounded-3xl border-2 border-emerald-400/50 bg-gradient-to-br from-emerald-50/80 to-green-50/80 p-6 dark:from-emerald-950/30 dark:to-green-950/30">
          <div className="flex items-center justify-between">
            <div>
              <Badge className="border-emerald-400 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                {isTrialing ? "Essai gratuit actif" : "✓ Plan Actuel"}
              </Badge>
              <h2 className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
                {currentPlan.name}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                €{Number(currentPlan.price_monthly).toFixed(2)}/mois ou €
                {Number(currentPlan.price_yearly).toFixed(2)}/an
              </p>
            </div>
            <Zap className="h-12 w-12 text-amber-500" />
          </div>

          <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            {displayedSubscriptionEnd ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {isTrialing ? "Fin de l'essai" : "Prochaine facturation"}: {" "}
                <strong>
                  {new Date(displayedSubscriptionEnd).toLocaleDateString("fr-FR")}
                </strong>
              </p>
            ) : <span />}
            {userSubscription || stripeSubscription?.subscribed ? (
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                disabled={managingPortal}
                onClick={() => void handleManageSubscription()}
              >
                {managingPortal ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Gérer ou annuler mon abonnement
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {/* Comparison Grid */}
      <div>
        <h2 className="mb-6 text-2xl font-bold text-slate-900 dark:text-white">
          Tous les Plans
        </h2>

        <div className="grid gap-6 md:grid-cols-3">
          {plans.map((plan) => {
            const isCurrentPlan = currentPlan?.id === plan.id;
            const isFreePlan = Number(plan.price_monthly ?? 0) === 0;
            // Parse features from plan.features (dynamic, like PricingGrid)
            const featuresObj = (plan.features as Record<string, unknown>) || {};
            const featureList = Object.entries(featuresObj)
              .filter(([_, value]) => {
                if (typeof value === "boolean") return value === true;
                if (typeof value === "number") return value > 0;
                if (typeof value === "string") return value !== "" && value !== "false";
                return false;
              })
              .map(([key]) => key);

            // Pour la comparaison (affichage tick/croix)
            const currentFeaturesObj = (currentPlan?.features as Record<string, unknown>) || {};
            const currentFeatureList = Object.entries(currentFeaturesObj)
              .filter(([_, value]) => {
                if (typeof value === "boolean") return value === true;
                if (typeof value === "number") return value > 0;
                if (typeof value === "string") return value !== "" && value !== "false";
                return false;
              })
              .map(([key]) => key);
            const missingFeatures = featureList.filter((f) => !currentFeatureList.includes(f));
            const friendlyNames = FEATURE_LABELS;

            return (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-3xl border-2 p-6 transition ${
                  isCurrentPlan
                    ? "border-emerald-400/50 bg-gradient-to-br from-emerald-50/80 to-green-50/80 dark:from-emerald-950/30 dark:to-green-950/30"
                    : plan.is_popular
                    ? "border-amber-400/50 bg-gradient-to-br from-amber-50/80 to-yellow-50/80 dark:from-amber-950/30 dark:to-yellow-950/30"
                    : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                }`}
              >
                {/* Badge */}
                {isCurrentPlan ? (
                  <Badge className="inline-block w-fit border-emerald-400 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                    ✓ Votre Plan
                  </Badge>
                ) : providerIntent && mapPlanNameToSubscriptionTier(plan.name) === "pro" ? (
                  <Badge className="inline-block w-fit border-sky-400 bg-sky-500/20 text-sky-700 dark:text-sky-300">
                    Plan recommande pour devenir prestataire
                  </Badge>
                ) : plan.is_popular ? (
                  <Badge className="inline-block w-fit border-amber-400 bg-amber-500/20 text-amber-700 dark:text-amber-300">
                    ⭐ Populaire
                  </Badge>
                ) : null}

                {/* Plan Name */}
                <h3 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
                  {plan.name}
                </h3>

                {/* Pricing */}
                <div className="mt-4">
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                      €{Number(plan.price_monthly).toFixed(2)}
                    </span>
                    <span className="text-sm text-slate-600 dark:text-slate-400">
                      /mois
                    </span>
                  </div>
                  {providerIntent && isPaidPlanName(plan.name) ? (
                    <p className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      Inclut l'accès à l'espace prestataire professionnel et 7 jours d'essai gratuit au premier abonnement payant ou au premier passage vers Enterprise.
                    </p>
                  ) : null}
                </div>

                <Separator className="my-4 dark:bg-slate-700" />

                {/* Features Comparison */}
                <div className="flex-1 space-y-3">
                  {featureList.length > 0 ? (
                    featureList.map((featureKey) => {
                      const isMissing = !currentFeatureList.includes(featureKey);
                      return (
                        <div
                          key={featureKey}
                          className={`flex items-start gap-2 text-sm ${
                            isMissing
                              ? "opacity-60"
                              : "text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {isMissing ? (
                            <X className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" />
                          ) : (
                            <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-500" />
                          )}
                          <span>
                            {FEATURE_LABELS[featureKey] || featureKey}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-xs text-slate-500">
                      Aucune fonctionnalité spéciale
                    </p>
                  )}
                  {/* Détail des fonctionnalités button */}
                  <Button
                    variant="outline"
                    className="mt-4 text-xs px-3 py-1 rounded-full border border-emerald-400 text-emerald-600 hover:bg-emerald-50"
                    onClick={() => {
                      setDetailPlan(plan);
                      setDetailFeatures(featureList);
                      setDetailOpen(true);
                    }}
                  >
                    Détail des fonctionnalités
                  </Button>
                </div>

                {/* Action Button */}
                {isFreePlan && !isCurrentPlan ? (
                  <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center text-sm font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
                    Plan gratuit par défaut
                  </div>
                ) : (
                  <Button
                    onClick={() => handleUpgradePlan(plan)}
                    disabled={isCurrentPlan || upgrading === plan.id}
                    className={`mt-6 w-full rounded-xl font-semibold transition ${
                      isCurrentPlan
                        ? "border border-emerald-400/30 bg-emerald-500/10 text-emerald-600 dark:border-emerald-600/30 dark:text-emerald-400"
                        : "border-0 bg-indigo-600 text-white hover:bg-indigo-700"
                    }`}
                  >
                    {upgrading === plan.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isCurrentPlan ? (
                      "✓ Plan Actuel"
                    ) : (
                      <>
                        {isPaidPlanName(plan.name) ? "Démarrer l'essai gratuit" : "Passer à ce plan"}
                        <ArrowRight className="ml-2 h-4 w-4" />
                      </>
                    )}
                  </Button>
                )}

                {/* Features You'll Unlock */}
                {!isCurrentPlan && missingFeatures.length > 0 && (
                  <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-700 dark:bg-blue-950/30">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                      🎁 Vous débloquerez:
                    </p>
                    <ul className="mt-2 space-y-1 text-xs text-blue-600 dark:text-blue-400">
                      {missingFeatures.slice(0, 3).map((feature) => (
                        <li key={feature} className="flex items-center gap-2">
                          <Check className="h-3 w-3" />
                          {FEATURE_LABELS[feature]}
                        </li>
                      ))}
                      {missingFeatures.length > 3 && (
                        <li className="font-semibold">
                          + {missingFeatures.length - 3} autre(s)...
                        </li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
              {/* Modal Détail des fonctionnalités */}
              <PlanDetailModal
                open={detailOpen}
                onClose={() => setDetailOpen(false)}
                plan={detailPlan}
                featureList={detailFeatures}
                friendlyNames={FEATURE_LABELS}
              />
        </div>
      </div>

      {/* FAQ / Help Section */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 text-indigo-500 flex-shrink-0" />
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">
              Questions sur les plans ?
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Contactez notre équipe support à{" "}
              <a
                href="mailto:support@bentofix.com"
                className="font-semibold text-indigo-600 dark:text-indigo-400"
              >
                support@bentofix.com
              </a>{" "}
              pour plus d'informations.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
