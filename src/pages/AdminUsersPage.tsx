import { useAuth } from "@/lib/useAuth";
import { Navigate } from "react-router-dom";
import AdminUserManagement from "@/components/AdminUserManagement";

export default function AdminUsersPage() {
  const { profile, loading } = useAuth();
  const profileRole = profile?.role as unknown as string | undefined;
  const isAdmin =
    profile?.role_text === "admin" ||
    profile?.role_text === "super_admin" ||
    profileRole === "admin" ||
    profileRole === "super_admin";

  if (loading) {
    return <div className="p-6 text-sm text-muted-foreground">Chargement...</div>;
  }

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="space-y-6 p-4 md:p-8">
      <div className="rounded-3xl border border-slate-100 bg-white p-6 text-slate-900 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Gestion Complète des Utilisateurs</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Rôles, profils, BentoScore, sécurité, modération et opérations en masse</p>
      </div>

      <AdminUserManagement />
    </div>
  );
}
