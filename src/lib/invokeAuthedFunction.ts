import { supabase } from "@/integrations/supabase/client";

export async function invokeAuthedFunction<T>(name: string, body?: Record<string, unknown>) {
  const ensureAccessToken = async (forceRefresh = false) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData.session;
    const expiresAtMs = (session?.expires_at ?? 0) * 1000;
    const shouldRefresh = forceRefresh || !session?.access_token || (expiresAtMs > 0 && expiresAtMs <= Date.now() + 30_000);

    if (!shouldRefresh && session?.access_token) {
      return sessionData.session.access_token;
    }

    const { data: refreshedSession, error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError) {
      throw refreshError;
    }

    return refreshedSession.session?.access_token ?? null;
  };

  const accessToken = await ensureAccessToken();

  if (!accessToken) {
    throw new Error("Session expirée: reconnectez-vous pour continuer.");
  }

  const invokeWithToken = async (token: string) => {
    const { data, error } = await supabase.functions.invoke<T>(name, {
      body,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!error) {
      return data;
    }

    const unauthorized = String(error.message ?? "").toLowerCase().includes("unauthorized") || error.context?.status === 401;
    if (!unauthorized) {
      throw error;
    }

    const functionUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`;
    const response = await fetch(functionUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body ?? {}),
    });

    const rawText = await response.text();
    const parsed = rawText ? JSON.parse(rawText) as T | { error?: string } : null;

    if (!response.ok) {
      const fallbackMessage = typeof parsed === "object" && parsed && "error" in parsed && typeof parsed.error === "string"
        ? parsed.error
        : `Edge Function returned ${response.status}`;
      const nextError = new Error(fallbackMessage) as Error & { status?: number };
      nextError.status = response.status;
      throw nextError;
    }

    return parsed as T;
  };

  try {
    return await invokeWithToken(accessToken);
  } catch (error) {
    const unauthorized = error instanceof Error && ((error as Error & { status?: number }).status === 401 || error.message.toLowerCase().includes("unauthorized"));
    if (!unauthorized) {
      throw error;
    }

    const refreshedAccessToken = await ensureAccessToken(true);
    if (!refreshedAccessToken) {
      throw new Error("Session expirée: reconnectez-vous pour continuer.");
    }

    return await invokeWithToken(refreshedAccessToken);
  }
}