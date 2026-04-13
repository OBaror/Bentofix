import { LayoutDashboard, Ticket, Building2, Settings, Wrench, ShieldCheck, LifeBuoy, MessageCircle } from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { canAccessProviderWorkspace } from "@/lib/providerAccess";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { useLocation } from "react-router-dom";
import { useUnreadMessagesCount } from "@/hooks/useUnreadMessagesCount";

export function MobileBottomBar() {
  const { profile, user } = useAuth();
  const { selectedRole, canSwitchRole, hasLocataireRole, hasProprietaireRole, hasProviderRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const location = useLocation();
  const hasOwnerRole = hasProprietaireRole;
  const hasTenantRole = hasLocataireRole;
  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);

  const effectiveRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const providerAreaActive = hasProviderRole && (location.pathname === "/provider" || location.pathname === "/onboarding-provider" || location.pathname.startsWith("/provider/") || location.pathname.startsWith("/requests/"));
  const effectiveUiRole = providerAreaActive && providerWorkspaceEnabled ? "provider" : effectiveRole;
  const isOwner = effectiveUiRole === "proprietaire" && ownerProgramEnabled;
  const isProvider = effectiveUiRole === "provider" && providerWorkspaceEnabled;
  const isAdmin = profile?.role_text === "admin" || profile?.role_text === "super_admin" || (profile?.role as unknown as string) === "admin";
  const isTenant = effectiveUiRole === "locataire";
  const ownerLockedMode = hasOwnerRole && !ownerProgramEnabled && !hasTenantRole && !hasProviderRole && !isAdmin;
  const unreadMessagesCount = useUnreadMessagesCount(user?.id);
  const formatCountBadge = (count: number) => (count > 99 ? "99+" : String(count));

  const items = ownerLockedMode
    ? [
        { title: "Stats", url: "/owner/stats", icon: LayoutDashboard },
        { title: "Revenus", url: "/owner/revenus", icon: Ticket },
        { title: "Alertes", url: "/owner/reports", icon: Ticket },
        { title: "Biens", url: "/properties", icon: Building2 },
        { title: "Support", url: "/support", icon: LifeBuoy },
      ]
    : isAdmin
    ? [
        { title: "Admin", url: "/admin", icon: ShieldCheck },
        { title: "Messages", url: "/messages", icon: MessageCircle },
        { title: "Tickets", url: "/tickets", icon: Ticket },
        { title: "Settings", url: "/settings", icon: Settings },
      ]
    : isProvider
    ? [
        { title: "Accueil", url: "/provider", icon: LayoutDashboard },
        { title: "Planning", url: "/provider/schedule", icon: Wrench },
        { title: "Messages", url: "/messages", icon: MessageCircle },
        { title: "Devis", url: "/provider/finance", icon: Ticket },
        { title: "Paramètres", url: "/settings", icon: Settings },
      ]
    : isOwner
    ? [
        { title: "Accueil", url: "/dashboard", icon: LayoutDashboard },
        { title: "Stats", url: "/owner/stats", icon: Building2 },
        { title: "Revenus", url: "/owner/revenus", icon: Ticket },
        { title: "Messages", url: "/messages", icon: MessageCircle },
        { title: "Tickets", url: "/tickets", icon: ShieldCheck },
      ]
    : isTenant
    ? [
        { title: "Accueil", url: "/dashboard", icon: LayoutDashboard },
        { title: "Planning", url: "/reservations", icon: Ticket },
        { title: "Dossier", url: "/tenant/dossier", icon: ShieldCheck },
        { title: "Prestas", url: "/tenant/providers/search", icon: Wrench },
        { title: "Messages", url: "/messages", icon: MessageCircle },
      ]
    : [
        { title: "Accueil", url: "/dashboard", icon: LayoutDashboard },
        { title: "Messages", url: "/messages", icon: MessageCircle },
        { title: "Tickets", url: "/tickets", icon: Ticket },
        { title: "Paramètres", url: "/settings", icon: Settings },
      ];

  return (
    <nav className="fixed bottom-4 left-4 right-4 z-50 print:hidden lg:hidden">
      <div className="flex items-center justify-around h-16 px-2 bg-card/80 backdrop-blur-xl border border-border rounded-2xl shadow-lg shadow-black/10 dark:shadow-black/30">
        {items.map((item) => (
          <NavLink
            key={item.title}
            to={item.url}
            className="relative flex min-w-0 flex-1 flex-col items-center gap-1 px-2 py-1.5 text-muted-foreground transition-colors duration-200"
            activeClassName="text-primary"
          >
            <item.icon className="h-5 w-5" />
            {item.url === "/messages" && unreadMessagesCount > 0 ? (
              <span className="absolute right-0 top-0 inline-flex min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white">
                {formatCountBadge(unreadMessagesCount)}
              </span>
            ) : null}
            <span className="truncate text-[10px] font-medium">{item.title}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
