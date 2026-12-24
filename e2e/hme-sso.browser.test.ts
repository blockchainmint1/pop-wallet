// Sign in with Honest Money, in a real browser, with Honest Money and the
// account service played by this test. Opt-in: it needs a running dev server
// (CARD_PAGE_URL, for example http://127.0.0.1:5199) whose VITE_SUPABASE_URL is
// that same address, as in production where the account service is served
// from the app's own domain. Skipped by default.
// Nothing leaves the machine: every other host is blocked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { fromJSON, toCrossJSONAsync } from "seroval";

const BASE = process.env.CARD_PAGE_URL;
const SHOTS = process.env.CARD_PAGE_SHOTS;
type Browser = import("playwright").Browser;
type Context = import("playwright").BrowserContext;
type Page = import("playwright").Page;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const USER = {
  id: "11111111-2222-4333-8444-555555555555", aud: "authenticated", role: "authenticated", email: "member@example.org",
  app_metadata: { provider: "email", hme_member_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }, user_metadata: {}, created_at: "2026-01-01T00:00:00Z",
};
const session = () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER.id, aud: "authenticated", role: "authenticated", email: USER.email, exp })}.sig`,
    token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "test-refresh", user: USER,
  };
};

describe.skipIf(!BASE)("Sign in with Honest Money in a browser", () => {
  let browser: Browser;
  const open: Context[] = [];

  /** A fresh visitor. `refuse` makes the wallet's server turn the ticket down with that reason. */
  async function visitor(kind: "phone" | "desktop", world: { refuse?: string | null } = {}) {
    const seen = { hub: [] as string[], exchanges: 0, otherHosts: [] as string[] };
    const ctx = await browser.newContext(
      kind === "phone" ? { viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1200, height: 800 } },
    );
    open.push(ctx);
    await ctx.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      // Honest Money: the member signs in there, and it sends them back with a ticket.
      if (url.origin === "https://honest.money") {
        if (url.pathname !== "/sso-login") return route.abort();
        seen.hub.push(url.toString());
        const back = `${url.searchParams.get("return_to")}?token=test-ticket-0123456789&popup=1`;
        return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><title>Honest Money</title><script>location.replace(${JSON.stringify(back)})</script>` });
      }
      if (url.origin !== new URL(BASE!).origin) {
        seen.otherHosts.push(url.origin);
        return route.abort();
      }
      // The account service, on the app's own address as in production.
      if (url.pathname.startsWith("/auth/v1/")) {
        if (url.pathname === "/auth/v1/verify") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session()) });
        if (url.pathname === "/auth/v1/user") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(USER) });
        return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      }
      if (url.pathname.startsWith("/rest/v1/")) return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
      if (!url.pathname.startsWith("/_serverFn/")) return route.continue();
      let name = decodeURIComponent(url.pathname.slice("/_serverFn/".length));
      try {
        name = (JSON.parse(Buffer.from(name, "base64url").toString("utf8")) as { export?: string }).export ?? name;
      } catch { /* not base64 JSON */ }
      let out: unknown;
      let status = 200;
      if (name.includes("exchangeHmeTicket")) {
        seen.exchanges++;
        const body = route.request().postData();
        const sent = body ? (fromJSON(JSON.parse(body)) as { data?: { token?: string } }) : undefined;
        if (sent?.data?.token !== "test-ticket-0123456789") { out = new Error("bad_ticket"); status = 500; }
        else if (world.refuse) { out = new Error(world.refuse); status = 500; }
        else out = { result: { tokenHash: "test-hash", email: USER.email, redirect: null }, error: undefined, context: undefined };
      } else { out = new Error(`not answered in this test: ${name}`); status = 500; }
      await route.fulfill({ status, headers: { "content-type": "application/json", "x-tss-serialized": "true" }, body: JSON.stringify(await toCrossJSONAsync(out, { refs: new Map() })) });
    });
    const page = await ctx.newPage();
    return { ctx, page, seen, world };
  }
  const signedIn = (page: Page) => page.evaluate(() => Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k) && (localStorage.getItem(k) ?? "").includes("test-refresh")));
  const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/sso-${name}.png` }); };
  const path = (page: Page) => { const u = new URL(page.url()); return u.pathname + u.search; };

  beforeAll(async () => {
    const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");
    browser = await chromium.launch();
  }, 60_000);
  afterAll(async () => {
    for (const c of open) await c.close().catch(() => {});
    await browser?.close();
  });

  it("on a phone: goes to Honest Money in the same window and comes all the way back to the page asked for, signed in", async () => {
    const { ctx, page, seen } = await visitor("phone");
    await page.goto(`${BASE}/login?redirect=${encodeURIComponent("/terms?from=test")}`);
    await page.waitForURL((u) => u.pathname === "/terms", { timeout: 60_000 });
    expect(path(page)).toBe("/terms?from=test");
    expect(seen.hub).toEqual([`https://honest.money/sso-login?popup=1&return_to=${encodeURIComponent(`${BASE}/sso`)}`]);
    expect(seen.exchanges).toBe(1);
    expect(ctx.pages()).toHaveLength(1); // no second tab or window was ever opened
    expect(await signedIn(page)).toBe(true);
    await shot(page, "1-phone-returned");
  }, 120_000);

  it("the old login screen is gone: no email box, no magic link, at any point", async () => {
    const { page } = await visitor("phone", { refuse: "expired" });
    const texts: string[] = [];
    page.on("framenavigated", async (f) => { if (f === page.mainFrame()) texts.push(await page.locator("body").innerText().catch(() => "")); });
    await page.goto(`${BASE}/login`);
    await page.getByText("Sign-in didn't finish").waitFor({ timeout: 60_000 });
    texts.push(await page.locator("body").innerText());
    expect(texts.join("\n")).not.toMatch(/magic link|you@domain\.com|Sign in to CryptoPOP/i);
    expect(await page.locator('input[type="email"]').count()).toBe(0);
    expect(await page.locator('a[href^="/login"]').count()).toBe(0);
  }, 120_000);

  it("when Honest Money and the wallet are not set up to match, it says so, offers no pointless retry, and leads back to the wallet", async () => {
    const { page, seen } = await visitor("phone", { refuse: "wrong_ticket_destination" });
    await page.goto(`${BASE}/login?redirect=%2Fprivacy`);
    await page.getByText("aren't connected properly").waitFor({ timeout: 60_000 });
    await shot(page, "2-not-connected");
    expect(await page.getByRole("button", { name: "Try again" }).count()).toBe(0);
    expect(await signedIn(page)).toBe(false);
    await page.getByRole("button", { name: "Back to the wallet" }).click();
    await page.waitForURL((u) => u.pathname === "/privacy", { timeout: 30_000 });
    expect(seen.hub).toHaveLength(1);
  }, 120_000);

  it("a sign-in that took too long can be tried again, and this time Honest Money is asked to show its sign-in box", async () => {
    const { page, seen, world } = await visitor("phone", { refuse: "expired" });
    await page.goto(`${BASE}/login?redirect=%2Fprivacy`);
    await page.getByText("took too long").waitFor({ timeout: 60_000 });
    world.refuse = null;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.waitForURL((u) => u.pathname === "/privacy", { timeout: 60_000 });
    expect(seen.hub).toHaveLength(2);
    expect(new URL(seen.hub[1]!).searchParams.get("prompt")).toBe("login");
    expect(await signedIn(page)).toBe(true);
  }, 120_000);

  it("someone already signed in who opens the old login address is sent straight on, without visiting Honest Money", async () => {
    const { page, seen } = await visitor("phone");
    await page.goto(`${BASE}/login?redirect=%2Fterms`);
    await page.waitForURL((u) => u.pathname === "/terms", { timeout: 60_000 });
    await page.goto(`${BASE}/login?redirect=%2Fprivacy`);
    await page.waitForURL((u) => u.pathname === "/privacy", { timeout: 60_000 });
    expect(seen.hub).toHaveLength(1);
  }, 120_000);

  it("a return address pointing at another site is ignored", async () => {
    const { page, seen } = await visitor("phone");
    await page.goto(`${BASE}/login?redirect=${encodeURIComponent("//evil.example/x")}`);
    await page.waitForURL((u) => u.origin === new URL(BASE!).origin && u.pathname === "/", { timeout: 60_000 });
    expect(seen.otherHosts.filter((h) => h.includes("evil"))).toEqual([]);
    expect(await signedIn(page)).toBe(true);
  }, 120_000);

  it("on a desktop browser: a separate window signs in and closes itself, and the page that asked stays put, now signed in", async () => {
    const { ctx, page, seen } = await visitor("desktop");
    await page.goto(`${BASE}/terms`);
    await page.waitForLoadState("networkidle").catch(() => {});
    const popupP = ctx.waitForEvent("page", { timeout: 30_000 });
    await page.evaluate(`import("${BASE}/src/lib/hme.ts").then((m) => m.openHmeLogin())`);
    const popup = await popupP;
    await popup.waitForEvent("close", { timeout: 60_000 });
    expect(path(page)).toBe("/terms");
    expect(seen.hub).toHaveLength(1);
    await expect.poll(() => signedIn(page), { timeout: 15_000 }).toBe(true);
    expect(ctx.pages()).toHaveLength(1);
  }, 120_000);
});
