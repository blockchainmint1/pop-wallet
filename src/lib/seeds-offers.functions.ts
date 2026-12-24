import { createServerFn } from "@tanstack/react-start";
import { parseSeedsOffers, SEEDS_OFFERS_URL, type SeedsOffers } from "./seeds-offers";

/** Public read of TSD for sale on Seeds. No wallet data is sent. */
export const listSeedsTsdOffers = createServerFn({ method: "GET" }).handler(async (): Promise<SeedsOffers> => {
  try {
    const res = await fetch(SEEDS_OFFERS_URL, {
      headers: { Accept: "application/json" },
      // "manual", not "error": the published runtime rejects "error" outright. A redirect is then a non-OK reply.
      redirect: "manual",
      // Seeds was measured answering in 3 to 4 seconds; 6 was too tight.
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      console.warn("[seeds offers] read refused", res.status);
      return { status: "unavailable" };
    }
    return { status: "ok", offers: parseSeedsOffers(await res.json()) };
  } catch (e) {
    console.warn("[seeds offers] read failed", e instanceof Error ? e.name : "");
    return { status: "unavailable" };
  }
});
