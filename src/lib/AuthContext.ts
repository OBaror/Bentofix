import { createContext } from "react";
import { Session, User } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type AppRole = Database["public"]["Enums"]["app_role"];
type SubscriptionTier = Database["public"]["Enums"]["subscription_tier"];

export interface UserProfile {
  full_name: string | null;
  role: AppRole;
  role_text?: string | null;
  status?: "active" | "suspended" | "pending_verification";
  suspended_until?: string | null;
  suspension_message?: string | null;
  property_id?: string | null;
  owner_id?: string | null;
  subscription_tier?: SubscriptionTier | null;
  phone?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  business_name?: string | null;
  company_name?: string | null;
  skills?: string[] | null;
  bento_score?: number | null;
  document_status?: string | null;
}

export interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  profile: null,
  loading: true,
  signOut: async () => {},
  refreshProfile: async () => {},
});
