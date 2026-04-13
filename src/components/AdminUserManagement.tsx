import { useEffect, useMemo, useState } from "react";
import {
  Search,
  Filter,
  ChevronDown,
  Lock,
  Trash2,
  Shield,
  TrendingUp,
  AlertCircle,
  Clock,
  CheckCircle,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/lib/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BentoScoreBar } from "@/components/BentoScoreBar";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";
import { mapPlanNameToSubscriptionTier } from "@/lib/providerAccess";

const SCORE_REASONS = [
  "Geste commercial",
  "Comportement exemplaire",
  "Sanction administrative",
  "Signalement utile",
  "Fraude avérée",
  "Non-respect du règlement",
  "Paiement anticipé récompensé",
  "Correction d'erreur système",
] as const;

// Type guard for API responses
type ApiResponse<T = Record<string, unknown>> = {
  data: T | null;
  error: { message?: string } | null;
};

interface UserProfile {
  id: string;
  user_id: string;
  full_name: string | null;
  email: string | null;
  role_text: "admin" | "super_admin" | "provider" | "owner" | "tenant" | null;
  bento_score: number;
  status: "active" | "suspended" | "pending_verification";
  last_activity: string | null;
  business_name: string | null;
  avatar_url: string | null;
  created_at: string;
  kyc_verified: boolean;
  subscription_tier: string | null;
  suspended_until: string | null;
  suspension_message: string | null;
  is_visible?: boolean;
  properties_count?: number;
  interventions_count?: number;
  total_earned?: number;
}

interface BentoScoreLogs {
  id: string;
  reason: string;
  change_amount: number;
  source: string;
  admin_id: string;
  created_at: string;
}

interface SubscriptionPlanOption {
  id: string;
  name: string;
  price_monthly: number;
  price_yearly: number;
  is_active: boolean;
}

type AuthAdminListUser = {
  id: string;
  email: string | null;
  full_name: string | null;
  status: string | null;
  kyc_verified: boolean | null;
  suspended_until: string | null;
  suspension_message: string | null;
  bento_score: number | null;
};

function clampBentoScore(score: number) {
  return Math.max(0, Math.min(100, score));
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  if (typeof error === "object" && error !== null && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return String((error as { message: string }).message);
  }

  return "erreur inconnue";
}

type AdminUserControlsResult = {
  id: string;
  user_id: string;
  status: UserProfile["status"];
  kyc_verified: boolean;
  suspended_until: string | null;
  suspension_message: string | null;
};

export default function AdminUserManagement() {
  const { user: currentUser, profile: currentProfile } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [showDrawer, setShowDrawer] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [bentoScoreLogs, setBentoScoreLogs] = useState<BentoScoreLogs[]>([]);
  const [bentoScoreChange, setBentoScoreChange] = useState("");
  const [bentoScoreReason, setBentoScoreReason] = useState("");
  const [actingUserId, setActingUserId] = useState<string | null>(null);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanOption[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [suspensionDurationDays, setSuspensionDurationDays] = useState("7");
  const [suspensionMessage, setSuspensionMessage] = useState("");

  const currentProfileRole = currentProfile?.role as unknown as string | undefined;
  const isAdmin = currentProfile?.role_text === "admin" || currentProfileRole === "admin";
  const isLocalDev = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const isSuperAdmin = currentProfile?.role_text === "super_admin" || currentProfileRole === "super_admin";
  const isAdminLevel = isAdmin || isSuperAdmin;

  // Charger les utilisateurs
  useEffect(() => {
    const loadUsers = async () => {
      if (!isAdminLevel) {
        setLoading(false);
        return;
      }

      const loadProfilesCompat = async () => {
        return supabase
          .from("profiles")
          .select("*");
      };

      try {
        const [usersResult, plansResult, authUsersResult] = await Promise.all([
          loadProfilesCompat(),
          supabase
            .from("subscription_plans")
            .select("id, name, price_monthly, price_yearly, is_active")
            .eq("is_active", true)
            .order("display_order", { ascending: true }),
          isLocalDev
            ? Promise.resolve({ success: false, users: [] as AuthAdminListUser[] })
            : invokeAuthedFunction<{ success?: boolean; users?: AuthAdminListUser[] }>("admin-user-password", {
                action: "list_users",
              }).catch(() => ({ success: false, users: [] })),
        ]);

        const { data, error } = usersResult;

        if (error) {
          toast.error("Impossible de charger les utilisateurs");
          return;
        }

        if (!plansResult.error) {
          setSubscriptionPlans(
            ((plansResult.data || []) as Array<Record<string, unknown>>).map((plan) => ({
              id: String(plan.id ?? ""),
              name: String(plan.name ?? "Plan"),
              price_monthly: Number(plan.price_monthly ?? 0),
              price_yearly: Number(plan.price_yearly ?? 0),
              is_active: Boolean(plan.is_active ?? true),
            }))
          );
        }

        const authUsersById = new Map((authUsersResult.users ?? []).map((user) => [user.id, user]));

        const enrichedUsers = ((data || []) as Array<Record<string, unknown>>).map((u: Record<string, unknown>): UserProfile => ({
          id: String(u.id ?? ""),
          user_id: String((u.user_id || u.id) ?? ""),
          full_name: ((u.full_name as string | null) || authUsersById.get(String(u.id ?? ""))?.full_name) || null,
          email: ((u.email as string | null) || authUsersById.get(String(u.id ?? ""))?.email) || null,
          role_text: (u.role_text as UserProfile["role_text"]) || null,
          bento_score: Number(u.bento_score ?? authUsersById.get(String(u.id ?? ""))?.bento_score ?? 60),
          status: ((u.status as UserProfile["status"]) || (authUsersById.get(String(u.id ?? ""))?.status as UserProfile["status"]) || "active"),
          last_activity: (u.last_activity as string | null) || null,
          business_name: (u.business_name as string | null) || null,
          avatar_url: (u.avatar_url as string | null) || null,
          created_at: String(u.created_at ?? ""),
          kyc_verified: Boolean(u.kyc_verified ?? authUsersById.get(String(u.id ?? ""))?.kyc_verified ?? false),
          subscription_tier: (u.subscription_tier as string | null) || null,
          suspended_until: ((u.suspended_until as string | null) || authUsersById.get(String(u.id ?? ""))?.suspended_until) || null,
          suspension_message: ((u.suspension_message as string | null) || authUsersById.get(String(u.id ?? ""))?.suspension_message) || null,
          is_visible: (u.is_visible as boolean) !== false,
          properties_count: Number(u.properties_count ?? 0),
          interventions_count: Number(u.interventions_count ?? 0),
          total_earned: Number(u.total_earned ?? 0),
        }));

        enrichedUsers.sort((left, right) => {
          const leftTime = left.created_at ? new Date(left.created_at).getTime() : 0;
          const rightTime = right.created_at ? new Date(right.created_at).getTime() : 0;
          return rightTime - leftTime;
        });

        setUsers(enrichedUsers);
      } catch (error) {
        console.error(error);
        toast.error("Erreur lors du chargement des utilisateurs");
      } finally {
        setLoading(false);
      }
    };
    loadUsers();
  }, [isAdminLevel]);

  // Filtrer et chercher les utilisateurs
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const query = searchQuery.toLowerCase();
      const matchesSearch =
        !query ||
        u.full_name?.toLowerCase().includes(query) ||
        u.email?.toLowerCase().includes(query) ||
        u.business_name?.toLowerCase().includes(query);

      const matchesRole = roleFilter === "all" || u.role_text === roleFilter;
      const matchesStatus = statusFilter === "all" || u.status === statusFilter;

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const getRoleBadgeStyle = (roleText: string | null) => {
    if (roleText === "super_admin") return { bg: "bg-gradient-to-r from-violet-100 to-amber-100 dark:from-violet-950 dark:to-amber-950", text: "text-violet-700 dark:text-violet-300", label: "Super Admin" };
    if (roleText === "admin") return { bg: "bg-rose-100 dark:bg-rose-950", text: "text-rose-700 dark:text-rose-300", label: "Admin" };
    if (roleText === "provider") return { bg: "bg-amber-100 dark:bg-amber-950", text: "text-amber-700 dark:text-amber-300", label: "Prestataire" };
    if (roleText === "owner") return { bg: "bg-emerald-100 dark:bg-emerald-950", text: "text-emerald-700 dark:text-emerald-300", label: "Propriétaire" };
    return { bg: "bg-blue-100 dark:bg-blue-950", text: "text-blue-700 dark:text-blue-300", label: "Locataire" };
  };

  // Charger les logs de BentoScore (Notebene: table créée via migration, peut échouer si migration non exécutée)
  const loadBentoScoreLogs = async (userId: string) => {
    try {
      const result = (await supabase
        .from("score_history" as never)
        .select("id, change_amount, reason, source, admin_id, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(10)) as unknown as ApiResponse<Array<Record<string, unknown>>>;

      const { data, error } = result;

      if (!error && data && Array.isArray(data)) {
        setBentoScoreLogs(
          data.map(item => ({
            id: String((item as Record<string, unknown>).id ?? ""),
            admin_id: String((item as Record<string, unknown>).admin_id ?? ""),
            change_amount: Number((item as Record<string, unknown>).change_amount ?? 0),
            source: String((item as Record<string, unknown>).source ?? "manual"),
            reason: String((item as Record<string, unknown>).reason ?? ""),
            created_at: String((item as Record<string, unknown>).created_at ?? ""),
          }))
        );
      }
    } catch (error) {
      // Silently fail if bento_score_logs table doesn't exist yet
      console.debug("BentoScore logs not available (table may not exist yet)");
    }
  };

  const resolvePlanIdFromTier = (tier: string | null | undefined) => {
    if (!tier) return "";

    return subscriptionPlans.find((plan) => mapPlanNameToSubscriptionTier(plan.name) === tier)?.id ?? "";
  };

  const loadUserSubscriptionSelection = async (userRecord: UserProfile) => {
    setSelectedPlanId(resolvePlanIdFromTier(userRecord.subscription_tier));
  };

  // Ouvrir le drawer avec les détails de l'utilisateur
  const handleOpenDrawer = (user: UserProfile) => {
    setSelectedUser(user);
    setSuspensionDurationDays("7");
    setSuspensionMessage(user.suspension_message ?? "");
    loadBentoScoreLogs(user.id);
    void loadUserSubscriptionSelection(user);
    setShowDrawer(true);
  };

  // Mettre à jour le rôle
  const updateUserRole = async (user: UserProfile, newRole: string) => {
    setActingUserId(user.id);

    try {
      // Restrict admin promotion to super_admin only
      if (newRole === "admin" && !isSuperAdmin) {
        setActingUserId(null);
        return;
      }

      // Map role_text to legacy role field for backward compatibility
      const updatePayload: Record<string, unknown> = { role_text: newRole };
      
      if (newRole === "admin" || newRole === "provider") {
        updatePayload.role = "locataire";
      } else if (newRole === "owner") {
        updatePayload.role = "proprietaire";
      } else {
        updatePayload.role = "locataire";
      }

      const result = (await supabase
        .from("profiles")
        .update(updatePayload)
        .eq("id", user.id)) as unknown as ApiResponse;

      if (result.error) throw result.error;

      setUsers((prev) =>
        prev.map((u) =>
          u.id === user.id 
            ? { ...u, role_text: newRole as UserProfile["role_text"] } 
            : u
        )
      );
      setSelectedUser((prev) =>
        prev && prev.id === user.id
          ? { ...prev, role_text: newRole as UserProfile["role_text"] }
          : prev
      );
      toast.success(`Rôle changé en ${newRole}`);
    } catch (error) {
      toast.error("Impossible de changer le rôle: " + (error instanceof Error ? error.message : "erreur inconnue"));
    } finally {
      setActingUserId(null);
    }
  };

  // Vérifier manuellement l'identité (KYC)
  const verifyKYC = async (userId: string) => {
    setActingUserId(userId);

    try {
      const result = await updateAdminUserControls(userId, {
        kyc_verified: true,
        status: "active",
        suspended_until: null,
        suspension_message: null,
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId ? { ...u, kyc_verified: result.kyc_verified, status: result.status, suspended_until: result.suspended_until, suspension_message: result.suspension_message } : u
        )
      );
      setSelectedUser((prev) =>
        prev ? { ...prev, kyc_verified: result.kyc_verified, status: result.status, suspended_until: result.suspended_until, suspension_message: result.suspension_message } : null
      );
      toast.success("KYC vérifié manuellement");
    } catch (error) {
      toast.error("Impossible de vérifier le KYC: " + getErrorMessage(error));
    } finally {
      setActingUserId(null);
    }
  };

  const updateUserStatus = async (
    userId: string,
    nextStatus: UserProfile["status"],
    extraPayload?: Record<string, unknown>
  ) => {
    setActingUserId(userId);

    try {
      const result = await updateAdminUserControls(userId, {
        status: nextStatus,
        kyc_verified: extraPayload?.kyc_verified as boolean | undefined,
        suspended_until: (extraPayload?.suspended_until as string | null | undefined) ?? (nextStatus === "active" ? null : undefined),
        suspension_message: (extraPayload?.suspension_message as string | null | undefined) ?? (nextStatus === "active" ? null : undefined),
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? {
                ...u,
                status: result.status,
                kyc_verified: result.kyc_verified,
                suspended_until: result.suspended_until,
                suspension_message: result.suspension_message,
              }
            : u
        )
      );
      setSelectedUser((prev) =>
        prev
          ? {
              ...prev,
              status: result.status,
              kyc_verified: result.kyc_verified,
              suspended_until: result.suspended_until,
              suspension_message: result.suspension_message,
            }
          : null
      );
      toast.success(`Statut mis a jour: ${nextStatus}`);
    } catch (error) {
      toast.error("Impossible de mettre a jour le statut: " + getErrorMessage(error));
    } finally {
      setActingUserId(null);
    }
  };

  const updateBentoScore = async () => {
    if (!selectedUser) return;

    const change = parseInt(bentoScoreChange);
    if (isNaN(change)) {
      toast.error("La valeur du changement doit être un nombre");
      return;
    }

    setActingUserId(selectedUser.id);

    try {
      const fallbackScore = clampBentoScore((selectedUser.bento_score ?? 60) + change);
      let newScore = fallbackScore;

      try {
        const { data: rpcData, error: rpcError } = await supabase.rpc(
          "admin_override_bento_score" as never,
          { p_profile_id: selectedUser.id, p_change: change, p_reason: bentoScoreReason } as never,
        );

        if (rpcError) throw rpcError;

        newScore = (rpcData as { new_score?: number })?.new_score ?? fallbackScore;
      } catch (rpcFailure) {
        console.warn("admin_override_bento_score unavailable, using client fallback", rpcFailure);

        const { error: updateError } = await supabase
          .from("profiles")
          .update({ bento_score: fallbackScore } as Record<string, unknown>)
          .eq("id", selectedUser.id);

        if (updateError) {
          throw updateError;
        }

        const { error: logError } = await supabase
          .from("score_history" as never)
          .insert({
            user_id: selectedUser.id,
            change_amount: change,
            reason: bentoScoreReason,
            source: "admin_override_fallback",
            admin_id: currentUser?.id ?? null,
          } as never);

        if (logError) {
          console.debug("Score history fallback insert unavailable", logError);
        }
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === selectedUser.id
            ? { ...u, bento_score: newScore }
            : u
        )
      );
      setSelectedUser((prev) =>
        prev ? { ...prev, bento_score: newScore } : null
      );
      setBentoScoreChange("");
      setBentoScoreReason("");
      toast.success(`BentoScore mis à jour → ${newScore}/100`);
      void loadBentoScoreLogs(selectedUser.id);
    } catch (error) {
      toast.error("Impossible de mettre à jour : " + (error instanceof Error ? error.message : String(error)));
    } finally {
      setActingUserId(null);
    }
  };

  // Suspendre l'accès
  const suspendUser = async (userId: string) => {
    const duration = Number.parseInt(suspensionDurationDays, 10);
    const trimmedMessage = suspensionMessage.trim();

    if (!Number.isFinite(duration) || duration <= 0) {
      toast.error("Choisissez une duree de suspension valide en jours.");
      return;
    }

    if (!trimmedMessage) {
      toast.error("Ajoutez un message visible par la personne suspendue.");
      return;
    }

    const suspendedUntil = new Date(Date.now() + duration * 24 * 60 * 60 * 1000).toISOString();
    await updateUserStatus(userId, "suspended", {
      suspended_until: suspendedUntil,
      suspension_message: trimmedMessage,
    });
  };

  const applyUserPlan = async () => {
    if (!selectedUser || !selectedPlanId) {
      toast.error("Veuillez sélectionner un plan");
      return;
    }

    const nextPlan = subscriptionPlans.find((plan) => plan.id === selectedPlanId);
    if (!nextPlan) {
      toast.error("Plan introuvable");
      return;
    }

    setActingUserId(selectedUser.id);

    try {
      const targetTier = mapPlanNameToSubscriptionTier(nextPlan.name);
      let profileResult = await supabase
        .from("profiles")
        .update({ subscription_tier: targetTier } as Record<string, unknown>)
        .eq("id", selectedUser.id);

      if (profileResult.error) {
        profileResult = await supabase
          .from("profiles")
          .update({ subscription_tier: targetTier } as Record<string, unknown>)
          .eq("user_id", selectedUser.user_id || selectedUser.id);
      }

      if (profileResult.error) throw profileResult.error;

      setUsers((prev) =>
        prev.map((userRecord) =>
          userRecord.id === selectedUser.id
            ? { ...userRecord, subscription_tier: targetTier }
            : userRecord
        )
      );
      setSelectedUser((prev) =>
        prev ? { ...prev, subscription_tier: targetTier } : null
      );
      toast.success(`Plan mis à jour: ${nextPlan.name}`);
    } catch (error) {
      console.error("Plan update error:", error);
      toast.error("Impossible de changer le plan utilisateur");
    } finally {
      setActingUserId(null);
    }
  };

  // Supprimer l'utilisateur
  const deleteUser = async () => {
    if (!deleteTarget) return;

    if (!isDeleteConfirmationValid) {
      toast.error("Veuillez confirmer le danger et vérifier le compte à supprimer.");
      return;
    }

    setActingUserId(deleteTarget.id);

    try {
      let authDeleteCompleted = false;
      let adminDeleteErrorMsg = null;

      try {
        await invokeAuthedFunction("admin-user-password", {
          action: "delete_user",
          targetUserId: deleteTarget.user_id || deleteTarget.id,
        });
        authDeleteCompleted = true;
      } catch (adminDeleteErr) {
        console.error("Admin delete error:", adminDeleteErr);
        // Affichage du message d'erreur détaillé si disponible
        if (adminDeleteErr && typeof adminDeleteErr === "object") {
          if (adminDeleteErr.message) {
            adminDeleteErrorMsg = adminDeleteErr.message;
          } else if (adminDeleteErr.error) {
            adminDeleteErrorMsg = adminDeleteErr.error;
          } else {
            adminDeleteErrorMsg = JSON.stringify(adminDeleteErr);
          }
        } else {
          adminDeleteErrorMsg = String(adminDeleteErr);
        }
      }

      const { error: profileDeleteErr } = await supabase
        .from("profiles")
        .delete()
        .eq("id", deleteTarget.id);

      if (profileDeleteErr) {
        console.warn("Profile cleanup after auth delete failed", profileDeleteErr);
      }

      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      setSelectedUser((prev) => (prev?.id === deleteTarget.id ? null : prev));
      setShowDrawer(false);
      setShowDeleteDialog(false);
      setDeleteTarget(null);
      setDeleteConfirmChecked(false);
      setDeleteConfirmInput("");
      if (adminDeleteErrorMsg) {
        toast.error(`Erreur suppression Auth: ${adminDeleteErrorMsg}`);
      } else {
        toast.success(
          authDeleteCompleted
            ? "Utilisateur supprimé définitivement (Auth + BDD)"
            : "Profil supprimé. La suppression Auth reste à finaliser après déploiement de l'Edge Function."
        );
      }
    } catch (error) {
      console.error("Delete user error:", error);
      const errorMsg = error instanceof Error ? error.message : String(error);
      toast.error(`Erreur suppression: ${errorMsg}`);
    } finally {
      setActingUserId(null);
    }
  };

  // Actions en masse
  const bulkVerify = async () => {
    if (selectedUsers.size === 0) {
      toast.error("Veuillez sélectionner au moins un utilisateur");
      return;
    }

    try {
      const selectedIds = Array.from(selectedUsers);
      await Promise.all(selectedIds.map((userId) => updateAdminUserControls(userId, {
        kyc_verified: true,
        status: "active",
        suspended_until: null,
        suspension_message: null,
      })));

      setUsers((prev) =>
        prev.map((u) =>
          selectedIds.includes(u.id) ? { ...u, kyc_verified: true, status: "active", suspended_until: null, suspension_message: null } : u
        )
      );
      setSelectedUsers(new Set());
      toast.success(`${selectedIds.length} utilisateurs vérifiés`);
    } catch (error) {
      toast.error("Impossible de vérifier les utilisateurs: " + getErrorMessage(error));
    }
  };

  const updateAdminUserControls = async (
    userId: string,
    payload: {
      status?: UserProfile["status"];
      kyc_verified?: boolean | null;
      suspended_until?: string | null;
      suspension_message?: string | null;
    },
  ): Promise<AdminUserControlsResult> => {
    const rpcPayload = {
      p_target_user_id: userId,
      p_status: payload.status ?? null,
      p_kyc_verified: payload.kyc_verified ?? null,
      p_suspended_until: payload.suspended_until ?? null,
      p_suspension_message: payload.suspension_message ?? null,
    };

    try {
      const authResult = await invokeAuthedFunction<{ success?: boolean; user?: Partial<AdminUserControlsResult> }>("admin-user-password", {
        action: "update_user_controls",
        targetUserId: userId,
        status: payload.status ?? null,
        kycVerified: payload.kyc_verified ?? null,
        suspendedUntil: payload.suspended_until ?? null,
        suspensionMessage: payload.suspension_message ?? null,
      }).catch(() => null);

      if (authResult?.user) {
        return {
          id: String(authResult.user.id ?? userId),
          user_id: String(authResult.user.user_id ?? userId),
          status: (authResult.user.status as UserProfile["status"]) ?? payload.status ?? "active",
          kyc_verified: Boolean(authResult.user.kyc_verified ?? payload.kyc_verified ?? false),
          suspended_until: (authResult.user.suspended_until as string | null | undefined) ?? payload.suspended_until ?? null,
          suspension_message: (authResult.user.suspension_message as string | null | undefined) ?? payload.suspension_message ?? null,
        };
      }

      const { data, error } = await supabase.rpc("admin_update_user_controls" as never, rpcPayload as never);
      if (error) throw error;

      const row = (data ?? {}) as Partial<AdminUserControlsResult>;
      return {
        id: String(row.id ?? userId),
        user_id: String(row.user_id ?? userId),
        status: (row.status as UserProfile["status"]) ?? payload.status ?? "active",
        kyc_verified: Boolean(row.kyc_verified ?? payload.kyc_verified ?? false),
        suspended_until: (row.suspended_until as string | null | undefined) ?? payload.suspended_until ?? null,
        suspension_message: (row.suspension_message as string | null | undefined) ?? payload.suspension_message ?? null,
      };
    } catch (rpcError) {
      console.warn("admin_update_user_controls unavailable, using direct profile update", rpcError);

      const updatePayload: Record<string, unknown> = {};
      if (payload.status !== undefined) updatePayload.status = payload.status;
      if (payload.kyc_verified !== undefined) updatePayload.kyc_verified = payload.kyc_verified;
      if (payload.suspended_until !== undefined) updatePayload.suspended_until = payload.suspended_until;
      if (payload.suspension_message !== undefined) updatePayload.suspension_message = payload.suspension_message;

      let result = await supabase
        .from("profiles")
        .update(updatePayload)
        .eq("id", userId)
        .select("id, user_id, status, kyc_verified, suspended_until, suspension_message")
        .maybeSingle();

      if (result.error || !result.data) {
        result = await supabase
          .from("profiles")
          .update(updatePayload)
          .eq("user_id", userId)
          .select("id, user_id, status, kyc_verified, suspended_until, suspension_message")
          .maybeSingle();
      }

      if (!result.error && result.data) {
        return {
          id: String(result.data.id ?? userId),
          user_id: String(result.data.user_id ?? userId),
          status: (result.data.status as UserProfile["status"]) ?? payload.status ?? "active",
          kyc_verified: Boolean(result.data.kyc_verified ?? payload.kyc_verified ?? false),
          suspended_until: (result.data.suspended_until as string | null | undefined) ?? payload.suspended_until ?? null,
          suspension_message: (result.data.suspension_message as string | null | undefined) ?? payload.suspension_message ?? null,
        };
      }

      if (isLocalDev) {
        throw result.error ?? rpcError;
      }

      const authResult = await invokeAuthedFunction<{ success?: boolean; user?: Partial<AdminUserControlsResult> }>("admin-user-password", {
        action: "update_user_controls",
        targetUserId: userId,
        status: payload.status ?? null,
        kycVerified: payload.kyc_verified ?? null,
        suspendedUntil: payload.suspended_until ?? null,
        suspensionMessage: payload.suspension_message ?? null,
      }).catch(() => null);

      if (authResult?.user) {
        return {
          id: String(authResult.user.id ?? userId),
          user_id: String(authResult.user.user_id ?? userId),
          status: (authResult.user.status as UserProfile["status"]) ?? payload.status ?? "active",
          kyc_verified: Boolean(authResult.user.kyc_verified ?? payload.kyc_verified ?? false),
          suspended_until: (authResult.user.suspended_until as string | null | undefined) ?? payload.suspended_until ?? null,
          suspension_message: (authResult.user.suspension_message as string | null | undefined) ?? payload.suspension_message ?? null,
        };
      }

      throw result.error ?? rpcError;
    }
  };

  const deleteTargetLabel = deleteTarget?.email || deleteTarget?.full_name || deleteTarget?.id || "";
  const isDeleteConfirmationValid = deleteConfirmChecked && deleteConfirmInput.trim() === deleteTargetLabel;

  if (loading) {
    return (
      <div className="space-y-4 p-6">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-16 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-700"
          />
        ))}
      </div>
    );
  }

  if (!isAdminLevel) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950">
        <p className="text-sm text-red-700 dark:text-red-300">
          Accès admin requis pour cette page.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* En-tête avec actions de masse */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Gestion des Utilisateurs
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {filteredUsers.length} utilisateur{filteredUsers.length !== 1 ? "s" : ""}
              {selectedUsers.size > 0 && ` · ${selectedUsers.size} sélectionné`}
            </p>
          </div>
          {selectedUsers.size > 0 && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={bulkVerify}
                className="gap-2"
              >
                <CheckCircle className="h-4 w-4" />
                Vérifier ({selectedUsers.size})
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelectedUsers(new Set())}
              >
                Annuler la sélection
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Barre de filtrage */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800 lg:flex-row">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Chercher par nom, email ou entreprise..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
        </div>
        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Rôle" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les rôles</SelectItem>
            <SelectItem value="admin">Administrateur</SelectItem>
            <SelectItem value="provider">Prestataire</SelectItem>
            <SelectItem value="owner">Propriétaire</SelectItem>
            <SelectItem value="tenant">Locataire</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Statut" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les statuts</SelectItem>
            <SelectItem value="active">Actif</SelectItem>
            <SelectItem value="suspended">Suspendu</SelectItem>
            <SelectItem value="pending_verification">En attente</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Tableau des utilisateurs */}
      <div className="space-y-2">
        {filteredUsers.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-800">
            <AlertCircle className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              Aucun utilisateur trouvé
            </p>
          </div>
        ) : (
          filteredUsers.map((user) => (
            <div
              key={user.id}
              className="flex items-center gap-4 rounded-lg border border-slate-200 bg-white p-4 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-750"
            >
              {/* Checkbox */}
              <Checkbox
                checked={selectedUsers.has(user.id)}
                onCheckedChange={(checked) => {
                  const newSet = new Set(selectedUsers);
                  if (checked) {
                    newSet.add(user.id);
                  } else {
                    newSet.delete(user.id);
                  }
                  setSelectedUsers(newSet);
                }}
              />

              {/* Avatar et info de base */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    {user.avatar_url ? (
                      <img
                        src={user.avatar_url}
                        alt={user.full_name || "User"}
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">
                      {user.full_name || "Utilisateur"}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {user.email}
                    </p>
                  </div>
                </div>

                {/* KPIs */}
                <div className="mt-2 flex flex-wrap gap-3 text-sm">
                  {/* BentoScore */}
                  <div className="flex items-center gap-1">
                    <TrendingUp className="h-4 w-4 text-emerald-500" />
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {user.bento_score}/100
                    </span>
                  </div>

                  {/* Statut */}
                                    {/* Rôle Badge */}
                                    {user.role_text && (() => {
                                      const style = getRoleBadgeStyle(user.role_text);
                                      return <Badge className={`${style.bg} ${style.text}`}>{style.label}</Badge>;
                                    })()}

                  <Badge
                    variant={
                      user.status === "active"
                        ? "default"
                        : user.status === "suspended"
                        ? "destructive"
                        : "secondary"
                    }
                    className={
                      user.status === "pending_verification"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                        : ""
                    }
                  >
                    {user.status === "active"
                      ? "Actif"
                      : user.status === "suspended"
                      ? "Suspendu"
                      : "En attente"}
                  </Badge>

                  {/* KYC */}
                  {user.kyc_verified ? (
                    <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      KYC ✓
                    </Badge>
                  ) : null}

                  {/* Dernier accès */}
                  {user.last_activity ? (
                    <div className="flex items-center gap-1 text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      {new Date(user.last_activity).toLocaleDateString("fr-FR")}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Actions */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleOpenDrawer(user)}
              >
                Détails
                <ChevronDown className="ml-2 h-4 w-4" />
              </Button>
            </div>
          ))
        )}
      </div>

      {/* Drawer - Profil 360 */}
      <Sheet open={showDrawer} onOpenChange={setShowDrawer}>
        <SheetContent side="right" className="w-full sm:w-[600px] flex flex-col p-0">
          <div className="flex-shrink-0 border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-700 dark:bg-slate-800">
            <SheetHeader>
              <SheetTitle>Profil 360 - {selectedUser?.full_name}</SheetTitle>
              <SheetDescription>{selectedUser?.email}</SheetDescription>
            </SheetHeader>
          </div>

          {/* Contenu scrollable */}
          <div className="flex-1 overflow-y-auto">
            {selectedUser && (
              <div className="space-y-6 p-6">

              {/* Section Identité */}
              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                <h3 className="font-semibold text-slate-900 dark:text-white">
                  Identité & Sécurité
                </h3>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Rôle
                    </label>
                    <Select
                      value={selectedUser.role_text || "tenant"}
                      onValueChange={(value) =>
                        updateUserRole(selectedUser, value)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {isSuperAdmin && (
                          <SelectItem value="admin">Administrateur</SelectItem>
                        )}
                        <SelectItem value="provider">Prestataire</SelectItem>
                        <SelectItem value="owner">Propriétaire</SelectItem>
                        <SelectItem value="tenant">Locataire</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Statut KYC
                    </label>
                    {selectedUser.kyc_verified ? (
                      <div className="flex items-center gap-2 rounded-lg bg-emerald-100 p-2 dark:bg-emerald-950">
                        <CheckCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-sm text-emerald-800 dark:text-emerald-300">
                          Vérifié le{" "}
                          {new Date(selectedUser.created_at).toLocaleDateString(
                            "fr-FR"
                          )}
                        </span>
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => verifyKYC(selectedUser.id)}
                        disabled={actingUserId === selectedUser.id}
                        className="w-full gap-2"
                      >
                        <Shield className="h-4 w-4" />
                        Vérifier manuellement
                      </Button>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Statut du compte
                    </label>
                    <Select
                      value={selectedUser.status}
                      onValueChange={(value) =>
                        updateUserStatus(
                          selectedUser.id,
                          value as UserProfile["status"],
                          value === "active" ? { suspended_until: null, suspension_message: null } : undefined,
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">Actif</SelectItem>
                        <SelectItem value="suspended">Suspendu</SelectItem>
                        <SelectItem value="pending_verification">
                          En attente
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {/* Section BentoScore */}
              <div className="space-y-4 rounded-lg border border-slot-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900 dark:text-white">
                    BentoScore Override
                  </h3>

                                {/* Visual score bar */}
                                <BentoScoreBar score={selectedUser.bento_score} size="md" showBadge={true} />
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Changement de points
                    </label>
                    <Input
                      type="number"
                      placeholder="+10 ou -5"
                      value={bentoScoreChange}
                      onChange={(e) => setBentoScoreChange(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Raison du changement
                    </label>
                    <Select value={bentoScoreReason} onValueChange={setBentoScoreReason}>
                      <SelectTrigger>
                        <SelectValue placeholder="Choisir un motif…" />
                      </SelectTrigger>
                      <SelectContent>
                        {SCORE_REASONS.map((r) => (
                          <SelectItem key={r} value={r}>{r}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <Button
                    onClick={updateBentoScore}
                    disabled={actingUserId === selectedUser.id}
                    className="w-full gap-2"
                  >
                    <TrendingUp className="h-4 w-4" />
                    Mettre à jour
                  </Button>
                </div>

                {/* Historique */}
                {bentoScoreLogs.length > 0 && (
                  <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Historique
                    </p>
                    <div className="mt-2 space-y-2 text-xs">
                      {bentoScoreLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex items-center justify-between rounded bg-slate-100 p-2 dark:bg-slate-700"
                        >
                          <div>
                            <p className="text-slate-700 dark:text-slate-300">
                              {log.reason}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400">
                              {new Date(log.created_at).toLocaleDateString(
                                "fr-FR"
                              )}
                            </p>
                          </div>
                          <span
                            className={
                              log.change_amount > 0
                                ? "font-semibold text-emerald-600 dark:text-emerald-400"
                                : "font-semibold text-red-600 dark:text-red-400"
                            }
                          >
                            {log.change_amount > 0 ? "+" : ""}
                            {log.change_amount}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Section Business (dynamique selon le rôle) */}
              {selectedUser.role_text === "owner" && (
                <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                  <h3 className="font-semibold text-slate-900 dark:text-white">
                    Propriétés & Revenus
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">
                        Nombre de biens
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {selectedUser.properties_count || 0}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {selectedUser.role_text === "provider" && (
                <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                  <h3 className="font-semibold text-slate-900 dark:text-white">
                    Interventions & Gains
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">
                        Interventions complétées
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {selectedUser.interventions_count || 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">
                        Total gagné
                      </span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        €{selectedUser.total_earned || 0}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Section Abonnement */}
              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                <h3 className="font-semibold text-slate-900 dark:text-white">
                  Abonnement
                </h3>
                <div className="space-y-4 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">
                      Plan actuel
                    </span>
                    <Badge variant="outline">
                      {selectedUser.subscription_tier || "Gratuit"}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Créé le{" "}
                    {new Date(selectedUser.created_at).toLocaleDateString(
                      "fr-FR"
                    )}
                  </p>

                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/60">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Changer le plan utilisateur
                    </label>
                    <Select value={selectedPlanId} onValueChange={setSelectedPlanId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Choisir un plan" />
                      </SelectTrigger>
                      <SelectContent>
                        {subscriptionPlans.map((plan) => (
                          <SelectItem key={plan.id} value={plan.id}>
                            {plan.name} · €{plan.price_monthly.toFixed(2)}/mois
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={applyUserPlan}
                      disabled={actingUserId === selectedUser.id || !selectedPlanId}
                      className="w-full"
                    >
                      Appliquer ce plan
                    </Button>
                  </div>
                </div>
              </div>

              {/* Actions de modération */}
              <div className="space-y-3 border-t border-slate-200 pt-6 dark:border-slate-700">
                <div className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900/40 dark:bg-red-950/20">
                  <p className="text-sm font-semibold text-red-800 dark:text-red-200">Suspension du compte</p>
                  <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                    <div>
                      <label className="text-xs font-semibold text-red-700 dark:text-red-300">
                        Duree (jours)
                      </label>
                      <Input
                        type="number"
                        min="1"
                        value={suspensionDurationDays}
                        onChange={(event) => setSuspensionDurationDays(event.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-red-700 dark:text-red-300">
                        Message affiche a l'utilisateur suspendu
                      </label>
                      <Textarea
                        value={suspensionMessage}
                        onChange={(event) => setSuspensionMessage(event.target.value)}
                        placeholder="Expliquez la raison, la marche a suivre et le contact support."
                        className="min-h-[96px]"
                      />
                    </div>
                  </div>
                  {selectedUser.suspended_until ? (
                    <p className="text-xs text-red-700 dark:text-red-300">
                      Suspension actuellement enregistree jusqu'au {new Date(selectedUser.suspended_until).toLocaleDateString("fr-FR")}.
                    </p>
                  ) : null}
                </div>

                {selectedUser.status !== "suspended" && (
                  <Button
                    variant="outline"
                    className="w-full gap-2 text-red-600 dark:text-red-400"
                    onClick={() => suspendUser(selectedUser.id)}
                    disabled={actingUserId === selectedUser.id}
                  >
                    <Lock className="h-4 w-4" />
                    Suspendre le compte avec message
                  </Button>
                )}

                {selectedUser.status === "suspended" && (
                  <Button
                    variant="outline"
                    className="w-full gap-2 text-emerald-700 dark:text-emerald-300"
                    onClick={() => updateUserStatus(selectedUser.id, "active", { suspended_until: null, suspension_message: null })}
                    disabled={actingUserId === selectedUser.id}
                  >
                    <Shield className="h-4 w-4" />
                    Retirer la suspension
                  </Button>
                )}

                <Button
                  variant="destructive"
                  className="w-full gap-2"
                  onClick={() => {
                    setDeleteTarget(selectedUser);
                    setDeleteConfirmChecked(false);
                    setDeleteConfirmInput("");
                    setShowDeleteDialog(true);
                  }}
                  disabled={actingUserId === selectedUser.id}
                >
                  <Trash2 className="h-4 w-4" />
                  Supprimer définitivement
                </Button>
              </div>
            </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Dialog de confirmation de suppression */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <AlertTriangle className="h-5 w-5" />
              Supprimer l'utilisateur
            </AlertDialogTitle>
            <AlertDialogDescription>
              Cette action va supprimer définitivement {deleteTarget?.full_name}{" "}
              de la base de données. Les données ne pourront pas être
              récupérées.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950">
            <p className="text-sm text-red-800 dark:text-red-200">
              ⚠️ Cette action est irréversible.
            </p>
            <p className="mt-1 text-xs text-red-700 dark:text-red-300">
              Vérifiez bien le compte: <span className="font-semibold">{deleteTargetLabel}</span>
            </p>
          </div>
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Saisissez exactement l'email (ou identifiant) pour confirmer
            </label>
            <Input
              value={deleteConfirmInput}
              onChange={(e) => setDeleteConfirmInput(e.target.value)}
              placeholder={deleteTargetLabel || "Email du compte"}
            />
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
              <Checkbox
                checked={deleteConfirmChecked}
                onCheckedChange={(checked) => setDeleteConfirmChecked(Boolean(checked))}
              />
              J'ai vérifié le bon compte et je confirme la suppression irréversible.
            </label>
          </div>
          <div className="flex gap-2">
            <AlertDialogCancel
              onClick={() => {
                setDeleteConfirmChecked(false);
                setDeleteConfirmInput("");
              }}
            >
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={deleteUser}
              disabled={!isDeleteConfirmationValid || actingUserId === deleteTarget?.id}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Supprimer définitivement
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
