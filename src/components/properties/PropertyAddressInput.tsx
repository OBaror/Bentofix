import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { getGoogleMaps, getGoogleMapsApiKey, getGoogleMapsErrorMessage, loadPlacesLibrary, resetGoogleMapsLoader } from "@/lib/googleMapsLoader";

type AddressPayload = {
  formattedAddress: string;
  street: string;
  zipCode: string;
  city: string;
  country: string;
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

type GoogleAddressComponent = {
  long_name?: string;
  short_name?: string;
  longText?: string;
  shortText?: string;
  types?: string[];
};

type GooglePrediction = {
  description?: string;
  place_id?: string;
};

type AutocompleteServiceLike = {
  getPlacePredictions: (
    request: { input: string; types?: string[]; componentRestrictions?: { country: string } },
    callback: (results: GooglePrediction[] | null, status: string) => void,
  ) => void;
};

type GooglePlaceResult = {
  formatted_address?: string;
  geometry?: {
    location?: {
      lat?: () => number;
      lng?: () => number;
    };
  };
  address_components?: GoogleAddressComponent[];
};

type PlacesServiceLike = {
  getDetails: (
    request: { placeId: string; fields: string[]; language?: string },
    callback: (place: GooglePlaceResult | null, status: string) => void,
  ) => void;
};

type PlacesLibraryLike = {
  AutocompleteService?: new () => AutocompleteServiceLike;
  PlacesService?: new (container: Element) => PlacesServiceLike;
};

function getAddressPart(components: GoogleAddressComponent[], type: string, useShortName = false): string {
  const found = components.find((component) => component.types?.includes(type));
  if (!found) return "";
  if (useShortName) {
    return String(found.shortText ?? found.short_name ?? "");
  }
  return String(found.longText ?? found.long_name ?? "");
}

export default function PropertyAddressInput({ value, onChange, onResolved }: Props) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [previewCoords, setPreviewCoords] = useState<{ lat: number; lng: number } | null>(null);

  const serviceRef = useRef<AutocompleteServiceLike | null>(null);
  const placesServiceRef = useRef<PlacesServiceLike | null>(null);
  const placeCtorRef = useRef<any | null>(null);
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
        const PlacesServiceCtor = importedLibrary?.PlacesService ?? placesNamespace?.PlacesService;
        const PlaceCtor = importedLibrary?.Place ?? placesNamespace?.Place;

        if (!AutocompleteSuggestionCtor && !AutocompleteServiceCtor) {
          setError("Librairie Google Places non disponible. Active Maps JavaScript API et Places API sur la clé utilisée.");
          return;
        }

        try {
          if (AutocompleteSuggestionCtor) {
            serviceRef.current = new (AutocompleteSuggestionCtor as any)();
          } else if (AutocompleteServiceCtor) {
            serviceRef.current = new (AutocompleteServiceCtor as any)();
          }

          if (PlaceCtor) {
            (placesServiceRef as any).current = null;
            (placeCtorRef as any) = PlaceCtor as any;
          } else if (PlacesServiceCtor) {
            placesServiceRef.current = new (PlacesServiceCtor as any)(document.createElement("div"));
          }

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
    const PlaceCtor = (placeCtorRef as any) ?? null;
    if (PlaceCtor) {
      try {
        const place = new (PlaceCtor as any)({ id: placeId, requestedLanguage: "fr" });
        await place.fetchFields({ fields: ["formattedAddress", "location", "addressComponents"] });

        const components = place.addressComponents ?? [];
        const streetNumber = getAddressPart(components, "street_number");
        const route = getAddressPart(components, "route");
        const street = `${streetNumber} ${route}`.trim();
        const city = getAddressPart(components, "locality") || getAddressPart(components, "postal_town");
        const zipCode = getAddressPart(components, "postal_code", true);
        const country = getAddressPart(components, "country");
        const formattedAddress = String(place.formattedAddress ?? "");

        const lat = Number(place.location?.lat?.());
        const lng = Number(place.location?.lng?.());

        if (!formattedAddress || !Number.isFinite(lat) || !Number.isFinite(lng)) {
          setError("Adresse Google incomplete");
          return;
        }

        setError(null);
        onChange(formattedAddress);
        onResolved({
          formattedAddress,
          street,
          zipCode,
          city,
          country,
          latitude: lat,
          longitude: lng,
        });
        setPreviewCoords({ lat, lng });
        setOpen(false);
        return;
      } catch {
        setError("Details d'adresse Google indisponibles");
        return;
      }
    }

    if (!placesServiceRef.current) {
      return;
    }

    placesServiceRef.current.getDetails(
      {
        placeId,
        fields: ["formatted_address", "geometry", "address_components"],
        language: "fr",
      },
      (place: GooglePlaceResult | null, status: string) => {
        const placesStatus = getGoogleMaps()?.maps?.places?.PlacesServiceStatus?.OK ?? "OK";
        if (status !== placesStatus || !place) {
          setError("Details d'adresse Google indisponibles");
          return;
        }

        const components = place.address_components ?? [];
        const streetNumber = getAddressPart(components, "street_number");
        const route = getAddressPart(components, "route");
        const street = `${streetNumber} ${route}`.trim();
        const city = getAddressPart(components, "locality") || getAddressPart(components, "postal_town");
        const zipCode = getAddressPart(components, "postal_code", true);
        const country = getAddressPart(components, "country");
        const formattedAddress = String(place.formatted_address ?? "");

        const lat = Number(place.geometry?.location?.lat?.());
        const lng = Number(place.geometry?.location?.lng?.());

        if (!formattedAddress || !Number.isFinite(lat) || !Number.isFinite(lng)) {
          setError("Adresse Google incomplete");
          return;
        }

        setError(null);
        onChange(formattedAddress);
        onResolved({
          formattedAddress,
          street,
          zipCode,
          city,
          country,
          latitude: lat,
          longitude: lng,
        });
        setPreviewCoords({ lat, lng });
        setOpen(false);
      },
    );
  };

  return (
    <div className="space-y-3" ref={containerRef}>
      <div className="relative">
        <Input
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Saisir une adresse reelle"
        />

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

      {error && (
        <div>
          <p className="text-xs text-amber-700">{error} - saisie manuelle active.</p>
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
                    const PlacesServiceCtor = importedLibrary?.PlacesService ?? placesNamespace?.PlacesService;
                    const PlaceCtor = importedLibrary?.Place ?? placesNamespace?.Place;

                    if (!AutocompleteSuggestionCtor && !AutocompleteServiceCtor) {
                      setError("Librairie Google Places non disponible. Active Maps JavaScript API et Places API sur la clé utilisée.");
                      return;
                    }

                    try {
                      if (AutocompleteSuggestionCtor) {
                        serviceRef.current = new (AutocompleteSuggestionCtor as any)();
                      } else if (AutocompleteServiceCtor) {
                        serviceRef.current = new (AutocompleteServiceCtor as any)();
                      }

                      if (PlaceCtor) {
                        placeCtorRef.current = PlaceCtor as any;
                        placesServiceRef.current = null;
                      } else if (PlacesServiceCtor) {
                        placesServiceRef.current = new (PlacesServiceCtor as any)(document.createElement("div"));
                      }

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
        </div>
      )}
      {ready && <Badge className="rounded-full bg-emerald-100 text-emerald-700">Google Places actif</Badge>}

      {previewCoords && apiKey ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          <img
            src={`https://maps.googleapis.com/maps/api/staticmap?center=${previewCoords.lat},${previewCoords.lng}&zoom=15&size=900x220&maptype=roadmap&markers=color:red%7C${previewCoords.lat},${previewCoords.lng}&key=${encodeURIComponent(apiKey)}`}
            alt="Apercu de l'emplacement du bien"
            className="h-36 w-full object-cover"
            loading="lazy"
          />
          <p className="px-3 py-2 text-xs text-slate-600">Pin de confirmation de l'emplacement selectionne.</p>
        </div>
      ) : null}
    </div>
  );
}
