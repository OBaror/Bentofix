import { useEffect, useState } from "react";
import { Ticket, Building2, Settings, LogOut, Home, BarChart3, AlertTriangle, CircleHelp, ShieldCheck, Users, ActivitySquare, ScrollText, MessageCircle, CreditCard, Search, Star, ArrowRightLeft, FileText, Lock, PlusCircle, Wrench } from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { RoleGuard, type AccessRole } from "@/components/RoleGuard";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { useUnreadMessagesCount } from "@/hooks/useUnreadMessagesCount";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";
import { canAccessProviderWorkspace, isPublicProviderProfileComplete } from "@/lib/providerAccess";
import { getUnreadOwnerApplicationsSinceLastView, markOwnerApplicationsListViewed } from "@/lib/ownerApplicationNotifications";

type NavItem = {
  title: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
  allowedRoles: AccessRole[];
};

const defaultNavItems = [
  { title: "Accueil", url: "/", icon: Home, allowedRoles: ["locataire", "proprietaire", "provider", "admin"] },
  { title: "Dashboard", url: "/dashboard", icon: BarChart3, allowedRoles: ["locataire", "proprietaire", "admin"] },
  { title: "Mes Tickets", url: "/tickets", icon: Ticket, allowedRoles: ["locataire", "proprietaire", "provider", "admin"] },
] satisfies NavItem[];

const ownerNavItems = [
  { title: "Accueil", url: "/dashboard", icon: Home, allowedRoles: ["proprietaire"] },
  { title: "Stats", url: "/owner/stats", icon: BarChart3, allowedRoles: ["proprietaire"] },
  { title: "Revenus", url: "/owner/revenus", icon: ScrollText, allowedRoles: ["proprietaire"] },
  { title: "Tous les Tickets", url: "/tickets", icon: Ticket, allowedRoles: ["proprietaire"] },
  { title: "Messages", url: "/messages", icon: MessageCircle, allowedRoles: ["proprietaire"] },
  { title: "Candidatures & Docs", url: "/owner/documents", icon: ShieldCheck, allowedRoles: ["proprietaire"] },
  { title: "Factures & Devis", url: "/owner/finance", icon: ScrollText, allowedRoles: ["proprietaire"] },
  { title: "Mes Biens", url: "/properties", icon: Building2, allowedRoles: ["proprietaire"] },
  { title: "Mon Score", url: "/score", icon: Star, allowedRoles: ["proprietaire"] },
] satisfies NavItem[];

const providerNavItems = [
  { title: "Accueil", url: "/provider", icon: Home, allowedRoles: ["provider"] },
  { title: "Planning", url: "/provider/schedule", icon: BarChart3, allowedRoles: ["provider"] },
  { title: "Messages", url: "/messages", icon: MessageCircle, allowedRoles: ["provider"] },
  { title: "Devis & Factures", url: "/provider/finance", icon: ScrollText, allowedRoles: ["provider"] },
  { title: "Profil public", url: "/profile", icon: FileText, allowedRoles: ["provider"] },
  { title: "Paramètres", url: "/settings", icon: Settings, allowedRoles: ["provider"] },
] satisfies NavItem[];

const adminNavItems = [
  { title: "Accueil", url: "/dashboard", icon: Home, allowedRoles: ["admin"] },
  { title: "Bento-Justice", url: "/admin/control-center", icon: ShieldCheck, allowedRoles: ["admin"] },
  { title: "Gestion utilisateurs", url: "/admin/users", icon: Users, allowedRoles: ["admin"] },
  { title: "Signalements & moderation", url: "/admin?tab=overview", icon: AlertTriangle, allowedRoles: ["admin"] },
  { title: "Messages", url: "/messages", icon: MessageCircle, allowedRoles: ["admin"] },
  { title: "Gestion Offres & Abonnements", url: "/admin?tab=subscriptions", icon: CreditCard, allowedRoles: ["admin"] },
] satisfies NavItem[];
const superAdminNavItems = [
  { title: "Accueil", url: "/dashboard", icon: Home, allowedRoles: ["admin", "super_admin"] },
  { title: "Bento-Justice", url: "/admin/control-center", icon: ShieldCheck, allowedRoles: ["admin", "super_admin"] },
  { title: "Gestion utilisateurs", url: "/admin/users", icon: Users, allowedRoles: ["admin", "super_admin"] },
  { title: "Signalements & moderation", url: "/admin?tab=overview", icon: AlertTriangle, allowedRoles: ["admin", "super_admin"] },
  { title: "Messages", url: "/messages", icon: MessageCircle, allowedRoles: ["admin", "super_admin"] },
  { title: "Gestion Offres & Abonnements", url: "/admin?tab=subscriptions", icon: CreditCard, allowedRoles: ["admin", "super_admin"] },
] satisfies NavItem[];
const tenantNavItems = [
  { title: "Accueil", url: "/dashboard", icon: Home, allowedRoles: ["locataire"] },
  { title: "Planning", url: "/reservations", icon: BarChart3, allowedRoles: ["locataire"] },
  { title: "Mes Tickets", url: "/tickets", icon: Ticket, allowedRoles: ["locataire"] },
  { title: "Mon Dossier", url: "/tenant/dossier", icon: ShieldCheck, allowedRoles: ["locataire"] },
  { title: "Mes Candidatures", url: "/tenant/applications", icon: FileText, allowedRoles: ["locataire"] },
  { title: "Chercher un bien", url: "/marketplace", icon: Search, allowedRoles: ["locataire"] },
  { title: "Chercher un presta", url: "/tenant/providers/search", icon: Wrench, allowedRoles: ["locataire"] },
  { title: "Messages", url: "/messages", icon: MessageCircle, allowedRoles: ["locataire"] },
  { title: "Mon Score", url: "/score", icon: Star, allowedRoles: ["locataire"] },
] satisfies NavItem[];

const lockedOwnerNavItems = [
  { title: "Stats", url: "/owner/stats", icon: BarChart3, allowedRoles: ["proprietaire", "locataire", "provider", "admin"] },
  { title: "Revenus", url: "/owner/revenus", icon: ScrollText, allowedRoles: ["proprietaire", "locataire", "provider", "admin"] },
  { title: "Candidatures & Docs", url: "/owner/documents", icon: ShieldCheck, allowedRoles: ["proprietaire", "locataire", "provider", "admin"] },
  { title: "Factures & Devis", url: "/owner/finance", icon: ScrollText, allowedRoles: ["proprietaire", "locataire", "provider", "admin"] },
  { title: "Ajouter un bien", url: "/properties", icon: PlusCircle, allowedRoles: ["proprietaire", "locataire", "provider", "admin"] },
  { title: "Support", url: "/support", icon: CircleHelp, allowedRoles: ["proprietaire", "locataire", "provider", "admin"] },
  { title: "Paramètres", url: "/settings", icon: Settings, allowedRoles: ["proprietaire", "locataire", "provider", "admin"] },
] satisfies NavItem[];

const roleThemes = {
  locataire: {
    badge: "Locataire",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-600",
    borderClass: "border-r-sky-500/30",
  },
  proprietaire: {
    badge: "Proprietaire",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600",
    borderClass: "border-r-emerald-500/30",
  },
  provider: {
    badge: "Prestataire",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-600",
    borderClass: "border-r-amber-500/30",
  },
  admin: {
    badge: "Admin",
    badgeClass: "border-rose-500/30 bg-rose-500/10 text-rose-600",
    borderClass: "border-r-rose-500/30",
  },
  super_admin: {
    badge: "Super Admin",
    badgeClass: "border-violet-500/30 bg-gradient-to-r from-violet-500/10 to-amber-500/10 text-violet-600",
    borderClass: "border-r-violet-500/30",
  },
} as const;

const OWNER_SWITCH_PROMPT_SEEN_KEY = "bentofix_owner_switch_prompt_seen";

export function AppSidebar() {
  const { state } = useSidebar();
  const { signOut, profile, user } = useAuth();
  const { selectedRole, setSelectedRole, availableRoles, canSwitchRole, hasLocataireRole, hasProprietaireRole, hasProviderRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const navigate = useNavigate();
  const location = useLocation();
  const collapsed = state === "collapsed";
  const effectiveRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const tenantBooking = useTenantActiveBooking(user?.id);
  const tenantLeaseAccessReady = effectiveRole !== "locataire" || !tenantBooking.loading;
  const canCreateIncident = !(effectiveRole === "locataire" && !tenantBooking.hasLeaseAccess);
  const normalizedEmail = (user?.email ?? "").trim().toLowerCase();
  const isSuperAdmin =
    profile?.role_text === "super_admin" ||
    (profile?.role as unknown as string) === "super_admin" ||
    normalizedEmail === "testbaror@gmail.com";
  const isAdmin =
    profile?.role_text === "admin" ||
    (profile?.role as unknown as string) === "admin" ||
    effectiveRole === "admin";
  const isAdminLevel = isAdmin || isSuperAdmin;
  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);
  const providerAreaActive = hasProviderRole && (location.pathname === "/provider" || location.pathname === "/onboarding-provider" || location.pathname.startsWith("/provider/") || location.pathname.startsWith("/requests/"));
  const effectiveUiRole = providerAreaActive && providerWorkspaceEnabled ? "provider" : effectiveRole;
  const isPremiumTenant =
    effectiveUiRole === "locataire" &&
    ((profile?.subscription_tier as unknown as string) === "premium" || profile?.subscription_tier === "pro");
  const [showOwnerActivationModal, setShowOwnerActivationModal] = useState(false);
  const hasOwnerRole = hasProprietaireRole;
  const hasTenantRole = hasLocataireRole;
  const ownerLockedMode = hasOwnerRole && !ownerProgramEnabled && !hasTenantRole && !hasProviderRole && !isAdminLevel;

  const ownerModeEnabled = effectiveUiRole === "proprietaire" && ownerProgramEnabled;
  const roleLabels = {
    locataire: "Locataire",
    proprietaire: "Propriétaire",
    provider: "Prestataire",
  } as const;
  const nextRole = canSwitchRole
    ? availableRoles[(availableRoles.indexOf(selectedRole) + 1) % availableRoles.length]
    : null;

  const handleRoleSwitch = () => {
    if (!nextRole) {
      return;
    }

    if (nextRole === "proprietaire" && !ownerProgramEnabled) {
      const hasSeenPrompt = localStorage.getItem(OWNER_SWITCH_PROMPT_SEEN_KEY) === "1";
      if (!hasSeenPrompt) {
        localStorage.setItem(OWNER_SWITCH_PROMPT_SEEN_KEY, "1");
        setShowOwnerActivationModal(true);
        return;
      }

      navigate("/properties");
      return;
    }

    if (nextRole === "provider" && !providerWorkspaceEnabled) {
      navigate("/settings/billing?intent=provider");
      return;
    }

    setSelectedRole(nextRole);
    window.dispatchEvent(new CustomEvent("bentofix:role-switched", { detail: { role: nextRole } }));
    toast.success(`Mode ${roleLabels[nextRole]} activé.`);
    navigate(nextRole === "provider" ? (providerWorkspaceEnabled ? "/provider" : "/settings/billing?intent=provider") : "/dashboard");
  };

  const roleKey = isSuperAdmin
    ? "super_admin"
    : isAdmin
    ? "admin"
    : effectiveUiRole === "provider" && providerWorkspaceEnabled
    ? "provider"
    : ownerModeEnabled
    ? "proprietaire"
    : "locataire";

  const baseNavItems = isSuperAdmin
    ? superAdminNavItems
    : ownerLockedMode
    ? lockedOwnerNavItems
    : isAdmin
    ? adminNavItems
    : effectiveUiRole === "provider" && providerWorkspaceEnabled
    ? providerNavItems
    : ownerModeEnabled
    ? ownerNavItems
    : tenantNavItems;

  // Build nav items and replace the provider "Profil public" URL with the actual public provider route for the current user
  let navItems = baseNavItems.filter((item) => item.url !== "/tenant/providers/search" || tenantBooking.hasLeaseAccess);
  if (user?.id) {
    navItems = navItems.map((item) => (item.title === "Profil public" ? { ...item, url: `/providers/${user.id}` } : item));
  }

  const roleTheme = roleThemes[roleKey];
  const brandRoute = "/dashboard";
  const isDemoAccount = !!user?.email && /^demo-.*@bentofix\.com$/i.test(user.email);
  const firstLetter = (profile?.full_name || "U").trim().charAt(0).toUpperCase();
  const [pendingInboxCount, setPendingInboxCount] = useState(0);
  const [newApplicationsCount, setNewApplicationsCount] = useState(0);
  const [applicationsTableAvailable, setApplicationsTableAvailable] = useState(true);
  const unreadMessagesCount = useUnreadMessagesCount(user?.id);
  const itemClass = `h-10 flex items-center gap-3 rounded-xl transition-colors duration-200 text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent ${
    collapsed ? "w-10 mx-auto justify-center" : "w-full px-3 justify-start"
  }`;

  useEffect(() => {
    const loadPending = async () => {
      const isProvider = hasProviderRole;
      const isTenant = profile?.role === "locataire" && !isProvider;

      if (!isTenant && !isProvider) {
        setPendingInboxCount(0);
        return;
      }

      let count = 0;

      if (isTenant && user?.email) {
        const { count: tenantCount } = await (supabase as unknown as {
          from: (table: string) => {
            select: (query: string, options: { count: "exact"; head: true }) => {
              eq: (field: string, value: string) => {
                eq: (field2: string, value2: string) => Promise<{ count: number | null }>;
              };
            };
          };
        })
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("recipient_email", user.email.toLowerCase())
          .eq("status", "pending");
        count = tenantCount ?? 0;
      }

      if (isProvider && user?.id) {
        const { count: providerCount } = await (supabase as unknown as {
          from: (table: string) => {
            select: (query: string, options: { count: "exact"; head: true }) => {
              eq: (field: string, value: string) => {
                eq: (field2: string, value2: boolean) => Promise<{ count: number | null }>;
              };
            };
          };
        })
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .eq("is_read", false);
        count = providerCount ?? 0;
      }

      setPendingInboxCount(count);
    };

    loadPending();
  }, [user?.email, profile?.role, hasProviderRole, user?.id]);

  useEffect(() => {
    if (location.pathname === "/owner/documents" || location.pathname === "/owner/applications") {
      markOwnerApplicationsListViewed();
      setNewApplicationsCount(0);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!user?.id || effectiveRole !== "proprietaire") {
      setNewApplicationsCount(0);
      setApplicationsTableAvailable(true);
      return;
    }

    if (!applicationsTableAvailable) {
      setNewApplicationsCount(0);
      return;
    }

    let mounted = true;

    const loadNewApplications = async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("applications")
        .select("id, created_at")
        .eq("owner_id", user.id)
        .eq("status", "submitted");

      if (error) {
        const msg = String(error.message ?? "").toLowerCase();
        const missingTable = msg.includes("public.applications") || msg.includes("could not find the table");
        if (missingTable && mounted) {
          setApplicationsTableAvailable(false);
          setNewApplicationsCount(0);
        }
        return;
      }

      if (!error && mounted) {
        const unreadApplications = getUnreadOwnerApplicationsSinceLastView(Array.isArray(data) ? data : []);
        setNewApplicationsCount(unreadApplications.length);
      }
    };

    void loadNewApplications();

    const channel = supabase
      .channel(`sidebar-owner-applications:${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "applications", filter: `owner_id=eq.${user.id}` },
        () => {
          void loadNewApplications();
        },
      )
      .subscribe();

    return () => {
      mounted = false;
      void supabase.removeChannel(channel);
    };
  }, [user?.id, effectiveRole, applicationsTableAvailable]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const formatCountBadge = (count: number) => (count > 99 ? "99+" : String(count));

  const handleExitDemoTo = async (target: string) => {
    await signOut();
    navigate(target);
  };

  return (
    <Sidebar collapsible="icon" className={`border-r border-sidebar-border bg-sidebar-background/95 text-sidebar-foreground backdrop-blur ${roleTheme.borderClass}`}>
      <SidebarContent className="pt-6">
        <div className="px-4 mb-8">
          <button onClick={() => navigate(brandRoute)} className="flex items-center gap-2.5 justify-center w-full">
            {collapsed ? (
              <span className="text-sidebar-foreground font-bold text-lg">B</span>
            ) : (
              <span className="text-sidebar-foreground font-semibold text-xl tracking-tight">BentoFix</span>
            )}
          </button>
          {!collapsed && <p className="mt-1 text-[10px] uppercase tracking-wider text-sidebar-foreground/70 text-center">Property Management</p>}
          {!collapsed && (
            <div className="mx-auto mt-3 flex w-fit items-center gap-2">
              <div className={`inline-flex rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.24em] ${roleTheme.badgeClass}`}>
                {roleTheme.badge}
              </div>
              <NavLink
                to="/profile"
                className="inline-flex items-center gap-1 rounded-full border border-sidebar-border/60 px-1.5 py-1 text-[10px] font-semibold text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                activeClassName="bg-sidebar-accent text-sidebar-foreground"
              >
                <Avatar className="h-6 w-6 border border-sidebar-border/60">
                  <AvatarImage src={profile?.avatar_url || undefined} alt="Profil" />
                  <AvatarFallback className="text-[10px] font-semibold">{firstLetter || "U"}</AvatarFallback>
                </Avatar>
                <span className="pr-1">Profil</span>
              </NavLink>
            </div>
          )}
          {/* Role switcher moved to top RoleNavbar to avoid duplication */}
        </div>

        <SidebarGroup>
          {!collapsed && (
            <p className="px-6 pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-sidebar-foreground/45">Navigation</p>
          )}
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => (
                <RoleGuard key={item.title} allowedRoles={item.allowedRoles}>
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild>
                      <NavLink
                        to={item.url}
                        className={itemClass}
                        activeClassName="bg-sidebar-accent text-sidebar-foreground font-medium"
                        title={collapsed ? item.title : ""}
                        onClick={(e: any) => {
                          try {
                            // Intercept provider workspace links to ensure proper gating
                            if (item.url.startsWith("/provider") || (item.url === "/profile" && effectiveUiRole === "provider")) {
                              if (!providerWorkspaceEnabled) {
                                e.preventDefault();
                                navigate("/settings/billing?intent=provider");
                                return;
                              }

                              if (!isPublicProviderProfileComplete(profile)) {
                                e.preventDefault();
                                navigate("/onboarding-provider");
                                return;
                              }
                            }
                          } catch (err) {
                            // swallow and allow default navigation if anything unexpected
                          }
                        }}
                      >
                        <item.icon className="h-5 w-5 shrink-0" />
                        {!collapsed && (
                          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="truncate">{item.title}</span>
                            {item.url === "/messages" && unreadMessagesCount > 0 ? (
                              <span className="inline-flex min-w-[1.5rem] items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                                {formatCountBadge(unreadMessagesCount)}
                              </span>
                            ) : null}
                            {(item.url === "/inbox" || (item.url === "/provider" && hasProviderRole)) && pendingInboxCount > 0 ? (
                              <span className="inline-flex min-w-[1.5rem] items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                                {formatCountBadge(pendingInboxCount)}
                              </span>
                            ) : null}
                            {item.url === "/owner/documents" && newApplicationsCount > 0 ? (
                              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_0_4px_rgba(239,68,68,0.14)]" />
                            ) : null}
                          </span>
                        )}
                        {collapsed && (item.url === "/inbox" || (item.url === "/provider" && hasProviderRole)) && pendingInboxCount > 0 ? (
                          <span className="absolute right-1.5 top-1.5 inline-flex min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white">
                            {formatCountBadge(pendingInboxCount)}
                          </span>
                        ) : null}
                        {collapsed && item.url === "/messages" && unreadMessagesCount > 0 ? (
                          <span className="absolute right-1.5 top-1.5 inline-flex min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold leading-none text-white">
                            {formatCountBadge(unreadMessagesCount)}
                          </span>
                        ) : null}
                        {collapsed && item.url === "/owner/documents" && newApplicationsCount > 0 ? (
                          <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_0_4px_rgba(239,68,68,0.14)]" />
                        ) : null}
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </RoleGuard>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="p-3 space-y-1">
        {!collapsed && (
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-sidebar-foreground/45">Compte</p>
        )}
        {!ownerModeEnabled && !ownerLockedMode && effectiveRole !== "provider" ? (
          <button
            onClick={() => {
              if (isAdminLevel) {
                navigate("/admin?tab=tickets");
                return;
              }
              if (!canCreateIncident) {
                toast.error(
                  tenantBooking.hasPendingDepositPayment
                    ? "La caution doit d'abord etre reglee pour acceder aux tickets logement."
                    : "Le bail doit d'abord etre signe pour acceder aux tickets logement.",
                );
                navigate(
                  tenantBooking.hasPendingDepositPayment
                    ? "/dashboard"
                    : tenantBooking.pendingApplicationId
                    ? `/tenant/applications/${tenantBooking.pendingApplicationId}`
                    : "/tenant/applications",
                );
                return;
              }
              navigate("/tickets/new");
            }}
            disabled={!tenantLeaseAccessReady}
            className={`h-10 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 font-bold uppercase tracking-widest transition-all flex items-center gap-3 ${
              collapsed ? "w-10 mx-auto justify-center" : "w-full px-3 justify-center text-[11px]"
            }`}
            title={
              isAdminLevel
                ? "Gouvernance tickets admin"
                : canCreateIncident
                ? "Creer un ticket incident"
                : tenantBooking.hasPendingDepositPayment
                ? "Paiement de caution requis"
                : tenantBooking.hasPendingLeaseSignature
                ? "Signature du bail requise"
                : "Bail signe requis"
            }
          >
            <AlertTriangle className="h-5 w-5 shrink-0" />
            {!collapsed && (
              <span className="ml-0.5">
                {isAdminLevel ? "Gouvernance" : canCreateIncident ? "Nouveau ticket" : tenantBooking.hasPendingDepositPayment ? "Payer caution" : tenantBooking.hasPendingLeaseSignature ? "Signer le bail" : "Bail requis"}
              </span>
            )}
          </button>
        ) : null}

        {!isSuperAdmin && !ownerLockedMode && (
          <button
            onClick={() => navigate("/support")}
            title="Accder à l'assistance"
            className={itemClass}
          >
            <CircleHelp className="h-5 w-5 shrink-0" />
            {!collapsed && <span>Support</span>}
          </button>
        )}
        {!ownerLockedMode ? (
          <NavLink
            to="/settings"
            className={itemClass}
            activeClassName="bg-sidebar-accent text-sidebar-foreground font-medium"
          >
            <Settings className="h-5 w-5 shrink-0" />
            {!collapsed && <span>Paramètres</span>}
          </NavLink>
        ) : null}

        {isDemoAccount ? (
          <>
            <button
              onClick={() => handleExitDemoTo("/auth?mode=signup")}
              className={itemClass}
              title="Créer un compte"
            >
              <ShieldCheck className="h-5 w-5 shrink-0" />
              {!collapsed && <span>Créer un compte</span>}
            </button>

            <button
              onClick={() => handleExitDemoTo("/")}
              className={itemClass}
              title="Accueil"
            >
              <Home className="h-5 w-5 shrink-0" />
              {!collapsed && <span>Accueil</span>}
            </button>
          </>
        ) : (
          <button
            onClick={handleSignOut}
            className={itemClass}
          >
            <LogOut className="h-5 w-5 shrink-0" />
            {!collapsed && <span>Déconnexion</span>}
          </button>
        )}
      </SidebarFooter>

      <AlertDialog open={showOwnerActivationModal} onOpenChange={setShowOwnerActivationModal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4" />
              Activation propriétaire requise
            </AlertDialogTitle>
            <AlertDialogDescription>
              Pour passer en mode propriétaire, vous devez d'abord ajouter votre premier bien.
              Tant qu'aucun bien n'est ajouté, les onglets propriétaire restent verrouillés.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Rester sur mon mode actuel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowOwnerActivationModal(false);
                navigate("/properties");
              }}
            >
              Ajouter un bien
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sidebar>
  );
}
