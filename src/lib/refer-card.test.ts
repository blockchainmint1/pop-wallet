import { describe, expect, it } from "vitest";
import { referState } from "./refer-card";
import { hmeAffiliateLinks } from "./hme-affiliate";

const HM = hmeAffiliateLinks("minetxc")!.walletLink;

describe("the Refer card", () => {
  it("is on with the member's Honest Money link, which forwards to the wallet", () => {
    expect(HM).toBe("https://honest.money/r/minetxc?to=https%3A%2F%2Fapp.cryptopop.org%2F");
    expect(referState({ authLoading: false, hasHme: true, affiliatePending: false, walletLink: HM })).toEqual({ kind: "ready", link: HM });
  });

  it("asks for sign-in when the member is not signed in to Honest Money, and offers no link", () => {
    expect(referState({ authLoading: false, hasHme: false, affiliatePending: false, walletLink: null })).toEqual({ kind: "sign-in" });
  });

  it("never offers a wallet address or any other address as an invite link", () => {
    for (const walletLink of ["https://app.cryptopop.org/?ref=TmmoqqhcfBZWRG8feCTE2c4N4BsADgwD1m", "https://example.com/r/x", "", null, undefined]) {
      for (const hasHme of [true, false]) {
        expect(referState({ authLoading: false, hasHme, affiliatePending: false, walletLink }).kind).not.toBe("ready");
      }
    }
  });

  it("says checking while sign-in or the link is still loading, and unavailable when Honest Money returns none", () => {
    expect(referState({ authLoading: true, hasHme: false, affiliatePending: false, walletLink: null }).kind).toBe("checking");
    expect(referState({ authLoading: false, hasHme: true, affiliatePending: true, walletLink: null }).kind).toBe("checking");
    expect(referState({ authLoading: false, hasHme: true, affiliatePending: false, walletLink: null }).kind).toBe("unavailable");
  });
});
