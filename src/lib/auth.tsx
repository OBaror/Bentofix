import { useCallback, useEffect, useState, ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Session, User } from "@supabase/supabase-js";
import { supabase, setDemoReadOnlyEnabled } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { AuthContext, type UserProfile, type AuthContextType } from "./AuthContext";
import type { Database } from "@/integrations/supabase/types";
import { isDemoUser } from "./demoMode";
import { canAccessProviderWorkspace, inferProviderTestSubscriptionTier } from "./providerAccess";

type AppRole = Database["public"]["Enums"]["app_role"];
type ProfileQueryResult = {
  data: Record<string, unknown> | null;
  error: { code?: string; message?: string; hint?: string | null; details?: string | null } | null;
};

type ProfileSelectMode = "unknown" | "extended" | "legacy";
type ProfileLookupMode = "unknown" | "user_id" | "id";
const PROFILE_SELECT_MODE_KEY = "bentofix_profile_select_mode";
const PROFILE_LOOKUP_MODE_KEY = "bentofix_profile_lookup_mode";
const PROFILE_SAFE_SELECT = "full_name, first_name, last_name, job_category, role, role_text, status, suspended_until, suspension_message, property_id, owner_id, subscription_tier, phone, bio, avatar_url, bento_score";

let profileSelectMode: ProfileSelectMode = (() => {
  const saved = localStorage.getItem(PROFILE_SELECT_MODE_KEY);
  if (saved === "extended" || saved === "legacy") {
    return saved;
  }
  return "unknown";
})();

let profileLookupMode: ProfileLookupMode = (() => {
  const saved = localStorage.getItem(PROFILE_LOOKUP_MODE_KEY);
  if (saved === "id") {
    return saved;
  }
  // Migrate old cached mode to unknown so we can probe using the preferred id-first strategy.
  if (saved === "user_id") {
    return "unknown";
  }
  return "unknown";
})();

const isAdminEmail = (email?: string | null) => {
  const normalized = (email ?? "").trim().toLowerCase();
  return normalized === "admin@bentofix.com" || normalized === "admin.backup@bentofix.com";
};

const isSuperAdminEmail = (email?: string | null) => {
  const normalized = (email ?? "").trim().toLowerCase();
  return normalized === "testbaror@gmail.com";
};

const hasPrivilegedAuthRole = (user?: User | null) => {
  if (!user) return false;

  return (
    isAdminEmail(user.email) ||
    isSuperAdminEmail(user.email) ||
    user.user_metadata?.role === "admin" ||
    user.user_metadata?.role === "super_admin" ||
    user.app_metadata?.role === "admin" ||
    user.app_metadata?.role === "super_admin"
  );
};

const isProfileSchemaMismatchError = (error: { code?: string; message?: string; hint?: string | null; details?: string | null } | null | undefined) => {
  if (!error) return false;

  const blob = `${error.message ?? ""} ${error.hint ?? ""} ${error.details ?? ""}`.toLowerCase();
  const code = (error.code ?? "").toUpperCase();

  return (
    code === "42703" ||
    code === "42P01" ||
    code.startsWith("PGRST") ||
    blob.includes("schema cache") ||
    (blob.includes("column") && blob.includes("does not exist")) ||
    blob.includes("failed to parse")
  );
};
const normalizeProfileRole = (profile: UserProfile): UserProfile => {
  const rawRole = profile.role as unknown as string;

  if (rawRole === "owner") {
    return { ...profile, role: "proprietaire" };
  }

  if (rawRole === "tenant") {
    return { ...profile, role: "locataire" };
  }

  if (profile.role_text === "owner") {
    return { ...profile, role: "proprietaire" };
  }

  if (profile.role_text === "tenant") {
    return { ...profile, role: "locataire" };
  }

  return profile;
};

const readAuthControlMetadata = (user: User) => {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    status: typeof metadata.status === "string" ? metadata.status as UserProfile["status"] : undefined,
    suspended_until: typeof metadata.suspended_until === "string" ? metadata.suspended_until : null,
    suspension_message: typeof metadata.suspension_message === "string" ? metadata.suspension_message : null,
    bento_score: typeof metadata.bento_score === "number" ? metadata.bento_score : null,
  };
};

const applyAuthMetadataFallback = (baseProfile: UserProfile, user: User): UserProfile => {
  const metadata = readAuthControlMetadata(user);
  return {
    ...baseProfile,
    status: baseProfile.status ?? metadata.status,
    suspended_until: baseProfile.suspended_until ?? metadata.suspended_until,
    suspension_message: baseProfile.suspension_message ?? metadata.suspension_message,
    bento_score: baseProfile.bento_score ?? metadata.bento_score,
  };
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const setLookupMode = useCallback((mode: ProfileLookupMode) => {
    profileLookupMode = mode;
    localStorage.setItem(PROFILE_LOOKUP_MODE_KEY, mode);
  }, []);

  const buildFallbackProfile = useCallback((user: User): UserProfile => {
    const authControls = readAuthControlMetadata(user);
    if (isAdminEmail(user.email) || user.user_metadata?.role === "admin" || user.app_metadata?.role === "admin") {
      return {
        full_name: user.user_metadata?.full_name ?? user.email ?? null,
        role: "admin" as unknown as UserProfile["role"],
        role_text: "admin",
        status: authControls.status,
        suspended_until: authControls.suspended_until,
        suspension_message: authControls.suspension_message,
        property_id: null,
        owner_id: null,
        subscription_tier: "pro",
        phone: null,
        bio: null,
        avatar_url: null,
        company_name: null,
        skills: null,
        bento_score: authControls.bento_score,
      };
    }


    if (isSuperAdminEmail(user.email) || user.user_metadata?.role === "super_admin" || user.app_metadata?.role === "super_admin") {
      return {
        full_name: user.user_metadata?.full_name ?? user.email ?? null,
        role: "admin" as unknown as UserProfile["role"],
        role_text: "super_admin",
        status: authControls.status,
        suspended_until: authControls.suspended_until,
        suspension_message: authControls.suspension_message,
        property_id: null,
        owner_id: null,
        subscription_tier: "pro",
        phone: null,
        bio: null,
        avatar_url: null,
        company_name: null,
        skills: null,
        bento_score: authControls.bento_score,
      };
    }

    const rawRole = String(user.user_metadata?.role ?? user.app_metadata?.role ?? "locataire");

    if (rawRole === "admin") {
      return {
        full_name: user.user_metadata?.full_name ?? user.email ?? null,
        role: "admin" as unknown as UserProfile["role"],
        role_text: "admin",
        status: authControls.status,
        suspended_until: authControls.suspended_until,
        suspension_message: authControls.suspension_message,
        property_id: null,
        owner_id: null,
        subscription_tier: "free",
        phone: null,
        bio: null,
        avatar_url: null,
        company_name: null,
        skills: null,
        bento_score: authControls.bento_score,
      };
    }

    if (rawRole === "provider") {
      return {
        full_name: user.user_metadata?.full_name ?? user.email ?? null,
        role: "locataire",
        role_text: "provider",
        status: authControls.status,
        suspended_until: authControls.suspended_until,
        suspension_message: authControls.suspension_message,
        property_id: null,
        owner_id: null,
        subscription_tier: inferProviderTestSubscriptionTier(user.email) ?? "free",
        phone: null,
        bio: null,
        avatar_url: null,
        company_name: null,
        skills: null,
        bento_score: authControls.bento_score,
      };
    }

    return {
      full_name: user.user_metadata?.full_name ?? user.email ?? null,
      role: rawRole === "owner" || rawRole === "proprietaire" ? "proprietaire" : "locataire",
      role_text: null,
      status: authControls.status,
      suspended_until: authControls.suspended_until,
      suspension_message: authControls.suspension_message,
      property_id: null,
      owner_id: null,
      subscription_tier: "free",
      phone: null,
      bio: null,
      avatar_url: null,
      company_name: null,
      skills: null,
      bento_score: authControls.bento_score,
    };
  }, []);

  const queryProfileByColumn = useCallback(async (selectClause: string, column: "user_id" | "id", value: string): Promise<ProfileQueryResult> => {
    const result = await supabase
      .from("profiles")
      .select(selectClause)
      .eq(column, value)
      .maybeSingle();

    return {
      data: (result.data as unknown as Record<string, unknown> | null) ?? null,
      error: result.error,
    };
  }, []);

  const tryCreateProfile = useCallback(async (user: User) => {
    const fallbackProfile = buildFallbackProfile(user);
    const basePayload = {
      full_name: fallbackProfile.full_name,
      role: fallbackProfile.role,
      subscription_tier: fallbackProfile.subscription_tier ?? "free",
      ...(fallbackProfile.role_text ? { role_text: fallbackProfile.role_text } : {}),
    };

    const insertByColumn = async (column: "id" | "user_id") => {
      const payload = {
        ...basePayload,
        [column]: user.id,
      };

      const result = await supabase
        .from("profiles")
        .insert(payload as never)
        .select(PROFILE_SAFE_SELECT)
        .maybeSingle();

      return {
        data: (result.data as unknown as Record<string, unknown> | null) ?? null,
        error: result.error,
      };
    };

    if (profileLookupMode === "id") {
      return await insertByColumn("id");
    }

    if (profileLookupMode === "user_id") {
      return await insertByColumn("user_id");
    }

    const byId = await insertByColumn("id");
    if (!byId.error) {
      setLookupMode("id");
      return byId;
    }

    const combined = `${byId.error.message ?? ""} ${byId.error.hint ?? ""} ${byId.error.details ?? ""}`.toLowerCase();
    const missingIdColumn = combined.includes("id") && (combined.includes("column") || combined.includes("schema cache") || byId.error.code === "42703");
    if (!missingIdColumn) {
      return byId;
    }

    const byUserId = await insertByColumn("user_id");
    if (!byUserId.error) {
      setLookupMode("user_id");
    }
    return byUserId;
  }, [buildFallbackProfile, setLookupMode]);

  const fetchProfileRow = useCallback(async (selectClause: string, user: User): Promise<ProfileQueryResult> => {
    const isMissingUserIdColumn = (error: ProfileQueryResult["error"]) => {
      const combined = `${error?.message ?? ""} ${error?.hint ?? ""} ${error?.details ?? ""}`.toLowerCase();
      return combined.includes("user_id") && (combined.includes("column") || combined.includes("schema cache") || error?.code === "42703");
    };

    if (profileLookupMode === "user_id") {
      return await queryProfileByColumn(selectClause, "user_id", user.id);
    }

    if (profileLookupMode === "id") {
      return await queryProfileByColumn(selectClause, "id", user.id);
    }

    const byId = await queryProfileByColumn(selectClause, "id", user.id);

    if (!byId.error) {
      setLookupMode("id");
      if (byId.data) {
        return byId;
      }

      const createdProfile = await tryCreateProfile(user);
      if (!createdProfile.error && createdProfile.data) {
        return createdProfile;
      }

      return byId;
    }

    const missingIdColumn = `${byId.error.message ?? ""} ${byId.error.hint ?? ""} ${byId.error.details ?? ""}`
      .toLowerCase()
      .includes("id") && (
      `${byId.error.message ?? ""} ${byId.error.hint ?? ""} ${byId.error.details ?? ""}`.toLowerCase().includes("column") ||
      `${byId.error.message ?? ""} ${byId.error.hint ?? ""} ${byId.error.details ?? ""}`.toLowerCase().includes("schema cache") ||
      byId.error.code === "42703"
    );

    if (missingIdColumn) {
      setLookupMode("user_id");
      const byUserId = await queryProfileByColumn(selectClause, "user_id", user.id);
      return byUserId;
    }

    if (isMissingUserIdColumn(byId.error)) {
      setLookupMode("id");
      return await queryProfileByColumn(selectClause, "id", user.id);
    }

    return byId;
  }, [queryProfileByColumn, setLookupMode, tryCreateProfile]);

  const fetchProfile = useCallback(async (user: User) => {
    const isPrivilegedUser = hasPrivilegedAuthRole(user);

    const fetchLegacyProfile = async () => {
      const legacyResult = await fetchProfileRow("full_name, role", user);

      if (legacyResult.error) {
        console.error("Erreur récupération profil (legacy):", legacyResult.error);
        setProfile(buildFallbackProfile(user));
        return;
      }

      const legacyData = legacyResult.data as { full_name: string | null; role: AppRole } | null;
      if (!legacyData) {
        setProfile(buildFallbackProfile(user));
        return;
      }

      setProfile(applyAuthMetadataFallback(normalizeProfileRole({
        full_name: legacyData.full_name,
        role: legacyData.role as UserProfile["role"],
        role_text: null,
        status: undefined,
        suspended_until: null,
        suspension_message: null,
        property_id: null,
        owner_id: null,
        subscription_tier: null,
        phone: null,
        bio: null,
        avatar_url: null,
        company_name: null,
        skills: null,
        bento_score: null,
      }), user));
    };

    if (profileSelectMode === "legacy") {
      await fetchLegacyProfile();
      return;
    }

    const { data, error } = await fetchProfileRow(
      PROFILE_SAFE_SELECT,
      user
    );

    if (error) {
      // Fallback compat: la base distante peut ne pas encore avoir les colonnes etendues.
      if (isProfileSchemaMismatchError(error)) {
        profileSelectMode = "legacy";
        localStorage.setItem(PROFILE_SELECT_MODE_KEY, "legacy");
        await fetchLegacyProfile();
        return;
      }

      console.error("Erreur récupération profil:", error);
      setProfile(buildFallbackProfile(user));
      return;
    }

    if (!data) {
      setProfile(buildFallbackProfile(user));
      return;
    }

    if (isPrivilegedUser) {
      setProfile(buildFallbackProfile(user));
      return;
    }

    if (profileSelectMode !== "extended") {
      profileSelectMode = "extended";
      localStorage.setItem(PROFILE_SELECT_MODE_KEY, "extended");
    }

    // Fast path: si le profil BD indique admin, on applique directement sans normalisation normale.
    const fetchedRoleText = (data as Record<string, unknown>).role_text;
    if (fetchedRoleText === "admin") {
      setProfile(buildFallbackProfile(user));
      return;
    }

    setProfile(applyAuthMetadataFallback(normalizeProfileRole({
      ...(data as unknown as UserProfile),
      company_name: null,
      skills: null,
    }), user));
  }, [buildFallbackProfile, fetchProfileRow]);

  const bootstrapDemoDataIfNeeded = useCallback(async (user: User) => {
    if (!isDemoUser(user)) {
      return;
    }

    const bootstrapKey = `bentofix_demo_bootstrap_done_${user.id}`;
    if (localStorage.getItem(bootstrapKey) === "1") {
      return;
    }

    const { error } = await supabase.rpc("bootstrap_demo_showcase" as never);
    if (error) {
      console.warn("Demo bootstrap skipped:", error.message);
      return;
    }

    localStorage.setItem(bootstrapKey, "1");
  }, []);

  const navigate = useNavigate();

  useEffect(() => {
    // Safety net: never keep the app blocked forever on auth loading.
    const loadingFailsafe = window.setTimeout(() => {
      setLoading(false);
    }, 12000);

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        try {
          // Handle different auth events
          if (event === "SIGNED_IN" && session) {
            const isProvider = session.user.user_metadata?.role === "provider";
            const isAdmin =
              isAdminEmail(session.user.email) ||
              isSuperAdminEmail(session.user.email) ||
              session.user.user_metadata?.role === "admin" ||
              session.user.user_metadata?.role === "super_admin" ||
              session.user.app_metadata?.role === "admin" ||
              session.user.app_metadata?.role === "super_admin";
            const providerOnboardingCompleted = session.user.user_metadata?.provider_onboarding_completed === true;
            const providerWorkspaceEnabled = canAccessProviderWorkspace(undefined, session.user);
            const providerTarget = !providerWorkspaceEnabled
              ? "/settings/billing?intent=provider"
              : isProvider && !providerOnboardingCompleted
              ? "/onboarding-provider"
              : "/provider";
            const defaultTarget = isAdmin ? "/admin" : isProvider ? providerTarget : "/dashboard";

            // Rediriger apres confirmation email ou connexion manuelle depuis l'ecran d'authentification.
            if (window.location.pathname === "/auth" && session.user.email_confirmed_at) {
              navigate(defaultTarget);
            }
          } else if (event === "TOKEN_REFRESHED" && session) {
            // Handle email confirmation - user is now confirmed
            if (session.user.email_confirmed_at && window.location.pathname === "/auth") {
              const isProvider = session.user.user_metadata?.role === "provider";
              const isAdmin =
                isAdminEmail(session.user.email) ||
                isSuperAdminEmail(session.user.email) ||
                session.user.user_metadata?.role === "admin" ||
                session.user.user_metadata?.role === "super_admin" ||
                session.user.app_metadata?.role === "admin" ||
                session.user.app_metadata?.role === "super_admin";
              const providerOnboardingCompleted = session.user.user_metadata?.provider_onboarding_completed === true;
              const providerWorkspaceEnabled = canAccessProviderWorkspace(undefined, session.user);
              if (isAdmin) {
                navigate("/admin");
              } else {
                navigate(isProvider ? (providerWorkspaceEnabled ? (providerOnboardingCompleted ? "/provider" : "/onboarding-provider") : "/settings/billing?intent=provider") : "/dashboard");
              }
            }
          }

          setDemoReadOnlyEnabled(isDemoUser(session?.user));
          setSession(session);
          setLoading(false);
          if (session?.user) {
            void bootstrapDemoDataIfNeeded(session.user)
              .then(() => fetchProfile(session.user))
              .catch((error) => {
                console.error("Background profile bootstrap failed:", error);
              });
          } else {
            setProfile(null);
          }
        } catch (error) {
          console.error("Auth state handling failed:", error);
          setSession(session);
          setLoading(false);
          if (!session?.user) {
            setProfile(null);
          }
        }
      }
    );

    const initializeSession = async () => {
      let resolvedSession: Session | null = null;

      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) {
          throw error;
        }

        resolvedSession = data.session;
        setDemoReadOnlyEnabled(isDemoUser(resolvedSession?.user));
        setSession(resolvedSession);
        setLoading(false);

        if (resolvedSession?.user) {
          void bootstrapDemoDataIfNeeded(resolvedSession.user)
            .then(() => fetchProfile(resolvedSession.user))
            .catch((error) => {
              console.error("Background initial profile fetch failed:", error);
            });
        } else {
          setProfile(null);
        }
      } catch (error) {
        console.error("Initial session bootstrap failed:", error);
        setDemoReadOnlyEnabled(false);
        setSession(resolvedSession);
        setLoading(false);
        if (!resolvedSession?.user) {
          setProfile(null);
        }
      }
    };

    void initializeSession();

    return () => {
      window.clearTimeout(loadingFailsafe);
      subscription.unsubscribe();
    };
  }, [bootstrapDemoDataIfNeeded, fetchProfile, navigate]);

  const signOut = async () => {
    await supabase.auth.signOut();
    setDemoReadOnlyEnabled(false);
    setSession(null);
    setProfile(null);
  };

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await fetchProfile(session.user);
      return;
    }

    setProfile(null);
  }, [fetchProfile, session?.user]);

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, profile, loading, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}
