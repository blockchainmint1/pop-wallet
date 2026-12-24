// The real card page in a real browser, against a pretend chain.
// Opt-in: needs a running dev server and a Chromium driver, so it is skipped
// unless CARD_PAGE_URL is set (for example http://127.0.0.1:5199).
// Nothing leaves the machine: every request to another host is blocked and
// every server call is answered here.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { fromJSON, toCrossJSONAsync } from "seroval";
import { fakeChain, MNEMONIC } from "../src/lib/test-support/fake-chain";
import { buildUnsignedSend } from "../src/lib/send.server";

const BASE = process.env.CARD_PAGE_URL;
const SHOTS = process.env.CARD_PAGE_SHOTS;
type Page = import("playwright").Page;

describe.skipIf(!BASE)("card page in a browser", () => {
  let browser: import("playwright").Browser;
  let page: Page;
  let chain: ReturnType<typeof fakeChain>;
  const calls: string[] = [];
  const dialogs: string[] = [];
  const pageErrors: string[] = [];

  /** After a reload the wallet asks for its password again, as it does for a real owner. */
  const open = async () => {
    const pw = page.getByPlaceholder("Wallet password");
    const cardName = page.getByText("Blue card");
    await Promise.race([pw.waitFor({ timeout: 60_000 }), cardName.waitFor({ timeout: 60_000 })]).catch(() => {});
    if (await pw.isVisible()) {
      await pw.fill("correct horse battery");
      await page.getByRole("button", { name: "Unlock", exact: true }).click();
    }
  };
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stands in for seven differently-shaped server calls
  async function answer(name: string, data: any): Promise<unknown> {
    const card = chain.card(!chain.state.disabled.length);
    switch (name) {
      case "nfcListCards":
        return {
          botName: null, telegramCode: null, telegramLinked: false, usedIndices: [card.index],
          cards: !chain.state.killed.length
            ? [{ id: card.id, label: "Blue card", uidHint: "A1B2", index: card.index, address: card.address, perTapUsd: 25, dailyUsd: 100, pinAboveUsd: 50, enabled: card.enabled, locked: false, payments: [] }]
            : [],
        };
      case "getAddressChainSummary": {
        const mine = data.address === chain.pocket;
        const pendingTxs = [...chain.txs.values()].filter((t) => t.state === "pending").length + chain.coins.filter((c) => !c.confirmed && !c.spentBy).length;
        return {
          txc: mine ? chain.spendable().reduce((a, c) => a + c.value, 0) / 1e8 : 0,
          tsd: mine ? chain.state.tsd : 0,
          txcPendingTxs: mine ? pendingTxs : 0,
          pending: [], history: [],
        };
      }
      case "prepareSend":
        return buildUnsignedSend(data);
      case "broadcastSignedTx": {
        const r = chain.broadcast(data.rawHex ?? data.hex ?? data.raw);
        if (!r.ok) throw new Error(r.error);
        return { ok: true, txid: r.txid };
      }
      case "getTransferStatus": {
        const t = chain.txs.get(data.txid);
        if (!t || t.state === "dropped") return { state: "missing", omniValid: null };
        return { state: t.state, omniValid: t.omniValid };
      }
      case "nfcUpdateCard":
        if (data.enabled === false || data.body?.enabled === false || JSON.stringify(data).includes('\\"enabled\\":false')) chain.state.disabled.push(card.id);
        return { ok: true };
      case "nfcKillCard":
        chain.state.killed.push(card.id);
        return { ok: true };
      default:
        throw new Error(`not answered in this test: ${name}`);
    }
  }

  beforeAll(async () => {
    chain = fakeChain({ coins: [600_000, 300_000], tsd: 42.5 });
    const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 2 });
    await ctx.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(BASE!).origin) return route.abort();
      if (!url.pathname.startsWith("/_serverFn/")) return route.continue();
      const id = decodeURIComponent(url.pathname.slice("/_serverFn/".length));
      let name = id;
      try {
        const decoded = Buffer.from(id, "base64url").toString("utf8");
        name = (JSON.parse(decoded) as { export?: string }).export ?? decoded;
      } catch { /* id is not base64 JSON; matched by substring below */ }
      const known = ["nfcListCards", "getAddressChainSummary", "prepareSend", "broadcastSignedTx", "getTransferStatus", "nfcUpdateCard", "nfcKillCard"];
      name = known.find((k) => name.includes(k)) ?? name;
      const body = route.request().postData();
      const payload = body ? (fromJSON(JSON.parse(body)) as { data?: unknown }) : undefined;
      calls.push(name);
      let out: unknown;
      let status = 200;
      try {
        out = { result: await answer(name, payload?.data), error: undefined, context: undefined };
      } catch (e) {
        out = e;
        status = 500;
      }
      await route.fulfill({
        status,
        headers: { "content-type": "application/json", "x-tss-serialized": "true" },
        body: JSON.stringify(await toCrossJSONAsync(out, { refs: new Map() })),
      });
    });
    page = await ctx.newPage();
    page.on("dialog", (d) => { dialogs.push(d.message()); void d.accept(); });
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/nfc`);
    // Passed as text so the test runner leaves the browser-side import alone.
    await page.evaluate(`(async () => {
      const v = await import("${BASE}/src/lib/wallet/vault.ts");
      await v.createVault(${JSON.stringify(MNEMONIC)}, "correct horse battery", "generated");
    })()`);
    await page.reload();
    await open();
  }, 120_000);

  afterEach(async (t) => {
    if (t.task.result?.state !== "fail" || !SHOTS) return;
    console.log("PAGE TEXT:", (await page.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 900));
    console.log("SERVER CALLS:", calls.join(", "));
    console.log("DIALOGS:", dialogs.join(" || "), "ERRORS:", pageErrors.join(" || "));
    await shot(`failed-${t.task.name.slice(0, 20).replace(/\W+/g, "-")}`);
  });

  afterAll(async () => {
    await browser?.close();
    vi.unstubAllGlobals();
  });

  it("shows the card with its balance and the Lost/Remove button", async () => {
    await page.getByText("Blue card").waitFor({ timeout: 60_000 });
    expect(await page.getByText("42.50").count()).toBeGreaterThan(0);
    await page.getByText("Blue card").click(); // the card's own page holds its controls
    await page.getByRole("button", { name: "Lost/Remove" }).waitFor();
    await shot("1-card-open");
  }, 90_000);

  it("Lost/Remove: turns the card off, sends the funds, and keeps the card listed while it waits", async () => {
    await page.getByRole("button", { name: "Lost/Remove" }).click();
    await page.getByText("Being removed").waitFor({ timeout: 30_000 });
    await page.getByText(/on its way to your wallet/).waitFor();
    await shot("2-waiting");
    expect(chain.state.broadcasts).toHaveLength(1);
    expect(chain.state.disabled).toHaveLength(1);
    expect(chain.state.killed).toEqual([]);
    expect(await page.getByText("Blue card").count()).toBe(1);
    expect(dialogs.at(-1)).toMatch(/Blue card|remove/i);
  }, 60_000);

  it("a reload does not lose the removal, and nothing is sent twice", async () => {
    await page.reload();
    await open();
    await page.getByText("Blue card").waitFor({ timeout: 60_000 });
    await page.getByText(/on its way to your wallet/).waitFor({ timeout: 30_000 });
    await shot("3-after-reload");
    expect(chain.state.broadcasts).toHaveLength(1);
    expect(chain.state.killed).toEqual([]);
  }, 90_000);

  it("once the network confirms, Check now removes the card", async () => {
    chain.confirm(chain.state.broadcasts[0]!);
    await page.getByRole("button", { name: "Check now" }).click();
    await page.getByText("This card has been removed.").waitFor({ timeout: 30_000 });
    expect(await page.getByRole("button", { name: "Lost/Remove" }).count()).toBe(0);
    await shot("4-removed");
    expect(chain.state.killed).toHaveLength(1);
    expect(chain.state.walletTsd).toBe(42.5);
    expect(chain.state.broadcasts).toHaveLength(1);
    expect(pageErrors).toEqual([]);
  }, 60_000);
});
