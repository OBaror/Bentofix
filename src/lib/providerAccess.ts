type ProfileLike = {
  role?: unknown;
  role_text?: string | null;
  subscription_tier?: string | null;
} | null | undefined;

type UserLike = {
  email?: string | null;
  user_metadata?: unknown;
  app_metadata?: unknown;
} | null | undefined;

export type ProviderSubscriptionTier = "free" | "pro" | "premium";

const PROVIDER_TEST_EMAIL_PATTERN = /^test\..+@example\.com$/i;

function normalizeString(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizeEmail(email?: string | null) {
  return (email ?? "").trim().toLowerCase();
}

export function isProviderDemoEmail(email?: string | null) {
  const normalized = normalizeEmail(email);
  return normalized === "demo-prestataire@bentofix.com" || normalized === "demo-pro@bentofix.com";
}

export function isProviderTestEmail(email?: string | null) {
  return PROVIDER_TEST_EMAIL_PATTERN.test(normalizeEmail(email));
}

export function inferProviderTestSubscriptionTier(email?: string | null): ProviderSubscriptionTier | null {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  if (isProviderDemoEmail(normalized)) {
    return "pro";
  }

  if (!isProviderTestEmail(normalized)) {
    return null;
  }

  if (normalized.includes(".premium@") || normalized.includes(".expert@") || normalized.includes("enterprise")) {
    return "premium";
  }

  return "pro";
}

export function getEffectiveSubscriptionTier(profile: ProfileLike, user?: UserLike): ProviderSubscriptionTier {
  const explicitTier = normalizeString(profile?.subscription_tier);
  if (explicitTier === "free" || explicitTier === "pro" || explicitTier === "premium") {
    return explicitTier;
  }

  const userMetadata = user?.user_metadata as Record<string, unknown> | undefined;
  const metadataTier = normalizeString(userMetadata?.subscription_tier ?? userMetadata?.provider_subscription_tier);
  if (metadataTier === "free" || metadataTier === "pro" || metadataTier === "premium") {
    return metadataTier;
  }

  return inferProviderTestSubscriptionTier(user?.email) ?? "free";
}

export function hasProviderRole(profile: ProfileLike, user?: UserLike) {
  const directRole = normalizeString(profile?.role);
  const roleText = normalizeString(profile?.role_text);
  const userRole = normalizeString((user?.user_metadata as Record<string, unknown> | undefined)?.role);
  const appRole = normalizeString((user?.app_metadata as Record<string, unknown> | undefined)?.role);

  return directRole === "provider" || roleText === "provider" || userRole === "provider" || appRole === "provider";
}

export function hasPaidProfessionalSubscription(profile: ProfileLike, user?: UserLike) {
  const userMetadata = user?.user_metadata as Record<string, unknown> | undefined;
  if (userMetadata?.provider_subscription_active === true) {
    return true;
  }

  const tier = getEffectiveSubscriptionTier(profile, user);
  return tier === "pro" || tier === "premium";
}

export function canAccessProviderWorkspace(profile: ProfileLike, user?: UserLike) {
  return hasProviderRole(profile, user) && hasPaidProfessionalSubscription(profile, user);
}

export function isPublicProviderProfileComplete(profile: ProfileLike) {
  if (!profile) return false;
  const p = profile as any;

  // If the backend explicitly marked onboarding as completed, trust it
  if (p.provider_onboarding_completed === true || p.provider_onboarding_completed === "true") return true;

  // Accept multiple possible name fields (first/last, nom/prenom, display name, etc.)
  const first = normalizeString(p.first_name ?? p.prenom ?? p.nom ?? p.given_name ?? p.name);
  const last = normalizeString(p.last_name ?? p.nom_de_famille ?? p.surname ?? p.family_name ?? "");
  const display = normalizeString(p.display_name ?? p.name ?? p.full_name ?? "");

  // Accept multiple possible job/category fields
  const job = normalizeString(p.job_category ?? p.job ?? p.profession ?? p.service_category ?? p.category);

  const hasName = Boolean((first && last) || display || first);

  // Require at minimum a name (or display name) and a declared job/category
  return Boolean(hasName && job);
}

export function mapPlanNameToSubscriptionTier(planName: string | null | undefined) {
  const normalized = normalizeString(planName);

  if (!normalized) return "pro" as const;
  if (normalized.includes("premium") || normalized.includes("enterprise")) return "premium" as const;
  if (normalized.includes("free") || normalized.includes("gratuit") || normalized.includes("basic")) return "free" as const;
  if (normalized.includes("pro")) return "pro" as const;
  return "pro" as const;
}

export function isPaidPlanName(planName: string | null | undefined) {
  return mapPlanNameToSubscriptionTier(planName) !== "free";
}