import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POP_PAGE_DESCRIPTION, POP_PAGE_SHARE_DESCRIPTION } from "./pop-page-meta";

describe("audit REF-001: what the POP page says about itself", () => {
  it("names events and shops as the ways to earn POP, and the invitation separately", () => {
    expect(POP_PAGE_DESCRIPTION).toBe(
      "View your POP rank and points history, earn POP at events and shops, and invite friends through Honest Money.",
    );
    const [, earnClause, inviteClause] = POP_PAGE_DESCRIPTION.split(", ");
    expect(earnClause).toBe("earn POP at events and shops");
    expect(inviteClause).toBe("and invite friends through Honest Money.");
  });

  it("no description promises POP for a referral", () => {
    for (const text of [POP_PAGE_DESCRIPTION, POP_PAGE_SHARE_DESCRIPTION]) {
      expect(text).not.toMatch(/referr/i);
      expect(text).not.toMatch(/three ways/i);
    }
  });

  it("the page uses these descriptions and carries no other", () => {
    const page = readFileSync(new URL("../routes/leaderboard.tsx", import.meta.url), "utf8");
    const head = page.slice(page.indexOf("head: () =>"), page.indexOf("component:"));
    expect(head).toContain("content: POP_PAGE_DESCRIPTION");
    expect(head).toContain("content: POP_PAGE_SHARE_DESCRIPTION");
    expect(head.match(/content: "/g) ?? []).toEqual(['content: "', 'content: "']); // only og:type and twitter:card are literal
    expect(head).not.toMatch(/referr/i);
  });

  it("the unused earn list no longer offers POP for bringing a friend", () => {
    const list = readFileSync(new URL("../components/wallet-home.tsx", import.meta.url), "utf8");
    expect(list).not.toMatch(/Brought a friend/);
    expect(list).not.toMatch(/key: "referral"/);
  });
});
