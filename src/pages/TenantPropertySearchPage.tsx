import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, MapPin, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BentoScoreSummary } from "@/components/BentoScoreSummary";
import { toast } from "sonner";
import { useAuth } from "@/lib/useAuth";

type RentalProperty = {
  id: string;
  owner_id: string;
  title: string | null;
  city: string | null;
  formatted_address: string | null;
  address: string | null;
  monthly_rent: number | null;
  images: string[];
  units: number | null;
  occupied_units: number | null;
  surface: number | null;
  availableFrom?: string | null;
  hasOpenEndedLease?: boolean;
  owner_full_name?: string | null;
  owner_bento_score?: number | null;
};

type ActiveApplication = {
  property_id: string;
  lease_end_date: string | null;
  status: string;
};

type LeaseAvailabilityState = {
  nextAvailableFrom: string | null;
  hasOpenEndedLease: boolean;
  activeLeaseCount: number;
};

function formatAvailabilityDate(value: string | null | undefined) {
  if (!value) return null;
  return new Date(value).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function TenantPropertySearchPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [query, setQuery] = useState("");
  const [desiredMoveInDate, setDesiredMoveInDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [properties, setProperties] = useState<RentalProperty[]>([]);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);

      const [propertyRes, applicationsRes] = await Promise.all([
        (supabase as any)
          .from("properties")
          .select("id, owner_id, title, city, formatted_address, address, monthly_rent, images, units, occupied_units, surface")
          .order("created_at", { ascending: false }),
        (supabase as any)
          .from("applications")
          .select("property_id, lease_end_date, status")
          .in("status", ["fully_accepted", "lease_signed"]),
      ]);

      if (propertyRes.error) {
        toast.error("Impossible de charger les biens: " + propertyRes.error.message);
        setProperties([]);
      } else {
        const propertyRows = (propertyRes.data ?? []) as RentalProperty[];
        const ownerIds = Array.from(new Set(propertyRows.map((row) => row.owner_id).filter(Boolean)));
        const ownerProfilesRes = ownerIds.length > 0
          ? await (supabase as any)
              .from("profiles")
              .select("id, full_name, bento_score")
              .in("id", ownerIds)
          : { data: [], error: null };

        if (ownerProfilesRes.error) {
          toast.error("Impossible de charger les BentoScores proprietaires: " + ownerProfilesRes.error.message);
        }

        const ownerProfilesById = new Map<string, { full_name: string | null; bento_score: number | null }>();
        for (const ownerProfile of (ownerProfilesRes.data ?? []) as Array<{ id: string; full_name: string | null; bento_score: number | null }>) {
          ownerProfilesById.set(ownerProfile.id, {
            full_name: ownerProfile.full_name,
            bento_score: ownerProfile.bento_score,
          });
        }

        const applications = ((applicationsRes.data ?? []) as ActiveApplication[]).reduce<Record<string, LeaseAvailabilityState>>((accumulator, application) => {
          const current = accumulator[application.property_id] ?? { nextAvailableFrom: null, hasOpenEndedLease: false, activeLeaseCount: 0 };
          current.activeLeaseCount += 1;
          if (!application.lease_end_date) {
            current.hasOpenEndedLease = true;
          } else if (!current.nextAvailableFrom || application.lease_end_date < current.nextAvailableFrom) {
            current.nextAvailableFrom = application.lease_end_date;
          }
          accumulator[application.property_id] = current;
          return accumulator;
        }, {});

        setProperties(propertyRows.map((row) => {
          const totalUnits = row.units ?? 1;
          const leaseState = applications[row.id];
          const occupiedUnits = Math.max(row.occupied_units ?? 0, leaseState?.activeLeaseCount ?? 0);
          const availableNow = occupiedUnits < totalUnits;
          const ownerProfile = ownerProfilesById.get(row.owner_id);

          return {
            ...row,
            images: row.images ?? [],
            units: totalUnits,
            occupied_units: occupiedUnits,
            availableFrom: availableNow ? null : leaseState?.nextAvailableFrom ?? null,
            hasOpenEndedLease: availableNow ? false : leaseState?.hasOpenEndedLease ?? false,
            owner_full_name: ownerProfile?.full_name ?? null,
            owner_bento_score: ownerProfile?.bento_score ?? null,
          };
        }));
      }

      setLoading(false);
    };

    void loadData();
  }, []);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const queryFiltered = normalized
      ? properties.filter((property) => {
          const haystack = [property.title, property.city, property.formatted_address, property.address]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(normalized);
        })
      : properties;

    if (!desiredMoveInDate) return queryFiltered;

    return queryFiltered.filter((property) => {
      const totalUnits = property.units ?? 1;
      const occupiedUnits = property.occupied_units ?? 0;
      if (occupiedUnits < totalUnits) {
        return true;
      }
      if (!property.availableFrom) {
        return false;
      }
      return property.availableFrom <= desiredMoveInDate;
    });
  }, [desiredMoveInDate, properties, query]);

  const availableNowCount = useMemo(
    () => filtered.filter((property) => (property.occupied_units ?? 0) < (property.units ?? 1)).length,
    [filtered],
  );

  const futureAvailabilityCount = useMemo(
    () => filtered.filter((property) => (property.occupied_units ?? 0) >= (property.units ?? 1) && property.availableFrom).length,
    [filtered],
  );

  return (
    <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
      <Card className="rounded-3xl border border-amber-200/50 bg-[radial-gradient(120%_120%_at_10%_10%,#fde68a_0%,#fef3c7_22%,#f8fafc_100%)] p-6 shadow-sm dark:border-amber-500/20 dark:bg-[radial-gradient(120%_120%_at_10%_10%,#2a1d08_0%,#14110b_36%,#0a1019_100%)]">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">Marketplace Locataire</p>
        <h1 className="mt-2 text-3xl font-semibold text-slate-900 dark:text-slate-100">Biens disponibles</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Explorez les annonces, filtrez par date d'entrée et visualisez les logements libres maintenant ou prochainement.
        </p>

        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px_auto]">
          <div className="relative max-w-xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher par ville, adresse, titre"
              className="rounded-xl border-border bg-background pl-9"
            />
          </div>

          <Input
            type="date"
            value={desiredMoveInDate}
            onChange={(event) => setDesiredMoveInDate(event.target.value)}
            className="rounded-xl border-border bg-background"
          />

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <Badge className="rounded-full border border-border bg-card text-foreground">{availableNowCount} immédiat(s)</Badge>
            <Badge className="rounded-full border border-border bg-card text-foreground">{futureAvailabilityCount} bientôt libre(s)</Badge>
          </div>
        </div>
      </Card>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((item) => (
            <div key={item} className="h-64 animate-pulse rounded-3xl bg-muted" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="rounded-3xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          Aucun bien ne correspond à votre recherche ou à votre date d'entrée.
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((property) => {
            const total = property.units ?? 1;
            const occupied = property.occupied_units ?? 0;
            const available = occupied < total;
            const isOwnProperty = property.owner_id === user?.id;
            const cityLabel = property.city || "Ville non renseignee";
            const cover = property.images?.[0];
            const availabilityLabel = available
              ? "Disponible maintenant"
              : property.availableFrom
              ? `Disponible le ${formatAvailabilityDate(property.availableFrom)}`
              : property.hasOpenEndedLease
              ? "Occupé sans date de sortie"
              : "Complet";

            return (
              <div
                key={property.id}
                onClick={() => navigate(`/properties/${property.id}`)}
                className="cursor-pointer overflow-hidden rounded-3xl border border-border bg-card text-card-foreground shadow-sm transition-all hover:bg-accent/20 hover:shadow-lg"
              >
                <div className="relative h-44 w-full bg-muted">
                  {cover ? (
                    <img src={cover} alt={property.title || "Bien"} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-slate-400">
                      <Building2 className="h-9 w-9" />
                    </div>
                  )}
                  <Badge className={`absolute right-3 top-3 rounded-full ${available ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                    {availabilityLabel}
                  </Badge>
                  {isOwnProperty ? (
                    <Badge className="absolute left-3 top-3 rounded-full bg-primary text-primary-foreground">
                      Votre bien
                    </Badge>
                  ) : null}
                </div>

                <div className="space-y-2 p-4">
                  <h2 className="text-base font-semibold text-foreground">{property.title || "Bien sans titre"}</h2>

                  <p className="flex items-center gap-1.5 text-xs text-slate-500">
                    <MapPin className="h-3.5 w-3.5" />
                    {cityLabel}
                  </p>

                  <BentoScoreSummary
                    score={property.owner_bento_score}
                    label="Proprietaire"
                    subtitle={property.owner_full_name || "Profil public"}
                    compact
                    className="mt-2"
                  />

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="rounded-full bg-muted px-2 py-1">
                      {property.monthly_rent ? `${Number(property.monthly_rent).toFixed(0)} EUR/mois` : "Prix sur demande"}
                    </span>
                    <span className="rounded-full bg-muted px-2 py-1">
                      {property.surface ? `${property.surface} m2` : "Surface n/a"}
                    </span>
                  </div>

                  <p className="rounded-2xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    {available
                      ? "Entrée possible immédiatement."
                      : property.availableFrom
                      ? `Le logement est actuellement occupé mais redevient disponible à partir du ${formatAvailabilityDate(property.availableFrom)}.`
                      : "Le logement est actuellement occupé sans date de libération confirmée."}
                  </p>

                  <Button
                    className="mt-2 w-full rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/properties/${property.id}`);
                    }}
                    disabled={isOwnProperty}
                  >
                    {isOwnProperty ? "Candidature indisponible" : "Voir la fiche"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
