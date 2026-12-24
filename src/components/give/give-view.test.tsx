import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GiveView } from "./give-view";
import type { Charity } from "@/lib/give/charities";
import { giveSplitFor, resolveRecipient } from "@/lib/give/split-rule";
import type { CauseListState } from "@/lib/give/selection";
import type { ServerCheck } from "@/lib/give/choice-client";

/**
 * Audit finding GIVE-001: the Give page and the payment path must agree about
 * whether giving is on. These tests render the page's content and ask the
 * payment code the same question about the same saved value and list.
 */

const MONSON = "Tni4twubgTnpAWSTuKGgNqMj83dEF1yh6L";
const CANYON = "Ttc7sFybgHmuzqg3hFQDZJE9HGawnwQ3gj";
const PROGRAM = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const STORE = "TpSaAdcdekunSpEFbXkx6NTr4RGvqioYxR";

/** As NectarPay publishes them today: no short codes, so the wallet's code for a cause is its address. */
const beforeCodes: Charity[] = [
  { code: MONSON, name: "Monson Church", city: "Monson", blurb: "", address: MONSON, featured: true },
  { code: CANYON, name: "Canyon Church of Christ", city: "Anthem", blurb: "", address: CANYON, featured: false },
];
/** Later: the same causes at the same addresses, and one of them now has a short code. */
const afterCodes: Charity[] = beforeCodes.map((c) => (c.address === MONSON ? { ...c, code: "MON" } : c));

function page(saved: string | null, list: Charity[], listState: CauseListState = "verified", check: ServerCheck = "confirmed") {
  const html = renderToStaticMarkup(
    <GiveView list={list} listState={listState} saved={saved} check={check} onRecheck={() => {}} saving={false} q="" code=""
      onQ={() => {}} onCode={() => {}} onUseCode={() => {}} onChoose={() => {}} onStop={() => {}} />,
  );
  const section = (name: string) => html.slice(html.indexOf(`data-list="${name}"`)).split("</section>")[0];
  const count = (text: string, inside = html) => inside.split(text).length - 1;
  return {
    html,
    /** The "You're supporting" card only. */
    supporting: html.slice(0, html.indexOf("Have a code?")),
    chosenInSuggested: count(">Chosen<", section("suggested")),
    chosenInSearch: count(">Chosen<", section("search")),
    chosenTotal: count(">Chosen<"),
    hasStop: html.includes("Stop giving"),
    saysNone: html.includes("No cause picked yet"),
  };
}

/** Would a $25 bill at a Give store be split, given this saved value and list? */
function paymentSplits(saved: string | null, list: Charity[]) {
  return giveSplitFor({
    egiving: { accepted: true, discountPct: 10 }, recipientCode: saved, causes: list, programAddress: PROGRAM, total: 25, merchant: STORE,
  });
}

describe("GIVE-001: a cause saved by its address, which later gets a short code", () => {
  it("before the change the page names it, marks it Chosen and offers Stop giving", () => {
    const p = page(MONSON, beforeCodes);
    expect(p.supporting).toContain("Monson Church");
    expect(p.chosenTotal).toBe(2);
    expect(p.hasStop).toBe(true);
  });

  it("after only the short code changes, the page still names it, marks it Chosen in both lists and offers Stop giving", () => {
    const p = page(MONSON, afterCodes);
    expect(p.saysNone).toBe(false);
    expect(p.supporting).toContain("Monson Church");
    expect(p.chosenInSuggested).toBe(1); // it is a featured cause
    expect(p.chosenInSearch).toBe(1);
    expect(p.chosenTotal).toBe(2);
    expect(p.hasStop).toBe(true);
    // The other cause still offers Choose.
    expect(p.html.split(">Choose<").length - 1).toBe(1);
  });

  it("the payment path agrees: the same saved address still splits to the same cause", () => {
    expect(resolveRecipient(MONSON, afterCodes)).toEqual({ code: "MON", name: "Monson Church", address: MONSON });
    const split = paymentSplits(MONSON, afterCodes)!;
    expect(split.recipientAddress).toBe(MONSON);
    expect(split.recipientName).toBe("Monson Church");
  });

  it("a cause that is not featured is marked Chosen once, in Search only", () => {
    const p = page(CANYON, afterCodes);
    expect(p.supporting).toContain("Canyon Church of Christ");
    expect(p.chosenInSuggested).toBe(0);
    expect(p.chosenInSearch).toBe(1);
    expect(p.hasStop).toBe(true);
  });

  it("after Stop giving and a reload, the page shows no cause and the payment is not split", () => {
    const p = page(null, afterCodes);
    expect(p.saysNone).toBe(true);
    expect(p.chosenTotal).toBe(0);
    expect(p.hasStop).toBe(false);
    expect(paymentSplits(null, afterCodes)).toBeNull();
  });
});

describe("GIVE-001: a saved cause that is no longer on the list", () => {
  const without = afterCodes.filter((c) => c.address !== MONSON);

  it("the page says payments go fully to the store, marks nothing Chosen, and still offers Stop giving", () => {
    const p = page(MONSON, without);
    expect(p.saysNone).toBe(false);
    expect(p.html).toContain("isn&#x27;t in the giving program right now");
    expect(p.html).toContain("payments go fully to the store");
    expect(p.chosenTotal).toBe(0);
    expect(p.hasStop).toBe(true);
  });

  it("the payment path agrees: nothing is split", () => {
    expect(resolveRecipient(MONSON, without)).toBeNull();
    expect(paymentSplits(MONSON, without)).toBeNull();
  });

  it("if the cause returns to the list, the page and the payment both show giving on again", () => {
    expect(page(MONSON, afterCodes).supporting).toContain("Monson Church");
    expect(paymentSplits(MONSON, afterCodes)).not.toBeNull();
  });
});

describe("GIVE-001: the page never says giving is off while something is saved", () => {
  it("while the list is still loading it says it is checking, and offers Stop giving", () => {
    const p = page(MONSON, [], "loading");
    expect(p.saysNone).toBe(false);
    expect(p.html).toContain("Checking your saved cause");
    expect(p.hasStop).toBe(true);
  });

  it("when the list could not be loaded it says so, warns giving may still be on, and offers Stop giving", () => {
    const p = page(MONSON, [], "unavailable");
    expect(p.saysNone).toBe(false);
    expect(p.html).toContain("Giving may still be on");
    expect(p.hasStop).toBe(true);
  });

  it("address matching stays exact: a saved address in the wrong letter case is not a match, on the page or in payment", () => {
    const wrongCase = MONSON.toLowerCase();
    expect(page(wrongCase, afterCodes).chosenTotal).toBe(0);
    expect(paymentSplits(wrongCase, afterCodes)).toBeNull();
  });

  it("page and payment agree for every kind of saved value", () => {
    for (const saved of [MONSON, CANYON, "MON", "mon", MONSON.toLowerCase(), "NOPE", "", null]) {
      for (const list of [beforeCodes, afterCodes, afterCodes.slice(1), []]) {
        const shownAsChosen = page(saved, list).chosenTotal > 0;
        expect(shownAsChosen, `saved=${saved} list=${list.length}`).toBe(paymentSplits(saved, list) !== null);
      }
    }
  });
});

describe("GIVE-002: the page when the server could not confirm the choice", () => {
  it("with a choice on this phone: shows it, says it could not be confirmed, offers Check again and Stop giving", () => {
    const p = page(MONSON, afterCodes, "verified", "unconfirmed");
    expect(p.supporting).toContain("Monson Church");
    expect(p.html).toContain("couldn&#x27;t confirm this with our server");
    expect(p.html).toContain("Check again");
    expect(p.hasStop).toBe(true);
  });

  it("with nothing on this phone: does not say no cause is picked, says giving may be on, offers Check again and Stop giving", () => {
    const p = page(null, afterCodes, "verified", "unconfirmed");
    expect(p.saysNone).toBe(false);
    expect(p.html).toContain("giving may be on");
    expect(p.html).toContain("Check again");
    expect(p.hasStop).toBe(true);
    expect(p.chosenTotal).toBe(0);
  });

  it("while the server is being asked, an empty phone copy is shown as checking, not as no cause", () => {
    const p = page(null, afterCodes, "verified", "checking");
    expect(p.saysNone).toBe(false);
    expect(p.html).toContain("Checking your Give choice");
  });

  it("only a confirmed empty answer says no cause is picked, with no warning and no Stop giving", () => {
    const p = page(null, afterCodes, "verified", "confirmed");
    expect(p.saysNone).toBe(true);
    expect(p.html).not.toContain("Check again");
    expect(p.hasStop).toBe(false);
  });
});

describe("the Give tile on the POP page (audit GIVE-003)", () => {
  const OTHER = "TpSaAdcdekunSpEFbXkx6NTr4RGvqioYxR";
  const line = async (saved: string | null, check: ServerCheck, list = afterCodes, listState: CauseListState = "verified") => {
    const { giveSelection, giveTileLine } = await import("@/lib/give/selection");
    return giveTileLine(giveSelection(saved, list, listState), check);
  };

  it("shows the tick only for a listed cause the server confirmed", async () => {
    expect(await line(MONSON, "confirmed")).toEqual({ text: "Giving to Monson Church", on: true });
  });

  it("a cached cause with a failed lookup is shown as last saved, with no tick and no 'Giving to'", async () => {
    const l = await line(MONSON, "unconfirmed");
    expect(l.on).toBe(false);
    expect(l.text).toBe("Last saved: Monson Church. Not confirmed just now.");
    expect(l.text).not.toMatch(/Giving to/);
  });

  it("no cache and a failed lookup says the choice could not be checked, not that nothing is picked", async () => {
    const l = await line(null, "unconfirmed");
    expect(l).toEqual({ text: "Couldn't check your Give choice. Tap to see it.", on: false });
    expect(l.text).not.toMatch(/Pick a church/);
  });

  it("a confirmed empty choice invites picking a cause", async () => {
    expect(await line(null, "confirmed")).toEqual({ text: "Pick a church or charity to support", on: false });
  });

  it("never ticks while checking, with the wallet locked, or for a cause the list does not name", async () => {
    for (const check of ["checking", "locked", "unconfirmed"] as ServerCheck[]) {
      for (const saved of [MONSON, OTHER, null]) expect((await line(saved, check)).on).toBe(false);
    }
    expect((await line(OTHER, "confirmed")).on).toBe(false); // saved, confirmed, but not on the list
    expect((await line(MONSON, "confirmed", [], "loading")).on).toBe(false);
    expect(await line(MONSON, "confirmed", [], "unavailable")).toEqual({ text: "A cause is saved. Tap to see it.", on: false });
  });
});
