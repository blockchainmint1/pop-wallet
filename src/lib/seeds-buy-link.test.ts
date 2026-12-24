import { describe, expect, it } from "vitest";
import { SEEDS_APP_KEY, seedsBuyUrl } from "./seeds-buy-link";
import { hmeSiteCode } from "./hme.server";
import { deriveTxcAddress } from "./wallet";

const address = deriveTxcAddress("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");

describe("Seeds buy link", () => {
  it("opens the TSD list on Seeds with this wallet's receiving address and the chosen ad", () => {
    const url = new URL(seedsBuyUrl({ offerId: "0b6f1c7e-1111-4222-8333-444455556666", receiveAddress: address }));
    expect(url.origin + url.pathname).toBe("https://seeds.honest.money/p2p");
    expect(url.searchParams.get("asset")).toBe("TSD");
    expect(url.searchParams.get("offer")).toBe("0b6f1c7e-1111-4222-8333-444455556666");
    expect(url.searchParams.get("to")).toBe(address);
    expect(url.searchParams.get("app")).toBe("pop-wallet");
  });

  it("sends no address when the wallet is locked or the address is not a TSD address", () => {
    for (const bad of [null, undefined, "", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", `${address}&to=evil`]) {
      const url = new URL(seedsBuyUrl({ receiveAddress: bad }));
      expect(url.searchParams.has("to")).toBe(false);
      expect(url.searchParams.has("app")).toBe(false);
      expect(url.searchParams.get("asset")).toBe("TSD");
    }
  });

  it("drops an ad id that could change the link", () => {
    const url = new URL(seedsBuyUrl({ offerId: "x&to=evil", receiveAddress: address }));
    expect(url.searchParams.has("offer")).toBe(false);
    expect(url.searchParams.getAll("to")).toEqual([address]);
  });

  it("names this app the way Seeds asks: the wallet's honest.money site code", () => {
    expect(SEEDS_APP_KEY).toBe(hmeSiteCode());
    expect(SEEDS_APP_KEY).toMatch(/^[a-z0-9-]{2,20}$/);
  });
});
