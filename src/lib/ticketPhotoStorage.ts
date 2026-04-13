import { supabase } from "@/integrations/supabase/client";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";

const TICKET_STORAGE_BUCKETS = ["ticket-attachments", "ticket-photos"] as const;

type UploadTicketPhotoResponse = {
  bucket: string;
  publicUrl: string;
};

function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("Impossible de lire l'image du ticket."));
        return;
      }

      const base64 = result.includes(",") ? result.split(",").pop() ?? "" : result;
      if (!base64) {
        reject(new Error("Impossible d'encoder l'image du ticket."));
        return;
      }

      resolve(base64);
    };

    reader.onerror = () => reject(new Error("Impossible de lire l'image du ticket."));
    reader.readAsDataURL(file);
  });
}

async function uploadTicketPhotoViaFunction(path: string, file: File) {
  const base64 = await readFileAsBase64(file);
  return invokeAuthedFunction<UploadTicketPhotoResponse>("upload-ticket-photo", {
    path,
    contentType: file.type || "image/jpeg",
    base64,
  });
}

export async function uploadTicketPhoto(path: string, file: File) {
  let lastError: Error | null = null;
  const bucketErrors: string[] = [];

  for (const bucket of TICKET_STORAGE_BUCKETS) {
    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, file);

    if (!error) {
      const { data } = supabase.storage.from(bucket).getPublicUrl(path);
      return {
        bucket,
        publicUrl: data.publicUrl,
      };
    }

    lastError = error;
    bucketErrors.push(`${bucket}: ${error.message}`);
  }

  try {
    return await uploadTicketPhotoViaFunction(path, file);
  } catch (fallbackError) {
    lastError = fallbackError instanceof Error ? fallbackError : new Error("Impossible d'uploader la photo du ticket.");
    bucketErrors.push(`edge-function: ${lastError.message}`);
  }

  if (bucketErrors.some((message) => message.toLowerCase().includes("bucket not found"))) {
    throw new Error(
      "Bucket photo introuvable sur Supabase. Appliquez la migration storage de self-heal puis réessayez. Détail: " + bucketErrors.join(" | "),
    );
  }

  if (bucketErrors.some((message) => message.toLowerCase().includes("row-level security policy"))) {
    throw new Error(
      "Upload photo bloqué par Supabase Storage RLS. Les buckets existent, mais la policy INSERT sur storage.objects n'est pas appliquée pour ticket-attachments / ticket-photos. Appliquez la migration storage de self-heal sur la base distante. Détail: " + bucketErrors.join(" | "),
    );
  }

  throw lastError ?? new Error("Impossible d'uploader la photo du ticket.");
}