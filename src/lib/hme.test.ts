import { describe, expect, it } from "vitest";
import {
  clearConfirmation, hmeLoginUrl, noteSignedIn, noteSignedOut, pendingConfirmation, rememberConfirmation, rememberReturnPath, safeReturnPath,
  signInOpensWindow, takeReturnPath,
} from "./hme";

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), raw: m };
}

describe("where sign-in may send a member back to", () => {
  it("accepts pages of this app, with their query and fragment", () => {
    for (const ok of ["/", "/settings", "/claim/abc123", "/nfc/7?tab=limits", "/leaderboard#mine", "/events/spring-fair?ref=x"]) expect(safeReturnPath(ok)).toBe(ok);
  });
  it("refuses other sites, however they are spelled", () => {
    for (const bad of ["https://evil.example/", "//evil.example/", "/\\evil.example", "\\\\evil.example", "javascript:alert(1)", "evil.example", "", " /settings", "/a\nb", "/a\tb"])
      expect(safeReturnPath(bad)).toBeNull();
  });
  it("refuses the sign-in pages themselves, so sign-in can never loop", () => {
    for (const bad of ["/sso", "/sso?token=x", "/login", "/login?redirect=/login", "/logout", "/auth/callback", "/auth/callback?code=1", "/sso#x"]) expect(safeReturnPath(bad)).toBeNull();
    expect(safeReturnPath("/sso-tsd")).toBe("/sso-tsd"); // a different page
  });
  it("refuses anything that is not text, and anything absurdly long", () => {
    for (const bad of [null, undefined, 5, {}, ["/settings"], new Event("click")]) expect(safeReturnPath(bad)).toBeNull();
    expect(safeReturnPath(`/${"a".repeat(600)}`)).toBeNull();
  });
});

describe("remembering the page across the trip to Honest Money", () => {
  it("returns the member to the page they left, once", () => {
    const s = store();
    rememberReturnPath("/nfc/7?tab=limits", s);
    expect(takeReturnPath(s)).toBe("/nfc/7?tab=limits");
    expect(takeReturnPath(s)).toBe("/"); // forgotten after one use
  });
  it("falls back to the wallet's first screen when nothing safe was saved", () => {
    const s = store();
    expect(takeReturnPath(s)).toBe("/");
    rememberReturnPath("https://evil.example/", s);
    expect(s.raw.size).toBe(0);
    expect(takeReturnPath(s)).toBe("/");
  });
  it("does not trust what is in storage: a planted address is ignored and cleared", () => {
    const s = store();
    s.setItem("hme.sso.return", "//evil.example/steal");
    expect(takeReturnPath(s)).toBe("/");
    expect(s.raw.size).toBe(0);
  });
  it("works without storage at all", () => {
    expect(() => rememberReturnPath("/settings", null)).not.toThrow();
    expect(takeReturnPath(null)).toBe("/");
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(() => rememberReturnPath("/settings", broken)).not.toThrow();
    expect(takeReturnPath(broken)).toBe("/");
  });
});

describe("the Honest Money sign-in address", () => {
  it("is the documented one, returning to this site's /sso page", () => {
    expect(hmeLoginUrl("https://app.cryptopop.org")).toBe("https://honest.money/sso-login?popup=1&return_to=https%3A%2F%2Fapp.cryptopop.org%2Fsso");
  });
  it("asks for the sign-in box after a sign-out", () => {
    expect(hmeLoginUrl("https://app.cryptopop.org", { prompt: true })).toBe("https://honest.money/sso-login?popup=1&prompt=login&return_to=https%3A%2F%2Fapp.cryptopop.org%2Fsso");
  });
  it("never carries the return page or anything else of the member's to Honest Money", () => {
    const u = new URL(hmeLoginUrl("https://app.cryptopop.org", { prompt: true }));
    expect([...u.searchParams.keys()].sort()).toEqual(["popup", "prompt", "return_to"]);
  });
});

describe("when a separate sign-in window is used", () => {
  it("only in a desktop browser tab", () => expect(signInOpensWindow({ finePointer: true, installed: false })).toBe(true));
  it("never on a phone or in the installed app", () => {
    expect(signInOpensWindow({ finePointer: false, installed: false })).toBe(false);
    expect(signInOpensWindow({ finePointer: true, installed: true })).toBe(false);
    expect(signInOpensWindow({ finePointer: false, installed: true })).toBe(false);
  });
});

describe("a confirmation code that is awaited", () => {
  const ID = "0b8f6c1e-2a4d-4e7b-9c3a-5d6e7f8a9b0c";
  it("is remembered for this tab until its ten minutes are up", () => {
    const s = store();
    const saved = rememberConfirmation({ id: ID, sentTo: "j•••@example.org", minutes: 10 }, s, 1_000_000);
    expect(saved).toEqual({ id: ID, sentTo: "j•••@example.org", until: 1_600_000 });
    expect(pendingConfirmation(s, 1_000_001)).toEqual(saved);
    expect(pendingConfirmation(s, 1_599_999)).toEqual(saved); // still there after a reload
    expect(pendingConfirmation(s, 1_600_000)).toBeNull();
    expect(s.raw.size).toBe(0); // and cleared once stale
  });
  it("holds only the reference and the masked address, never a code", () => {
    const s = store();
    rememberConfirmation({ id: ID, sentTo: "j•••@example.org", minutes: 10 }, s, 0);
    expect(Object.keys(JSON.parse(s.getItem("hme.sso.confirm")!)).sort()).toEqual(["id", "sentTo", "until"]);
  });
  it("is forgotten when cleared", () => {
    const s = store();
    rememberConfirmation({ id: ID, sentTo: "x", minutes: 10 }, s, 0);
    clearConfirmation(s);
    expect(pendingConfirmation(s, 1)).toBeNull();
  });
  it("ignores anything planted in storage that is not a well-formed, unexpired entry", () => {
    for (const bad of ["not json", "null", "[]", JSON.stringify({ id: "x", sentTo: "a", until: 9e15 }), JSON.stringify({ id: ID, sentTo: 5, until: 2000 }),
      JSON.stringify({ id: ID, sentTo: "a", until: 1000 + 2 * 3600_000 }), JSON.stringify({ id: ID, sentTo: "a", until: "2000" })]) {
      const s = store();
      s.setItem("hme.sso.confirm", bad);
      expect(pendingConfirmation(s, 1000)).toBeNull();
    }
  });
  it("works without storage", () => {
    expect(rememberConfirmation({ id: ID, sentTo: "x", minutes: 10 }, null, 0).until).toBe(600_000);
    expect(pendingConfirmation(null)).toBeNull();
    expect(() => clearConfirmation(null)).not.toThrow();
  });
});

describe("after signing out", () => {
  it("the flag is set on sign-out and cleared on sign-in", () => {
    const s = store();
    noteSignedOut(s);
    expect(s.getItem("hme.sso.prompt")).toBe("1");
    noteSignedIn(s);
    expect(s.getItem("hme.sso.prompt")).toBeNull();
  });
});
