import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hmeSiteCode, sendHubEvent, verifyHmeTicket } from "./hme.server";
const old = process.env.HME_ECOSYSTEM;
const oldSite = process.env.HME_SITE_CODE;
afterEach(() => {
  if (old === undefined) delete process.env.HME_ECOSYSTEM; else process.env.HME_ECOSYSTEM = old;
  if (oldSite === undefined) delete process.env.HME_SITE_CODE; else process.env.HME_SITE_CODE = oldSite;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function ticket(changes: Record<string, unknown> = {}) {
  process.env.HME_ECOSYSTEM = "audit-test-only-site-key";
  const body = Buffer.from(JSON.stringify({ iss: "honest.money", site: "pop-wallet", minerId: "test-member", email: "test@example.org", nonce: "test-nonce", exp: Math.floor(Date.now() / 1000) + 90, ...changes })).toString("base64url");
  return `${body}.${createHmac("sha256", "audit-test-only-site-key").update(body).digest("hex")}`;
}
it("accepts a pop-wallet ticket from honest.money", async () => expect((await verifyHmeTicket(ticket())).site).toBe("pop-wallet"));
it("rejects a ticket for another app", async () => expect(verifyHmeTicket(ticket({ site: "other-app" }))).rejects.toThrow());
it("rejects a ticket from another issuer", async () => expect(verifyHmeTicket(ticket({ iss: "attacker" }))).rejects.toThrow());
it("rejects expired tickets", async () => expect(verifyHmeTicket(ticket({ exp: Math.floor(Date.now() / 1000) - 1 }))).rejects.toThrow());

describe("the site code comes from the HME_SITE_CODE setting", () => {
  it("is pop-wallet when the setting is absent or blank", () => {
    delete process.env.HME_SITE_CODE;
    expect(hmeSiteCode()).toBe("pop-wallet");
    process.env.HME_SITE_CODE = "   ";
    expect(hmeSiteCode()).toBe("pop-wallet");
  });
  it("uses the setting, trimmed", () => {
    process.env.HME_SITE_CODE = " cryptopop-wallet\n";
    expect(hmeSiteCode()).toBe("cryptopop-wallet");
  });
  it("refuses a value that could not be a site code, rather than send it anywhere", () => {
    for (const bad of ["Pop-Wallet", "pop wallet", "a", "-pop", "pop_wallet", "x".repeat(41), "pop\r\nX-Evil: 1"]) {
      process.env.HME_SITE_CODE = bad;
      expect(() => hmeSiteCode()).toThrow("site code is not valid");
    }
  });
  it("a ticket must be for the configured site, and the default no longer passes once it is set", async () => {
    process.env.HME_SITE_CODE = "cryptopop-wallet";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await verifyHmeTicket(ticket({ site: "cryptopop-wallet" }))).site).toBe("cryptopop-wallet");
    await expect(verifyHmeTicket(ticket({ site: "pop-wallet" }))).rejects.toThrow("wrong_ticket_destination");
    // The mismatch is logged by name so it can be fixed; nothing else about the ticket is.
    expect(warn.mock.calls).toEqual([['[hme sso] ticket is for site "pop-wallet"; this app is "cryptopop-wallet"']]);
  });
  it("a ticket naming no site, or a non-text site, is refused", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(verifyHmeTicket(ticket({ site: undefined }))).rejects.toThrow("wrong_ticket_destination");
    await expect(verifyHmeTicket(ticket({ site: ["pop-wallet"] }))).rejects.toThrow("wrong_ticket_destination");
  });
  it("activity reports carry the configured site in the header and the body", async () => {
    process.env.HME_ECOSYSTEM = "audit-test-only-site-key";
    process.env.HME_SITE_CODE = "cryptopop-wallet";
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendHubEvent({ event: "service_used", member_id: "m-1" });
    const init = fetchMock.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>)["X-HME-Site"]).toBe("cryptopop-wallet");
    expect(JSON.parse(String(init.body)).service).toBe("cryptopop-wallet");
  });
});

describe("a ticket that is signed but malformed", () => {
  const signed = (raw: string) => {
    process.env.HME_ECOSYSTEM = "audit-test-only-site-key";
    const body = Buffer.from(raw).toString("base64url");
    return `${body}.${createHmac("sha256", "audit-test-only-site-key").update(body).digest("hex")}`;
  };
  it("is refused with a plain code that carries none of its contents", async () => {
    for (const raw of ["not json {member@example.org}", "null", "42", '"text"']) {
      const err = await verifyHmeTicket(signed(raw)).catch((e: Error) => e);
      expect((err as Error).message).toMatch(/^(bad_ticket|wrong_ticket_destination)$/);
    }
  });
});
