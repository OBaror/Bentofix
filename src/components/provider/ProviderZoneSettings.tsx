import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapPinned, Navigation, Route } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getGoogleMaps, getGoogleMapsApiKey, getGoogleMapsErrorMessage, loadGoogleMapsScript, loadPlacesLibrary } from "@/lib/googleMapsLoader";

type Props = {
  providerId: string;
};

type TicketRoute = {
  id: string;
  title: string;
  scheduled_at: string | null;
  property_id: string | null;
};

type PropertyGeo = {
  id: string;
  title: string | null;
  formatted_address: string | null;
  address: string | null;
  city: string | null;
  street: string | null;
  latitude: number | null;
  longitude: number | null;
};

type EnrichedTicket = TicketRoute & {
  address: string;
  distanceMeters: number | null;
  durationText: string | null;
  inRadius: boolean | null;
};

type Prediction = {
  description: string;
  place_id: string;
};

type GooglePrediction = {
  description?: string;
  place_id?: string;
};

type GooglePlaceResult = {
  formatted_address?: string;
  geometry?: {
    location?: {
      lat?: () => number;
      lng?: () => number;
    };
  };
};

type GoogleMapBounds = object;

type GoogleMap = {
  setCenter: (center: { lat: number; lng: number }) => void;
  setZoom: (zoom: number) => void;
  fitBounds: (bounds: GoogleMapBounds) => void;
};

type GoogleMarker = {
  setPosition: (position: { lat: number; lng: number }) => void;
};

type GoogleCircle = {
  setCenter: (position: { lat: number; lng: number }) => void;
  setRadius: (meters: number) => void;
  getBounds: () => GoogleMapBounds | null;
};

type GoogleDistanceElement = {
  status?: string;
  distance?: {
    value?: number;
  };
  duration?: {
    text?: string;
  };
};

type GoogleDistanceMatrixResult = {
  rows?: Array<{
    elements?: GoogleDistanceElement[];
  }>;
};

type AutocompleteServiceLike = {
  getPlacePredictions: (
    request: { input: string; types?: string[] },
    callback: (results: GooglePrediction[] | null, status: string) => void,
  ) => void;
};

type PlacesServiceLike = {
  getDetails: (
    request: { placeId: string; fields: string[] },
    callback: (place: GooglePlaceResult | null, status: string) => void,
  ) => void;
};

type DistanceMatrixServiceLike = {
  getDistanceMatrix: (
    request: {
      origins: string[];
      destinations: string[];
      travelMode: string;
      unitSystem: string;
    },
    callback: (result: GoogleDistanceMatrixResult | null, status: string) => void,
  ) => void;
};

type ProviderZonePlacesNamespace = {
  AutocompleteService?: new () => AutocompleteServiceLike;
  PlacesService?: new (_container: HTMLElement) => PlacesServiceLike;
};

type ProviderZoneMapsNamespace = {
  Map?: new (container: HTMLElement, options: {
    center: { lat: number; lng: number };
    zoom: number;
    mapTypeControl: boolean;
    streetViewControl: boolean;
  }) => GoogleMap;
  Marker?: new (options: { map: GoogleMap }) => GoogleMarker;
  Circle?: new (options: {
    map: GoogleMap;
    strokeColor: string;
    strokeOpacity: number;
    strokeWeight: number;
    fillColor: string;
    fillOpacity: number;
  }) => GoogleCircle;
  DistanceMatrixService?: new () => DistanceMatrixServiceLike;
  TravelMode?: { DRIVING?: string };
  UnitSystem?: { METRIC?: string };
};

type ProviderZoneGoogleMaps = {
  maps?: ProviderZoneMapsNamespace & {
    places?: {
      PlacesServiceStatus?: {
        OK?: string;
      };
    };
  };
};

function formatDistance(distanceMeters: number | null): string {
  if (distanceMeters == null) return "-";
  if (distanceMeters < 1000) return `${Math.round(distanceMeters)} m`;
  return `${(distanceMeters / 1000).toFixed(1)} km`;
}

export default function ProviderZoneSettings({ providerId }: Props) {
  const [hqAddress, setHqAddress] = useState("");
  const [hqLat, setHqLat] = useState<number | null>(null);
  const [hqLng, setHqLng] = useState<number | null>(null);
  const [radiusKm, setRadiusKm] = useState(30);
  const [hideOutOfRange, setHideOutOfRange] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [todayTickets, setTodayTickets] = useState<TicketRoute[]>([]);
  const [propertiesById, setPropertiesById] = useState<Record<string, PropertyGeo>>({});
  const [travelByTicket, setTravelByTicket] = useState<Record<string, { distanceMeters: number | null; durationText: string | null }>>({});

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMap | null>(null);
  const markerRef = useRef<GoogleMarker | null>(null);
  const circleRef = useRef<GoogleCircle | null>(null);
  const autocompleteServiceRef = useRef<AutocompleteServiceLike | null>(null);
  const placesServiceRef = useRef<PlacesServiceLike | null>(null);
  const distanceMatrixRef = useRef<DistanceMatrixServiceLike | null>(null);
  const inputWrapperRef = useRef<HTMLDivElement | null>(null);

  const apiKey = useMemo(() => getGoogleMapsApiKey(), []);

  useEffect(() => {
    let mounted = true;
    if (!apiKey) {
      setLoading(false);
      return;
    }

    loadGoogleMapsScript()
      .then(async () => {
        if (!mounted) return;
        const google = getGoogleMaps() as ProviderZoneGoogleMaps | undefined;
        const { importedLibrary, placesNamespace } = await loadPlacesLibrary<{
          AutocompleteService?: new () => AutocompleteServiceLike;
          PlacesService?: new (_container: HTMLElement) => PlacesServiceLike;
        }>();
        const placesNamespaceTyped = placesNamespace as ProviderZonePlacesNamespace | undefined;
        const mapsNamespace = google?.maps;
        const AutocompleteServiceCtor = importedLibrary?.AutocompleteService ?? placesNamespaceTyped?.AutocompleteService;
        const PlacesServiceCtor = importedLibrary?.PlacesService ?? placesNamespaceTyped?.PlacesService;
        if (!mapsNamespace || !AutocompleteServiceCtor || !PlacesServiceCtor || !mapsNamespace.DistanceMatrixService) {
          toast.error("Google Maps indisponible.");
          return;
        }
        autocompleteServiceRef.current = new AutocompleteServiceCtor();
        placesServiceRef.current = new PlacesServiceCtor(document.createElement("div"));
        distanceMatrixRef.current = new mapsNamespace.DistanceMatrixService();
        setReady(true);
      })
      .catch((error: unknown) => {
        if (!mounted) return;
        toast.error(getGoogleMapsErrorMessage(error));
      });

    return () => {
      mounted = false;
    };
  }, [apiKey]);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!inputWrapperRef.current?.contains(event.target as Node)) {
        setSuggestionsOpen(false);
      }
    };

    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    const load = async () => {
      setLoading(true);

      const profileById = await supabase
        .from("profiles")
        .select("provider_hq_address,provider_hq_latitude,provider_hq_longitude,provider_service_radius_km")
        .eq("id", providerId)
        .maybeSingle();

      let profileData = profileById.data;
      if (profileById.error && profileById.error.code !== "PGRST116") {
        const profileByUserId = await supabase
          .from("profiles")
          .select("provider_hq_address,provider_hq_latitude,provider_hq_longitude,provider_service_radius_km")
          .eq("user_id", providerId)
          .maybeSingle();
        profileData = profileByUserId.data;
      }

      if (profileData) {
        setHqAddress(profileData.provider_hq_address ?? "");
        setHqLat(profileData.provider_hq_latitude ?? null);
        setHqLng(profileData.provider_hq_longitude ?? null);
        setRadiusKm(profileData.provider_service_radius_km ?? 30);
      }

      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date();
      dayEnd.setHours(23, 59, 59, 999);

      const { data: tickets, error: ticketError } = await supabase
        .from("tickets")
        .select("id,title,scheduled_at,property_id")
        .eq("provider_id", providerId)
        .gte("scheduled_at", dayStart.toISOString())
        .lte("scheduled_at", dayEnd.toISOString())
        .order("scheduled_at", { ascending: true });

      if (ticketError) {
        toast.error("Impossible de charger les interventions du jour.");
        setLoading(false);
        return;
      }

      const nextTickets = (tickets ?? []) as TicketRoute[];
      setTodayTickets(nextTickets);

      const propertyIds = Array.from(new Set(nextTickets.map((ticket) => ticket.property_id).filter(Boolean))) as string[];
      if (propertyIds.length > 0) {
        const { data: properties } = await supabase
          .from("properties")
          .select("id,title,formatted_address,address,city,street,latitude,longitude")
          .in("id", propertyIds);

        const map: Record<string, PropertyGeo> = {};
        for (const property of (properties ?? []) as PropertyGeo[]) {
          map[property.id] = property;
        }
        setPropertiesById(map);
      }

      setLoading(false);
    };

    void load();
  }, [providerId]);

  useEffect(() => {
    if (!ready || hqAddress.trim().length < 3) {
      setPredictions([]);
      return;
    }

    const timeout = window.setTimeout(() => {
      autocompleteServiceRef.current?.getPlacePredictions(
        {
          input: hqAddress,
          types: ["address"],
        },
        (results: GooglePrediction[] | null, status: string) => {
          const placesStatus = getGoogleMaps()?.maps?.places?.PlacesServiceStatus?.OK ?? "OK";
          if (status !== placesStatus || !results) {
            setPredictions([]);
            return;
          }

          setPredictions(
            results.slice(0, 6).map((result) => ({
              description: String(result.description),
              place_id: String(result.place_id),
            })),
          );
        },
      );
    }, 220);

    return () => window.clearTimeout(timeout);
  }, [hqAddress, ready]);

  const resolvePlace = (placeId: string) => {
    placesServiceRef.current?.getDetails(
      {
        placeId,
        fields: ["formatted_address", "geometry"],
      },
      (place: GooglePlaceResult | null, status: string) => {
        const placesStatus = getGoogleMaps()?.maps?.places?.PlacesServiceStatus?.OK ?? "OK";
        if (status !== placesStatus || !place) {
          return;
        }

        const lat = Number(place.geometry?.location?.lat?.());
        const lng = Number(place.geometry?.location?.lng?.());
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        setHqAddress(String(place.formatted_address ?? ""));
        setHqLat(lat);
        setHqLng(lng);
        setSuggestionsOpen(false);
      },
    );
  };

  useEffect(() => {
    const google = getGoogleMaps() as ProviderZoneGoogleMaps | undefined;
    const mapsNamespace = google?.maps;
    if (!ready || !mapContainerRef.current || !mapsNamespace?.Map) return;

    const center = Number.isFinite(hqLat) && Number.isFinite(hqLng)
      ? { lat: Number(hqLat), lng: Number(hqLng) }
      : { lat: 46.603354, lng: 1.888334 };

    if (!mapRef.current) {
      mapRef.current = new mapsNamespace.Map(mapContainerRef.current, {
        center,
        zoom: Number.isFinite(hqLat) && Number.isFinite(hqLng) ? 11 : 5,
        mapTypeControl: false,
        streetViewControl: false,
      });
    } else {
      mapRef.current.setCenter(center);
      mapRef.current.setZoom(Number.isFinite(hqLat) && Number.isFinite(hqLng) ? 11 : 5);
    }

    if (Number.isFinite(hqLat) && Number.isFinite(hqLng)) {
      if (!markerRef.current) {
        if (!mapsNamespace.Marker) return;
        markerRef.current = new mapsNamespace.Marker({ map: mapRef.current });
      }
      markerRef.current.setPosition(center);

      if (!circleRef.current) {
        if (!mapsNamespace.Circle) return;
        circleRef.current = new mapsNamespace.Circle({
          map: mapRef.current,
          strokeColor: "#06b6d4",
          strokeOpacity: 0.85,
          strokeWeight: 2,
          fillColor: "#67e8f9",
          fillOpacity: 0.18,
        });
      }

      circleRef.current.setCenter(center);
      circleRef.current.setRadius(radiusKm * 1000);

      const bounds = circleRef.current.getBounds();
      if (bounds) {
        mapRef.current.fitBounds(bounds);
      }
    }
  }, [hqLat, hqLng, radiusKm, ready]);

  const recomputeTravel = useCallback(async () => {
    if (!ready || !distanceMatrixRef.current || !hqAddress) {
      setTravelByTicket({});
      return;
    }

    const propertyTargets = todayTickets
      .map((ticket) => {
        const property = propertiesById[ticket.property_id ?? ""];
        if (!property) return null;
        const destination = property.formatted_address || property.address || [property.street, property.city].filter(Boolean).join(" ");
        if (!destination) return null;
        return { ticketId: ticket.id, destination };
      })
      .filter(Boolean) as Array<{ ticketId: string; destination: string }>;

    if (propertyTargets.length === 0) {
      setTravelByTicket({});
      return;
    }

    await new Promise<void>((resolve) => {
      distanceMatrixRef.current.getDistanceMatrix(
        {
          origins: [hqAddress],
          destinations: propertyTargets.map((target) => target.destination),
          travelMode: getGoogleMaps()?.maps?.TravelMode?.DRIVING ?? "DRIVING",
          unitSystem: getGoogleMaps()?.maps?.UnitSystem?.METRIC ?? "METRIC",
        },
        (result: GoogleDistanceMatrixResult | null, status: string) => {
          if (status !== "OK" || !result?.rows?.[0]?.elements) {
            setTravelByTicket({});
            resolve();
            return;
          }

          const updates: Record<string, { distanceMeters: number | null; durationText: string | null }> = {};
          result.rows[0].elements.forEach((element: GoogleDistanceElement, index: number) => {
            const ticketId = propertyTargets[index].ticketId;
            if (!ticketId || element?.status !== "OK") {
              updates[ticketId] = { distanceMeters: null, durationText: null };
              return;
            }

            updates[ticketId] = {
              distanceMeters: Number(element.distance?.value ?? null),
              durationText: String(element.duration?.text ?? ""),
            };
          });

          setTravelByTicket(updates);
          resolve();
        },
      );
    });
  }, [hqAddress, propertiesById, ready, todayTickets]);

  useEffect(() => {
    void recomputeTravel();
  }, [recomputeTravel]);

  const enrichedTickets = useMemo<EnrichedTicket[]>(() => {
    const list = todayTickets.map((ticket) => {
      const property = propertiesById[ticket.property_id ?? ""];
      const address = property?.formatted_address || property?.address || [property?.street, property?.city].filter(Boolean).join(" ") || "Adresse inconnue";
      const travel = travelByTicket[ticket.id];
      const inRadius = travel?.distanceMeters != null ? travel.distanceMeters <= radiusKm * 1000 : null;

      return {
        ...ticket,
        address,
        distanceMeters: travel?.distanceMeters ?? null,
        durationText: travel?.durationText ?? null,
        inRadius,
      };
    });

    const sorted = [...list].sort((a, b) => {
      const aRank = a.inRadius === true ? 0 : a.inRadius === false ? 2 : 1;
      const bRank = b.inRadius === true ? 0 : b.inRadius === false ? 2 : 1;
      if (aRank !== bRank) return aRank - bRank;
      const aDistance = a.distanceMeters ?? Number.MAX_SAFE_INTEGER;
      const bDistance = b.distanceMeters ?? Number.MAX_SAFE_INTEGER;
      return aDistance - bDistance;
    });

    return hideOutOfRange ? sorted.filter((ticket) => ticket.inRadius !== false) : sorted;
  }, [hideOutOfRange, propertiesById, radiusKm, todayTickets, travelByTicket]);

  const inRadiusCount = enrichedTickets.filter((ticket) => ticket.inRadius).length;

  const saveZoneSettings = async () => {
    setSaving(true);

    const payload = {
      provider_hq_address: hqAddress || null,
      provider_hq_latitude: hqLat,
      provider_hq_longitude: hqLng,
      provider_service_radius_km: radiusKm,
    };

    const updateById = await supabase.from("profiles").update(payload).eq("id", providerId);
    let updated = !updateById.error;

    if (!updated) {
      const updateByUserId = await supabase.from("profiles").update(payload).eq("user_id", providerId);
      updated = !updateByUserId.error;
    }

    setSaving(false);

    if (!updated) {
      toast.error("Impossible de sauvegarder la zone d'intervention.");
      return;
    }

    toast.success("Zone d'intervention mise a jour.");
  };

  const mapQuery = useMemo(() => {
    const addresses = enrichedTickets.map((ticket) => ticket.address).filter(Boolean);
    if (addresses.length === 0) return hqAddress || "France";
    return [hqAddress || addresses[0], ...addresses].join(" | ");
  }, [enrichedTickets, hqAddress]);

  if (loading) {
    return <Card className="h-[420px] animate-pulse rounded-3xl bg-slate-100" />;
  }

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1 rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-cyan-700">
            <MapPinned className="h-3.5 w-3.5" />
            Provider Zone Settings
          </p>
          <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-slate-100">Siege, rayon d'action et priorisation des tickets</h3>
        </div>
        <Badge className="border-cyan-200 bg-cyan-50 text-cyan-700">{inRadiusCount}/{enrichedTickets.length} dans le rayon</Badge>
      </div>

      <div className="mt-3 space-y-3" ref={inputWrapperRef}>
        <div className="space-y-2">
          <Label>Adresse du siege (Autocomplete)</Label>
          <div className="relative">
            <Input
              placeholder="Adresse professionnelle"
              value={hqAddress}
              onChange={(event) => {
                setHqAddress(event.target.value);
                setSuggestionsOpen(true);
              }}
              onFocus={() => setSuggestionsOpen(true)}
            />

            {suggestionsOpen && predictions.length > 0 && (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                {predictions.map((prediction) => (
                  <button
                    key={prediction.place_id}
                    type="button"
                    onClick={() => resolvePlace(prediction.place_id)}
                    className="w-full rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
                  >
                    {prediction.description}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Rayon d'intervention</Label>
            <span className="text-sm font-semibold text-cyan-700">{radiusKm} km</span>
          </div>
          <Slider
            value={[radiusKm]}
            min={5}
            max={120}
            step={1}
            onValueChange={(values) => setRadiusKm(values[0] ?? 30)}
          />
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
          <p className="text-sm text-slate-700">Masquer les tickets hors zone</p>
          <Switch checked={hideOutOfRange} onCheckedChange={setHideOutOfRange} />
        </div>

        <Button onClick={() => void saveZoneSettings()} disabled={saving} className="rounded-xl">
          {saving ? "Sauvegarde..." : "Sauvegarder la zone"}
        </Button>
      </div>

      {ready ? (
        <div className="mt-3 h-56 overflow-hidden rounded-2xl border border-slate-200">
          <div ref={mapContainerRef} className="h-full w-full" />
        </div>
      ) : (
        <div className="mt-3 h-56 overflow-hidden rounded-2xl border border-slate-200">
          <iframe
            title="Google Map interventions"
            className="h-full w-full"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=11&output=embed`}
          />
        </div>
      )}

      <div className="mt-3 space-y-2">
        {enrichedTickets.map((ticket) => (
          <div
            key={ticket.id}
            className={`rounded-xl border px-3 py-2 ${
              ticket.inRadius === false
                ? "border-rose-200 bg-rose-50/50"
                : ticket.inRadius === true
                  ? "border-emerald-200 bg-emerald-50/40"
                  : "border-slate-100 bg-slate-50"
            }`}
          >
            <p className="text-sm font-semibold text-slate-900">{ticket.title}</p>
            <p className="text-xs text-slate-600">{ticket.address}</p>
            <p className="mt-0.5 text-xs text-cyan-700">
              📍 {ticket.durationText ? `A ${ticket.durationText} de chez vous` : "Temps de trajet indisponible"}
              {ticket.distanceMeters != null ? ` - ${formatDistance(ticket.distanceMeters)}` : ""}
            </p>
          </div>
        ))}
        {enrichedTickets.length === 0 ? <p className="text-sm text-slate-500">Aucune mission planifiee aujourd'hui.</p> : null}
      </div>

      <a
        className="mt-3 inline-flex items-center text-xs font-semibold text-cyan-700"
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
        target="_blank"
        rel="noreferrer"
      >
        <Navigation className="mr-1.5 h-3.5 w-3.5" />
        Ouvrir dans Google Maps
      </a>

      <Button variant="outline" onClick={() => void recomputeTravel()} className="mt-2 w-full rounded-xl">
        <Route className="mr-1.5 h-4 w-4" />
        Recalculer les temps de trajet
      </Button>
    </Card>
  );
}
