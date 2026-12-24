import { describe, expect, it } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { deriveTxcAddress } from "../wallet";
import { validateSend, tsdScript } from "./transaction-policy";
import { signPsbt } from "./sign";

const from = deriveTxcAddress("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
const to = deriveTxcAddress("legal winner thank year wave sausage worth useful legal winner thank yellow");
const network = { messagePrefix: "", bech32: "txc", bip32: { public: 0x0488b21e, private: 0x0488ade4 }, pubKeyHash: 0x42, scriptHash: 0x32, wif: 0xc1 };
function make(asset: "tsd" | "txc" = "txc", tweak?: (p: bitcoin.Psbt) => void, change?: bigint, recipientValue?: bigint) {
  const previous = new bitcoin.Transaction();
  previous.addInput(Buffer.alloc(32, 1), 0);
  previous.addOutput(bitcoin.address.toOutputScript(from, network), 2_000_000n);
  const p = new bitcoin.Psbt({ network });
  p.addInput({ hash: previous.getId(), index: 0, nonWitnessUtxo: previous.toBuffer() });
  if (asset === "tsd") p.addOutput({ script: tsdScript(1.25), value: 0n });
  p.addOutput({ address: to, value: recipientValue ?? (asset === "tsd" ? 10_000n : 100_000n) });
  p.addOutput({ address: from, value: change ?? (asset === "tsd" ? 1_980_000n : 1_890_000n) });
  tweak?.(p);
  return p.toBase64();
}
describe("independent transaction policy", () => {
  const intent = { asset: "txc" as const, from, to, amount: 0.001 };
  it("accepts exact TXC output with 10,000 sat fee", () => expect(validateSend(make(), intent, [from]).feeSats).toBe(10_000));
  it("accepts exact TSD property 39 and 1.25 tokens", () => expect(validateSend(make("tsd"), { ...intent, asset: "tsd", amount: 1.25 }, [from]).feeSats).toBe(10_000));
  it("rejects a substituted recipient", () => expect(() => validateSend(make(), { ...intent, to: from }, [from])).toThrow());
  it("rejects a changed amount", () => expect(() => validateSend(make(), { ...intent, amount: 0.002 }, [from])).toThrow());
  it("rejects extra outputs", () => expect(() => validateSend(make("txc", (p) => p.addOutput({ address: to, value: 1n })), intent, [from])).toThrow());
  it("rejects POP sends", () => expect(() => validateSend(make(), { ...intent, asset: "pop" } as unknown as typeof intent, [from])).toThrow("POP rewards"));
  it("rejects phPOP sends", () => expect(() => validateSend(make(), { ...intent, asset: "phpop" } as unknown as typeof intent, [from])).toThrow("POP rewards"));
  it("rejects excessive fees", () => {
    expect(() => validateSend(make("txc", undefined, 100_000n), intent, [from])).toThrow("fee");
  });
  it("rejects a changed TSD amount", () => expect(() => validateSend(make("tsd"), { ...intent, asset: "tsd", amount: 1.26 }, [from])).toThrow());
  it("signs and finalizes the checked TXC transaction", () => {
    const raw = signPsbt(make(), "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about", intent);
    const tx = bitcoin.Transaction.fromHex(raw);
    expect(tx.outs[0]?.value).toBe(100_000n);
    expect(tx.ins[0]?.script.length).toBeGreaterThan(0);
  });
  it("signs and finalizes the checked TSD transaction", () => {
    const raw = signPsbt(make("tsd"), "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about", { ...intent, asset: "tsd", amount: 1.25 });
    expect(bitcoin.Transaction.fromHex(raw).outs[0]?.script).toEqual(tsdScript(1.25));
  });
  it("accepts a combined TSD + TXC output to the same recipient", () => {
    const combo = { asset: "tsd" as const, from, to, amount: 1.25, txcAmount: 0.001 };
    expect(validateSend(make("tsd", undefined, 1_880_000n, 110_000n), combo, [from]).feeSats).toBe(10_000);
  });
  it("rejects a combined send with the wrong TXC amount", () => {
    const combo = { asset: "tsd" as const, from, to, amount: 1.25, txcAmount: 0.002 };
    expect(() => validateSend(make("tsd", undefined, undefined, 110_000n), combo, [from])).toThrow();
  });
  it("rejects extra TXC on a plain TXC send", () => {
    expect(() => validateSend(make(), { ...intent, txcAmount: 0.001 }, [from])).toThrow("ride along");
  });
  it("signs and finalizes a combined TSD + TXC transaction", () => {
    const combo = { asset: "tsd" as const, from, to, amount: 1.25, txcAmount: 0.001 };
    const raw = signPsbt(make("tsd", undefined, 1_880_000n, 110_000n), "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about", combo);
    const tx = bitcoin.Transaction.fromHex(raw);
    expect(tx.outs[0]?.script).toEqual(tsdScript(1.25));
    expect(tx.outs[1]?.value).toBe(110_000n);
  });
});

// Funding a card pocket: the recipient's TXC delivered as several coins.
describe("the same total as several coins (card funding)", () => {
  const other = deriveTxcAddress("letter advice cage absurd amount doctor acoustic avoid letter advice cage above");
  const MNEMONIC = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  // 1.25 TSD with 0.00800003 TXC as 8 coins: 10,000 + 800,003 = 810,003 sats.
  const tsd = { asset: "tsd" as const, from, to, amount: 1.25, txcAmount: 0.00800003, txcParts: 8 };
  const coins = [101_253n, ...Array<bigint>(7).fill(101_250n)];
  const FEE = 6_000n;
  /** A funding transaction: [token payload?, coins..., change]. */
  function fund(outs: { address: string; value: bigint }[], o: { token?: boolean; fee?: bigint } = {}) {
    const previous = new bitcoin.Transaction();
    previous.addInput(Buffer.alloc(32, 1), 0);
    previous.addOutput(bitcoin.address.toOutputScript(from, network), 5_000_000n);
    const p = new bitcoin.Psbt({ network });
    p.addInput({ hash: previous.getId(), index: 0, nonWitnessUtxo: previous.toBuffer() });
    if (o.token !== false) p.addOutput({ script: tsdScript(1.25), value: 0n });
    for (const out of outs) p.addOutput(out);
    const spent = outs.reduce((a, b) => a + b.value, 0n);
    p.addOutput({ address: from, value: 5_000_000n - spent - (o.fee ?? FEE) });
    return p.toBase64();
  }
  const toCard = (values: bigint[]) => values.map((value) => ({ address: to, value }));

  it("accepts exactly the expected coins, in any order", () => {
    expect(validateSend(fund(toCard(coins)), tsd, [from]).feeSats).toBe(Number(FEE));
    expect(validateSend(fund(toCard([...coins].reverse())), tsd, [from]).feeSats).toBe(Number(FEE));
  });
  it("accepts a plain TXC send as several coins", () => {
    const txc = { asset: "txc" as const, from, to, amount: 0.005, txcParts: 5 };
    expect(validateSend(fund(toCard(Array(5).fill(100_000n)), { token: false }), txc, [from]).feeSats).toBe(Number(FEE));
  });
  it("signs it", () => {
    const tx = bitcoin.Transaction.fromHex(signPsbt(fund(toCard(coins)), MNEMONIC, tsd));
    expect(tx.outs).toHaveLength(10); // token payload, 8 coins, change
    expect(tx.outs.slice(1, 9).every((o) => bitcoin.address.fromOutputScript(o.script, network) === to)).toBe(true);
  });

  it("rejects a satoshi moved from one coin to another", () => {
    const moved = [...coins];
    moved[1] = moved[1]! + 1n;
    moved[2] = moved[2]! - 1n;
    expect(() => validateSend(fund(toCard(moved)), tsd, [from])).toThrow("unexpected recipient");
  });
  it("rejects one coin sent to somebody else", () => {
    const outs = toCard(coins);
    outs[4] = { address: other, value: coins[4]! };
    expect(() => validateSend(fund(outs), tsd, [from])).toThrow("unexpected recipient");
  });
  it("rejects a missing coin, even when the difference comes back as change", () =>
    expect(() => validateSend(fund(toCard(coins.slice(0, 7))), tsd, [from])).toThrow("do not match"));
  it("rejects an extra coin", () =>
    expect(() => validateSend(fund(toCard([...coins, 101_250n])), tsd, [from])).toThrow("unexpected recipient"));
  it("rejects one big coin when several were asked for", () =>
    expect(() => validateSend(fund(toCard([810_003n])), tsd, [from])).toThrow("unexpected recipient"));
  it("rejects several coins when one was asked for: an ordinary payment can never be split", () => {
    const plain = { asset: "tsd" as const, from, to, amount: 1.25, txcAmount: 0.00800003 };
    expect(() => validateSend(fund(toCard(coins)), plain, [from])).toThrow("unexpected recipient");
    expect(validateSend(fund(toCard([810_003n])), plain, [from]).feeSats).toBe(Number(FEE));
  });
  it("rejects a different count than the one approved", () =>
    expect(() => validateSend(fund(toCard(coins)), { ...tsd, txcParts: 4 }, [from])).toThrow("unexpected recipient"));
  it("rejects a count outside 2 to 8", () => {
    for (const bad of [1, 0, 9, 2.5, -3, Number.NaN])
      expect(() => validateSend(fund(toCard(coins)), { ...tsd, txcParts: bad }, [from])).toThrow("Invalid number of coins");
  });
  it("rejects splitting a TSD send that carries no TXC", () =>
    expect(() => validateSend(fund(toCard([5_000n, 5_000n])), { asset: "tsd", from, to, amount: 1.25, txcParts: 2 }, [from])).toThrow("no TXC to deliver"));
  it("rejects coins smaller than the network minimum", () => {
    const tiny = { asset: "txc" as const, from, to, amount: 0.0005, txcParts: 8 };
    expect(() => validateSend(fund(toCard(Array(8).fill(6_250n)), { token: false }), tiny, [from])).toThrow("below the network minimum");
  });
  it("still caps the fee: the allowance grows only by the extra outputs", () => {
    // 1 input, token payload, 8 coins, change: (10 + 148 + 34 * 9 + 30) * 200 + 9,999 = 108,799
    expect(validateSend(fund(toCard(coins), { fee: 108_799n }), tsd, [from]).feeSats).toBe(108_799);
    expect(() => validateSend(fund(toCard(coins), { fee: 108_800n }), tsd, [from])).toThrow("fee");
    // An unsplit send keeps its old allowance: (10 + 148 + 34 * 2 + 30) * 200 + 9,999 = 61,199
    const plain = { asset: "tsd" as const, from, to, amount: 1.25, txcAmount: 0.00800003 };
    expect(validateSend(fund(toCard([810_003n]), { fee: 61_199n }), plain, [from]).feeSats).toBe(61_199);
    expect(() => validateSend(fund(toCard([810_003n]), { fee: 61_200n }), plain, [from])).toThrow("fee");
  });
});
