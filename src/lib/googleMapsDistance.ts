import { getGoogleMaps, getGoogleMapsApiKey, loadGoogleMapsScript as ensureGoogleMapsScript } from "@/lib/googleMapsLoader";

type LatLngLiteral = {
  lat: number;
  lng: number;
};

function normalizeMapsErrorMessage(message: string) {
  return message.toLowerCase();
}

export function isOptionalGoogleMapsServiceError(error: unknown) {
  const message = error instanceof Error ? normalizeMapsErrorMessage(error.message) : "";

  return (
    message.includes("api is not activated") ||
    message.includes("geocodage du bien indisponible") ||
    message.includes("geocoder google indisponible") ||
    message.includes("distance matrix indisponible") ||
    message.includes("calcul de distance indisponible") ||
    message.includes("chargement google maps refus") ||
    message.includes("chargement google maps incomplet")
  );
}

type DistanceMatrixElement = {
  status?: string;
  distance?: {
    value?: number;
  };
};

type DistanceMatrixResponse = {
  rows?: Array<{
    elements?: DistanceMatrixElement[];
  }>;
};

type DistanceMatrixRequest = {
  origins: LatLngLiteral[];
  destinations: LatLngLiteral[];
  travelMode: string;
  unitSystem: string;
};

type DistanceMatrixServiceLike = {
  getDistanceMatrix: (
    request: DistanceMatrixRequest,
    callback: (response: DistanceMatrixResponse | null, status: string) => void,
  ) => void;
};

type GeocoderResult = {
  geometry?: {
    location?: {
      lat?: () => number;
      lng?: () => number;
    };
  };
};

type GeocoderLike = {
  geocode: (
    request: { address: string },
    callback: (results: GeocoderResult[] | null, status: string) => void,
  ) => void;
};

async function ensureDistanceGoogleMapsScript() {
  if (getGoogleMaps()?.maps?.DistanceMatrixService) {
    return;
  }

  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    throw new Error("VITE_GOOGLE_MAPS_API_KEY manquante");
  }

  await ensureGoogleMapsScript();
}

async function getDistanceMatrixService() {
  await ensureDistanceGoogleMapsScript();

  const ServiceCtor = getGoogleMaps()?.maps?.DistanceMatrixService as (new () => DistanceMatrixServiceLike) | undefined;
  if (!ServiceCtor) {
    throw new Error("Distance Matrix indisponible");
  }

  return new ServiceCtor();
}

async function getGeocoderService() {
  await ensureDistanceGoogleMapsScript();

  const GeocoderCtor = getGoogleMaps()?.maps?.Geocoder as (new () => GeocoderLike) | undefined;
  if (!GeocoderCtor) {
    throw new Error("Geocoder Google indisponible");
  }

  return new GeocoderCtor();
}

async function requestDistanceBatch(origin: LatLngLiteral, destinations: LatLngLiteral[]) {
  const service = await getDistanceMatrixService();

  return new Promise<Array<number | null>>((resolve, reject) => {
    service.getDistanceMatrix(
      {
        origins: [origin],
        destinations,
        travelMode: getGoogleMaps()?.maps?.TravelMode?.DRIVING ?? "DRIVING",
        unitSystem: getGoogleMaps()?.maps?.UnitSystem?.METRIC ?? "METRIC",
      },
      (response, status) => {
        if (status !== "OK" || !response?.rows?.[0]?.elements) {
          reject(new Error("Calcul de distance indisponible"));
          return;
        }

        resolve(
          response.rows[0].elements.map((element) => {
            if (element.status !== "OK") {
              return null;
            }

            const meters = element.distance?.value;
            return typeof meters === "number" ? meters / 1000 : null;
          }),
        );
      },
    );
  });
}

export async function getDrivingDistancesKm(origin: LatLngLiteral, destinations: LatLngLiteral[]) {
  if (destinations.length === 0) {
    return [] as Array<number | null>;
  }

  const chunkSize = 25;
  const results: Array<number | null> = [];

  for (let index = 0; index < destinations.length; index += chunkSize) {
    const batch = destinations.slice(index, index + chunkSize);
    const batchResults = await requestDistanceBatch(origin, batch);
    results.push(...batchResults);
  }

  return results;
}

export async function geocodeAddress(address: string) {
  const trimmedAddress = address.trim();
  if (!trimmedAddress) {
    throw new Error("Adresse introuvable pour le filtre de proximite");
  }

  const geocoder = await getGeocoderService();

  return new Promise<LatLngLiteral>((resolve, reject) => {
    geocoder.geocode({ address: trimmedAddress }, (results, status) => {
      if (status !== "OK" || !results?.[0]?.geometry?.location) {
        reject(new Error("Geocodage du bien indisponible"));
        return;
      }

      const lat = Number(results[0].geometry.location.lat?.());
      const lng = Number(results[0].geometry.location.lng?.());

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        reject(new Error("Coordonnees du bien introuvables"));
        return;
      }

      resolve({ lat, lng });
    });
  });
}