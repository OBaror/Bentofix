import { useEffect, useMemo, useState } from "react";
import { Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

type ReviewDraft = {
  rating: number;
  comment: string | null;
};

export type EligibleReviewProperty = {
  property_id: string;
  title: string | null;
  address: string | null;
  existing_review: ReviewDraft | null;
};

type OwnerReviewFormProps = {
  ownerName: string;
  eligibleProperties: EligibleReviewProperty[];
  onSubmitted?: () => void;
};

function impactLabel(rating: number) {
  if (rating === 5) return "+10 BentoScore";
  if (rating === 4) return "+5 BentoScore";
  if (rating === 3) return "0 BentoScore";
  if (rating === 2) return "-10 BentoScore";
  return "-20 BentoScore";
}

export function OwnerReviewForm({ ownerName, eligibleProperties, onSubmitted }: OwnerReviewFormProps) {
  const [selectedPropertyId, setSelectedPropertyId] = useState(eligibleProperties[0]?.property_id ?? "");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedProperty = useMemo(
    () => eligibleProperties.find((item) => item.property_id === selectedPropertyId) ?? null,
    [eligibleProperties, selectedPropertyId],
  );

  useEffect(() => {
    if (!eligibleProperties.some((item) => item.property_id === selectedPropertyId)) {
      setSelectedPropertyId(eligibleProperties[0]?.property_id ?? "");
    }
  }, [eligibleProperties, selectedPropertyId]);

  useEffect(() => {
    if (!selectedProperty) return;
    setRating(selectedProperty.existing_review?.rating ?? 5);
    setComment(selectedProperty.existing_review?.comment ?? "");
  }, [selectedProperty]);

  const handleSubmit = async () => {
    if (!selectedPropertyId) return;

    try {
      setSubmitting(true);

      const { error } = await (supabase as unknown as {
        from: (table: string) => {
          upsert: (values: Record<string, unknown>, options: { onConflict: string }) => Promise<{ error: { message: string } | null }>;
        };
      })
        .from("reviews")
        .upsert(
          {
            property_id: selectedPropertyId,
            tenant_id: (await supabase.auth.getUser()).data.user?.id,
            rating,
            comment: comment.trim() || null,
          },
          { onConflict: "property_id,tenant_id" },
        );

      if (error) {
        throw new Error(error.message);
      }

      toast.success("Votre avis a été enregistré.");
      onSubmitted?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible d'enregistrer votre avis.";
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="rounded-3xl border border-slate-200">
      <CardHeader>
        <CardTitle className="text-base font-semibold text-slate-900">Noter {ownerName}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {eligibleProperties.length > 1 ? (
          <div className="space-y-2">
            <Label htmlFor="review-property">Bien concerné</Label>
            <select
              id="review-property"
              value={selectedPropertyId}
              onChange={(event) => setSelectedPropertyId(event.target.value)}
              className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-slate-400"
            >
              {eligibleProperties.map((property) => (
                <option key={property.property_id} value={property.property_id}>
                  {property.title || "Bien sans titre"}
                </option>
              ))}
            </select>
          </div>
        ) : selectedProperty ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">{selectedProperty.title || "Bien sans titre"}</p>
            {selectedProperty.address ? <p className="mt-1 text-xs text-slate-500">{selectedProperty.address}</p> : null}
          </div>
        ) : null}

        <div className="space-y-2">
          <Label>Votre note</Label>
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((value) => {
              const active = value <= rating;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => setRating(value)}
                  className={`rounded-full p-2 transition ${active ? "bg-amber-100 text-amber-500" : "bg-slate-100 text-slate-400 hover:bg-slate-200"}`}
                  aria-label={`Noter ${value} sur 5`}
                >
                  <Star className={`h-5 w-5 ${active ? "fill-current" : ""}`} />
                </button>
              );
            })}
            <span className="ml-2 text-sm font-medium text-slate-700">{impactLabel(rating)}</span>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="review-comment">Commentaire</Label>
          <Textarea
            id="review-comment"
            rows={4}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Décrivez votre expérience avec ce propriétaire."
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <span>Seuls les locataires avec un bail actif ou terminé peuvent déposer un avis.</span>
          <Button type="button" onClick={() => void handleSubmit()} disabled={submitting || !selectedPropertyId}>
            {submitting ? "Enregistrement..." : selectedProperty?.existing_review ? "Mettre à jour" : "Publier l'avis"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}