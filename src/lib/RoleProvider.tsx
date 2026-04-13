import { useEffect, useState } from "react";
import { useAuth } from "./useAuth";
import { RoleContext, type RoleContextType, type UserRole } from "./useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { canAccessProviderWorkspace } from "@/lib/providerAccess";
import { getUserAccessRoles } from "@/lib/accessRoles";

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const { profile, user, loading } = useAuth();
  const { ownerProgramEnabled } = useOwnerProgram();
  const [selectedRole, setSelectedRoleState] = useState<UserRole>(() => {
    const saved = localStorage.getItem("bentofix_selected_role");
    if (saved === "locataire" || saved === "proprietaire" || saved === "provider") {
      return saved;
    }

    return ownerProgramEnabled ? "proprietaire" : "locataire";
  });
  const normalizeRole = (value: unknown): UserRole | null => {
    if (typeof value !== "string") return null;
    const normalized = value.trim().toLowerCase();
    if (normalized === "locataire" || normalized === "tenant") return "locataire";
    if (normalized === "proprietaire" || normalized === "owner") return "proprietaire";
    if (normalized === "provider") return "provider";
    return null;
  };

  const rolesFromMetadata = (metadata: Record<string, unknown> | undefined): UserRole[] => {
    if (!metadata) return [];
    const roles: UserRole[] = [];

    const direct = normalizeRole(metadata.role);
    if (direct) roles.push(direct);

    if (Array.isArray(metadata.roles)) {
      for (const role of metadata.roles) {
        const normalized = normalizeRole(role);
        if (normalized) roles.push(normalized);
      }
    }

    return roles;
  };

  const accessRoles = getUserAccessRoles(profile, user);
  const hasAdminAccess = accessRoles.includes("admin");
  const normalizedProfileRole = normalizeRole(profile?.role);
  const normalizedProfileRoleText = normalizeRole(profile?.role_text);
  const metadataRoles = [
    ...rolesFromMetadata(user?.user_metadata as Record<string, unknown> | undefined),
    ...rolesFromMetadata(user?.app_metadata as Record<string, unknown> | undefined),
  ];

  // Save to localStorage when changed
  const setSelectedRole = (role: UserRole) => {
    setSelectedRoleState(role);
    localStorage.setItem("bentofix_selected_role", role);
  };

  const availableRoles = Array.from(
    new Set<UserRole>([
      ...(!hasAdminAccess ? (["locataire"] as UserRole[]) : []),
      normalizedProfileRole ?? undefined,
      normalizedProfileRoleText ?? undefined,
      ownerProgramEnabled ? "proprietaire" : undefined,
      ...metadataRoles,
    ].filter((role): role is UserRole => !!role)),
  );

  // Check if user can switch roles (has both roles)
  const hasLocataire = availableRoles.includes("locataire");
  const hasProprietaire = availableRoles.includes("proprietaire");
  const hasProvider = availableRoles.includes("provider");
  const canSwitchRole = availableRoles.length > 1;

  useEffect(() => {
    if (availableRoles.length === 0) return;
    if (!availableRoles.includes(selectedRole)) {
      // Prefer a non-provider role when possible to avoid forcing users
      // into the provider workspace unexpectedly. Fall back to the first
      // available role if no other choice exists.
      const preferred = availableRoles.find((r) => r !== "provider") || availableRoles[0];
      setSelectedRoleState(preferred);
      localStorage.setItem("bentofix_selected_role", preferred);
    }
  }, [availableRoles, selectedRole]);

  // Reset stale "provider" selection when workspace access is lost (e.g. subscription expired)
  useEffect(() => {
    if (loading) return;
    if (selectedRole === "provider" && !canAccessProviderWorkspace(profile, user)) {
      const fallback = availableRoles.find((r) => r !== "provider") || "locataire";
      setSelectedRoleState(fallback);
      localStorage.setItem("bentofix_selected_role", fallback);
    }
  }, [loading, selectedRole, profile, user, availableRoles]);

  const value: RoleContextType = {
    selectedRole,
    setSelectedRole,
    availableRoles,
    canSwitchRole,
    hasLocataireRole: hasLocataire,
    hasProprietaireRole: hasProprietaire,
    hasProviderRole: hasProvider,
  };

  return (
    <RoleContext.Provider value={value}>
      {children}
    </RoleContext.Provider>
  );
}

