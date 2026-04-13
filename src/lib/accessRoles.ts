export type AppAccessRole = "locataire" | "proprietaire" | "provider" | "admin";

type ProfileLike = {
  role?: unknown;
  role_text?: string | null;
} | null | undefined;

type UserLike = {
  user_metadata?: unknown;
  app_metadata?: unknown;
} | null | undefined;

function normalizeAccessRole(value: unknown): AppAccessRole | null {
  if (typeof value !== "string") return null;

  const normalized = value.trim().toLowerCase();
  if (normalized === "locataire" || normalized === "tenant") return "locataire";
  if (normalized === "proprietaire" || normalized === "owner") return "proprietaire";
  if (normalized === "provider") return "provider";
  if (normalized === "admin" || normalized === "super_admin") return "admin";
  return null;
}

export function getRolesFromMetadata(metadata: Record<string, unknown> | undefined): AppAccessRole[] {
  if (!metadata) return [];

  const directRole = normalizeAccessRole(metadata.role);
  const rolesArray = Array.isArray(metadata.roles)
    ? metadata.roles
        .map((role) => normalizeAccessRole(role))
        .filter((role): role is AppAccessRole => role !== null)
    : [];

  return directRole
    ? Array.from(new Set<AppAccessRole>([directRole, ...rolesArray]))
    : Array.from(new Set<AppAccessRole>(rolesArray));
}

export function getUserAccessRoles(profile: ProfileLike, user: UserLike): AppAccessRole[] {
  const roles: AppAccessRole[] = [];
  const rawRole = typeof profile?.role === "string" ? profile.role.toLowerCase() : undefined;
  const rawRoleText = (profile?.role_text ?? "").toLowerCase();

  if (rawRole === "proprietaire" || rawRole === "owner") roles.push("proprietaire");
  if (rawRole === "locataire" || rawRole === "tenant") roles.push("locataire");
  if (rawRole === "provider") roles.push("provider");
  if (rawRole === "admin" || rawRole === "super_admin") roles.push("admin");

  if (rawRoleText === "owner" || rawRoleText === "proprietaire") roles.push("proprietaire");
  if (rawRoleText === "tenant" || rawRoleText === "locataire") roles.push("locataire");
  if (rawRoleText === "provider") roles.push("provider");
  if (rawRoleText === "admin" || rawRoleText === "super_admin") roles.push("admin");

  roles.push(...getRolesFromMetadata(user?.user_metadata as Record<string, unknown> | undefined));
  roles.push(...getRolesFromMetadata(user?.app_metadata as Record<string, unknown> | undefined));

  if (roles.length === 0) {
    roles.push("locataire");
  }

  return Array.from(new Set<AppAccessRole>(roles));
}

export function getEffectiveAppRole(args: {
  profile: ProfileLike;
  user: UserLike;
  selectedRole?: "locataire" | "proprietaire" | "provider";
  canSwitchRole?: boolean;
  ownerProgramEnabled?: boolean;
}): AppAccessRole {
  const { profile, user, selectedRole, canSwitchRole = false, ownerProgramEnabled = false } = args;
  const accessRoles = getUserAccessRoles(profile, user);

  if (accessRoles.includes("admin")) {
    return "admin";
  }

  if (canSwitchRole && selectedRole) {
    return selectedRole;
  }

  if (accessRoles.includes("provider")) {
    return "provider";
  }

  if (ownerProgramEnabled && accessRoles.includes("proprietaire")) {
    return "proprietaire";
  }

  if (accessRoles.includes("locataire")) {
    return "locataire";
  }

  if (accessRoles.includes("proprietaire")) {
    return "proprietaire";
  }

  return accessRoles[0] ?? "locataire";
}

export function getEffectiveAccessRoles(args: {
  profile: ProfileLike;
  user: UserLike;
  selectedRole?: "locataire" | "proprietaire" | "provider";
  canSwitchRole?: boolean;
  ownerProgramEnabled?: boolean;
}): AppAccessRole[] {
  const accessRoles = getUserAccessRoles(args.profile, args.user);
  const activeRole = getEffectiveAppRole(args);

  const resolved = accessRoles.filter((role) => role === "admin" || role === "provider");
  if (args.canSwitchRole && args.selectedRole) {
    resolved.push(args.selectedRole);
  }
  resolved.push(activeRole);

  return Array.from(new Set(resolved));
}