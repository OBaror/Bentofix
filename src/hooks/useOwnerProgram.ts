import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";

const OWNER_PROGRAM_STORAGE_KEY = "bentofix_owner_program_enabled";

export function useOwnerProgram() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [propertyCount, setPropertyCount] = useState(() => {
    const saved = localStorage.getItem(OWNER_PROGRAM_STORAGE_KEY);
    return saved === "1" ? 1 : 0;
  });
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      if (!user?.id) {
        if (mounted) {
          setPropertyCount(0);
          setLastError(null);
          setLoading(false);
        }
        return;
      }

      if (mounted) setLoading(true);
      const { count, error } = await supabase
        .from("properties")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", user.id);

      if (error) {
        if (mounted) {
          // Keep last known valid state to avoid temporary role deactivation.
          setLastError(error.message);
          setLoading(false);
        }
      } else {
        if (mounted) {
          const nextCount = count ?? 0;
          setPropertyCount(nextCount);
          setLastError(null);
          localStorage.setItem(OWNER_PROGRAM_STORAGE_KEY, nextCount > 0 ? "1" : "0");
          setLoading(false);
        }
      }
    };

    void load();

    const onOwnerProgramUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<{ count?: number }>;
      const nextCount = Number(customEvent.detail?.count ?? 0);
      if (!Number.isFinite(nextCount)) return;
      setPropertyCount((prev) => Math.max(prev, nextCount));
      localStorage.setItem(OWNER_PROGRAM_STORAGE_KEY, nextCount > 0 ? "1" : "0");
    };

    window.addEventListener("owner-program-updated", onOwnerProgramUpdated as EventListener);

    const channel = user?.id
      ? supabase
          .channel(`owner-program:${user.id}`)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "properties", filter: `owner_id=eq.${user.id}` },
            () => {
              void load();
            },
          )
          .subscribe()
      : null;

    return () => {
      mounted = false;
      window.removeEventListener("owner-program-updated", onOwnerProgramUpdated as EventListener);
      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [user?.id]);

  return {
    loading,
    propertyCount,
    lastError,
    ownerProgramEnabled: propertyCount > 0,
  };
}
