import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { MailCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { canAccessProviderWorkspace } from "@/lib/providerAccess";
import { PublicHeader } from "@/components/PublicHeader";
import { Footer } from "@/components/landing/Footer";
const bentoFixIcon = new URL("../../Image maquette/image logo titre.png", import.meta.url).href;

type AppAuthRole = "locataire" | "proprietaire" | "provider" | "admin";

const getDemoRoleFromEmail = (value: string): AppAuthRole | null => {
  const normalized = value.trim().toLowerCase();
  if (normalized === "demo-proprio@bentofix.com" || normalized === "demo-owner@bentofix.com") return "proprietaire";
  if (normalized === "demo-prestataire@bentofix.com" || normalized === "demo-pro@bentofix.com") return "provider";
  if (normalized === "demo-locataire@bentofix.com" || normalized === "demo-tenant@bentofix.com") return "locataire";
  return null;
};

const isAdminEmail = (value: string | null | undefined) => {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "admin@bentofix.com" || normalized === "admin.backup@bentofix.com";
};

// Some flows check for a super-admin by email; define the check locally to avoid undefined errors
const isSuperAdminEmail = (value: string | null | undefined) => {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "testbaror@gmail.com";
};

const isAlreadyRegisteredError = (message: string) => {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("already registered") ||
    normalized.includes("already been registered") ||
    normalized.includes("user already")
  );
};

const isMissingUserIdColumnError = (message: string) => {
  const normalized = message.toLowerCase();
  return normalized.includes("user_id") && (normalized.includes("column") || normalized.includes("schema cache"));
};

const isMissingIdColumnError = (message: string) => {
  const normalized = message.toLowerCase();
  return normalized.includes("id") && (normalized.includes("column") || normalized.includes("schema cache"));
};

const isMissingRoleTextColumnError = (message: string) => {
  const normalized = message.toLowerCase();
  return normalized.includes("role_text") && (normalized.includes("column") || normalized.includes("schema cache"));
};

const getProfileRolePayload = (selectedRole: AppAuthRole) => {
  if (selectedRole === "proprietaire") {
    return { role: "proprietaire", role_text: null as string | null };
  }

  if (selectedRole === "provider") {
    return { role: "locataire", role_text: "provider" as string | null };
  }

  if (selectedRole === "admin") {
    return { role: "locataire", role_text: "admin" as string | null };
  }

  return { role: "locataire", role_text: null as string | null };
};

const getLegacyProfileRolePayload = (selectedRole: AppAuthRole) => {
  if (selectedRole === "proprietaire") {
    return { role: "proprietaire" as const };
  }

  // Sans role_text en base legacy, provider/admin est stocke comme locataire
  return { role: "locataire" as const };
};

const getAvailableRolesFromMetadata = (userMetadata?: Record<string, unknown>): AppAuthRole[] => {
  const normalizeRole = (value: unknown): AppAuthRole | null => {
    if (value === "proprietaire" || value === "owner") return "proprietaire";
    if (value === "locataire" || value === "tenant") return "locataire";
    if (value === "provider") return "provider";
    if (value === "admin") return "admin";
    return null;
  };

  const rolesRaw = userMetadata?.roles;
  const roles = Array.isArray(rolesRaw)
    ? rolesRaw
        .map((r) => normalizeRole(r))
        .filter((r): r is AppAuthRole => r !== null)
    : [];

  const activeRoleRaw = userMetadata?.role;
  const activeRole = normalizeRole(activeRoleRaw) ?? "locataire";

  return Array.from(new Set<AppAuthRole>([...roles, activeRole]));
};

const getReadableErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (error && typeof error === "object") {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === "string" && maybeMessage.trim().length > 0) {
      return maybeMessage;
    }

    const maybeError = (error as { error_description?: unknown }).error_description;
    if (typeof maybeError === "string" && maybeError.trim().length > 0) {
      return maybeError;
    }
  }

  return fallback;
};

const deriveRoleFromProfileRow = (row: Record<string, unknown> | null | undefined): AppAuthRole | null => {
  if (!row) return null;

  const roleText = typeof row.role_text === "string" ? row.role_text : null;
  const role = typeof row.role === "string" ? row.role : null;

  if (roleText === "admin") {
    return "admin";
  }

  if (roleText === "provider") {
    return "provider";
  }

  if (roleText === "owner") {
    return "proprietaire";
  }

  if (roleText === "tenant") {
    return "locataire";
  }

  if (role === "proprietaire") {
    return "proprietaire";
  }

  if (role === "owner") {
    return "proprietaire";
  }

  if (role === "locataire") {
    return "locataire";
  }

  if (role === "tenant") {
    return "locataire";
  }

  return null;
};

export default function Auth() {
  const [isLogin, setIsLogin] = useState(true);
  const [isWaitingForEmail, setIsWaitingForEmail] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [isResetPassword, setIsResetPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<AppAuthRole>("locataire");
  const [isRoleDialogOpen, setIsRoleDialogOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const syncRoleForUser = async (userId: string, selectedRole: AppAuthRole, userMetadata?: Record<string, unknown>) => {
    const rolePayload = getProfileRolePayload(selectedRole);
    const legacyRolePayload = getLegacyProfileRolePayload(selectedRole);

    const updateProfileWithColumnFallback = async (column: "user_id" | "id") => {
      const primary = await supabase
        .from("profiles")
        .update(rolePayload)
        .eq(column, userId);

      if (!primary.error) {
        return;
      }

      const legacy = await supabase
        .from("profiles")
        .update(legacyRolePayload)
        .eq(column, userId);

      if (legacy.error) {
        throw legacy.error;
      }
    };

    try {
      await updateProfileWithColumnFallback("id");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isMissingUserIdColumnError(message) && !isMissingIdColumnError(message)) {
        throw error;
      }

      await updateProfileWithColumnFallback("user_id");
    }

    const existingRolesRaw = userMetadata?.roles;
    const existingRoles = Array.isArray(existingRolesRaw)
      ? existingRolesRaw.filter((r): r is string => typeof r === "string")
      : [];

    const nextRoles = Array.from(new Set([
      ...existingRoles,
      selectedRole,
    ]));

    await supabase.auth.updateUser({
      data: {
        role: selectedRole,
        roles: nextRoles,
      },
    });
  };

  const fetchRolesFromProfile = async (userId: string): Promise<AppAuthRole[]> => {
    const fetchByColumn = async (column: "user_id" | "id") => {
      const extended = await supabase
        .from("profiles")
        .select("role, role_text")
        .eq(column, userId)
        .maybeSingle();

      if (!extended.error) {
        return extended.data as Record<string, unknown> | null;
      }

      const legacy = await supabase
        .from("profiles")
        .select("role")
        .eq(column, userId)
        .maybeSingle();

      if (legacy.error) {
        throw legacy.error;
      }

      return legacy.data as Record<string, unknown> | null;
    };

    let data: Record<string, unknown> | null = null;

    try {
      data = await fetchByColumn("id");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isMissingUserIdColumnError(message) && !isMissingIdColumnError(message)) {
        return [];
      }

      try {
        data = await fetchByColumn("user_id");
      } catch {
        return [];
      }
    }

    const role = deriveRoleFromProfileRow(data);
    return role ? [role] : [];
  };

  const getAvailableRolesForUser = async (userId: string, userMetadata?: Record<string, unknown>) => {
    const metadataRoles = getAvailableRolesFromMetadata(userMetadata);
    const profileRoles = await fetchRolesFromProfile(userId);
    return Array.from(new Set<AppAuthRole>([...metadataRoles, ...profileRoles]));
  };

    const resolveLoginRole = (availableRoles: AppAuthRole[], selectedRole: AppAuthRole, demoRole: AppAuthRole | null): AppAuthRole => {
      if (demoRole) {
        return demoRole;
      }

      if (availableRoles.length === 0) {
        return selectedRole;
      }

      if (availableRoles.includes(selectedRole)) {
        return selectedRole;
      }

      return availableRoles[0];
    };

  const attachRoleToExistingAccount = async (selectedRole: AppAuthRole) => {
    const signInExisting = await supabase.auth.signInWithPassword({ email, password });
    if (signInExisting.error) {
      throw new Error("Cet email existe déjà. Connectez-vous avec le bon mot de passe pour ajouter un nouveau type de compte.");
    }

    const existingUser = signInExisting.data.user;
    if (!existingUser?.email_confirmed_at) {
      await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth`,
        },
      });
      await supabase.auth.signOut();
      setIsWaitingForEmail(true);
      toast.info("Compte existant détecté. Merci de confirmer votre email pour activer ce type de compte.");
      return;
    }

    await syncRoleForUser(
      existingUser.id,
      selectedRole,
      existingUser.user_metadata as Record<string, unknown> | undefined,
    );

    await supabase.auth.refreshSession();
    toast.success("Type de compte ajouté avec succès sur cet email.");
    if (selectedRole === "provider") {
      // Determine provider access based on user metadata and fallback to onboarding/billing as appropriate
      const providerWorkspaceEnabled = canAccessProviderWorkspace(undefined, existingUser as any);
      const providerOnboardingCompleted = (existingUser.user_metadata as any)?.provider_onboarding_completed === true;
      if (!providerWorkspaceEnabled) {
        navigate("/settings/billing?intent=provider");
      } else if (!providerOnboardingCompleted) {
        navigate("/onboarding-provider");
      } else {
        navigate("/provider");
      }
    } else {
      navigate(selectedRole === "admin" ? "/admin" : "/dashboard");
    }
  };

  // Check for password reset
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");

    if (mode === "login") {
      setIsLogin(true);
      setIsForgotPassword(false);
      setIsWaitingForEmail(false);
    } else if (mode === "signup") {
      setIsLogin(false);
      setIsForgotPassword(false);
      setIsWaitingForEmail(false);
    }

    if (params.get("reset") === "true") {
      setIsResetPassword(true);
      setIsLogin(false);
      setIsForgotPassword(false);
      setIsWaitingForEmail(false);
      return;
    }

    setIsResetPassword(false);
  }, [location.search]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (isResetPassword) {
        if (password !== confirmPassword) {
          throw new Error("Les mots de passe ne correspondent pas");
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        toast.success("Mot de passe mis à jour avec succès !");
        navigate("/dashboard");
      } else if (isForgotPassword) {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth?reset=true`,
        });
        if (error) throw error;
        toast.success("Un e-mail de réinitialisation a été envoyé. Vérifiez votre boîte mail.");
        setIsForgotPassword(false);
      } else if (isLogin) {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;

        if (!data.user?.email_confirmed_at) {
          await supabase.auth.resend({
            type: "signup",
            email,
            options: {
              emailRedirectTo: `${window.location.origin}/auth`,
            },
          });
          await supabase.auth.signOut();
          setIsWaitingForEmail(true);
          toast.error("Votre email n'est pas confirmé. Un nouvel e-mail de vérification vient d'être envoyé.");
        } else {
          if (
            isAdminEmail(data.user.email) ||
            isSuperAdminEmail(data.user.email) ||
            data.user.user_metadata?.role === "admin" ||
            data.user.user_metadata?.role === "super_admin" ||
            data.user.app_metadata?.role === "admin" ||
            data.user.app_metadata?.role === "super_admin"
          ) {
            await supabase.auth.updateUser({
              data: {
                role: isSuperAdminEmail(data.user.email) || data.user.user_metadata?.role === "super_admin" || data.user.app_metadata?.role === "super_admin" ? "super_admin" : "admin",
                roles: ["admin"],
              },
            }).catch(() => {
              // Best-effort only: login must still proceed even if metadata update is blocked.
            });
            await supabase.auth.refreshSession();
            toast.success("Connexion admin réussie !");
            navigate("/admin");
            return;
          }

          const availableRoles = await getAvailableRolesForUser(
            data.user.id,
            data.user.user_metadata as Record<string, unknown> | undefined,
          );

          const demoRole = data.user.email ? getDemoRoleFromEmail(data.user.email) : null;
          const resolvedRole = resolveLoginRole(availableRoles, role, demoRole);

          if (availableRoles.length > 0 && !availableRoles.includes(role) && role !== resolvedRole) {
            toast.info(`Ce compte n'a pas le rôle ${role === "provider" ? "prestataire" : role === "proprietaire" ? "propriétaire" : "locataire"}. Connexion avec le rôle disponible.`);
          }

          if (role !== resolvedRole) {
            setRole(resolvedRole);
          }

          await syncRoleForUser(data.user.id, resolvedRole, data.user.user_metadata as Record<string, unknown> | undefined);
          await supabase.auth.refreshSession();
          toast.success("Connexion réussie !");
          if (resolvedRole === "provider") {
            navigate(canAccessProviderWorkspace(undefined, data.user) ? "/onboarding-provider" : "/settings/billing?intent=provider");
          } else {
            navigate("/dashboard");
          }
        }
      } else {
        if (role === "provider") {
          throw new Error("Créez d'abord un compte locataire ou propriétaire, puis activez l'abonnement professionnel pour devenir prestataire.");
        }

        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName, role },
            emailRedirectTo: `${window.location.origin}/auth`,
          },
        });

        if (error) {
          if (!isAlreadyRegisteredError(error.message)) {
            throw error;
          }

          await attachRoleToExistingAccount(role);
          return;
        }

        // Supabase peut retourner un faux success quand l'email existe deja (identities vide).
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          await attachRoleToExistingAccount(role);
          return;
        }

        if (data.user?.email_confirmed_at) {
          await syncRoleForUser(data.user.id, role, data.user.user_metadata as Record<string, unknown> | undefined);
          await supabase.auth.refreshSession();
          toast.success("Compte créé et email déjà confirmé, connexion OK !");
          if (role === "admin") {
            navigate("/admin");
          } else if (role === "provider") {
            navigate(canAccessProviderWorkspace(undefined, data.user) ? "/onboarding-provider" : "/settings/billing?intent=provider");
          } else {
            navigate("/dashboard");
          }
        } else {
          toast.success("Un e-mail de confirmation a été envoyé. Merci de cliquer sur le lien pour activer votre compte.");
          setIsWaitingForEmail(true);
        }
      }
    } catch (error) {
      const message = getReadableErrorMessage(error, "Erreur inconnue lors de l'inscription");
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  if (isWaitingForEmail) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-12">
          <div className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-8 shadow-sm transition-shadow hover:shadow-lg">
            <div className="flex flex-col items-center text-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-50">
                <MailCheck className="h-8 w-8 text-blue-600" />
              </div>
              <h2 className="text-xl font-bold text-slate-900">Vérification par e-mail</h2>
              <p className="text-sm text-slate-600">
                Un e-mail de confirmation a été envoyé. Merci de cliquer sur le lien pour activer votre compte.
              </p>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setIsWaitingForEmail(false);
                  setIsLogin(true);
                  navigate("/auth?mode=login", { replace: true });
                }}
              >
                Retour à la connexion
              </Button>
            </div>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (isResetPassword) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <PublicHeader />
        <div className="flex flex-1 items-center justify-center px-4 py-12">
          <div className="w-full max-w-md">
            <div className="flex flex-col items-center mb-8">
              <img src={bentoFixIcon} alt="BentoFix" className="h-20 mb-4 object-contain" />
              <h1 className="sr-only">BentoFix</h1>
              <p className="text-muted-foreground text-sm mt-1">
                Définir un nouveau mot de passe
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label htmlFor="password">Nouveau mot de passe</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="••••••••"
                />
              </div>

              <div>
                <Label htmlFor="confirmPassword">Confirmer le mot de passe</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="••••••••"
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Mise à jour..." : "Mettre à jour le mot de passe"}
              </Button>
            </form>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <PublicHeader />
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <img src={bentoFixIcon} alt="BentoFix" className="h-24 mb-4 object-contain" />
          <h1 className="sr-only">BentoFix</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {isLogin ? "Connectez-vous à votre compte" : "Créez votre compte"}
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            {!isLogin && (
              <div className="space-y-2">
                <Label htmlFor="fullName">Nom complet</Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jean Dupont"
                  required={!isLogin}
                  className="rounded-xl"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vous@exemple.com"
                required
                className="rounded-xl"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Mot de passe</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                minLength={6}
                className="rounded-xl"
              />
            </div>

            {isLogin ? (
              !isAdminEmail(email) ? (
                <div className="space-y-2">
                  <Label>Connexion avec le rôle</Label>
                  <button
                    type="button"
                    onClick={() => setIsRoleDialogOpen(true)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-left text-sm transition-colors hover:bg-accent"
                  >
                    {role === "locataire" ? "Locataire" : role === "proprietaire" ? "Propriétaire / Gestionnaire" : "Prestataire"}
                  </button>
                  <p className="text-xs text-muted-foreground">Vous pouvez changer de rôle à chaque connexion.</p>
                </div>
              ) : (
                <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-300">
                  Connexion en tant qu'administrateur — accès direct au panneau admin.
                </p>
              )
            ) : (
              <div className="space-y-3">
                <Label>Vous êtes :</Label>
                <RadioGroup value={role} onValueChange={(v) => setRole(v as AppAuthRole)}>
                  <div className="flex items-center space-x-2 p-3 rounded-xl border border-border hover:bg-accent transition-colors">
                    <RadioGroupItem value="locataire" id="locataire" />
                    <Label htmlFor="locataire" className="cursor-pointer flex-1">
                      <span className="font-medium">Locataire</span>
                      <p className="text-xs text-muted-foreground">Signalez des incidents et suivez les réparations</p>
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2 p-3 rounded-xl border border-border hover:bg-accent transition-colors">
                    <RadioGroupItem value="proprietaire" id="proprietaire" />
                    <Label htmlFor="proprietaire" className="cursor-pointer flex-1">
                      <span className="font-medium">Propriétaire / Gestionnaire</span>
                      <p className="text-xs text-muted-foreground">Gérez vos biens et traitez les demandes</p>
                    </Label>
                  </div>
                </RadioGroup>
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  Le mode prestataire s'active après souscription à un abonnement professionnel depuis votre espace connecté.
                </p>
              </div>
            )}

            <Button type="submit" className="w-full rounded-xl h-11" disabled={loading}>
              {loading ? "Chargement..." : isLogin ? "Se connecter" : "Créer un compte"}
            </Button>
          </form>

          <div className="mt-4 text-center space-y-2">
            {isLogin && (
              <button
                type="button"
                onClick={() => setIsForgotPassword(true)}
                className="text-sm text-muted-foreground hover:text-primary transition-colors block"
              >
                Mot de passe oublié ?
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const nextIsLogin = !isLogin;
                setIsLogin(nextIsLogin);
                navigate(`/auth?mode=${nextIsLogin ? "login" : "signup"}`, { replace: true });
              }}
              className="text-sm text-muted-foreground hover:text-primary transition-colors"
            >
              {isLogin ? "Pas encore de compte ? S'inscrire" : "Déjà un compte ? Se connecter"}
            </button>
          </div>
        </div>
        </div>
      </div>
      <Footer />

      <Dialog open={isRoleDialogOpen} onOpenChange={setIsRoleDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choisir un rôle de connexion</DialogTitle>
            <DialogDescription>
              Ce choix active votre vue pour cette session.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setRole("locataire");
                setIsRoleDialogOpen(false);
              }}
              className="w-full rounded-xl border border-border px-3 py-2 text-left text-sm hover:bg-accent"
            >
              Locataire
            </button>
            <button
              type="button"
              onClick={() => {
                setRole("proprietaire");
                setIsRoleDialogOpen(false);
              }}
              className="w-full rounded-xl border border-border px-3 py-2 text-left text-sm hover:bg-accent"
            >
              Propriétaire / Gestionnaire
            </button>
            <button
              type="button"
              onClick={() => {
                setRole("provider");
                setIsRoleDialogOpen(false);
              }}
              className="w-full rounded-xl border border-border px-3 py-2 text-left text-sm hover:bg-accent"
            >
              Prestataire
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
