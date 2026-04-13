import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Suspense, lazy, useEffect, useRef } from "react";
import { ShieldAlert } from "lucide-react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { AuthProvider } from "@/lib/auth";
import { useAuth } from "@/lib/useAuth";
import { RoleProvider } from "@/lib/RoleProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import { AppLayout } from "@/components/AppLayout";
import AccessDenied from "@/components/AccessDenied";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { useRole } from "@/lib/useRole";
import { getEffectiveAccessRoles, getEffectiveAppRole, type AppAccessRole } from "@/lib/accessRoles";
import { canAccessProviderWorkspace, isPublicProviderProfileComplete } from "@/lib/providerAccess";

const Index = lazy(() => import("./pages/Index"));
const Auth = lazy(() => import("./pages/Auth"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const TicketsPage = lazy(() => import("./pages/TicketsPage"));
const PropertiesPage = lazy(() => import("./pages/PropertiesPage"));
const ProviderDashboard = lazy(() => import("./pages/ProviderDashboard"));
const ProviderFinancePage = lazy(() => import("./pages/ProviderFinancePage"));
const ProviderMaintenanceTicketPage = lazy(() => import("./pages/ProviderMaintenanceTicketPage"));
const NewTicket = lazy(() => import("./pages/NewTicket"));
const Settings = lazy(() => import("./pages/Settings"));
const BillingPage = lazy(() => import("./pages/BillingPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminControlCenter = lazy(() => import("./pages/AdminControlCenter"));
const AdminUsersPage = lazy(() => import("./pages/AdminUsersPage"));
const RentalExplorerPage = lazy(() => import("./pages/RentalExplorerPage"));
const TenantPropertySearchPage = lazy(() => import("./pages/TenantPropertySearchPage"));
const ScoreHistoryPage = lazy(() => import("./pages/ScoreHistoryPage"));
const TenantDossierPage = lazy(() => import("./pages/TenantDossierPage"));
const OwnerDocumentReceptionPage = lazy(() => import("./pages/OwnerDocumentReceptionPage"));
const OwnerApplicationDetailPage = lazy(() => import("./pages/OwnerApplicationDetailPage"));
const OwnerRevenusPage = lazy(() => import("./pages/OwnerRevenusPage"));
const TicketDetail = lazy(() => import("./pages/TicketDetail"));
const OnboardingProvider = lazy(() => import("./pages/OnboardingProvider"));
const TenantInbox = lazy(() => import("./pages/TenantInbox"));
const OwnerStatsPage = lazy(() => import("./pages/OwnerStatsPage"));
const OwnerSchedulerPage = lazy(() => import("./pages/OwnerSchedulerPage"));
const OwnerFinancePage = lazy(() => import("./pages/OwnerFinancePage"));
const OwnerReportsPage = lazy(() => import("./pages/OwnerReportsPage"));
const SupportPage = lazy(() => import("./pages/SupportPage"));
const MessagesPage = lazy(() => import("./pages/MessagesPage"));
const ProviderSchedulePage = lazy(() => import("./pages/ProviderSchedulePage"));
const PublicProviderProfilePage = lazy(() => import("./pages/PublicProviderProfile"));
const EditPublicProviderProfile = lazy(() => import("./pages/EditPublicProviderProfile"));
const PublicUserProfilePage = lazy(() => import("./pages/PublicUserProfilePage"));
const ProviderRequestDetailPage = lazy(() => import("./pages/ProviderRequestDetail"));
const InterventionCalendarPage = lazy(() => import("./pages/InterventionCalendar"));
const InvoicePrintPage = lazy(() => import("./pages/InvoicePrintPage"));
const ProviderSearchPage = lazy(() => import("./pages/ProviderSearch"));
const TenantPropertyDetailPage = lazy(() => import("./pages/TenantPropertyDetailPage"));
const TenantPropertyApplicationPage = lazy(() => import("./pages/TenantPropertyApplicationPage"));
const TenantApplicationsPage = lazy(() => import("./pages/TenantApplicationsPage"));
const TenantApplicationDetailPage = lazy(() => import("./pages/TenantApplicationDetailPage"));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage"));
const PromptShowcaseTempPage = lazy(() => import("./pages/PromptShowcaseTempPage"));
const OwnerProgramPage = lazy(() => import("./pages/OwnerProgramPage"));
const DemoGateway = lazy(() => import("./pages/DemoGateway"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();
const LAST_APP_ROUTE_KEY = "bentofix:last-app-route";

function RouteLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
    </div>
  );
}

function getCurrentAppPath(pathname: string, search: string, hash: string) {
  return `${pathname}${search}${hash}`;
}

function isPersistableAppPath(pathname: string) {
  return pathname !== "/" && !pathname.startsWith("/auth");
}

function getNavigationType() {
  if (typeof window === "undefined") {
    return null;
  }

  const navigationEntry = window.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (navigationEntry?.type) {
    return navigationEntry.type;
  }

  if (window.performance && "navigation" in window.performance) {
    const legacyNavigation = window.performance.navigation;
    if (legacyNavigation?.type === 1) {
      return "reload";
    }
  }

  return null;
}

function NavigationPersistence() {
  const { loading, session } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const hasRestoredRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (isPersistableAppPath(location.pathname)) {
      window.sessionStorage.setItem(LAST_APP_ROUTE_KEY, getCurrentAppPath(location.pathname, location.search, location.hash));
    }
  }, [location.hash, location.pathname, location.search]);

  useEffect(() => {
    if (hasRestoredRef.current || loading || !session) {
      return;
    }

    hasRestoredRef.current = true;

    if (getNavigationType() !== "reload") {
      return;
    }

    const currentPath = getCurrentAppPath(location.pathname, location.search, location.hash);
    const storedPath = window.sessionStorage.getItem(LAST_APP_ROUTE_KEY);
    if (!storedPath || storedPath === currentPath) {
      return;
    }

    if (location.pathname === "/dashboard" || location.pathname === "/") {
      navigate(storedPath, { replace: true });
    }
  }, [loading, location.hash, location.pathname, location.search, navigate, session]);

  return null;
}

function getDefaultRouteForRole(role: AppAccessRole) {
  if (role === "admin") return "/admin/control-center";
  if (role === "provider") return "/provider";
  return "/dashboard";
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, user, profile, loading, signOut } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>;
  if (!session || !user) return <Navigate to="/auth?mode=login" replace />;
  if (!user.email_confirmed_at) {
    return <Navigate to="/auth?mode=login" replace />;
  }

  const suspendedUntil = profile?.suspended_until ? new Date(profile.suspended_until) : null;
  const isSuspensionActive = profile?.status === "suspended" && (!suspendedUntil || suspendedUntil.getTime() > Date.now());

  if (isSuspensionActive) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="w-full max-w-2xl rounded-3xl border border-red-200 bg-white p-8 shadow-sm dark:border-red-900/50 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-1 h-6 w-6 text-red-600 dark:text-red-400" />
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Compte suspendu temporairement</h1>
                <p className="mt-2 text-sm leading-7 text-slate-600 dark:text-slate-300">
                  Votre acces a BentoFix est suspendu. {profile?.suspension_message ? profile.suspension_message : "Veuillez contacter l'administration pour plus d'informations."}
                </p>
              </div>
              {suspendedUntil ? (
                <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
                  Suspension active jusqu'au {suspendedUntil.toLocaleDateString("fr-FR")} a {suspendedUntil.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.
                </p>
              ) : null}
              <Button type="button" variant="outline" onClick={() => void signOut()} className="rounded-xl">
                Se deconnecter
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { loading } = useAuth();
  if (loading) return null;
  // Autoriser l'accès à toutes les pages publiques (ex: /) même si connecté
  return <>{children}</>;
}

function RoleRoute({ children, allowed }: { children: React.ReactNode; allowed: AppAccessRole[] }) {
  const { profile, user, loading } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const location = useLocation();

  if (loading) {
    return null;
  }

  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const accessRoles = getEffectiveAccessRoles({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const hasAllowedRole = allowed.some((role) => accessRoles.includes(role));

  // NOTE: provider onboarding is no longer enforced here. Users may access pages
  // without being forced to complete the public provider profile.

  if (!hasAllowedRole) {
    // Avoid redirect loop: provider without workspace → /provider → /settings/billing
    if (activeRole === "provider" && !canAccessProviderWorkspace(profile, user)) {
      return <Navigate to="/dashboard" replace />;
    }
    return <Navigate to={getDefaultRouteForRole(activeRole)} replace />;
  }

  return <>{children}</>;
}

function PremiumRoute({ children }: { children: React.ReactNode }) {
  const { profile, user, loading } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();

  if (loading) {
    return null;
  }

  const tier = profile?.subscription_tier as unknown as string | undefined;
  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const isPremiumTenant = activeRole === "locataire" && (tier === "premium" || tier === "pro");

  if (!isPremiumTenant) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

function OwnerProgramRoute({ children }: { children: React.ReactNode }) {
  const { profile, user } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { loading, ownerProgramEnabled } = useOwnerProgram();

  if (loading) return null;
  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  if (activeRole !== "proprietaire") {
    return <Navigate to={getDefaultRouteForRole(activeRole)} replace />;
  }
  if (!ownerProgramEnabled) {
    return <Navigate to="/owner/program" replace />;
  }

  return <>{children}</>;
}

function OwnerOrProviderRoute({ children }: { children: React.ReactNode }) {
  const { profile, user } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { loading, ownerProgramEnabled } = useOwnerProgram();
  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const accessRoles = getEffectiveAccessRoles({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);

  if (loading) return null;
  if (accessRoles.includes("provider")) {
    if (!providerWorkspaceEnabled) {
      return <Navigate to="/settings/billing?intent=provider" replace />;
    }
    return <>{children}</>;
  }

  if (activeRole === "proprietaire" && ownerProgramEnabled) {
    return <>{children}</>;
  }

  return <Navigate to={getDefaultRouteForRole(activeRole)} replace />;
}

function ProviderSubscriptionRoute({ children }: { children: React.ReactNode }) {
  const { profile, user, loading } = useAuth();
  const { selectedRole, canSwitchRole, setSelectedRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);
  const accessRoles = getEffectiveAccessRoles({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });

  // Do not auto-switch the selected UI role here — switching should be explicit via the role picker.

  // ProviderSubscriptionRoute no longer forces onboarding; allow route rendering

  if (loading) {
    return null;
  }

  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });

  if (!accessRoles.includes("provider")) {
    return (
      <AccessDenied
        title="Espace prestataire sécurisé"
        description="Cette interface est strictement réservée aux prestataires. Aucun module locataire n'est rendu ici."
      />
    );
  }

  if (!providerWorkspaceEnabled) {
    return <Navigate to="/settings/billing?intent=provider" replace />;
  }

  return <>{children}</>;
}

const AppRoutes = () => (
  <Routes>
    <Route path="/" element={<Index />} />
    <Route path="/demo" element={<PublicRoute><DemoGateway /></PublicRoute>} />
    <Route path="/auth" element={<PublicRoute><Auth /></PublicRoute>} />
    <Route path="/rendu-projet" element={<PromptShowcaseTempPage />} />
    <Route path="/prompt-showcase-temp" element={<PromptShowcaseTempPage />} />
    <Route path="/rendu-projet/stats-public" element={<OwnerStatsPage publicRender />} />

    <Route path="/" element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
      <Route path="dashboard" element={<Dashboard />} />
      <Route path="tickets" element={<TicketsPage />} />
      <Route path="properties" element={<RoleRoute allowed={["locataire", "proprietaire", "provider", "admin"]}><PropertiesPage /></RoleRoute>} />
      <Route path="owner/program" element={<RoleRoute allowed={["locataire", "proprietaire", "provider", "admin"]}><OwnerProgramPage /></RoleRoute>} />
      <Route path="owner/stats" element={<RoleRoute allowed={["proprietaire", "admin"]}><OwnerStatsPage /></RoleRoute>} />
      <Route path="owner/scheduler" element={<OwnerProgramRoute><OwnerSchedulerPage /></OwnerProgramRoute>} />
      <Route path="providers/:providerId" element={<RoleRoute allowed={["proprietaire", "locataire", "provider", "admin"]}><PublicProviderProfilePage /></RoleRoute>} />
      <Route path="providers/:providerId/edit" element={<RoleRoute allowed={["provider", "admin"]}><EditPublicProviderProfile /></RoleRoute>} />
      <Route path="owner/finance" element={<RoleRoute allowed={["proprietaire"]}><OwnerFinancePage /></RoleRoute>} />
      <Route path="planning" element={<OwnerOrProviderRoute><InterventionCalendarPage /></OwnerOrProviderRoute>} />
      <Route path="invoices/:invoiceId/print" element={<RoleRoute allowed={["proprietaire", "provider"]}><InvoicePrintPage /></RoleRoute>} />
      <Route path="reports" element={<RoleRoute allowed={["locataire", "proprietaire", "provider", "admin"]}><OwnerReportsPage /></RoleRoute>} />
      <Route path="owner/reports" element={<RoleRoute allowed={["proprietaire"]}><OwnerReportsPage /></RoleRoute>} />
      <Route path="owner/applications" element={<RoleRoute allowed={["proprietaire"]}><OwnerDocumentReceptionPage /></RoleRoute>} />
      <Route path="owner/applications/:applicationId" element={<RoleRoute allowed={["proprietaire"]}><OwnerApplicationDetailPage /></RoleRoute>} />
      <Route path="owner/documents" element={<RoleRoute allowed={["proprietaire"]}><OwnerDocumentReceptionPage /></RoleRoute>} />
      <Route path="owner/revenus" element={<RoleRoute allowed={["proprietaire"]}><OwnerRevenusPage /></RoleRoute>} />
      <Route path="support" element={<RoleRoute allowed={["locataire", "proprietaire", "provider", "admin"]}><SupportPage mode="platform" /></RoleRoute>} />
      <Route path="messages" element={<RoleRoute allowed={["locataire", "proprietaire", "provider", "admin"]}><MessagesPage /></RoleRoute>} />
      <Route path="u/:userId" element={<RoleRoute allowed={["locataire", "proprietaire", "provider", "admin"]}><PublicUserProfilePage /></RoleRoute>} />
      <Route path="provider" element={<ProviderSubscriptionRoute><ProviderDashboard /></ProviderSubscriptionRoute>} />
      <Route path="requests/:ticketId" element={<ProviderSubscriptionRoute><ProviderRequestDetailPage /></ProviderSubscriptionRoute>} />
      <Route path="provider/finance" element={<ProviderSubscriptionRoute><ProviderFinancePage /></ProviderSubscriptionRoute>} />
      <Route path="provider/maintenance/:ticketId" element={<ProviderSubscriptionRoute><ProviderMaintenanceTicketPage /></ProviderSubscriptionRoute>} />
      <Route path="provider/schedule" element={<ProviderSubscriptionRoute><ProviderSchedulePage /></ProviderSubscriptionRoute>} />
      <Route path="onboarding-provider" element={<ProviderSubscriptionRoute><OnboardingProvider /></ProviderSubscriptionRoute>} />
      <Route path="admin" element={<RoleRoute allowed={["admin"]}><AdminDashboard /></RoleRoute>} />
      <Route path="admin/control-center" element={<ProtectedRoute><AdminControlCenter /></ProtectedRoute>} />
      <Route path="admin/users" element={<RoleRoute allowed={["admin"]}><AdminUsersPage /></RoleRoute>} />
      <Route path="tickets/new" element={<RoleRoute allowed={["locataire", "proprietaire"]}><NewTicket /></RoleRoute>} />
      <Route path="marketplace" element={<RoleRoute allowed={["locataire", "proprietaire"]}><TenantPropertySearchPage /></RoleRoute>} />
      <Route path="providers/search" element={<RoleRoute allowed={["locataire", "proprietaire", "admin"]}><ProviderSearchPage /></RoleRoute>} />
      <Route path="tenant/providers/search" element={<RoleRoute allowed={["locataire"]}><ProviderSearchPage /></RoleRoute>} />
      <Route path="properties/:propertyId" element={<RoleRoute allowed={["locataire", "proprietaire", "provider", "admin"]}><TenantPropertyDetailPage /></RoleRoute>} />
      <Route path="properties/:propertyId/apply" element={<RoleRoute allowed={["locataire", "proprietaire"]}><TenantPropertyApplicationPage /></RoleRoute>} />
      <Route path="tickets/:id" element={<TicketDetail />} />
      <Route path="reservations" element={<RoleRoute allowed={["locataire"]}><RentalExplorerPage /></RoleRoute>} />
      <Route path="tenant/dossier" element={<RoleRoute allowed={["locataire", "proprietaire"]}><TenantDossierPage /></RoleRoute>} />
      <Route path="tenant/applications" element={<RoleRoute allowed={["locataire", "proprietaire"]}><TenantApplicationsPage /></RoleRoute>} />
      <Route path="tenant/applications/:applicationId" element={<RoleRoute allowed={["locataire", "proprietaire"]}><TenantApplicationDetailPage /></RoleRoute>} />
        <Route path="score" element={<RoleRoute allowed={["locataire", "proprietaire"]}><ScoreHistoryPage /></RoleRoute>} />
      <Route path="inbox" element={<RoleRoute allowed={["locataire"]}><TenantInbox /></RoleRoute>} />
      <Route path="notifications" element={<NotificationsPage />} />
      <Route path="profile" element={<ProfilePage />} />
      <Route path="settings" element={<Settings />} />
      <Route path="settings/billing" element={<BillingPage />} />
    </Route>

    <Route path="*" element={<NotFound />} />
  </Routes>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AuthProvider>
            <RoleProvider>
              <NavigationPersistence />
              <Suspense fallback={<RouteLoader />}>
                <AppRoutes />
              </Suspense>
            </RoleProvider>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
