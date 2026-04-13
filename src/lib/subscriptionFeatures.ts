/**
 * Subscription Feature Utilities
 * Provides runtime feature checking based on user's current plan
 */

import { Database } from "@/integrations/supabase/types";

type SubscriptionPlan = Database["public"]["Tables"]["subscription_plans"]["Row"];
type UserSubscription = Database["public"]["Tables"]["user_subscriptions"]["Row"];

/**
 * List of available features that can be toggled per plan
 */
export const FEATURE_CATALOG = {
  // Property management
  MAX_PROPERTIES: "max_properties",
  UNLIMITED_PROPERTIES: "unlimited_properties",
  DOCUMENT_STORAGE: "document_storage",
  TENANT_PLANNING: "tenant_planning",

  // Analytics & Reporting
  ANALYTICS_DASHBOARD: "analytics",
  ADVANCED_REPORTS: "advanced_reports",
  OWNER_REPORTS: "owner_reports",

  // Support
  SUPPORT_24_7: "support_24_7",
  PRIORITY_SUPPORT: "priority_support",

  // Integration & API
  API_ACCESS: "api_access",
  WEBHOOK_INTEGRATION: "webhook_integration",
  BILLING_CONSOLE: "billing_console",

  // Customization
  CUSTOM_BRANDING: "custom_branding",
  WHITE_LABEL: "white_label",

  // Ticketing
  UNLIMITED_TICKETS: "max_tickets",
  TICKET_AUTOMATION: "ticket_automation",
  MAINTENANCE_WORKFLOW: "maintenance_workflow",
  QUOTE_MANAGEMENT: "quote_management",
  INVOICE_MANAGEMENT: "invoice_management",

  // Messaging
  PRIVATE_MESSAGING: "private_messaging",
  MESSAGE_HISTORY: "message_history",

  // Provider workspace
  PROVIDER_WORKSPACE: "provider_workspace",
  PROVIDER_FINANCE: "provider_finance",
  PUBLIC_PROVIDER_PROFILE: "public_provider_profile",
} as const;

export type FeatureKey = typeof FEATURE_CATALOG[keyof typeof FEATURE_CATALOG];

/**
 * User-friendly labels for features
 */
export const FEATURE_LABELS: Record<FeatureKey, string> = {
  max_properties: "Propriétés illimitées",
  unlimited_properties: "Accès illimité aux propriétés",
  document_storage: "Stockage documentaire",
  tenant_planning: "Planning locataire",
  analytics: "Tableau de bord Analytics",
  advanced_reports: "Rapports avancés & Export CSV",
  owner_reports: "Reporting propriétaire",
  support_24_7: "Support 24/7 Prioritaire",
  priority_support: "Support Prioritaire",
  api_access: "Accès API & Webhooks",
  webhook_integration: "Intégration Webhooks",
  billing_console: "Console abonnements et paiements",
  custom_branding: "Branding personnalisé",
  white_label: "White Label complet",
  max_tickets: "Tickets illimités",
  ticket_automation: "Automatisation des tickets",
  maintenance_workflow: "Workflow maintenance complet",
  quote_management: "Gestion des devis",
  invoice_management: "Gestion des factures",
  private_messaging: "Messagerie privée",
  message_history: "Historique complet des messages",
  provider_workspace: "Espace prestataire",
  provider_finance: "Finance prestataire",
  public_provider_profile: "Profil public prestataire",
};

/**
 * Describe a feature with icon context
 */
export const FEATURE_DESCRIPTIONS: Record<FeatureKey, string> = {
  max_properties: "Gérez autant de propriétés que vous le souhaitez",
  unlimited_properties: "Aucune limite sur le nombre de propriétés gérées",
  document_storage: "Centralisez contrats, documents et pièces justificatives",
  tenant_planning: "Donnez accès au planning et aux réservations locataire",
  analytics: "Accédez aux tableaux de bord d'analyse en temps réel",
  advanced_reports: "Générez des rapports détaillés et exportez les données",
  owner_reports: "Activez les vues revenus, reporting et suivi propriétaire",
  support_24_7: "Support prioritaire 24/7 via chat et email",
  priority_support: "Support en ligne en heures de bureau",
  api_access: "Intégrez BentoFix à vos systèmes via API",
  webhook_integration: "Recevez des événements en temps réel via webhooks",
  billing_console: "Pilotez devis, paiements et abonnements depuis l'app",
  custom_branding: "Personnalisez l'interface avec votre logo et couleurs",
  white_label: "Solution entièrement blanche à votre image",
  max_tickets: "Créez un nombre illimité de tickets",
  ticket_automation: "Automatisez les workflows de tickets",
  maintenance_workflow: "Gérez l'affectation, le diagnostic et la clôture des interventions",
  quote_management: "Créez, validez et suivez les devis",
  invoice_management: "Émettez et archivez les factures",
  private_messaging: "Messagerie sécurisée entre utilisateurs",
  message_history: "Conservez l'historique complet des messages",
  provider_workspace: "Activez l'expérience complète côté prestataire",
  provider_finance: "Débloquez devis, acomptes et facturation prestataire",
  public_provider_profile: "Rendez le profil prestataire visible et exploitable publiquement",
};

export const NUMERIC_FEATURE_KEYS = [
  FEATURE_CATALOG.MAX_PROPERTIES,
  FEATURE_CATALOG.UNLIMITED_TICKETS,
] as const satisfies readonly FeatureKey[];

const NUMERIC_FEATURE_KEY_SET = new Set<FeatureKey>(NUMERIC_FEATURE_KEYS);

export const FEATURE_DISPLAY_ORDER: FeatureKey[] = [
  FEATURE_CATALOG.MAX_PROPERTIES,
  FEATURE_CATALOG.UNLIMITED_PROPERTIES,
  FEATURE_CATALOG.DOCUMENT_STORAGE,
  FEATURE_CATALOG.TENANT_PLANNING,
  FEATURE_CATALOG.ANALYTICS_DASHBOARD,
  FEATURE_CATALOG.ADVANCED_REPORTS,
  FEATURE_CATALOG.OWNER_REPORTS,
  FEATURE_CATALOG.SUPPORT_24_7,
  FEATURE_CATALOG.PRIORITY_SUPPORT,
  FEATURE_CATALOG.API_ACCESS,
  FEATURE_CATALOG.WEBHOOK_INTEGRATION,
  FEATURE_CATALOG.BILLING_CONSOLE,
  FEATURE_CATALOG.CUSTOM_BRANDING,
  FEATURE_CATALOG.WHITE_LABEL,
  FEATURE_CATALOG.UNLIMITED_TICKETS,
  FEATURE_CATALOG.TICKET_AUTOMATION,
  FEATURE_CATALOG.MAINTENANCE_WORKFLOW,
  FEATURE_CATALOG.QUOTE_MANAGEMENT,
  FEATURE_CATALOG.INVOICE_MANAGEMENT,
  FEATURE_CATALOG.PRIVATE_MESSAGING,
  FEATURE_CATALOG.MESSAGE_HISTORY,
  FEATURE_CATALOG.PROVIDER_WORKSPACE,
  FEATURE_CATALOG.PROVIDER_FINANCE,
  FEATURE_CATALOG.PUBLIC_PROVIDER_PROFILE,
];

export function isNumericFeatureKey(featureKey: FeatureKey) {
  return NUMERIC_FEATURE_KEY_SET.has(featureKey);
}

interface CheckFeatureParams {
  plan?: SubscriptionPlan | null;
  subscription?: UserSubscription | null;
  featureKey: FeatureKey;
}

/**
 * Check if a specific feature is enabled for a plan
 * @param plan - The subscription plan object
 * @param featureKey - The feature to check (from FEATURE_CATALOG)
 * @returns boolean indicating if feature is enabled
 */
export function checkFeatureInPlan(
  plan: SubscriptionPlan | null | undefined,
  featureKey: FeatureKey
): boolean {
  if (!plan) return false;

  const features = plan.features as Record<string, unknown> | null;
  if (!features) return false;

  const featureValue = features[featureKey];

  if (featureValue === null && isNumericFeatureKey(featureKey)) {
    return true;
  }

  // Handle boolean features
  if (typeof featureValue === "boolean") {
    return featureValue;
  }

  // Handle numeric features (e.g., max_properties: 10)
  if (typeof featureValue === "number") {
    return featureValue > 0;
  }

  // Handle string features (e.g., "unlimited")
  if (typeof featureValue === "string") {
    return featureValue !== "" && featureValue !== "false";
  }

  return false;
}

/**
 * Check if a user has access to a specific feature based on their current plan
 * @param plan - The user's current subscription plan
 * @param featureKey - The feature to check
 * @returns boolean indicating if feature is accessible
 */
export function checkUserFeatureAccess(
  plan: SubscriptionPlan | null | undefined,
  featureKey: FeatureKey
): boolean {
  return checkFeatureInPlan(plan, featureKey);
}

/**
 * Get numeric limit for a feature (e.g., max properties allowed)
 * @param plan - The subscription plan
 * @param featureKey - The feature to check
 * @returns The numeric limit, or 0 if feature is disabled/not found
 */
export function getFeatureLimit(
  plan: SubscriptionPlan | null | undefined,
  featureKey: FeatureKey
): number {
  if (!plan) return 0;

  const features = plan.features as Record<string, unknown> | null;
  if (!features) return 0;

  const featureValue = features[featureKey];

  if (featureValue === null && isNumericFeatureKey(featureKey)) {
    return -1;
  }

  if (typeof featureValue === "number") {
    return featureValue;
  }

  // If it's a boolean true, treat as unlimited (-1)
  if (typeof featureValue === "boolean" && featureValue) {
    return -1; // -1 = unlimited
  }

  return 0;
}

/**
 * Get all enabled features for a plan as an array
 */
export function getPlanFeatures(
  plan: SubscriptionPlan | null | undefined
): FeatureKey[] {
  if (!plan) return [];

  const features = plan.features as Record<string, unknown> | null;
  if (!features) return [];

  return (Object.entries(features) as [string, unknown][])
    .filter(([key, value]) => {
      if (value === null) return isNumericFeatureKey(key as FeatureKey);
      if (typeof value === "boolean") return value === true;
      if (typeof value === "number") return value > 0;
      if (typeof value === "string")
        return value !== "" && value !== "false";
      return false;
    })
    .map(([key]) => key as FeatureKey)
    .filter((key): key is FeatureKey => key in FEATURE_LABELS);
}

/**
 * Compare which features are missing between plans
 */
export function getMissingFeatures(
  currentPlan: SubscriptionPlan | null | undefined,
  targetPlan: SubscriptionPlan | null | undefined
): FeatureKey[] {
  if (!targetPlan) return [];

  const currentFeatures = new Set(getPlanFeatures(currentPlan));
  const targetFeatures = getPlanFeatures(targetPlan);

  return targetFeatures.filter((feature) => !currentFeatures.has(feature));
}

/**
 * Check if a user can perform a resource-intensive action
 * (used for gating features like analytics, exports, etc.)
 */
export function canAccessPremiumFeature(
  plan: SubscriptionPlan | null | undefined,
  featureType: "analytics" | "api" | "support" | "customization"
): boolean {
  switch (featureType) {
    case "analytics":
      return checkFeatureInPlan(plan, FEATURE_CATALOG.ANALYTICS_DASHBOARD);
    case "api":
      return checkFeatureInPlan(plan, FEATURE_CATALOG.API_ACCESS);
    case "support":
      return checkFeatureInPlan(plan, FEATURE_CATALOG.SUPPORT_24_7);
    case "customization":
      return checkFeatureInPlan(plan, FEATURE_CATALOG.CUSTOM_BRANDING);
    default:
      return false;
  }
}
