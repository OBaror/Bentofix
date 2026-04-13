import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Building2, MapPin, ShieldAlert, Star, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BentoScoreSummary } from "@/components/BentoScoreSummary";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { toast } from "sonner";

type PropertyDetail = {
  id: string;
  owner_id: string;
  title: string | null;
  formatted_address: string | null;
  address: string | null;
  city: string | null;
  monthly_rent: number | null;
  surface: number | null;
  description: string | null;
  equipments: string[];
  images: string[];
  units: number | null;
  latitude: number | null;
  longitude: number | null;
  owner_full_name?: string | null;
  owner_bento_score?: number | null;
};

type PropertyReview = {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
};

export default function TenantPropertyDetailPage() {
  const { propertyId } = useParams<{ propertyId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [property, setProperty] = useState<PropertyDetail | null>(null);
  const [reviews, setReviews] = useState<PropertyReview[]>([]);
  const [propertyLocked, setPropertyLocked] = useState(false);

  const loadProperty = useCallback(async () => {
    if (!propertyId) return;

    const [propertyRes, reviewRes] = await Promise.all([
      (supabase as any)
        .from("properties")
        .select("id, owner_id, title, formatted_address, address, city, monthly_rent, surface, description, equipments, images, units, latitude, longitude")
        .eq("id", propertyId)
        .maybeSingle(),
      (supabase as any).rpc("get_property_public_reviews", { p_property_id: propertyId }),
    ]);

    if (propertyRes.error) {
      toast.error("Impossible de charger ce bien: " + propertyRes.error.message);
      setLoading(false);
      return;
    }

    const next = (propertyRes.data as PropertyDetail | null) ?? null;
    if (next) {
      next.images = next.images ?? [];
      next.equipments = next.equipments ?? [];

      if (next.owner_id) {
        const { data: ownerData } = await (supabase as any)
          .from("profiles")
          .select("full_name, bento_score")
          .eq("id", next.owner_id)
          .maybeSingle();

        if (ownerData) {
          next.owner_full_name = ownerData.full_name;
          next.owner_bento_score = ownerData.bento_score ?? null;
        }
      }

      const leaseRes = await (supabase as any)
        .from("applications")
        .select("id, lease_end_date")
        .eq("property_id", next.id)
        .in("status", ["fully_accepted", "lease_signed"])
        .order("created_at", { ascending: false })
        .limit(1);

      if (!leaseRes.error && leaseRes.data?.length > 0) {
        const activeLease = leaseRes.data[0] as { lease_end_date: string | null };
        setPropertyLocked(!activeLease.lease_end_date);
      } else {
        setPropertyLocked(false);
      }
    }

    if (!reviewRes.error) {
      setReviews(((reviewRes.data ?? []) as PropertyReview[]).filter((review) => Boolean(review.comment) || Number.isFinite(review.rating)));
    } else {
      setReviews([]);
    }

    setProperty(next);
    setLoading(false);
  }, [propertyId]);

  useEffect(() => {
    void loadProperty();
  }, [loadProperty]);

  const averageRating = reviews.length > 0
    ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
    : null;

  const propertyAddressLabel = property?.formatted_address || property?.address || property?.city || "Adresse non renseignée";
  const mapQuery = useMemo(() => {
    if (!property) return "";
    if (property.latitude != null && property.longitude != null) {
      return `${property.latitude},${property.longitude}`;
    }
    return propertyAddressLabel;
  }, [property, propertyAddressLabel]);

  if (loading) {
    return (
      <div className="p-8">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-100" />
      </div>
    );
  }

  if (!property) {
    return (
      <section className="p-8">
        <Card className="rounded-3xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
          Bien introuvable.
          <div>
            <Button className="mt-4 rounded-xl" variant="outline" onClick={() => navigate("/marketplace")}>Retour marketplace</Button>
          </div>
        </Card>
      </section>
    );
  }

  const isOwnProperty = property.owner_id === user?.id;
  const canApply = !isOwnProperty && !propertyLocked;

  return (
    <section className="space-y-6 p-4 md:p-8">
      <button
        onClick={() => navigate("/marketplace")}
        className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Retour marketplace
      </button>

      <Card className="overflow-hidden rounded-3xl border-0 bg-[radial-gradient(140%_140%_at_8%_8%,#dbeafe_0%,#f8fafc_52%)] p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <Carousel opts={{ loop: true }} className="w-full">
              <CarouselContent>
                {(property.images.length > 0 ? property.images : [""]).map((url, index) => (
                  <CarouselItem key={`${url}-${index}`}>
                    <div className="h-64 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                      {url ? (
                        <img src={url} alt={`Photo ${index + 1}`} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-slate-400">
                          <Building2 className="h-10 w-10" />
                        </div>
                      )}
                    </div>
                  </CarouselItem>
                ))}
              </CarouselContent>
              <CarouselPrevious className="left-3 top-1/2 -translate-y-1/2" />
              <CarouselNext className="right-3 top-1/2 -translate-y-1/2" />
            </Carousel>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold text-slate-900">{property.title || "Bien sans titre"}</h1>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                  <MapPin className="h-4 w-4" />
                  {propertyAddressLabel}
                </p>
              </div>

              <Button
                type="button"
                className="rounded-xl bg-slate-900 text-white hover:bg-slate-800"
                disabled={!canApply}
                onClick={() => navigate(`/properties/${property.id}/apply`)}
              >
                Déposer ma candidature
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
              <Badge className="rounded-full bg-slate-100 text-slate-700">{property.monthly_rent ? `${Number(property.monthly_rent).toFixed(0)} EUR/mois` : "Prix sur demande"}</Badge>
              <Badge className="rounded-full bg-slate-100 text-slate-700">{property.surface ? `${property.surface} m2` : "Surface n/a"}</Badge>
              <Badge className="rounded-full bg-slate-100 text-slate-700">{property.units ?? 1} unité(s)</Badge>
              {averageRating ? (
                <Badge className="rounded-full bg-amber-100 text-amber-800">
                  <Star className="mr-1 h-3.5 w-3.5 fill-current" />
                  {averageRating.toFixed(1)}/5 sur {reviews.length} avis
                </Badge>
              ) : null}
            </div>

            {isOwnProperty ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                Vous êtes le propriétaire de ce bien. La candidature n'est pas disponible sur votre propre annonce.
              </div>
            ) : null}

            {!isOwnProperty && propertyLocked ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                Ce bien n'accepte pas de nouvelle candidature pour le moment.
              </div>
            ) : null}

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Description</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                {property.description || "Aucune description détaillée pour le moment."}
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Equipements</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(property.equipments.length > 0 ? property.equipments : ["Aucun équipement déclaré"]).map((equipment) => (
                  <Badge key={equipment} variant="outline" className="rounded-full">{equipment}</Badge>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-0 shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">Localisation du bien</h2>
          <p className="mt-1 text-sm text-slate-500">Adresse confirmée depuis la fiche annonce.</p>
        </div>
        <div className="h-72">
          <iframe
            title="Carte interactive du bien"
            className="h-full w-full"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=15&output=embed`}
          />
        </div>
      </Card>

      <Card className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
            <User className="h-6 w-6 text-slate-600" />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-slate-900">Propriétaire du bien</h2>
            {property.owner_full_name ? (
              <p className="mt-2 text-sm font-medium text-slate-700">{property.owner_full_name}</p>
            ) : null}
            <BentoScoreSummary
              score={property.owner_bento_score}
              label="BentoScore proprietaire"
              subtitle="Visible avant toute candidature"
              className="mt-4"
            />
            <Button
              variant="outline"
              className="mt-4 rounded-xl"
              onClick={() => navigate(`/u/${property.owner_id}`)}
            >
              Voir le profil complet
            </Button>
          </div>
        </div>
      </Card>

      <Card className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Avis sur le bien</h2>
            <p className="mt-1 text-sm text-slate-500">Retours visibles sur les interventions et expériences déjà liées à ce bien.</p>
          </div>
          {averageRating ? (
            <div className="rounded-2xl bg-amber-50 px-4 py-2 text-right text-amber-900">
              <div className="text-sm font-semibold">{averageRating.toFixed(1)}/5</div>
              <div className="text-xs">{reviews.length} avis</div>
            </div>
          ) : null}
        </div>

        {reviews.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-300 p-5 text-sm text-slate-500">
            Aucun avis publié pour ce bien pour le moment.
          </div>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {reviews.map((review) => (
              <div key={review.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1 text-amber-500">
                    {Array.from({ length: 5 }).map((_, index) => (
                      <Star
                        key={`${review.id}-${index}`}
                        className={`h-4 w-4 ${index < review.rating ? "fill-current" : "text-slate-300"}`}
                      />
                    ))}
                  </div>
                  <span className="text-xs text-slate-500">
                    {new Date(review.created_at).toLocaleDateString("fr-FR")}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-700">
                  {review.comment || "Avis sans commentaire."}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}