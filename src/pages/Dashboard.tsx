import { useMemo } from "react";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAppRole, getUserAccessRoles } from "@/lib/accessRoles";
import { canAccessProviderWorkspace } from "@/lib/providerAccess";
import TenantDashboard from "@/components/dashboard/views/TenantDashboard";
import OwnerDashboard from "@/components/dashboard/views/OwnerDashboard";
import AdminDashboardView from "@/components/dashboard/views/AdminDashboard";
import ProviderHome from "./ProviderHome";

type DashboardRole = "tenant" | "owner" | "provider" | "admin";

export default function Dashboard() {
  const { profile, user, loading } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled, loading: ownerProgramLoading } = useOwnerProgram();

  const dashboardRole = useMemo<DashboardRole | null>(() => {
    const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });

    if (activeRole === "admin") {
      return "admin";
    }

    if (activeRole === "provider") {
      if (canAccessProviderWorkspace(profile, user)) {
        return "provider";
      }
      // Provider without workspace: fall back to next available role
      const allRoles = getUserAccessRoles(profile, user);
      if (ownerProgramEnabled && allRoles.includes("proprietaire")) return "owner";
      return "tenant";
    }

    if (activeRole === "proprietaire") {
      return "owner";
    }

    if (activeRole === "locataire") {
      return "tenant";
    }

    return null;
  }, [profile, user, canSwitchRole, ownerProgramEnabled, selectedRole]);

  if (loading || ownerProgramLoading || !profile) {
    return (
      <div className="p-6 md:p-8">
        <div className="h-40 rounded-3xl border border-border bg-muted/40 animate-pulse" />
      </div>
    );
  }

  if (!dashboardRole) {
    return (
      <div className="p-6 md:p-8">
        <div className="rounded-3xl border border-amber-500/25 bg-amber-500/5 p-6">
          <h1 className="text-2xl font-semibold text-foreground">Role non reconnu</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Le profil connecté n&apos;a pas encore de rôle exploitable pour le dashboard.
          </p>
        </div>
      </div>
    );
  }

  switch (dashboardRole) {
    case "tenant":
      return <TenantDashboard />;
    case "owner":
      return <OwnerDashboard />;
    case "provider":
      return <ProviderHome />;
    case "admin":
      return <div className="p-4 md:p-8"><AdminDashboardView /></div>;
    default:
      return (
        <div className="p-6 md:p-8">
          <div className="rounded-3xl border border-amber-500/25 bg-amber-500/5 p-6 text-sm text-muted-foreground">
            Rôle non reconnu.
          </div>
        </div>
      );
  }
}
