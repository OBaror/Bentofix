import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { getGoogleMaps, getGoogleMapsApiKey, getGoogleMapsErrorMessage, loadPlacesLibrary, resetGoogleMapsLoader } from "@/lib/googleMapsLoader";

type AddressPayload = {
  formattedAddress: string;
  street: string;
  city: string;
  zipCode: string;
  latitude: number;
  longitude: number;
};

type Prediction = {
  description: string;
  place_id: string;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  onResolved: (payload: AddressPayload) => void;
};

type PlacesLibraryLike = {
  AutocompleteService?: new () => any;
  Place?: new (config: { id: string; requestedLanguage?: string }) => {
    fetchFields: (request: { fields: string[] }) => Promise<void>;
    formattedAddress?: string;
    location?: {
      lat?: () => number;
      lng?: () => number;
    };
    addressComponents?: any[];
  };
};

declare global {
  interface Window {
    google?: any;
  }
}

function getAddressPart(components: any[], type: string, useShortName = false): string {
  const found = components.find((component) => component.types?.includes(type));
  if (!found) return "";
  return useShortName
    ? String(found.shortText ?? found.short_name ?? "")
    : String(found.longText ?? found.long_name ?? "");
}

export default function PropertyAddressAutocomplete({ value, onChange, onResolved }: Props) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [predictions, setPredictions] = useState<Prediction[]>([]);

  const serviceRef = useRef<any>(null);
  const placeCtorRef = useRef<PlacesLibraryLike["Place"] | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const apiKey = useMemo(() => getGoogleMapsApiKey(), []);

  useEffect(() => {
    let mounted = true;
    setReady(false);
    setError(null);

    if (!apiKey) {
      setError("VITE_GOOGLE_MAPS_API_KEY manquante");
      return;
    }

    loadPlacesLibrary<PlacesLibraryLike>()
      .then(({ importedLibrary, placesNamespace }) => {
        if (!mounted) return;
        const AutocompleteSuggestionCtor = importedLibrary?.AutocompleteSuggestion ?? placesNamespace?.AutocompleteSuggestion;
        const AutocompleteServiceCtor = importedLibrary?.AutocompleteService ?? placesNamespace?.AutocompleteService;
        const PlaceCtor = importedLibrary?.Place ?? placesNamespace?.Place;
        if (!AutocompleteSuggestionCtor && !AutocompleteServiceCtor) {
          setError("Librairie Google Places non disponible. Active Maps JavaScript API et Places API sur la clé utilisée.");
          return;
        }

        try {
          if (AutocompleteSuggestionCtor) {
            serviceRef.current = new (AutocompleteSuggestionCtor as any)();
          } else {
            serviceRef.current = new (AutocompleteServiceCtor as any)();
          }
          placeCtorRef.current = PlaceCtor ?? null;
          setReady(true);
        } catch (err) {
          setError(getGoogleMapsErrorMessage(err));
        }
      })
      .catch((error: unknown) => {
        if (!mounted) return;
        setError(getGoogleMapsErrorMessage(error));
      });


    return () => {
      mounted = false;
    };
  }, [apiKey]);

  useEffect(() => {
    if (!ready || value.trim().length < 3) {
      setPredictions([]);
      return;
    }

    const timeout = window.setTimeout(() => {
      const svc: any = serviceRef.current;
      if (!svc) {
        setPredictions([]);
        return;
      }

      if (typeof svc.getPlacePredictions === "function") {
        svc.getPlacePredictions(
          {
            input: value,
            types: ["address"],
            componentRestrictions: { country: "fr" },
          },
          (results: any[] | null, status: string) => {
            if (status !== (getGoogleMaps()?.maps?.places?.PlacesServiceStatus?.OK ?? "OK") || !results) {
              setPredictions([]);
              return;
            }

            setPredictions(results.slice(0, 6).map((result) => ({
              description: String(result.description),
              place_id: String(result.place_id),
            })));
          },
        );
        return;
      }

      if (typeof svc.getSuggestions === "function") {
        svc.getSuggestions(
          { input: value, country: "FR" },
          (results: any[] | null) => {
            if (!results || !Array.isArray(results)) {
              setPredictions([]);
              return;
            }

            setPredictions(
              results.slice(0, 6).map((r) => ({
                description: String(r.description ?? r.label ?? ""),
                place_id: String(r.place_id ?? r.placeId ?? r.suggestionId ?? ""),
              })),
            );
          },
        );
        return;
      }

      setPredictions([]);
    }, 220);

    return () => window.clearTimeout(timeout);
  }, [ready, value]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const resolvePlace = async (placeId: string) => {
    const PlaceCtor = placeCtorRef.current;
    if (!PlaceCtor) {
      return;
    }

    try {
      const place = new PlaceCtor({ id: placeId, requestedLanguage: "fr" });
      await place.fetchFields({
        fields: ["formattedAddress", "location", "addressComponents"],
      });

      const components = place.addressComponents ?? [];
      const streetNumber = getAddressPart(components, "street_number");
      const route = getAddressPart(components, "route");
      const street = `${streetNumber} ${route}`.trim();

      const city = getAddressPart(components, "locality") || getAddressPart(components, "postal_town");
      const zipCode = getAddressPart(components, "postal_code", true);
      const formattedAddress = String(place.formattedAddress ?? "");

      const lat = Number(place.location?.lat?.());
      const lng = Number(place.location?.lng?.());

      onChange(formattedAddress);
      onResolved({
        formattedAddress,
        street,
        city,
        zipCode,
        latitude: lat,
        longitude: lng,
      });
      setOpen(false);
    } catch {
      setError("Details d'adresse Google indisponibles");
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <Input
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Saisir une adresse reelle"
      />

      {error && (
        <p className="mt-2 text-xs text-amber-700">{error} - saisie manuelle active.</p>
      )}

      {error && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => {
              setReady(false);
              setError(null);
              resetGoogleMapsLoader();
              loadPlacesLibrary<PlacesLibraryLike>()
                .then(({ importedLibrary, placesNamespace }) => {
                  const AutocompleteSuggestionCtor = importedLibrary?.AutocompleteSuggestion ?? placesNamespace?.AutocompleteSuggestion;
                  const AutocompleteServiceCtor = importedLibrary?.AutocompleteService ?? placesNamespace?.AutocompleteService;
                  const PlaceCtor = importedLibrary?.Place ?? placesNamespace?.Place;

                  if (!AutocompleteSuggestionCtor && !AutocompleteServiceCtor) {
                    setError("Librairie Google Places non disponible. Active Maps JavaScript API et Places API sur la clé utilisée.");
                    return;
                  }

                  try {
                    if (AutocompleteSuggestionCtor) {
                      serviceRef.current = new (AutocompleteSuggestionCtor as any)();
                    } else {
                      serviceRef.current = new (AutocompleteServiceCtor as any)();
                    }
                    placeCtorRef.current = PlaceCtor ?? null;
                    setReady(true);
                  } catch (err) {
                    setError(getGoogleMapsErrorMessage(err));
                  }
                })
                .catch((err: unknown) => setError(getGoogleMapsErrorMessage(err)));
            }}
            className="text-sm text-blue-600 hover:underline"
          >
            Réessayer
          </button>
        </div>
      )}

      {ready && (
        <Badge className="mt-2 rounded-full bg-emerald-100 text-emerald-700">Google Places actif</Badge>
      )}

      {open && predictions.length > 0 && (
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
  );
}
