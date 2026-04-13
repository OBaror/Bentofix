import { createContext, useContext } from "react";

export type UserRole = "locataire" | "proprietaire" | "provider";

export interface RoleContextType {
  selectedRole: UserRole;
  setSelectedRole: (role: UserRole) => void;
  availableRoles: UserRole[];
  canSwitchRole: boolean;
  hasLocataireRole: boolean;
  hasProprietaireRole: boolean;
  hasProviderRole: boolean;
}

export const RoleContext = createContext<RoleContextType | undefined>(undefined);

export function useRole() {
  const context = useContext(RoleContext);
  if (!context) {
    throw new Error("useRole must be used within RoleProvider");
  }
  return context;
}
