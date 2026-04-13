import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const TICKET_STORAGE_BUCKETS = ["ticket-attachments", "ticket-photos"] as const;
const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024;

const buildCorsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin ?? "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

type UploadTicketPhotoPayload = {
  path?: string;
  contentType?: string;
  base64?: string;
};

function decodeBase64(base64: string) {
  const normalized = base64.includes(",") ? base64.split(",").pop() ?? "" : base64;
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req.headers.get("origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders, status: 200 });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 405,
    });
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new Error("No authorization header");
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      throw new Error("Invalid authorization token");
    }

    const { data: userData, error: userError } = await supabaseClient.auth.getUser(token);
    if (userError) {
      throw new Error(`Auth error: ${userError.message}`);
    }

    if (!userData.user?.id) {
      throw new Error("User not authenticated");
    }

    const payload = (await req.json()) as UploadTicketPhotoPayload;
    const path = payload.path?.trim();
    const contentType = payload.contentType?.trim() || "image/jpeg";
    const base64 = payload.base64?.trim();

    if (!path || !base64) {
      return new Response(JSON.stringify({ error: "Missing upload payload" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    }

    if (!path.startsWith(`${userData.user.id}/`)) {
      return new Response(JSON.stringify({ error: "Invalid storage path" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 403,
      });
    }

    const bytes = decodeBase64(base64);
    if (bytes.byteLength > MAX_UPLOAD_SIZE_BYTES) {
      return new Response(JSON.stringify({ error: "Image too large" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 413,
      });
    }

    const bucketErrors: string[] = [];

    for (const bucket of TICKET_STORAGE_BUCKETS) {
      const { error } = await supabaseClient.storage
        .from(bucket)
        .upload(path, bytes, {
          contentType,
          upsert: false,
        });

      if (!error) {
        const { data } = supabaseClient.storage.from(bucket).getPublicUrl(path);
        return new Response(JSON.stringify({ bucket, publicUrl: data.publicUrl }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        });
      }

      bucketErrors.push(`${bucket}: ${error.message}`);
    }

    return new Response(JSON.stringify({ error: bucketErrors.join(" | ") || "Upload failed" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});