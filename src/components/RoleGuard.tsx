import { ReactNode, useContext } from "react";
import { useAuth } from "@/lib/useAuth";
import { RoleContext } from "@/lib/useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAccessRoles, type AppAccessRole } from "@/lib/accessRoles";

export type AccessRole = AppAccessRole;

interface RoleGuardProps {
  allowedRoles: AccessRole[];
  children: ReactNode;
  fallback?: ReactNode;
}

export function RoleGuard({ allowedRoles, children, fallback = null }: RoleGuardProps) {
  const { profile, user, loading } = useAuth();
  const roleContext = useContext(RoleContext);
  const { ownerProgramEnabled } = useOwnerProgram();

  if (loading) return null;

  const accessRoles = getEffectiveAccessRoles({
    profile,
    user,
    selectedRole: roleContext?.selectedRole,
    canSwitchRole: roleContext?.canSwitchRole,
    ownerProgramEnabled,
  });
  const hasAllowedRole = allowedRoles.some((role) => accessRoles.includes(role));

  if (!hasAllowedRole) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
