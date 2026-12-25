import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { accountFor, interpretReceivingReply, type ReceivingReady } from "@/lib/tsd-receiving";

/**
 * Audit findings TSD-001 and TSD-002 (report for dcd8943).
 *
 * TSD-001: everything the Top up sheet says about where to send must agree with the
 * networks the bridge confirmed for the wallet on screen. These tests feed real bridge
 * replies through the wallet's own reply check and render the real sheet, panel and
 * guides with the result.
 *
 * TSD-002: nothing may promise progress on this screen, and the member is told where
 * the money shows up and not to send twice.
 */

const WALLET = "TqPJxWqrUc9nArogSfcByJ1HuhXpysoQoc";
const OTHER_WALLET = "Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo";
const DEPOSIT = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const BASE = { chain: "base", label: "Base", tokens: [{ symbol: "USDC", contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }] };
const ETHEREUM = { chain: "ethereum", label: "Ethereum", tokens: [{ symbol: "USDC", contract: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" }] };

/** A bridge reply for `networks`, passed through the wallet's own check, as the app would hold it. */
function confirmed(networks: unknown[], destination = WALLET): ReceivingReady {
  const out = interpretReceivingReply(200, { status: "ready", destination, depositAddress: DEPOSIT, networks, minUsd: 10, maxUsd: 100000, feeBps: 50 }, destination);
  if (out.status !== "ready") throw new Error(`reply refused: ${out.code}`);
  return out;
}

// What the hook hands the sheet in each test. The real hook needs a browser, a wallet and the server.
const hook: { account: ReceivingReady | null; busy: boolean; note: string | null } = { account: null, busy: false, note: null };
vi.mock("./auto-topup-panel", async (original) => ({
  ...(await original<typeof import("./auto-topup-panel")>()),
  useDepositAddress: (address: string | null) => ({ account: accountFor(address, [hook.account]), busy: hook.busy, note: hook.note, show: () => {} }),
}));
vi.mock("@/lib/wallet/wallet-context", () => ({ useWallet: () => ({ status: "unlocked", address: WALLET, mnemonic: null }) }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
// The sheet's frame draws into a browser layer; here its contents are drawn in place.
vi.mock("@/components/ui/sheet", () => {
  const Plain = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Sheet: Plain, SheetContent: Plain, SheetHeader: Plain, SheetTitle: Plain, SheetDescription: Plain };
});

const { BridgeTopUpSheet } = await import("./bridge-topup-sheet");
const { DepositAddressPanel } = await import("./auto-topup-panel");
const { TopupGuides, TOPUP_GUIDES, guidesFor, openGuide, AFTER_SENDING } = await import("./topup-guides");

const text = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

function sheet(account: ReceivingReady | null, opts: { address?: string; note?: string | null } = {}) {
  hook.account = account; hook.note = opts.note ?? null;
  const html = renderToStaticMarkup(<BridgeTopUpSheet open onOpenChange={() => {}} address={opts.address ?? WALLET} />);
  return {
    html, text: text(html),
    guides: [...html.matchAll(/<button[^>]*data-guide="([a-z]+)"/g)].map((m) => m[1]),
    showsAddress: html.includes(DEPOSIT),
  };
}
const guide = (key: string, account: ReceivingReady | null) => text(renderToStaticMarkup(<TopupGuides account={account} picked={key} onPick={() => {}} />));

describe("TSD-001: the sheet's guidance agrees with the networks the bridge confirmed", () => {
  it("offers no Base guide when the bridge confirms Ethereum only", () => {
    const s = sheet(confirmed([ETHEREUM]));
    expect(s.showsAddress).toBe(true);
    expect(s.text).toContain("Send USDC on Ethereum to this address");
    expect(s.text).toContain("USDC on Ethereum only");
    expect(s.guides).toEqual([]);
    expect(s.text).not.toMatch(/\bBase\b/);
    expect(s.text).not.toMatch(/Coinbase|MetaMask|PayPal|Venmo/);
    expect(s.text).toContain("We don't have a step-by-step guide for Ethereum yet");
  });

  it("offers the Base guides when the bridge confirms Base only, and never mentions Ethereum", () => {
    const s = sheet(confirmed([BASE]));
    expect(s.text).toContain("Send USDC on Base to this address");
    expect(s.guides).toEqual(["coinbase", "metamask"]);
    expect(s.text).not.toMatch(/Ethereum/);
    expect(s.text).not.toMatch(/PayPal|Venmo|PYUSD/);
  });

  it("offers the Base guides when the bridge confirms both, and names both in the panel", () => {
    for (const networks of [[BASE, ETHEREUM], [ETHEREUM, BASE]]) {
      const s = sheet(confirmed(networks));
      expect(s.text).toContain("Send USDC on Base or Ethereum to this address");
      expect(s.text).toContain("USDC on Base or Ethereum only");
      expect(s.guides).toEqual(["coinbase", "metamask"]);
      expect(s.text).not.toMatch(/PayPal|Venmo|PYUSD/);
    }
  });

  it("gives no sending instructions before an address is confirmed", () => {
    const s = sheet(null);
    expect(s.showsAddress).toBe(false);
    expect(s.guides).toEqual([]);
    expect(s.text).toContain("Show my deposit address");
    expect(s.text).toContain("Don't send anything before then");
    expect(s.text).not.toMatch(/\bBase\b|Ethereum|USDC|PYUSD|Coinbase|MetaMask|PayPal|Venmo/);
    expect(s.html).not.toContain('data-testid="topup-guide-list"');
  });

  it("gives no sending instructions when the lookup failed", () => {
    for (const note of ["TSD Bridge didn't answer. Don't send funds. Try again in a minute.", "TSD Bridge sent something unexpected. Don't send funds. Try again later."]) {
      const s = sheet(null, { note });
      expect(s.text).toContain(note);
      expect(s.showsAddress).toBe(false);
      expect(s.guides).toEqual([]);
      expect(s.text).not.toMatch(/\bBase\b|Ethereum|USDC|Coinbase|MetaMask/);
    }
  });

  it("shows nothing fetched for another wallet after the wallet on screen changes", () => {
    const first = confirmed([BASE, ETHEREUM]);
    expect(sheet(first).showsAddress).toBe(true);
    const s = sheet(first, { address: OTHER_WALLET });
    expect(s.showsAddress).toBe(false);
    expect(s.guides).toEqual([]);
    expect(s.text).not.toMatch(/\bBase\b|Ethereum|Coinbase|MetaMask/);
    expect(accountFor(OTHER_WALLET, [first, null, undefined])).toBeNull();
    expect(accountFor(WALLET, [null, first])).toBe(first);
    expect(accountFor(null, [first])).toBeNull();
  });

  it("names a network by its chain, whatever label the reply carries", () => {
    const s = sheet(confirmed([{ ...ETHEREUM, label: "Base" }]));
    expect(s.text).toContain("Send USDC on Ethereum to this address");
    expect(s.text).not.toMatch(/\bBase\b/);
    expect(s.guides).toEqual([]);
    const swapped = sheet(confirmed([{ ...BASE, label: "Ethereum" }, { ...ETHEREUM, label: "<b>Solana</b>" }]));
    expect(swapped.text).toContain("Send USDC on Base or Ethereum to this address");
    expect(swapped.text).not.toMatch(/Solana/);
    expect(JSON.stringify(confirmed([{ ...ETHEREUM, label: "Base" }]))).not.toContain("label");
  });

  it("refuses a reply that pairs a chain with another chain's USDC contract, or any other contract", () => {
    const reply = (networks: unknown[]) => interpretReceivingReply(200, { status: "ready", destination: WALLET, depositAddress: DEPOSIT, networks, minUsd: 10, maxUsd: 100000, feeBps: 50 }, WALLET);
    expect(reply([{ ...ETHEREUM, tokens: BASE.tokens }])).toMatchObject({ status: "not_ready", code: "unexpected" });
    expect(reply([{ ...BASE, tokens: ETHEREUM.tokens }])).toMatchObject({ status: "not_ready", code: "unexpected" });
    expect(reply([{ ...BASE, tokens: [{ symbol: "USDC", contract: "0x00000000000000000000000000000000000000aA" }] }])).toMatchObject({ status: "not_ready", code: "unexpected" });
    expect(reply([{ ...BASE, tokens: [{ symbol: "USDC", contract: BASE.tokens[0].contract.toLowerCase() }] }]).status).toBe("ready");
  });

  it("opens a guide only when its coin and network are confirmed", () => {
    const both = confirmed([BASE, ETHEREUM]);
    const eth = confirmed([ETHEREUM]);
    expect(guidesFor(null)).toEqual([]);
    expect(guidesFor(eth)).toEqual([]);
    expect(guidesFor(both).map((g) => g.key)).toEqual(["coinbase", "metamask"]);
    // A guide left open from before is dropped as soon as it no longer fits.
    expect(openGuide("coinbase", both)?.key).toBe("coinbase");
    expect(openGuide("coinbase", eth)).toBeNull();
    expect(openGuide("coinbase", null)).toBeNull();
    // PYUSD is never confirmed, so those guides never open, whatever networks are confirmed.
    for (const key of ["paypal", "venmo"]) expect(openGuide(key, both)).toBeNull();
    expect(guide("coinbase", eth)).not.toMatch(/Coinbase|\bBase\b|Top up from/);
    expect(guide("coinbase", null).trim()).toBe("");
  });

  it("makes each guide's warning agree with the panel", () => {
    const onlyBase = guide("coinbase", confirmed([BASE]));
    expect(onlyBase).toContain("Send USDC on Base");
    expect(onlyBase).toContain("Your address takes USDC on Base only");
    expect(onlyBase).not.toMatch(/Ethereum/);
    const both = guide("metamask", confirmed([BASE, ETHEREUM]));
    expect(both).toContain("This guide sends on Base.");
    expect(both).toContain("Your address takes USDC on Base or Ethereum only");
    expect(both).not.toContain("the bridge won't see it");
    expect(both).toContain(DEPOSIT);
  });

  it("covers every guide in the list: each is shown only for its own coin and network", () => {
    const cases = [confirmed([BASE]), confirmed([ETHEREUM]), confirmed([BASE, ETHEREUM])];
    for (const g of TOPUP_GUIDES) for (const account of cases) {
      const fits = g.coin === "USDC" && account.networks.some((n) => n.chain === g.chain);
      expect(guidesFor(account).includes(g)).toBe(fits);
    }
  });
});

describe("TSD-002: no promised progress, and a way to check", () => {
  it("promises no progress on this screen anywhere in the new flow", () => {
    const both = confirmed([BASE, ETHEREUM]);
    for (const out of [sheet(both).text, sheet(null).text, guide("coinbase", both), guide("metamask", both)]) {
      expect(out).not.toMatch(/progress shows|usually lands|few minutes|Top-up progress|Come back here/i);
    }
  });

  it("says where the TSD shows up and not to send twice, on the panel and in each guide", () => {
    const both = confirmed([BASE, ETHEREUM]);
    expect(AFTER_SENDING).toMatch(/doesn't show progress/);
    expect(AFTER_SENDING).toMatch(/TSD balance on the wallet's home screen/);
    expect(AFTER_SENDING).toMatch(/Don't send the same transfer again/);
    expect(sheet(both).text).toContain(AFTER_SENDING);
    expect(text(renderToStaticMarkup(<DepositAddressPanel account={both} busy={false} note={null} onShow={() => {}} />))).toContain(AFTER_SENDING);
    for (const key of ["coinbase", "metamask"]) expect(guide(key, both)).toContain(AFTER_SENDING);
  });
});
