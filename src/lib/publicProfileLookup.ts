import { supabase } from "@/integrations/supabase/client";

type QueryResult<T> = {
  data: T | null;
  error: { code?: string; message?: string; hint?: string | null; details?: string | null } | null;
};

function isMissingColumnError(error: QueryResult<unknown>["error"], columnName: "id" | "user_id") {
  const combined = `${error?.message ?? ""} ${error?.hint ?? ""} ${error?.details ?? ""}`.toLowerCase();
  return combined.includes(columnName) && (combined.includes("column") || combined.includes("schema cache") || error?.code === "42703");
}

export async function fetchProfileByUserIdentifier<T = Record<string, unknown>>(
  userIdentifier: string,
  selectClause = "*",
): Promise<QueryResult<T>> {
  const byId = await supabase
    .from("profiles")
    .select(selectClause)
    .eq("id", userIdentifier)
    .maybeSingle();

  if (!byId.error) {
    return {
      data: (byId.data as T | null) ?? null,
      error: null,
    };
  }

  const byUserId = await supabase
    .from("profiles")
    .select(selectClause)
    .eq("user_id", userIdentifier)
    .maybeSingle();

  if (!byUserId.error) {
    return {
      data: (byUserId.data as T | null) ?? null,
      error: null,
    };
  }

  if (!isMissingColumnError(byId.error, "id") && !isMissingColumnError(byUserId.error, "user_id")) {
    return {
      data: null,
      error: byUserId.error,
    };
  }

  return {
    data: null,
    error: byId.error,
  };
}