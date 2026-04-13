type GoogleMapsWindow = {
  maps?: {
    importLibrary?: (libraryName: string) => Promise<unknown>;
    places?: {
      PlacesServiceStatus?: {
        OK?: string;
      };
    };
    DistanceMatrixService?: new () => unknown;
    Geocoder?: new () => unknown;
    TravelMode?: {
      DRIVING?: string;
    };
    UnitSystem?: {
      METRIC?: string;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleMapsWindow;
  }
}

const SCRIPT_ID = "google-maps-global-script";

let loaderPromise: Promise<GoogleMapsWindow> | null = null;

export function getGoogleMapsApiKey() {
  return import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
}

export function getGoogleMaps() {
  return window.google;
}

export function getGoogleMapsErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return "Google Maps indisponible";
}

function findExistingGoogleMapsScript() {
  const byId = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
  if (byId) {
    return byId;
  }

  return document.querySelector('script[src*="maps.googleapis.com/maps/api/js"]') as HTMLScriptElement | null;
}

export async function loadGoogleMapsScript() {
  if (getGoogleMaps()?.maps) {
    return getGoogleMaps() as GoogleMapsWindow;
  }

  if (loaderPromise) {
    return loaderPromise;
  }

  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    throw new Error("VITE_GOOGLE_MAPS_API_KEY manquante");
  }

  loaderPromise = new Promise<GoogleMapsWindow>((resolve, reject) => {
    const existing = findExistingGoogleMapsScript();
    const handleResolve = () => {
      const google = getGoogleMaps();
      if (google?.maps) {
        resolve(google);
        return;
      }
      reject(new Error("Chargement Google Maps incomplet. Vérifie la clé API, la facturation et les domaines autorisés."));
    };

    const handleReject = () => {
      reject(new Error("Chargement Google Maps refusé. Vérifie la clé API, la facturation et les domaines autorisés."));
    };

    if (existing) {
      if (existing.dataset.loaded === "true") {
        handleResolve();
        return;
      }

      if (existing.dataset.error === "true") {
        handleReject();
        return;
      }

      existing.addEventListener("load", handleResolve, { once: true });
      existing.addEventListener("error", handleReject, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places&language=fr&loading=async`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      script.dataset.loaded = "true";
      delete script.dataset.error;
      handleResolve();
    };
    script.onerror = () => {
      script.dataset.error = "true";
      handleReject();
    };
    document.head.appendChild(script);
  });

  return loaderPromise;
}

export async function loadPlacesLibrary<TPlacesLibrary = unknown>() {
  const google = await loadGoogleMapsScript();
  const importedLibrary = (await google.maps?.importLibrary?.("places")) as TPlacesLibrary | undefined;

  return {
    google,
    importedLibrary,
    placesNamespace: google.maps?.places,
    placesStatusOk: google.maps?.places?.PlacesServiceStatus?.OK ?? "OK",
  };
}

export function resetGoogleMapsLoader() {
  loaderPromise = null;
  const existing = findExistingGoogleMapsScript();
  if (existing) {
    existing.remove();
  }
}
