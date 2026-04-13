declare const Deno: {
  env: {
    get: (key: string) => string | undefined;
  };
};

// @ts-expect-error Loaded by Deno runtime for Supabase Edge Functions.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
// @ts-expect-error Loaded by Deno runtime for Supabase Edge Functions.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

type Payload = {
  action?: "set_test_password" | "send_reset_link" | "classify_users" | "list_users" | "delete_user" | "update_user_controls";
  targetUserId?: string;
  targetUserIds?: string[];
  newPassword?: string;
  redirectTo?: string;
  status?: "active" | "suspended" | "pending_verification" | null;
  kycVerified?: boolean | null;
  suspendedUntil?: string | null;
  suspensionMessage?: string | null;
};

const buildCorsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin ?? "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

const isTestAccountEmail = (email: string) => {
  const localPart = email.split("@")[0]?.toLowerCase() ?? "";
  return localPart.startsWith("demo-") || localPart.startsWith("test.");
};

const normalizeAdminRole = (actor: {
  app_metadata?: Record<string, unknown>;
  raw_app_meta_data?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
} | null | undefined) => {
  const role =
    actor?.raw_app_meta_data?.role
    ?? actor?.app_metadata?.role
    ?? actor?.user_metadata?.role;

  return typeof role === "string" ? role.toLowerCase() : "";
};

serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req.headers.get("origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders, status: 200 });
  }

  const supabaseAdmin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );

  try {
    if (req.method !== "POST") {
      throw new Error("Method not allowed");
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new Error("No authorization header");
    }

    const token = authHeader.replace("Bearer ", "");
    const {
      data: { user: actor },
      error: actorErr,
    } = await supabaseAdmin.auth.getUser(token);

    if (actorErr || !actor) {
      throw new Error(`Auth error: ${actorErr?.message ?? "unknown"}`);
    }

    const { data: actorProfile, error: actorProfileErr } = await supabaseAdmin
      .from("profiles")
      .select("id, user_id, role, role_text")
      .or(`id.eq.${actor.id},user_id.eq.${actor.id}`)
      .limit(1)
      .maybeSingle();

    if (actorProfileErr) {
      throw new Error(`Profile check failed: ${actorProfileErr.message}`);
    }

    const actorMetadataRole = normalizeAdminRole(actor);
    const isAdmin =
      actorMetadataRole === "admin" ||
      actorMetadataRole === "super_admin" ||
      (actorProfile?.role_text ?? "") === "admin" ||
      (actorProfile?.role_text ?? "") === "super_admin" ||
      String(actorProfile?.role ?? "") === "admin";

    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 403,
      });
    }

    const payload = (await req.json()) as Payload;
    const action = payload.action;
    const targetUserId = payload.targetUserId;

    if (!action) {
      throw new Error("Missing action");
    }

    if (action === "classify_users") {
      const ids = (payload.targetUserIds ?? []).filter(Boolean);
      const uniqueIds = Array.from(new Set(ids));

      const types: Record<string, "test" | "real"> = {};

      for (const id of uniqueIds) {
        const { data: targetData, error: targetErr } = await supabaseAdmin.auth.admin.getUserById(id);
        if (targetErr || !targetData?.user?.email) {
          continue;
        }
        types[id] = isTestAccountEmail(targetData.user.email) ? "test" : "real";
      }

      return new Response(JSON.stringify({ success: true, types }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    if (action === "list_users") {
      const { data: usersData, error: usersErr } = await supabaseAdmin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });

      if (usersErr) {
        throw new Error(usersErr.message);
      }

      const users = (usersData?.users ?? []).map((u: {
        id: string;
        email?: string | null;
        user_metadata?: Record<string, unknown>;
        created_at?: string;
        email_confirmed_at?: string | null;
      }) => ({
        id: u.id,
        email: u.email ?? null,
        full_name: typeof u.user_metadata?.full_name === "string" ? u.user_metadata.full_name : null,
        status: typeof u.user_metadata?.status === "string" ? u.user_metadata.status : null,
        kyc_verified: typeof u.user_metadata?.kyc_verified === "boolean" ? u.user_metadata.kyc_verified : null,
        suspended_until: typeof u.user_metadata?.suspended_until === "string" ? u.user_metadata.suspended_until : null,
        suspension_message: typeof u.user_metadata?.suspension_message === "string" ? u.user_metadata.suspension_message : null,
        bento_score: typeof u.user_metadata?.bento_score === "number" ? u.user_metadata.bento_score : null,
        created_at: u.created_at,
        email_confirmed_at: u.email_confirmed_at,
      }));

      return new Response(JSON.stringify({ success: true, users }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    if (!targetUserId) {
      throw new Error("Missing targetUserId");
    }

    if (action === "delete_user") {
      if (targetUserId === actor.id) {
        throw new Error("Vous ne pouvez pas supprimer votre propre compte admin.");
      }

      const { error: deleteErr } = await supabaseAdmin.auth.admin.deleteUser(targetUserId);
      if (deleteErr) {
        throw new Error(deleteErr.message);
      }

      return new Response(JSON.stringify({ success: true, mode: "user_deleted" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    const { data: targetData, error: targetErr } = await supabaseAdmin.auth.admin.getUserById(targetUserId);
    if (targetErr || !targetData?.user?.email) {
      throw new Error(targetErr?.message ?? "Target user not found");
    }

    if (action === "update_user_controls") {
      const status = payload.status ?? null;
      const kycVerified = payload.kycVerified ?? null;
      const suspendedUntil = payload.suspendedUntil ?? null;
      const suspensionMessage = payload.suspensionMessage ?? null;

      const existingMetadata = (targetData?.user?.user_metadata ?? {}) as Record<string, unknown>;
      const nextMetadata: Record<string, unknown> = {
        ...existingMetadata,
      };

      if (status !== null) {
        nextMetadata.status = status;
      }
      if (kycVerified !== null) {
        nextMetadata.kyc_verified = kycVerified;
      }

      if (status === "active") {
        nextMetadata.suspended_until = null;
        nextMetadata.suspension_message = null;
      } else {
        if (suspendedUntil !== null) {
          nextMetadata.suspended_until = suspendedUntil;
        }
        if (suspensionMessage !== null) {
          nextMetadata.suspension_message = suspensionMessage;
        }
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        user_metadata: nextMetadata,
      });

      if (updateErr) {
        throw new Error(updateErr.message);
      }

      return new Response(JSON.stringify({
        success: true,
        mode: "user_controls_updated",
        user: {
          id: targetUserId,
          status: nextMetadata.status ?? null,
          kyc_verified: nextMetadata.kyc_verified ?? null,
          suspended_until: nextMetadata.suspended_until ?? null,
          suspension_message: nextMetadata.suspension_message ?? null,
        },
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    const targetEmail = targetData.user.email;
    const isTest = isTestAccountEmail(targetEmail);

    if (action === "set_test_password") {
      const newPassword = payload.newPassword ?? "";
      if (!isTest) {
        throw new Error("Action réservée aux comptes test/demo.");
      }
      if (newPassword.length < 8) {
        throw new Error("Password too short (8 min).");
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        password: newPassword,
        email_confirm: true,
      });

      if (updateErr) {
        throw new Error(updateErr.message);
      }

      return new Response(JSON.stringify({ success: true, mode: "test_password_updated" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    if (action === "send_reset_link") {
      if (isTest) {
        throw new Error("Les comptes test/demo doivent être modifiés depuis l'admin (pas de lien reset).");
      }

      const { error: resetErr } = await supabaseAdmin.auth.resetPasswordForEmail(targetEmail, {
        redirectTo: payload.redirectTo,
      });

      if (resetErr) {
        throw new Error(resetErr.message);
      }

      return new Response(JSON.stringify({ success: true, mode: "reset_link_sent" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    throw new Error("Unsupported action");
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
