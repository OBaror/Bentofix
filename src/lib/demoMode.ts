import type { User } from "@supabase/supabase-js";

export type DemoRole = "tenant" | "owner" | "provider";

type DemoCredentials = {
  email: string;
  password: string;
  fallbackEmails?: string[];
};

const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD || "BentoDemo2026!";

const configuredDemoEmails: Record<DemoRole, string> = {
  tenant: import.meta.env.VITE_DEMO_TENANT_EMAIL || "demo-tenant@bentofix.com",
  owner: import.meta.env.VITE_DEMO_OWNER_EMAIL || "demo-owner@bentofix.com",
  provider: import.meta.env.VITE_DEMO_PROVIDER_EMAIL || "demo-pro@bentofix.com",
};

const legacyFallbackEmails: Record<DemoRole, string[]> = {
  tenant: ["demo-locataire@bentofix.com"],
  owner: ["demo-proprio@bentofix.com"],
  provider: ["demo-prestataire@bentofix.com"],
};

export function getDemoCredentials(role: DemoRole): DemoCredentials {
  return {
    email: configuredDemoEmails[role],
    password: DEMO_PASSWORD,
    fallbackEmails: legacyFallbackEmails[role],
  };
}

export function isDemoUser(user: User | null | undefined): boolean {
  if (!user) return false;

  const metadataFlag =
    user.user_metadata?.is_demo === true ||
    user.user_metadata?.isDemo === true ||
    user.app_metadata?.is_demo === true ||
    user.app_metadata?.isDemo === true;

  if (metadataFlag) return true;

  return /^demo-.*@bentofix\.com$/i.test(user.email ?? "");
}