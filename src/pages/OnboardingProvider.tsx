import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import PropertyAddressInput from "@/components/properties/PropertyAddressInput";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

type SupabaseCompatError = {
  code?: string;
  message?: string;
  hint?: string | null;
  details?: string | null;
};

const getSupabaseCompatError = (error: unknown): SupabaseCompatError | null => {
  if (!error || typeof error !== "object") {
    return null;
  }

  const candidate = error as SupabaseCompatError;
  if (
    typeof candidate.message === "string" ||
    typeof candidate.hint === "string" ||
    typeof candidate.details === "string" ||
    typeof candidate.code === "string"
  ) {
    return candidate;
  }

  return null;
};

const getSupabaseCompatErrorText = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  const compatError = getSupabaseCompatError(error);
  if (compatError) {
    return [compatError.message, compatError.hint, compatError.details].filter(Boolean).join(" ");
  }

  return typeof error === "string" ? error : "";
};

const getSupabaseCompatErrorMessage = (error: unknown, fallback: string) => {
  const compatError = getSupabaseCompatError(error);
  const directMessage = compatError?.message?.trim();
  if (directMessage) {
    return directMessage;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  if (typeof error === "string" && error.trim()) {
    return error;
  }

  return fallback;
};

const isMissingColumnError = (error: unknown, columnName: string) => {
  const normalized = getSupabaseCompatErrorText(error).toLowerCase();
  return normalized.includes(columnName.toLowerCase()) && (normalized.includes("column") || normalized.includes("schema cache"));
};

const isNotNullColumnError = (error: unknown, columnName: string) => {
  const compatError = getSupabaseCompatError(error);
  const normalized = getSupabaseCompatErrorText(error).toLowerCase();
  return (
    compatError?.code === "23502" && normalized.includes(columnName.toLowerCase())
  ) || (
    normalized.includes(columnName.toLowerCase()) &&
    (normalized.includes("null value") || normalized.includes("not-null"))
  );
};

const parseSkills = (rawSkills: string) => {
  const normalized = rawSkills
    .split(",")
    .map((skill) => skill.trim())
    .filter(Boolean);

  return Array.from(new Set(normalized));
};

const PROVIDER_SKILL_PRESETS = [
  "Plomberie",
  "Electricite",
  "Serrurerie",
  "Chauffage",
  "Peinture",
  "Climatisation",
  "Diagnostic",
  "Urgence 24/7",
] as const;

const RADIUS_OPTIONS = [10, 20, 30, 40, 50, 75, 100] as const;

const EXPERIENCE_OPTIONS = [
  { value: "junior", label: "Junior - moins de 2 ans" },
  { value: "confirmed", label: "Confirmé - 2 à 5 ans" },
  { value: "senior", label: "Senior - plus de 5 ans" },
  { value: "expert", label: "Expert - forte spécialisation" },
] as const;

const CONTACT_OPTIONS = [
  { value: "phone", label: "Téléphone" },
  { value: "sms", label: "SMS" },
  { value: "email", label: "Email" },
  { value: "platform", label: "Messagerie BentoFix" },
] as const;

const INTERVENTION_OPTIONS = [
  { value: "solo", label: "Travaille seul" },
  { value: "team", label: "Travaille en équipe" },
  { value: "mixed", label: "Seul ou en équipe selon la mission" },
] as const;

const COMPANY_OPTIONS = [
  { value: "independant", label: "Indépendant" },
  { value: "societe", label: "Société" },
  { value: "reseau", label: "Réseau / franchise" },
] as const;

export default function OnboardingProvider() {
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const extendedProfile = profile as typeof profile & {
    first_name?: string | null;
    last_name?: string | null;
    job_category?: "electricien" | "plombier" | "serrurier" | "chauffagiste" | "peintre" | "autre" | null;
    base_rate?: number | null;
    provider_hq_address?: string | null;
    provider_hq_latitude?: number | null;
    provider_hq_longitude?: number | null;
    provider_service_radius_km?: number | null;
  };

  const [firstName, setFirstName] = useState(extendedProfile?.first_name ?? "");
  const [lastName, setLastName] = useState(extendedProfile?.last_name ?? "");
  const [businessName, setBusinessName] = useState(profile?.company_name ?? "");
  const [jobCategory, setJobCategory] = useState<"electricien" | "plombier" | "serrurier" | "chauffagiste" | "peintre" | "autre">(extendedProfile?.job_category ?? "autre");
  const [baseRate, setBaseRate] = useState(extendedProfile?.base_rate ? String(extendedProfile.base_rate) : "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [hqAddress, setHqAddress] = useState(extendedProfile?.provider_hq_address ?? "");
  const [hqLatitude, setHqLatitude] = useState<number | null>(extendedProfile?.provider_hq_latitude ?? null);
  const [hqLongitude, setHqLongitude] = useState<number | null>(extendedProfile?.provider_hq_longitude ?? null);
  const [radiusKm, setRadiusKm] = useState(String(extendedProfile?.provider_service_radius_km ?? 30));
  const [selectedSkills, setSelectedSkills] = useState<string[]>(profile?.skills ?? []);
  const [customSkills, setCustomSkills] = useState("");
  const [experienceLevel, setExperienceLevel] = useState<string>(String((user?.user_metadata as Record<string, unknown> | undefined)?.provider_experience_level ?? "confirmed"));
  const [preferredContactMethod, setPreferredContactMethod] = useState<string>(String((user?.user_metadata as Record<string, unknown> | undefined)?.provider_preferred_contact_method ?? "phone"));
  const [interventionMode, setInterventionMode] = useState<string>(String((user?.user_metadata as Record<string, unknown> | undefined)?.provider_intervention_mode ?? "solo"));
  const [companyType, setCompanyType] = useState<string>(String((user?.user_metadata as Record<string, unknown> | undefined)?.provider_company_type ?? "independant"));
  const [acceptsEmergency, setAcceptsEmergency] = useState(Boolean((user?.user_metadata as Record<string, unknown> | undefined)?.provider_accepts_emergency ?? true));
  const [hasVehicle, setHasVehicle] = useState(Boolean((user?.user_metadata as Record<string, unknown> | undefined)?.provider_has_vehicle ?? true));
  const [saving, setSaving] = useState(false);

  const isProvider = useMemo(() => {
    const rawRole = profile?.role as unknown as string | undefined;
    return profile?.role_text === "provider" || rawRole === "provider" || user?.user_metadata?.role === "provider";
  }, [profile, user?.user_metadata?.role]);

  useEffect(() => {
    if (!isProvider) return;
    if (user?.user_metadata?.provider_onboarding_completed === true) {
      navigate("/provider", { replace: true });
    }
  }, [isProvider, navigate, user?.user_metadata?.provider_onboarding_completed]);

  const updateProfileWithLookupFallback = async (payload: Record<string, unknown>) => {
    if (!user) {
      throw new Error("Utilisateur non connecté");
    }

    const byId = await supabase.from("profiles").update(payload).eq("id", user.id).select("id");
    if (!byId.error) {
      return (byId.data?.length ?? 0) > 0;
    }

    if (!isMissingColumnError(byId.error, "id")) {
      throw byId.error;
    }

    const byUserId = await supabase.from("profiles").update(payload).eq("user_id", user.id).select("id");
    if (byUserId.error) {
      throw byUserId.error;
    }

    return (byUserId.data?.length ?? 0) > 0;
  };

  const buildProfileInsertPayload = (payload: Record<string, unknown>) => {
    if (!user) {
      throw new Error("Utilisateur non connecté");
    }

    return {
      id: user.id,
      user_id: user.id,
      full_name: typeof payload.full_name === "string" ? payload.full_name : `${firstName.trim()} ${lastName.trim()}`,
      role: (profile?.role === "proprietaire" ? "proprietaire" : "locataire") as "locataire" | "proprietaire",
      // When submitting the provider onboarding form we mark the public role_text as provider
      role_text: "provider",
      subscription_tier: profile?.subscription_tier ?? "free",
      ...payload,
    };
  };

  const insertProfileWithLookupFallback = async (payload: Record<string, unknown>) => {
    const insertPayload = buildProfileInsertPayload(payload);

    const { user_id: insertUserId, ...payloadWithoutUserId } = insertPayload;

    const byId = await supabase.from("profiles").insert(payloadWithoutUserId as never).select("id");
    if (!byId.error) {
      return;
    }

    const duplicateKey = byId.error.code === "23505" || (byId.error.message ?? "").toLowerCase().includes("duplicate key");
    if (duplicateKey) {
      return;
    }

    if (!isMissingColumnError(byId.error, "id") && !isNotNullColumnError(byId.error, "user_id")) {
      throw byId.error;
    }

    const byUserId = await supabase.from("profiles").insert({ ...payloadWithoutUserId, user_id: insertUserId } as never).select("id");
    if (byUserId.error) {
      const duplicateUserIdKey = byUserId.error.code === "23505" || (byUserId.error.message ?? "").toLowerCase().includes("duplicate key");
      if (duplicateUserIdKey) {
        return;
      }
      throw byUserId.error;
    }
  };

  const updateMinimalProfileWithFallbacks = async () => {
    const minimalPayload: Record<string, unknown> = {
      full_name: `${firstName.trim()} ${lastName.trim()}`,
      phone: phone.trim(),
      bio: bio.trim() || null,
      company_name: businessName.trim(),
      business_name: businessName.trim(),
    };

    let lastError: unknown = null;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const updated = await updateProfileWithLookupFallback(minimalPayload);
        if (updated) {
          return;
        }

        await insertProfileWithLookupFallback(minimalPayload);
        await updateProfileWithLookupFallback(minimalPayload);
        return;
      } catch (error) {
        lastError = error;

        if (isMissingColumnError(error, "business_name")) {
          delete minimalPayload.business_name;
          continue;
        }

        if (isMissingColumnError(error, "company_name")) {
          delete minimalPayload.company_name;
          continue;
        }

        if (isMissingColumnError(error, "phone")) {
          delete minimalPayload.phone;
          continue;
        }

        if (isMissingColumnError(error, "bio")) {
          delete minimalPayload.bio;
          continue;
        }

        throw error;
      }
    }

    throw lastError ?? new Error("Impossible d'enregistrer la version minimale du profil prestataire.");
  };

  const updateProfileWithColumnFallbacks = async (payload: Record<string, unknown>) => {
    const nextPayload = { ...payload };
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const updated = await updateProfileWithLookupFallback(nextPayload);
        if (updated) {
          return;
        }

        await insertProfileWithLookupFallback(nextPayload);
        await updateProfileWithLookupFallback(nextPayload);
        return;
      } catch (error) {
        lastError = error;
        const normalizedError = getSupabaseCompatError(error) ?? error;

        if (isMissingColumnError(normalizedError, "business_name")) {
          delete nextPayload.business_name;
          nextPayload.company_name = businessName.trim();
          continue;
        }

        if (isMissingColumnError(normalizedError, "company_name")) {
          delete nextPayload.company_name;
          continue;
        }

        if (isMissingColumnError(normalizedError, "role_text")) {
          delete nextPayload.role_text;
          continue;
        }

        if (isMissingColumnError(normalizedError, "subscription_tier")) {
          delete nextPayload.subscription_tier;
          continue;
        }

        const removableFields = [
          "user_id",
          "id",
          "provider_hq_address",
          "provider_hq_latitude",
          "provider_hq_longitude",
          "provider_service_radius_km",
          "base_rate",
          "job_category",
          "skills",
          "phone",
          "bio",
          "first_name",
          "last_name",
        ] as const;

        const removableField = removableFields.find((fieldName) => isMissingColumnError(normalizedError, fieldName));
        if (removableField) {
          delete nextPayload[removableField];
          continue;
        }

        throw error;
      }
    }

    try {
      await updateMinimalProfileWithFallbacks();
    } catch (fallbackError) {
      throw fallbackError ?? lastError ?? new Error("Impossible d'enregistrer le profil prestataire sur ce schéma.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user) {
      toast.error("Session invalide, reconnectez-vous.");
      return;
    }


    if (!firstName.trim() || !lastName.trim()) {
      toast.error("Le prénom et le nom sont requis.");
      return;
    }

    if (!businessName.trim()) {
      toast.error("Le nom d'entreprise est requis.");
      return;
    }

    if (!phone.trim()) {
      toast.error("Le téléphone de contact est requis.");
      return;
    }

    if (!hqAddress.trim()) {
      toast.error("L'adresse de base d'intervention est requise.");
      return;
    }

    if (!Number.isFinite(hqLatitude) || !Number.isFinite(hqLongitude)) {
      toast.error("Selectionnez une adresse prestataire valide pour activer le rayon d'intervention.");
      return;
    }

    setSaving(true);

    try {
      const skills = Array.from(new Set([
        ...selectedSkills,
        ...parseSkills(customSkills),
      ]));
      const parsedRate = Number(baseRate.replace(",", "."));
      const profilePayload = {
        skills: skills.length > 0 ? skills : null,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        full_name: `${firstName.trim()} ${lastName.trim()}`,
        job_category: jobCategory,
        base_rate: Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : null,
        bio: bio.trim() || null,
        phone: phone.trim(),
        provider_hq_address: hqAddress.trim(),
        provider_hq_latitude: hqLatitude,
        provider_hq_longitude: hqLongitude,
        provider_service_radius_km: Number(radiusKm),
        business_name: businessName.trim(),
      };

      await updateProfileWithColumnFallbacks(profilePayload);

      const { error: authUpdateError } = await supabase.auth.updateUser({
        data: {
          provider_onboarding_completed: true,
          business_name: businessName.trim(),
          full_name: `${firstName.trim()} ${lastName.trim()}`,
          phone: phone.trim(),
          provider_company_type: companyType,
          provider_experience_level: experienceLevel,
          provider_preferred_contact_method: preferredContactMethod,
          provider_intervention_mode: interventionMode,
          provider_accepts_emergency: acceptsEmergency,
          provider_has_vehicle: hasVehicle,
        },
      });

      if (authUpdateError) {
        throw authUpdateError;
      }

      // Refresh client profile so UI (banners, CTA) reflects the new state immediately
      try {
        await refreshProfile();
      } catch (err) {
        // ignore refresh failures, proceed to navigate
        console.warn("refreshProfile failed after onboarding:", err);
      }

      toast.success("Profil prestataire enregistré avec succès.");
      navigate("/provider?tour=welcome-provider", { replace: true });
    } catch (error) {
      const message = getSupabaseCompatErrorMessage(error, "Impossible d'enregistrer votre profil prestataire.");
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
      <section className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-6 text-slate-900 dark:border-amber-500/30 dark:from-amber-500/10 dark:via-background dark:to-background dark:text-slate-100">
        <h1 className="text-2xl font-bold tracking-tight">Onboarding Prestataire</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Premier passage en mode prestataire: complétez votre profil public et privé avant d'ouvrir votre espace métier.
        </p>
        <p className="mt-3 rounded-xl border border-amber-200/80 bg-white/80 px-4 py-3 text-sm text-slate-700 dark:border-amber-500/20 dark:bg-slate-950/30 dark:text-slate-200">
          Vos informations publiques servent à votre fiche prestataire. Vos informations privées servent au fonctionnement interne BentoFix. Les deux restent modifiables plus tard.
        </p>
      </section>

      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div id="public-profile" className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 scroll-mt-24">
            <p className="font-semibold">Profil public prestataire</p>
            <p className="mt-1 text-sky-800">Visible dans votre fiche prestataire, la recherche et vos échanges métier.</p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="first-name">Prénom</Label>
              <Input
                id="first-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Ex: Karim"
                maxLength={80}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="last-name">Nom</Label>
              <Input
                id="last-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Ex: Benali"
                maxLength={80}
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="business-name">Nom d'entreprise</Label>
            <Input
              id="business-name"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Ex: ProFix Services"
              maxLength={120}
              required
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="job-category">Métier principal</Label>
              <select
                id="job-category"
                value={jobCategory}
                onChange={(e) => setJobCategory(e.target.value as typeof jobCategory)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="electricien">Électricien</option>
                <option value="plombier">Plombier</option>
                <option value="serrurier">Serrurier</option>
                <option value="chauffagiste">Chauffagiste</option>
                <option value="peintre">Peintre</option>
                <option value="autre">Autre</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="base-rate">Tarif de base (€)</Label>
              <Input
                id="base-rate"
                value={baseRate}
                onChange={(e) => setBaseRate(e.target.value)}
                placeholder="Ex: 65"
                inputMode="decimal"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="experience-level">Niveau d'expérience</Label>
              <select
                id="experience-level"
                value={experienceLevel}
                onChange={(e) => setExperienceLevel(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {EXPERIENCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="company-type">Structure</Label>
              <select
                id="company-type"
                value={companyType}
                onChange={(e) => setCompanyType(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {COMPANY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="bio">Présentation</Label>
            <Textarea
              id="bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Parlez de votre expérience, zones d'intervention et spécialités..."
              className="min-h-[120px]"
            />
          </div>

          <div className="space-y-2">
            <Label>Compétences affichées</Label>
            <div className="flex flex-wrap gap-2">
              {PROVIDER_SKILL_PRESETS.map((skill) => {
                const selected = selectedSkills.includes(skill);
                return (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => setSelectedSkills((current) => current.includes(skill) ? current.filter((entry) => entry !== skill) : [...current, skill])}
                    className={`rounded-full border px-3 py-1.5 text-sm transition ${selected ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"}`}
                  >
                    {skill}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="skills">Compétences complémentaires</Label>
            <Textarea
              id="skills"
              value={customSkills}
              onChange={(e) => setCustomSkills(e.target.value)}
              placeholder="Ex: VMC, domotique, recherche de fuite"
              className="min-h-[90px]"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="hq-address">Adresse de base d'intervention</Label>
              <PropertyAddressInput
                value={hqAddress}
                onChange={(nextValue) => {
                  setHqAddress(nextValue);
                  setHqLatitude(null);
                  setHqLongitude(null);
                }}
                onResolved={(payload) => {
                  setHqAddress(payload.formattedAddress);
                  setHqLatitude(payload.latitude);
                  setHqLongitude(payload.longitude);
                }}
              />
              <p className="text-xs text-slate-500">
                Cette adresse sert a proposer vos missions uniquement dans votre rayon d'action reel.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="radius-km">Rayon d'intervention</Label>
              <select
                id="radius-km"
                value={radiusKm}
                onChange={(e) => setRadiusKm(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {RADIUS_OPTIONS.map((value) => (
                  <option key={value} value={value}>{value} km</option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
            <p className="font-semibold">Informations privées</p>
            <p className="mt-1 text-violet-800">Utilisées pour la coordination interne, le support et le déclenchement des bonnes notifications.</p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="phone">Téléphone de contact</Label>
              <Input
                id="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex: +33 6 12 34 56 78"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="preferred-contact-method">Canal de contact préféré</Label>
              <select
                id="preferred-contact-method"
                value={preferredContactMethod}
                onChange={(e) => setPreferredContactMethod(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {CONTACT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="intervention-mode">Mode d'intervention</Label>
              <select
                id="intervention-mode"
                value={interventionMode}
                onChange={(e) => setInterventionMode(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {INTERVENTION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <Checkbox checked={acceptsEmergency} onCheckedChange={(checked) => setAcceptsEmergency(Boolean(checked))} />
              <span>
                <span className="block text-sm font-medium text-slate-900">Interventions d'urgence</span>
                <span className="mt-1 block text-xs text-slate-600">Autorise BentoFix à vous solliciter sur des demandes urgentes.</span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <Checkbox checked={hasVehicle} onCheckedChange={(checked) => setHasVehicle(Boolean(checked))} />
              <span>
                <span className="block text-sm font-medium text-slate-900">Véhicule disponible</span>
                <span className="mt-1 block text-xs text-slate-600">Indique si vous pouvez couvrir des missions plus éloignées.</span>
              </span>
            </label>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Après validation</p>
            <p className="mt-1">Vous arriverez dans l'espace prestataire avec un guide interactif pour découvrir les principales fonctionnalités.</p>
          </div>

          <Button type="submit" className="w-full md:w-auto" disabled={saving}>
            {saving ? "Enregistrement..." : "Valider et lancer l'espace prestataire"}
          </Button>
        </form>
      </section>
    </div>
  );
}
