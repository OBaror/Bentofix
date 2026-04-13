import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { MobileBottomBar } from "@/components/MobileBottomBar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { NavLink } from "@/components/NavLink";
import { NotificationBell } from "@/components/NotificationBell";
import { CalendarDays, Crown, FileText, Lock, PlusCircle, Star } from "lucide-react";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { canAccessProviderWorkspace, hasPaidProfessionalSubscription, isPublicProviderProfileComplete } from "@/lib/providerAccess";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { Footer } from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import ProviderOnboardingBanner from "@/components/ProviderOnboardingBanner";

const OWNER_FIRST_LOGIN_MODAL_KEY = "bentofix_owner_first_login_modal_seen";
const ROLE_TOUR_SEEN_PREFIX = "bentofix_role_tour_seen_";
const OWNER_LOCKED_ALLOWED_PATHS = [
  "/properties",
  "/owner/program",
  "/owner/stats",
  "/owner/revenus",
  "/owner/finance",
  "/owner/reports",
  "/reports",
  "/owner/applications",
  "/owner/documents",
  "/support",
  "/settings",
  "/profile",
];

export function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, user } = useAuth();
  const { selectedRole, setSelectedRole, availableRoles, canSwitchRole, hasLocataireRole, hasProprietaireRole, hasProviderRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const [showOwnerFirstLoginModal, setShowOwnerFirstLoginModal] = useState(false);
  const [switchTourRole, setSwitchTourRole] = useState<"locataire" | "proprietaire" | "provider" | null>(null);
  const [showRolePicker, setShowRolePicker] = useState(false);
  const isProfileRoute = location.pathname === "/profile";
  const firstLetter = (profile?.full_name || "U").trim().charAt(0).toUpperCase();
  const hasOwnerRole = hasProprietaireRole;
  const hasTenantRole = hasLocataireRole;
  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);
  const hasSubscriberFrame = hasPaidProfessionalSubscription(profile, user);
  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const isSuperAdmin = profile?.role_text === "super_admin" || (profile?.role as unknown as string) === "super_admin";
  const isAdmin = activeRole === "admin" || isSuperAdmin || profile?.role_text === "admin" || (profile?.role as unknown as string) === "admin";
  const providerAreaActive = hasProviderRole && (location.pathname === "/provider" || location.pathname === "/onboarding-provider" || location.pathname.startsWith("/provider/") || location.pathname.startsWith("/requests/"));
  const effectiveUiRole = providerAreaActive && providerWorkspaceEnabled ? "provider" : activeRole;
  const ownerLockedMode = hasOwnerRole && !ownerProgramEnabled && !hasTenantRole && !hasProviderRole && !isAdmin;
  const ownerPlanningEnabled = effectiveUiRole === "proprietaire" && ownerProgramEnabled;
  const tenantPlanningEnabled = effectiveUiRole === "locataire";
  const showPlanningButton = (effectiveUiRole === "provider" && providerWorkspaceEnabled) || ownerPlanningEnabled || tenantPlanningEnabled;
  const planningRoute = effectiveUiRole === "provider" && providerWorkspaceEnabled ? "/provider/schedule" : tenantPlanningEnabled ? "/reservations" : "/planning";
  const isPropertiesRoute = location.pathname === "/properties";
  const ownerLockedRouteAllowed = OWNER_LOCKED_ALLOWED_PATHS.some((path) => location.pathname.startsWith(path));
  const hasRoleIndicator = isAdmin || effectiveUiRole === "provider" || hasOwnerRole || hasTenantRole;
  const roleIndicatorLabel = isSuperAdmin
    ? "Super admin"
    : effectiveUiRole === "admin"
    ? "Admin"
    : effectiveUiRole === "provider"
    ? "Prestataire"
    : canSwitchRole
    ? (selectedRole === "proprietaire" ? "Propriétaire" : "Locataire")
    : (hasOwnerRole ? "Propriétaire" : "Locataire");
  const showBillingButton = !isAdmin;
  const roleLabels = {
    locataire: "Locataire",
    proprietaire: "Propriétaire",
    provider: "Prestataire",
  } as const;
  const roleDescriptions = {
    locataire: "Recherche de biens, candidatures, dossier, tickets et score locataire.",
    proprietaire: "Biens, candidatures, documents, reporting, revenus et pilotage propriétaire.",
    provider: "Interventions, planning, messagerie métier, devis, factures et profil public prestataire.",
  } as const;
  const nextRole = canSwitchRole
    ? availableRoles[(availableRoles.indexOf(selectedRole) + 1) % availableRoles.length]
    : null;

  const handleRoleSelection = (targetRole: keyof typeof roleLabels) => {
    setShowRolePicker(false);

    if (targetRole === "provider" && !providerWorkspaceEnabled) {
      navigate("/settings/billing?intent=provider");
      return;
    }

    setSelectedRole(targetRole);
    window.dispatchEvent(new CustomEvent("bentofix:role-switched", { detail: { role: targetRole } }));
    toast.success(`Mode ${roleLabels[targetRole]} activé.`);
    navigate(targetRole === "provider" ? "/provider" : "/dashboard");
  };

  const handleRoleIndicatorClick = () => {
    if (isAdmin) {
      navigate("/admin?tab=tickets");
      return;
    }

    if (canSwitchRole) {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setShowRolePicker(true);
      return;
    }

    if (effectiveUiRole === "provider") {
      if (providerWorkspaceEnabled && !isPublicProviderProfileComplete(profile)) {
        navigate("/onboarding-provider");
        return;
      }
      navigate(providerWorkspaceEnabled ? "/provider" : "/settings/billing?intent=provider");
      return;
    }

    if (hasTenantRole && !hasOwnerRole) {
      toast.info("Activez le mode propriétaire en ajoutant un bien.");
      navigate("/owner/program");
      return;
    }

    if (hasOwnerRole && !hasTenantRole) {
      toast.info("Mode locataire non activé sur ce compte.");
      navigate("/profile");
      return;
    }

    navigate("/profile");
  };

  useEffect(() => {
    if (!ownerLockedMode) {
      setShowOwnerFirstLoginModal(false);
      return;
    }

    const alreadySeen = localStorage.getItem(OWNER_FIRST_LOGIN_MODAL_KEY) === "1";
    if (!alreadySeen) {
      localStorage.setItem(OWNER_FIRST_LOGIN_MODAL_KEY, "1");
      setShowOwnerFirstLoginModal(true);
      return;
    }

    if (!ownerLockedRouteAllowed) {
      navigate("/properties", { replace: true });
    }
  }, [navigate, ownerLockedMode, ownerLockedRouteAllowed]);

  useEffect(() => {
    const onRoleSwitched = (event: Event) => {
      const customEvent = event as CustomEvent<{ role?: string }>;
      const role = customEvent.detail?.role;
      if (role !== "locataire" && role !== "proprietaire" && role !== "provider") return;

      const key = `${ROLE_TOUR_SEEN_PREFIX}${role}`;
      if (localStorage.getItem(key) === "1") return;

      localStorage.setItem(key, "1");
      setSwitchTourRole(role);
    };

    window.addEventListener("bentofix:role-switched", onRoleSwitched as EventListener);
    return () => window.removeEventListener("bentofix:role-switched", onRoleSwitched as EventListener);
  }, []);

  // Trigger provider welcome tour when URL contains ?tour=welcome-provider
  useEffect(() => {
    try {
      const params = new URLSearchParams(location.search);
      const tour = params.get("tour");
      if (tour === "welcome-provider") {
        const key = `${ROLE_TOUR_SEEN_PREFIX}provider`;
        if (localStorage.getItem(key) !== "1") {
          localStorage.setItem(key, "1");
          setSwitchTourRole("provider");
        }

        // remove tour param from URL
        params.delete("tour");
        const search = params.toString();
        const newPath = `${location.pathname}${search ? `?${search}` : ""}`;
        navigate(newPath, { replace: true });
      }
    } catch (err) {
      // ignore
    }
  }, [location.search, location.pathname, navigate]);

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full">
        <div className="hidden print:hidden lg:block">
          <AppSidebar />
        </div>

        <div className="flex-1 flex flex-col min-h-screen">
          <header className={`h-14 items-center justify-between border-b border-border px-4 md:px-6 sticky top-0 z-40 bg-background/80 backdrop-blur-xl print:hidden ${isProfileRoute ? "hidden lg:flex" : "flex"}`}>
            <div className="flex items-center">
              <SidebarTrigger className="hidden lg:flex text-muted-foreground hover:text-foreground" />
              <button onClick={() => navigate("/dashboard")} className="lg:hidden flex items-center gap-2">
                <span className="text-foreground font-bold text-sm">B</span>
                <span className="text-foreground font-semibold text-sm tracking-tight">entoFix</span>
              </button>
            </div>
            <div className="flex min-w-0 items-center gap-1.5 md:gap-2">
              {hasRoleIndicator ? (
                <button
                  type="button"
                  onClick={handleRoleIndicatorClick}
                  className={`hidden h-8 items-center gap-2 rounded-full border border-border/70 bg-background/95 px-3 text-xs font-medium text-foreground shadow-sm lg:inline-flex ${canSwitchRole ? "hover:bg-accent hover:text-accent-foreground" : "opacity-90"}`}
                  title={`Mode actuel: ${roleIndicatorLabel}`}
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  {roleIndicatorLabel}
                  {canSwitchRole ? <span className="text-muted-foreground">Changer</span> : null}
                </button>
              ) : null}
              {showBillingButton ? (
                <NavLink
                  to="/settings/billing"
                  className="hidden h-9 items-center gap-1 rounded-full border border-border/70 bg-background/95 px-3 text-xs font-semibold text-foreground shadow-sm hover:bg-accent hover:text-accent-foreground lg:inline-flex"
                  activeClassName="bg-accent text-accent-foreground"
                >
                  <Crown className="h-3.5 w-3.5 text-amber-500" />
                  Abonnement
                </NavLink>
              ) : null}
              {showPlanningButton ? (
                <NavLink
                  to={planningRoute}
                  className="hidden h-9 items-center gap-1 rounded-full border border-border/70 bg-background/95 px-3 text-xs font-semibold text-foreground shadow-sm hover:bg-accent hover:text-accent-foreground lg:inline-flex"
                  activeClassName="bg-accent text-accent-foreground"
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  Mon Planning
                </NavLink>
              ) : null}
              <NavLink
                to="/rendu-projet"
                // hidden from the primary header to make the render tab less visible; accessible from footer
                className="hidden"
                activeClassName="bg-accent text-accent-foreground"
              >
                <FileText className="h-3.5 w-3.5" />
                Rendu
              </NavLink>
              <NotificationBell />
              <div>
                <ThemeToggle collapsed />
              </div>
              <NavLink
                to="/profile"
                className={`relative inline-flex items-center rounded-full border p-0.5 shadow-sm transition-colors hover:bg-accent ${hasSubscriberFrame ? "border-amber-400/80 ring-2 ring-amber-400/30" : "border-border/70"}`}
                activeClassName="bg-accent"
              >
                <Avatar className="h-7 w-7">
                  <AvatarImage src={profile?.avatar_url || undefined} alt="Profil" />
                  <AvatarFallback className="text-[10px] font-semibold">{firstLetter || "U"}</AvatarFallback>
                </Avatar>
                {hasSubscriberFrame ? (
                  <span className="absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] text-slate-950 shadow-md">
                    <Star className="h-2.5 w-2.5" />
                  </span>
                ) : null}
              </NavLink>
            </div>
          </header>

          <main className={`relative flex-1 ${isProfileRoute ? "pb-0" : "pb-28 lg:pb-0"}`}>
            {effectiveUiRole === "provider" && providerWorkspaceEnabled && !isPublicProviderProfileComplete(profile) ? (
              <ProviderOnboardingBanner />
            ) : null}

            <div className={ownerLockedMode && !ownerLockedRouteAllowed ? "pointer-events-none blur-[2px]" : ""}>
              <Outlet />
            </div>

            {ownerLockedMode && !ownerLockedRouteAllowed ? (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/30 backdrop-blur-sm p-4">
                <div className="w-full max-w-lg rounded-3xl border border-border/70 bg-card/95 p-6 text-card-foreground shadow-xl">
                  <p className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                    <Lock className="h-3.5 w-3.5" />
                    Mode proprietaire verrouille
                  </p>
                  <h2 className="mt-3 text-xl font-semibold text-foreground">Ajoutez un bien pour activer la gestion liee a vos logements</h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Les pages proprietaire principales restent accessibles. En revanche, le planning et la gestion operationnelle d'un bien demandent au moins un logement enregistre.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate("/properties")}
                    className="mt-4 inline-flex items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    <PlusCircle className="mr-2 h-4 w-4" />
                    Ajouter un bien maintenant
                  </button>
                </div>
              </div>
            ) : null}
          </main>

          <div className="print:hidden">
            <Footer />
          </div>
        </div>

        {!isProfileRoute ? <MobileBottomBar /> : null}

        <AlertDialog open={showOwnerFirstLoginModal} onOpenChange={() => {}}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2">
                <Lock className="h-4 w-4" />
                Activation propriétaire requise
              </AlertDialogTitle>
              <AlertDialogDescription>
                Votre compte propriétaire est créé. Ajoutez un premier bien pour activer le planning et les fonctions directement liées à vos logements.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction
                onClick={() => {
                  setShowOwnerFirstLoginModal(false);
                  navigate("/properties", { replace: true });
                }}
              >
                Ajouter un bien
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={switchTourRole !== null} onOpenChange={(open) => { if (!open) setSwitchTourRole(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {switchTourRole === "locataire"
                  ? "Mode locataire activé"
                  : switchTourRole === "proprietaire"
                  ? "Mode propriétaire activé"
                  : "Mode prestataire activé"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {switchTourRole === "locataire"
                  ? "Bienvenue dans votre espace locataire. Vos onglets et votre dashboard viennent d'etre adaptes a ce mode."
                  : switchTourRole === "proprietaire"
                  ? "Bienvenue dans votre espace proprietaire. Vos onglets et votre dashboard viennent d'etre adaptes a ce mode."
                  : "Bienvenue dans votre espace prestataire. Voici les fonctions principales pour bien démarrer."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-2 rounded-xl border border-border bg-muted/60 p-3 text-sm text-muted-foreground">
              {switchTourRole === "provider" ? (
                <>
                  <p>1. Accueil prestataire: voyez vos interventions et priorités du moment.</p>
                  <p>2. Planning: organisez vos disponibilités et votre charge de travail.</p>
                  <p>3. Messages: échangez avec vos clients directement depuis l'app.</p>
                  <p>4. Devis & factures: suivez votre activité financière et vos documents.</p>
                  <p>5. Profil public: finalisez votre fiche prestataire, modifiable à tout moment.</p>
                </>
              ) : (
                <>
                  <p>1. Vérifiez le badge de rôle en haut: il affiche votre mode actif.</p>
                  <p>2. Utilisez les onglets du menu latéral ou mobile pour naviguer.</p>
                  <p>3. Vous pouvez rebasculer de mode à tout moment.</p>
                </>
              )}
            </div>
            <AlertDialogFooter>
              {switchTourRole === "provider" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSwitchTourRole(null);
                      navigate("/provider");
                    }}
                    className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
                  >
                    Ouvrir le dashboard prestataire
                  </button>
                  <AlertDialogAction onClick={() => setSwitchTourRole(null)}>
                    Continuer
                  </AlertDialogAction>
                </>
              ) : (
                <AlertDialogAction onClick={() => setSwitchTourRole(null)}>
                  Compris
                </AlertDialogAction>
              )}
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={showRolePicker} onOpenChange={setShowRolePicker}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Choisir une interface</AlertDialogTitle>
              <AlertDialogDescription>
                Sélectionnez l'espace à afficher pour ce compte. Vous pourrez rebasculer à tout moment.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="grid gap-3">
              {availableRoles.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleRoleSelection(role)}
                  className={`rounded-xl border px-4 py-3 text-left transition ${selectedRole === role ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"}`}
                >
                  <p className="text-sm font-semibold">{roleLabels[role]}</p>
                  <p className={`mt-1 text-xs ${selectedRole === role ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{roleDescriptions[role]}</p>
                </button>
              ))}
            </div>
            <AlertDialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowRolePicker(false)}>
                Fermer
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </SidebarProvider>
  );
}
