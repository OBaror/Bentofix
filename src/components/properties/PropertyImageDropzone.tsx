import { useRef, useState } from "react";
import { UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

type Props = {
  ownerId: string;
  value: string[];
  onChange: (urls: string[]) => void;
};

async function resizeImage(file: File, maxSide = 1600, quality = 0.84): Promise<Blob> {
  const imageBitmap = await createImageBitmap(file);
  const ratio = imageBitmap.width / imageBitmap.height;

  let targetWidth = imageBitmap.width;
  let targetHeight = imageBitmap.height;

  if (Math.max(targetWidth, targetHeight) > maxSide) {
    if (ratio >= 1) {
      targetWidth = maxSide;
      targetHeight = Math.round(maxSide / ratio);
    } else {
      targetHeight = maxSide;
      targetWidth = Math.round(maxSide * ratio);
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponible");

  ctx.drawImage(imageBitmap, 0, 0, targetWidth, targetHeight);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Compression image echouee"));
        return;
      }
      resolve(blob);
    }, "image/jpeg", quality);
  });
}

export default function PropertyImageDropzone({ ownerId, value, onChange }: Props) {
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const uploadFiles = async (files: FileList | File[]) => {
    if (!files.length) return;
    setUploading(true);

    const appended: string[] = [];

    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) continue;

      const compressed = await resizeImage(file);
      const filePath = `${ownerId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from("property-images")
        .upload(filePath, compressed, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (uploadError) {
        // Continue with other files if one fails.
        continue;
      }

      const { data } = supabase.storage.from("property-images").getPublicUrl(filePath);
      if (data?.publicUrl) {
        appended.push(data.publicUrl);
      }
    }

    onChange([...value, ...appended]);
    setUploading(false);
  };

  const removeImage = (url: string) => {
    onChange(value.filter((candidate) => candidate !== url));
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          void uploadFiles(event.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition ${
          isDragging ? "border-sky-500 bg-sky-50" : "border-slate-300 bg-slate-50 hover:bg-slate-100"
        }`}
      >
        <UploadCloud className="mx-auto h-7 w-7 text-slate-500" />
        <p className="mt-2 text-sm font-medium text-slate-700">
          {uploading ? "Upload en cours..." : "Glisser-deposer vos images ou cliquer"}
        </p>
        <p className="text-xs text-slate-500">JPEG optimise automatiquement cote client</p>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(event) => {
            if (!event.target.files) return;
            void uploadFiles(event.target.files);
          }}
        />
      </div>

      {value.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {value.map((url) => (
            <div key={url} className="relative overflow-hidden rounded-xl border border-slate-200">
              <img src={url} alt="Photo bien" className="h-28 w-full object-cover" />
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="absolute right-1 top-1 h-7 w-7 rounded-full bg-white/90"
                onClick={(event) => {
                  event.stopPropagation();
                  removeImage(url);
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
