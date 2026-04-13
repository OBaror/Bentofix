import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { supabase } from "@/integrations/supabase/client";
import { isDemoUser } from "@/lib/demoMode";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";
import { canAccessProviderWorkspace, getEffectiveSubscriptionTier, isPaidPlanName } from "@/lib/providerAccess";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BentoScore } from "@/components/BentoScore";
import {
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Home,
  Loader2,
  LogOut,
  ReceiptText,
  Shield,
  Sparkles,
  Star,
  Ticket,
  Upload,
  UserRound,
  Wrench,
  X,
} from "lucide-react";

type EditableForm = {
  full_name: string;
  phone: string;
  bio: string;
  company_name: string;
  skills: string;
};

const providerSkillsDefault = ["Plomberie", "Electricite", "Serrurerie", "Peinture"];

const mobileNavItems = [
  { label: "HOME", icon: Home, to: "/dashboard" },
  { label: "TICKETS", icon: Ticket, to: "/tickets" },
  { label: "ASSETS", icon: Building2, to: "/properties" },
  { label: "PROFILE", icon: UserRound, to: "/profile", active: true },
];

type CheckSubscriptionResponse = {
  subscribed?: boolean;
  subscription_end?: string | null;
  subscription_status?: string | null;
  plan_id?: string | null;
  plan_name?: string | null;
};

export default function ProfilePage() {
  const { user, profile, signOut, refreshProfile } = useAuth();
  const { selectedRole, setSelectedRole, availableRoles, canSwitchRole, hasProprietaireRole, hasProviderRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const navigate = useNavigate();
  const { theme } = useTheme();

  const [form, setForm] = useState<EditableForm>({
    full_name: "",
    phone: "",
    bio: "",
    company_name: "",
    skills: "",
  });
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [subscriptionPlanName, setSubscriptionPlanName] = useState<string | null>(null);
  const [subscriptionEnd, setSubscriptionEnd] = useState<string | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(true);
  const [managingPortal, setManagingPortal] = useState(false);
  const [activePropertiesCount, setActivePropertiesCount] = useState(0);
  const [showOwnerHint, setShowOwnerHint] = useState(true);
  const [showTenantHint, setShowTenantHint] = useState(true);
  const [showOwnerSetupHint, setShowOwnerSetupHint] = useState(true);

  const isLight = theme === "light";
  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const isAdminLevel = activeRole === "admin" || profile?.role_text === "super_admin";
  const isProvider = !isAdminLevel && hasProviderRole;
  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);
  const hasOwnerCapability = !isAdminLevel && (profile?.role === "proprietaire" || ownerProgramEnabled);
  const isOwner = !isAdminLevel && (canSwitchRole ? selectedRole === "proprietaire" : hasOwnerCapability);
  const isTenant = !isAdminLevel && (canSwitchRole ? selectedRole === "locataire" : !isProvider && !hasOwnerCapability);
  const effectiveSubscriptionTier = useMemo(() => getEffectiveSubscriptionTier(profile, user), [profile, user]);
  const isPremium = effectiveSubscriptionTier === "premium";
  const isDemoMode = isDemoUser(user);
  const hasProfessionalSubscription = effectiveSubscriptionTier === "pro" || effectiveSubscriptionTier === "premium" || Boolean(subscriptionPlanName && isPaidPlanName(subscriptionPlanName));
  const canActivateProvider = !isAdminLevel && !hasProviderRole;
  const hasSubscriberFrame = hasProfessionalSubscription || isPremium;
  type UserMetadata = { role?: string };
  const userMetadataRole = (user?.user_metadata as unknown as UserMetadata)?.role;
  const mobilePageClass = isLight ? "bg-slate-50 text-slate-900" : "bg-[#020617] text-slate-100";
  const mobileCardClass = isLight ? "border-slate-200 bg-white shadow-sm" : "border-indigo-500/20 bg-[#0f172a]";
  const mobileCardStrongClass = isLight ? "border-slate-200 bg-white shadow-sm" : "border-indigo-500/25 bg-[#111c44]";
  const mobileTextPrimaryClass = isLight ? "text-slate-900" : "text-white";
  const mobileTextMutedClass = isLight ? "text-slate-600" : "text-[#b7bfd8]";
  const mobileTextFaintClass = isLight ? "text-slate-500" : "text-[#8f9ac0]";
  const mobileDividerClass = isLight ? "bg-slate-200" : "bg-[#464554]/30";
  const mobileOutlineButtonClass = isLight
    ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
    : "border-[#5f6ca2] bg-transparent text-[#dce1fb] hover:bg-[#1b2440]";
  const mobilePrimaryCtaClass = isLight
    ? "bg-indigo-600 text-white hover:bg-indigo-500"
    : "bg-indigo-400 text-[#18103a] hover:bg-indigo-300";
  const mobileProviderCtaClass = isLight
    ? "bg-amber-500 text-slate-950 hover:bg-amber-400"
    : "bg-amber-300 text-[#18103a] hover:bg-amber-200";
  const mobileLogoutClass = isLight
    ? "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-100"
    : "border-slate-800 bg-transparent text-[#d9e0f6] hover:border-slate-700 hover:bg-[#11192d]";
  const mobileNavClass = isLight ? "border-slate-200 bg-white/95" : "border-[#464554]/40 bg-[#0e1528]/95";
  const mobileNavActiveClass = isLight ? "text-slate-900" : "text-white";
  const mobileNavInactiveClass = isLight ? "text-slate-500" : "text-[#7f8bb2]";
  const roleLabels = {
    locataire: "locataire",
    proprietaire: "propriétaire",
    provider: "prestataire",
  } as const;
  const nextRole = !isAdminLevel && canSwitchRole
    ? availableRoles[(availableRoles.indexOf(selectedRole) + 1) % availableRoles.length]
    : null;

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
    setForm({
      full_name: profile?.full_name || "",
      phone: profile?.phone || "",
      bio: profile?.bio || "",
      company_name: profile?.company_name || "",
      skills: (profile?.skills || []).join(", "),
    });
    setAvatarUrl(profile?.avatar_url || null);
  }, [profile]);

  useEffect(() => {
    const loadOwnerStats = async () => {
      if (!isOwner || !user) return;
      const { count } = await supabase
        .from("properties")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", user.id);
      setActivePropertiesCount(count ?? 0);
    };

    loadOwnerStats();
  }, [isOwner, user]);

  useEffect(() => {
    const loadSubscriptionState = async () => {
      if (!user) {
        setSubscriptionPlanName(null);
        setSubscriptionEnd(null);
        setSubscriptionLoading(false);
        return;
      }

      setSubscriptionLoading(true);

      let resolvedPlanName: string | null = null;
      let resolvedSubscriptionEnd: string | null = null;

      const { data: subData, error: subError } = await supabase
        .from("user_subscriptions")
        .select("plan_id, next_billing_date, status, updated_at")
        .eq("user_id", user.id)
        .in("status", ["active", "trialing"])
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!subError && subData?.plan_id) {
        const { data: planData } = await supabase
          .from("subscription_plans")
          .select("name")
          .eq("id", subData.plan_id)
          .maybeSingle();

        if (typeof planData?.name === "string" && planData.name.trim().length > 0) {
          resolvedPlanName = planData.name;
        }

        resolvedSubscriptionEnd = subData.next_billing_date ?? null;
      }

      try {
        const remoteSubscription = await invokeAuthedFunction<CheckSubscriptionResponse>("check-subscription");

        if (remoteSubscription?.subscribed) {
          if (!resolvedPlanName) {
            resolvedPlanName = typeof remoteSubscription.plan_name === "string" && remoteSubscription.plan_name.trim().length > 0
              ? remoteSubscription.plan_name
              : effectiveSubscriptionTier === "premium"
              ? "Plan Enterprise"
              : "Plan Pro";
          }

          if (!resolvedSubscriptionEnd) {
            resolvedSubscriptionEnd = remoteSubscription.subscription_end ?? null;
          }
        }
      } catch (remoteError) {
        console.warn("Unable to confirm Stripe subscription state", remoteError);
      }

      const nextPlanName = resolvedPlanName ?? (effectiveSubscriptionTier === "premium"
        ? "Plan Enterprise"
        : effectiveSubscriptionTier === "pro"
        ? "Plan Pro"
        : "Plan Gratuit");

      setSubscriptionPlanName(nextPlanName);
      setSubscriptionEnd(resolvedSubscriptionEnd);

      if (isPaidPlanName(nextPlanName)) {
        const targetTier = effectiveSubscriptionTier === "premium"
          ? "premium"
          : effectiveSubscriptionTier === "pro"
          ? effectiveSubscriptionTier
          : nextPlanName.toLowerCase().includes("enterprise")
          ? "premium"
          : "pro";

        if (profile?.subscription_tier !== targetTier) {
          await syncSubscriptionTier(targetTier);
        }

        await refreshProfile();
      }

      setSubscriptionLoading(false);
    };

    void loadSubscriptionState();
  }, [effectiveSubscriptionTier, profile?.subscription_tier, refreshProfile, syncSubscriptionTier, user]);

  const initials = useMemo(() => {
    return (
      form.full_name
        .trim()
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join("") || "BF"
    );
  }, [form.full_name]);

  const handleChange = (key: keyof EditableForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const uploadAvatar = async (file: File) => {
    if (!user) return;

    try {
      setUploadingAvatar(true);
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const filePath = `avatars/${user.id}-${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("ticket-photos")
        .upload(filePath, file, { upsert: true, cacheControl: "3600" });

      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("ticket-photos").getPublicUrl(filePath);
      const publicUrl = data.publicUrl;

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("user_id", user.id);

      if (updateError) throw updateError;

      setAvatarUrl(publicUrl);
      toast.success("Avatar mis a jour");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur upload avatar";
      toast.error(message);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async () => {
    if (!user) return;

    if (isDemoMode) {
      toast.success("Action simulee avec succes (Mode Demo)");
      return;
    }

    try {
      setSaving(true);
      const parsedSkills = form.skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: form.full_name || null,
          phone: form.phone || null,
          bio: form.bio || null,
          company_name: form.company_name || null,
          skills: parsedSkills,
        })
        .eq("user_id", user.id);

      if (error) throw error;

      toast.success("Profil sauvegarde");
      navigate(0);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur sauvegarde profil";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await signOut();
    navigate("/auth?mode=login", { replace: true });
  };

  const switchToRole = (targetRole: "locataire" | "proprietaire" | "provider") => {
    if (targetRole === "proprietaire" && !hasProprietaireRole) {
      toast.info("Activez d'abord le mode proprietaire en ajoutant un bien.");
      navigate("/owner-program");
      return;
    }
    setSelectedRole(targetRole);
    window.dispatchEvent(new CustomEvent("bentofix:role-switched", { detail: { role: targetRole } }));
    toast.success(`Mode ${roleLabels[targetRole]} activé.`);
    navigate(targetRole === "provider" ? (providerWorkspaceEnabled ? "/provider" : "/settings/billing?intent=provider") : "/dashboard");
  };

  const handleManageSubscription = async () => {
    setManagingPortal(true);
    try {
      const data = await invokeAuthedFunction<{ url?: string }>("customer-portal");
      if (!data?.url) {
        throw new Error("Aucune URL Stripe n'a été retournée.");
      }

      window.location.assign(data.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d'ouvrir le portail Stripe");
    } finally {
      setManagingPortal(false);
    }
  };

  return (
    <>
      <div className={`md:hidden min-h-screen ${mobilePageClass}`}>
        <div className="mx-auto w-full max-w-md px-5 pb-28 pt-7">
          <header>
            <h1 className={`text-3xl font-extrabold tracking-tight ${mobileTextPrimaryClass}`}>Compte</h1>
          </header>

          {!isAdminLevel && canSwitchRole ? (
            <section className={`mt-4 rounded-2xl border p-3 ${mobileCardClass}`}>
              <div className="flex items-center justify-between gap-3">
                <p className={`text-xs font-semibold uppercase tracking-[0.16em] ${mobileTextFaintClass}`}>Mode actif</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={`h-8 ${mobileOutlineButtonClass}`}
                  onClick={() => nextRole && switchToRole(nextRole)}
                >
                  {nextRole ? `Passer en ${roleLabels[nextRole]}` : "Changer de mode"}
                </Button>
              </div>
            </section>
          ) : null}

          {isOwner && !ownerProgramEnabled && showOwnerSetupHint ? (
            <section className="mt-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3 text-[#f6ddae]">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm">Ajouter vos biens si vous etes proprietaire.</p>
                <button type="button" onClick={() => setShowOwnerSetupHint(false)} className="text-[#f6ddae]/80 hover:text-[#f6ddae]">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </section>
          ) : null}

          {isOwner && showTenantHint ? (
            <section className="mt-3 rounded-2xl border border-sky-400/30 bg-sky-400/10 p-3 text-[#b9defa]">
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => switchToRole("locataire")} className="text-left text-sm underline-offset-2 hover:underline">
                  Besoin d'une location ? Connectez-vous en locataire.
                </button>
                <button type="button" onClick={() => setShowTenantHint(false)} className="text-[#b9defa]/80 hover:text-[#b9defa]">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </section>
          ) : null}

          {isTenant && showOwnerHint ? (
            <section className="mt-3 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-[#b7f3d0]">
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => switchToRole("proprietaire")} className="text-left text-sm underline-offset-2 hover:underline">
                  Vous etes proprietaire ? Passez en mode proprietaire.
                </button>
                <button type="button" onClick={() => setShowOwnerHint(false)} className="text-[#b7f3d0]/80 hover:text-[#b7f3d0]">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </section>
          ) : null}

          <section className={`mt-6 rounded-3xl border p-4 ${mobileCardStrongClass} ${isLight ? "" : "shadow-[0_24px_60px_rgba(0,0,0,0.35)]"}`}>
            <div className="flex items-center gap-3">
              <div className={`rounded-full bg-gradient-to-tr p-[2px] ${hasSubscriberFrame ? "from-amber-400 via-amber-300 to-orange-300" : "from-indigo-500 via-violet-400 to-cyan-400"}`}>
                <div className={`flex h-16 w-16 items-center justify-center rounded-full text-base font-bold ${isLight ? "bg-white text-slate-900" : "bg-[#11182a] text-white"}`}>
                  {initials || "JD"}
                </div>
              </div>
              <div className="min-w-0">
                <p className={`truncate text-base font-semibold ${mobileTextPrimaryClass}`}>{form.full_name || "Jean Dupont"}</p>
                <p className={`truncate text-sm ${mobileTextMutedClass}`}>{user?.email || "jean.dupont@bentofix.com"}</p>
                {isAdminLevel ? (
                  <p className={`mt-1 text-xs font-semibold uppercase tracking-[0.18em] ${mobileTextFaintClass}`}>
                    {profile?.role_text === "super_admin" ? "Super admin" : "Administrateur plateforme"}
                  </p>
                ) : null}
              </div>
            </div>
            {hasProfessionalSubscription ? (
              <div className={`mt-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${isLight ? "border-amber-300 bg-amber-50 text-amber-800" : "border-amber-400/30 bg-amber-400/10 text-amber-200"}`}>
                <Star className="h-3.5 w-3.5" />
                Compte professionnel actif
              </div>
            ) : null}
          </section>

          <section className="mt-7">
            <div className="mb-3 flex items-center justify-between">
              <h2 className={`text-xs font-semibold uppercase tracking-[0.18em] ${mobileTextFaintClass}`}>Abonnement</h2>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>

            <div className={`rounded-3xl border p-4 ${mobileCardStrongClass}`}>
              <div className="flex items-start justify-between gap-3">
                <p className={`text-xl font-bold ${mobileTextPrimaryClass}`}>{subscriptionLoading ? "..." : subscriptionPlanName ?? (hasProfessionalSubscription ? "Plan Pro" : "Plan Gratuit")}</p>
                <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] ${isLight ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-indigo-300/30 bg-indigo-300/10 text-indigo-200"}`}>
                  {hasProfessionalSubscription ? "Actif" : "Disponible"}
                </span>
              </div>

              <ul className={`mt-4 space-y-2.5 text-sm ${mobileTextMutedClass}`}>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
                  Acces illimite aux tickets et actifs
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
                  Support prioritaire 24/7
                </li>
              </ul>

              <button
                type="button"
                onClick={() => void handleManageSubscription()}
                disabled={!hasProfessionalSubscription || managingPortal}
                className={`mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${mobilePrimaryCtaClass}`}
              >
                {managingPortal ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Gerer via Stripe
                <ExternalLink className="h-4 w-4" />
              </button>
              {subscriptionEnd ? (
                <p className={`mt-3 text-xs ${mobileTextFaintClass}`}>Renouvellement le {new Date(subscriptionEnd).toLocaleDateString("fr-FR")}</p>
              ) : null}
              {(isProvider || userMetadataRole === "provider") && (
                <div className="mt-3">
                  <Button size="sm" variant="outline" onClick={() => user?.id ? navigate(`/providers/${user.id}/edit`) : navigate("/onboarding-provider#public-profile")}>
                    Modifier profil prestataire
                  </Button>
                </div>
              )}
            </div>
          </section>

          <section className={`mt-7 rounded-3xl border px-4 ${mobileCardClass}`}>
            <button
              type="button"
              onClick={() => toast.info("Historique de paiement bientot disponible.")}
              className="flex w-full items-center justify-between py-4"
            >
              <span className={`flex items-center gap-3 text-sm ${mobileTextPrimaryClass}`}>
                <ReceiptText className={`h-4 w-4 ${mobileTextFaintClass}`} />
                Historique de paiement
              </span>
              <ChevronRight className={`h-4 w-4 ${mobileTextFaintClass}`} />
            </button>
            <div className={`h-px w-full ${mobileDividerClass}`} />
            <button
              type="button"
              onClick={() => navigate("/settings")}
              className="flex w-full items-center justify-between py-4"
            >
              <span className={`flex items-center gap-3 text-sm ${mobileTextPrimaryClass}`}>
                <Shield className={`h-4 w-4 ${mobileTextFaintClass}`} />
                Securite
              </span>
              <ChevronRight className={`h-4 w-4 ${mobileTextFaintClass}`} />
            </button>
          </section>

          {canActivateProvider ? (
            <section className={`mt-7 rounded-3xl border p-4 ${mobileCardStrongClass}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className={`text-base font-semibold ${mobileTextPrimaryClass}`}>{hasProfessionalSubscription ? "Interface prestataire disponible" : "Devenir prestataire"}</p>
                  <p className={`mt-1 text-sm ${mobileTextMutedClass}`}>
                    {hasProfessionalSubscription
                      ? "Votre abonnement professionnel est actif. Vous pouvez maintenant activer votre interface prestataire puis remplir votre profil public, modifiable à tout moment."
                      : "Activez un abonnement professionnel pour débloquer le planning prestataire, les notifications métier et votre visibilité dans la recherche."}
                  </p>
                </div>
                <Wrench className="h-5 w-5 text-amber-300" />
              </div>
              <button
                type="button"
                onClick={() => navigate(hasProfessionalSubscription ? "/settings/billing?intent=provider" : "/settings/billing?intent=provider&plan=basic")}
                className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 font-semibold transition ${mobileProviderCtaClass}`}
              >
                {hasProfessionalSubscription ? "Acceder a l'interface de presta" : "Activer mon abonnement pro"}
              </button>
            </section>
          ) : null}

          <button
            type="button"
            onClick={handleLogout}
            className={`mt-7 inline-flex w-full items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold transition ${mobileLogoutClass}`}
          >
            <LogOut className="h-4 w-4" />
            Se deconnecter
          </button>

          <p className={`mt-8 text-center text-[11px] uppercase tracking-[0.15em] ${mobileTextFaintClass}`}>BENTOFIX V2.4.0 - 2024</p>
        </div>

        <nav className={`fixed bottom-0 left-0 right-0 z-50 border-t backdrop-blur-md ${mobileNavClass}`}>
          <div className="mx-auto flex h-[76px] w-full max-w-md items-center justify-around px-4">
            {mobileNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className={`flex min-w-[62px] flex-col items-center gap-1 text-[10px] font-semibold tracking-[0.12em] ${
                    item.active ? mobileNavActiveClass : mobileNavInactiveClass
                  }`}
                >
                  <Icon className={`h-5 w-5 ${item.active && !isLight ? "drop-shadow-[0_0_8px_rgba(255,255,255,0.45)]" : ""}`} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      <div className={`hidden md:block min-h-screen pb-8 ${isLight ? "bg-slate-50" : "bg-[#020617]"}`}>
        <div
          className={`sticky top-0 z-10 border-b backdrop-blur-md ${
            isLight ? "border-slate-200 bg-white/95" : "border-indigo-500/20 bg-[#020617]/95"
          }`}
        >
          <div className="mx-auto max-w-6xl px-4 py-6 md:px-8">
            <h1 className={`text-2xl font-bold md:text-3xl ${isLight ? "text-slate-900" : "text-slate-100"}`}>Mon Profil</h1>
            <p className={`mt-1 max-w-full break-words text-sm ${isLight ? "text-slate-600" : "text-slate-400"}`}>
              Profil dynamique, securite et informations metier
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!isAdminLevel && canSwitchRole ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => nextRole && switchToRole(nextRole)}
                >
                  {nextRole ? `Passer en ${roleLabels[nextRole]}` : "Changer de mode"}
                </Button>
              ) : null}
              {isOwner && !ownerProgramEnabled && showOwnerSetupHint ? (
                <div className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs text-amber-800">
                  <span>Ajouter vos biens si vous etes propriétaire.</span>
                  <button type="button" onClick={() => setShowOwnerSetupHint(false)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
              {isOwner && showTenantHint ? (
                <div className="inline-flex items-center gap-2 rounded-full border border-sky-300 bg-sky-50 px-3 py-1 text-xs text-sky-800">
                  <button type="button" onClick={() => switchToRole("locataire")} className="underline-offset-2 hover:underline">
                    Besoin d'une location ? Connectez-vous en locataire.
                  </button>
                  <button type="button" onClick={() => setShowTenantHint(false)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
              {isTenant && showOwnerHint ? (
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs text-emerald-800">
                  <button type="button" onClick={() => switchToRole("proprietaire")} className="underline-offset-2 hover:underline">
                    Vous etes proprietaire ? Passez en mode proprietaire.
                  </button>
                  <button type="button" onClick={() => setShowOwnerHint(false)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 md:px-8 md:grid-cols-3">
          <Card className={`md:col-span-1 ${isLight ? "border-slate-200 bg-white" : "border-indigo-500/25 bg-[#0f1b47]"}`}>
            <CardHeader>
              <CardTitle className={`flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                <UserRound className="h-5 w-5 text-indigo-400" />
                Avatar
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative mx-auto w-fit">
                <Avatar className={`h-24 w-24 ${hasSubscriberFrame ? "ring-2 ring-amber-400" : ""}`}>
                  <AvatarImage src={avatarUrl || undefined} alt="Avatar" />
                  <AvatarFallback className="text-base font-semibold">{initials}</AvatarFallback>
                </Avatar>
                {hasSubscriberFrame && (
                  <span className="absolute -right-1 -top-1 rounded-full bg-amber-400 p-1 text-black shadow">
                    <Star className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>

              {hasProfessionalSubscription ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  Abonnement professionnel actif.
                </div>
              ) : null}

              <Label htmlFor="avatar-upload" className="block break-words text-sm">Photo de profil</Label>
              <Input
                id="avatar-upload"
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadAvatar(file);
                }}
                disabled={uploadingAvatar || isDemoMode}
              />
              <Button variant="outline" disabled className="h-auto min-h-10 w-full whitespace-normal break-words text-left">
                {uploadingAvatar ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Upload...
                  </>
                ) : (
                  <>
                    <Upload className="mr-2 h-4 w-4" />
                    Supabase Storage actif
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          <Card className={`md:col-span-2 ${isLight ? "border-slate-200 bg-white" : "border-indigo-500/25 bg-[#0f1b47]"}`}>
            <CardHeader>
              <CardTitle className={`flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                <UserRound className="h-5 w-5 text-indigo-400" />
                Infos personnelles
              </CardTitle>
              {isDemoMode ? <p className={`text-xs ${isLight ? "text-amber-700" : "text-amber-300"}`}>Mode demo actif: edition du profil desactivee.</p> : null}
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 md:col-span-1">
                <Label>Nom complet</Label>
                <Input value={form.full_name} onChange={(e) => handleChange("full_name", e.target.value)} className="min-w-0" disabled={isDemoMode} />
              </div>
              <div className="space-y-2 md:col-span-1">
                <Label>Telephone</Label>
                <Input value={form.phone} onChange={(e) => handleChange("phone", e.target.value)} placeholder="+33 ..." className="min-w-0" disabled={isDemoMode} />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>Bio</Label>
                <Textarea value={form.bio} onChange={(e) => handleChange("bio", e.target.value)} rows={4} disabled={isDemoMode} />
              </div>
            </CardContent>
          </Card>

          <Card className={`md:col-span-1 ${isLight ? "border-slate-200 bg-white" : "border-indigo-500/25 bg-[#0f1b47]"}`}>
            <CardHeader>
              <CardTitle className={`flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                <Shield className="h-5 w-5 text-indigo-400" />
                Securite
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className={`max-w-full break-all text-sm ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                Email: {user?.email}
              </p>
              <Button variant="outline" onClick={() => navigate("/auth?reset=true")} className="h-auto min-h-10 w-full whitespace-normal break-words text-left sm:text-center">
                Changer le mot de passe
              </Button>
            </CardContent>
          </Card>

          <Card className={`md:col-span-2 ${isLight ? "border-slate-200 bg-white" : "border-indigo-500/25 bg-[#0f1b47]"}`}>
            <CardHeader>
              <CardTitle className={`flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                <Sparkles className="h-5 w-5 text-indigo-400" />
                Infos Metier
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {isTenant && (
                <div className="rounded-xl border border-indigo-400/25 p-4">
                  <h3 className={`font-semibold ${isLight ? "text-slate-900" : "text-slate-100"}`}>Ma Reputation</h3>
                  {user?.id ? <BentoScore tenantUserId={user.id} /> : null}
                </div>
              )}

              {isAdminLevel && (
                <div className="rounded-xl border border-rose-400/25 p-4">
                  <h3 className={`font-semibold ${isLight ? "text-slate-900" : "text-slate-100"}`}>Espace administration</h3>
                  <p className={`mt-2 text-sm ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                    Ce compte pilote la gouvernance, la moderation des signalements et la gestion des utilisateurs. Les modules BentoScore locataire/proprietaire et l'onboarding prestataire sont masques ici pour eviter les contresens.
                  </p>
                  <Button type="button" variant="outline" className="mt-4" onClick={() => navigate("/admin?tab=tickets")}>
                    Ouvrir la gouvernance admin
                  </Button>
                </div>
              )}

              {isOwner && (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>Agence / Entreprise</Label>
                    <Input
                      value={form.company_name}
                      onChange={(e) => handleChange("company_name", e.target.value)}
                      placeholder="Nom de votre agence"
                      className="min-w-0"
                      disabled={isDemoMode}
                    />
                  </div>
                  <div className="rounded-xl border border-indigo-400/25 p-4">
                    <p className={`text-sm ${isLight ? "text-slate-600" : "text-slate-300"}`}>Biens actifs</p>
                    <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-indigo-400">
                      <Building2 className="h-5 w-5" />
                      {activePropertiesCount}
                    </p>
                  </div>
                </div>
              )}

              {isProvider && (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>Competences (separees par des virgules)</Label>
                    <Input
                      value={form.skills}
                      onChange={(e) => handleChange("skills", e.target.value)}
                      placeholder="Plomberie, Electricite, Serrurerie"
                      className="min-w-0"
                      disabled={isDemoMode}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(form.skills
                      ? form.skills.split(",").map((s) => s.trim()).filter(Boolean)
                      : providerSkillsDefault
                    ).map((skill) => (
                      <Badge key={skill} variant="secondary" className="gap-1">
                        <Wrench className="h-3 w-3" />
                        {skill}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {canActivateProvider ? (
            <Card className={`md:col-span-3 ${isLight ? "border-slate-200 bg-white" : "border-amber-500/25 bg-[#1a1635]"}`}>
              <CardHeader>
                <CardTitle className={`flex items-center gap-2 ${isLight ? "text-slate-900" : "text-slate-100"}`}>
                  <Wrench className="h-5 w-5 text-amber-400" />
                  Espace prestataire professionnel
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <p className={`max-w-3xl text-sm ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                  Pour devenir prestataire, vous devez activer un abonnement professionnel. Cela débloque votre onboarding métier, votre planning, les notifications liées aux interventions et votre présence dans la recherche de prestataires. Votre profil public sera ensuite complété dans un formulaire séparé, modifiable à tout moment.
                </p>
                <Button onClick={() => navigate("/settings/billing?intent=provider&plan=basic")} className="bg-amber-500 text-slate-950 hover:bg-amber-400">
                  Devenir prestataire
                </Button>
              </CardContent>
            </Card>
          ) : null}

          <div className="md:col-span-3 flex justify-end">
            <Button onClick={handleSave} disabled={saving || isDemoMode} className="min-w-44">
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sauvegarde...
                </>
              ) : (
                "Sauvegarder"
              )}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
