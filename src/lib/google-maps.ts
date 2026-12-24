/// <reference types="google.maps" />

declare global {
  interface Window {
    google?: typeof google;
    __cryptopopMapsInit?: () => void;
    gm_authFailure?: () => void;
  }
}

export const MAPS_AUTH_FAILED_EVENT = "cryptopop:maps-auth-failed";

let mapsPromise: Promise<typeof google> | null = null;

export function loadGoogleMaps(): Promise<typeof google> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.google?.maps) return Promise.resolve(window.google);
  if (mapsPromise) return mapsPromise;

  const channel = import.meta.env.VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_TRACKING_ID;
  window.gm_authFailure = () => window.dispatchEvent(new Event(MAPS_AUTH_FAILED_EVENT));
  const attempt = browserKey().then((key) => new Promise<typeof google>((resolve, reject) => {
    window.__cryptopopMapsInit = () => {
      if (window.google?.maps) resolve(window.google);
      else reject(new Error("Maps failed to init"));
    };
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${key}&loading=async&callback=__cryptopopMapsInit${channel ? `&channel=${channel}` : ""}`;
    s.async = true;
    s.defer = true;
    s.onerror = () => reject(new Error("Failed to load Google Maps"));
    document.head.appendChild(s);
  }));
  mapsPromise = attempt;
  // A missing key or a failed download must not block a later try.
  attempt.catch(() => { if (mapsPromise === attempt) mapsPromise = null; });
  return attempt;
}

/**
 * The key set on the server (GOOGLE_MAPS_BROWSER_KEY) when there is one, else
 * the key built into the page. The built-in key was issued for the site's
 * earlier address, and Google refuses a key on an address it isn't registered for.
 */
async function browserKey(): Promise<string> {
  const built = import.meta.env.VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY;
  try {
    const { getMapsBrowserKey } = await import("./maps-key.functions");
    const { key } = await getMapsBrowserKey();
    if (key) return key;
  } catch {
    /* fall back to the built-in key */
  }
  if (!built) throw new Error("Maps API key missing");
  return built;
}
