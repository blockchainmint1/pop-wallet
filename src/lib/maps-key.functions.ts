import { createServerFn } from "@tanstack/react-start";

/**
 * The Google Maps key for the browser. Browser keys are public by design and
 * are restricted to this site's address in Google's console. Only
 * GOOGLE_MAPS_BROWSER_KEY is ever returned: the server-side key used for
 * address lookups (GOOGLE_MAPS_SERVER_KEY) must never reach a browser.
 */
export const getMapsBrowserKey = createServerFn({ method: "GET" }).handler(async () => {
  const key = (process.env["GOOGLE_MAPS_BROWSER_KEY"] ?? "").trim();
  return { key: mapsKeyLooksValid(key) ? key : null };
});

export function mapsKeyLooksValid(key: string): boolean {
  return /^[A-Za-z0-9_-]{20,100}$/.test(key);
}
