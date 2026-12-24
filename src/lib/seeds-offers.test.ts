import { describe, expect, it } from "vitest";
import { MAX_SHOWN_OFFERS, parseSeedsOffers } from "./seeds-offers";

const offer = (over: Record<string, unknown> = {}) => ({
  id: "0b6f1c7e-1111-4222-8333-444455556666", asset: "TSD", side: "sell", currency: "USD", price: 1.01, feePct: 1, minFiat: 20, maxFiat: 500,
  methods: ["Zelle", "Cash in person"],
  seller: { handle: "green_thumb", online: true, trades: 12, score: 91 },
  ...over,
});

describe("Seeds TSD offers", () => {
  it("shows a well-formed TSD sell offer with a link to the seller on Seeds", () => {
    const [o] = parseSeedsOffers({ offers: [offer()] });
    expect(o?.price).toBe(1.01);
    expect(o?.sellerUrl).toBe("https://seeds.honest.money/p2p/seller/green_thumb");
  });

  it("drops other coins, buy ads, bad handles and impossible limits", () => {
    const shown = parseSeedsOffers({
      offers: [
        offer({ asset: "BTC" }),
        offer({ side: "buy" }),
        offer({ seller: { handle: "../evil?x=1", online: true, trades: 1, score: 50 } }),
        offer({ minFiat: 600 }),
        offer({ price: -1 }),
        offer({ currency: "EUR" }),
        offer({ currency: undefined }),
        offer({ id: "x&to=evil" }),
        "junk",
      ],
    });
    expect(shown).toEqual([]);
  });

  it("lists the cheapest first and caps the list", () => {
    const many = Array.from({ length: 60 }, (_, i) => offer({ id: `0b6f1c7e-1111-4222-8333-4444555566${String(i).padStart(2, "0")}`, price: 1 + (60 - i) / 100 }));
    const shown = parseSeedsOffers({ offers: many });
    expect(shown).toHaveLength(MAX_SHOWN_OFFERS);
    expect(shown[0]?.price).toBeCloseTo(1.01);
  });

  it("refuses a reply that is not an offers list", () => {
    expect(() => parseSeedsOffers({ error: "nope" })).toThrow();
    expect(() => parseSeedsOffers("<html>")).toThrow();
  });
});
