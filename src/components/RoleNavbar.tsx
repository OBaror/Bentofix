import { useRole } from "@/lib/useRole";
import { Button } from "@/components/ui/button";
import { Home, User, ArrowRightLeft, Wrench } from "lucide-react";
import { useAuth } from "@/lib/useAuth";

export function RoleNavbar() {
  const { selectedRole, setSelectedRole, availableRoles, canSwitchRole } = useRole();
  const { profile } = useAuth();

  if (!profile || !canSwitchRole) {
    return null;
  }

  const roleLabels = {
    locataire: "Compte Locataire",
    proprietaire: "Compte Propriétaire",
    provider: "Compte Prestataire",
  } as const;
  const nextRole = availableRoles[(availableRoles.indexOf(selectedRole) + 1) % availableRoles.length];

  return (
    <div className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-4 py-4 md:px-8">
        <div className="flex items-center gap-3">
          <div className="flex gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-1">
            <button
              onClick={() => setSelectedRole("proprietaire")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                selectedRole === "proprietaire"
                  ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="flex items-center gap-2">
                <Home className="h-4 w-4" />
                Compte Propriétaire
              </span>
            </button>

            {availableRoles.includes("provider") ? (
              <button
                onClick={() => setSelectedRole("provider")}
                className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                  selectedRole === "provider"
                    ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Wrench className="h-4 w-4" />
                  Compte Prestataire
                </span>
              </button>
            ) : null}

            <button
              onClick={() => setSelectedRole("locataire")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                selectedRole === "locataire"
                  ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="flex items-center gap-2">
                <User className="h-4 w-4" />
                Compte Locataire
              </span>
            </button>
          </div>
        </div>

        <div>
          <Button
            size="lg"
            onClick={() => setSelectedRole(nextRole)}
            className="rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-lg hover:from-blue-700 hover:to-blue-800 font-semibold"
          >
            <ArrowRightLeft className="mr-2 h-4 w-4" />
            Basculer vers {roleLabels[nextRole]}
          </Button>
        </div>
      </div>
    </div>
  );
}
