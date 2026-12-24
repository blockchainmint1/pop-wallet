import { describe, expect, it } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { deriveTxcAddress } from "./wallet";
import { tsdScript, validateSend } from "./wallet/transaction-policy";
import { pocketAddress, signPocketSend } from "./wallet/nfc-cards";
import {
  formatTxc,
  isFeeShortfall,
  NO_TXC_FOR_FEE,
  satsRoundTrip,
  sweepIntent,
  sweepRecipientSats,
  sweepableTsd,
  TOO_LITTLE_TXC,
} from "./send-sweep";

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const wallet = deriveTxcAddress(MNEMONIC);
const pocket = pocketAddress(MNEMONIC, 3);
const network = {
  messagePrefix: "",
  bech32: "txc",
  bip32: { public: 0x0488b21e, private: 0x0488ade4 },
  pubKeyHash: 0x42,
  scriptHash: 0x32,
  wif: 0xc1,
};

/** An emptying transaction the way the server builds it: every coin in, no change out. */
function emptying(
  asset: "tsd" | "txc",
  coins: number[],
  recipientSats: number,
  opts: { tsd?: number; payTo?: string } = {},
) {
  const p = new bitcoin.Psbt({ network });
  coins.forEach((value, i) => {
    const previous = new bitcoin.Transaction();
    previous.addInput(Buffer.alloc(32, i + 1), 0);
    previous.addOutput(bitcoin.address.toOutputScript(pocket, network), BigInt(value));
    p.addInput({ hash: previous.getId(), index: 0, nonWitnessUtxo: previous.toBuffer() });
  });
  if (asset === "tsd") p.addOutput({ script: tsdScript(opts.tsd ?? 12.5), value: 0n });
  p.addOutput({ address: opts.payTo ?? wallet, value: BigInt(recipientSats) });
  return p.toBase64();
}
const feeFor = (inputs: number, asset: "tsd" | "txc", rate = 10) =>
  (10 + 148 * inputs + 68 + (asset === "tsd" ? 30 : 0)) * rate;

describe("emptying an address: the recipient's figure", () => {
  it("is everything except the fee", () =>
    expect(sweepRecipientSats(1_000_000, 2_560, "txc")).toBe(997_440));
  it("refuses when what is left is below the network minimum", () => {
    expect(() => sweepRecipientSats(12_000, 2_560, "txc")).toThrow(TOO_LITTLE_TXC);
    expect(() => sweepRecipientSats(2_000, 2_560, "txc")).toThrow(TOO_LITTLE_TXC);
  });
  it("shaves a few satoshis when the exact figure can't be written as a coin amount", () => {
    const awkward = 507_845_831_512; // (n / 1e8) * 1e8 misses by a fraction
    expect(satsRoundTrip(awkward)).toBe(false);
    const out = sweepRecipientSats(awkward + 2_560, 2_560, "txc");
    expect(out).toBeLessThanOrEqual(awkward);
    expect(awkward - out).toBeLessThan(64);
    expect(satsRoundTrip(out)).toBe(true);
  });
  it("always returns a figure the wallet's checker can read", () => {
    for (let i = 0; i < 20_000; i++) {
      const input = 20_000 + Math.floor(Math.random() * 2e12);
      expect(satsRoundTrip(sweepRecipientSats(input, 2_560, "txc"))).toBe(true);
    }
  });
});

describe("emptying an address: the request the wallet checks against", () => {
  it("TXC only: the whole figure as a TXC amount", () =>
    expect(sweepIntent("txc", wallet, 0, 97_440)).toEqual({
      asset: "txc",
      to: wallet,
      amount: 0.0009744,
    }));
  it("TSD: all the TSD with the leftover TXC riding along", () =>
    expect(sweepIntent("tsd", wallet, 12.5, 110_000)).toEqual({
      asset: "tsd",
      to: wallet,
      amount: 12.5,
      txcAmount: 0.001,
    }));
  it("TSD with nothing spare: no TXC rider", () =>
    expect(sweepIntent("tsd", wallet, 12.5, 10_000)).toEqual({
      asset: "tsd",
      to: wallet,
      amount: 12.5,
    }));
  it("refuses figures that make no sense", () => {
    expect(() => sweepIntent("txc", wallet, 0, 9_999)).toThrow();
    expect(() => sweepIntent("txc", wallet, 0, 1.5)).toThrow();
    expect(() => sweepIntent("tsd", wallet, 0, 110_000)).toThrow("No TSD");
  });
});

describe("emptying a card pocket passes the wallet's independent check", () => {
  it("TSD plus leftover TXC, two coins, no change", () => {
    const coins = [900_000, 150_000];
    const fee = feeFor(2, "tsd");
    const recipientSats = sweepRecipientSats(1_050_000, fee, "tsd");
    const intent = sweepIntent("tsd", wallet, 12.5, recipientSats);
    const checked = validateSend(
      emptying("tsd", coins, recipientSats),
      { ...intent, from: pocket },
      [pocket],
    );
    expect(checked.feeSats).toBe(fee);
    expect(checked.inputs).toHaveLength(2);
  });
  it("TXC only, no change", () => {
    const fee = feeFor(1, "txc");
    const recipientSats = sweepRecipientSats(100_000, fee, "txc");
    const intent = sweepIntent("txc", wallet, 0, recipientSats);
    expect(
      validateSend(emptying("txc", [100_000], recipientSats), { ...intent, from: pocket }, [pocket])
        .feeSats,
    ).toBe(fee);
  });
  it("is signed with the pocket's own key", () => {
    const fee = feeFor(1, "tsd");
    const recipientSats = sweepRecipientSats(1_000_000, fee, "tsd");
    const raw = signPocketSend(
      emptying("tsd", [1_000_000], recipientSats),
      MNEMONIC,
      3,
      sweepIntent("tsd", wallet, 12.5, recipientSats),
    );
    const tx = bitcoin.Transaction.fromHex(raw);
    expect(tx.outs).toHaveLength(2);
    expect(tx.outs[1]?.value).toBe(BigInt(recipientSats));
    expect(tx.ins[0]?.script.length).toBeGreaterThan(0);
  });
  it("refuses a transaction that pays someone else", () => {
    const stranger = deriveTxcAddress(
      "legal winner thank year wave sausage worth useful legal winner thank yellow",
    );
    const recipientSats = sweepRecipientSats(1_000_000, feeFor(1, "tsd"), "tsd");
    const intent = sweepIntent("tsd", wallet, 12.5, recipientSats);
    expect(() =>
      signPocketSend(
        emptying("tsd", [1_000_000], recipientSats, { payTo: stranger }),
        MNEMONIC,
        3,
        intent,
      ),
    ).toThrow();
  });
  it("refuses when the server reports one figure and builds another", () => {
    const recipientSats = sweepRecipientSats(1_000_000, feeFor(1, "tsd"), "tsd");
    const intent = sweepIntent("tsd", wallet, 12.5, recipientSats);
    expect(() =>
      signPocketSend(emptying("tsd", [1_000_000], recipientSats - 50_000), MNEMONIC, 3, intent),
    ).toThrow();
  });
  it("refuses a different TSD amount than the pocket holds", () => {
    const recipientSats = sweepRecipientSats(1_000_000, feeFor(1, "tsd"), "tsd");
    const intent = sweepIntent("tsd", wallet, 12.5, recipientSats);
    expect(() =>
      signPocketSend(emptying("tsd", [1_000_000], recipientSats, { tsd: 1 }), MNEMONIC, 3, intent),
    ).toThrow();
  });
  it("refuses a fee beyond the wallet's safety limit", () => {
    const intent = sweepIntent("txc", wallet, 0, 100_000);
    expect(() =>
      signPocketSend(emptying("txc", [2_000_000], 100_000), MNEMONIC, 3, intent),
    ).toThrow("fee");
  });
});

describe("emptying an address: findings from the release review", () => {
  it("checks the TXC riding along with TSD, not just the total (15,000,000,006 sat case)", () => {
    const total = 15_000_000_006;
    expect(satsRoundTrip(total)).toBe(true); // the total alone looks fine
    expect(satsRoundTrip(total - 10_000)).toBe(false); // the part the wallet reads does not
    const out = sweepRecipientSats(total + 2_560, 2_560, "tsd");
    expect(out).toBeLessThan(total);
    expect(total - out).toBeLessThan(64);
    expect(satsRoundTrip(out - 10_000)).toBe(true);
    const intent = sweepIntent("tsd", wallet, 1, out);
    expect(
      Math.abs(intent.txcAmount! * 1e8 - Math.round(intent.txcAmount! * 1e8)),
    ).toBeLessThanOrEqual(1e-6);
    expect(() => sweepIntent("tsd", wallet, 1, total)).toThrow("doesn't add up");
  });
  it("the rider is always readable, for any pocket size", () => {
    for (let i = 0; i < 20_000; i++) {
      const input = 30_000 + Math.floor(Math.random() * 2e12);
      const out = sweepRecipientSats(input, 2_560, "tsd");
      expect(out === 10_000 || satsRoundTrip(out - 10_000)).toBe(true);
    }
  });
  it("a TSD send with nothing spare is exactly the token marker", () =>
    expect(sweepRecipientSats(12_560, 2_560, "tsd")).toBe(10_000));
  it("TSD goes in whole cents; the fraction is reported, not lost track of", () => {
    expect(sweepableTsd(1.001)).toEqual({ send: 1, residual: 0.001 });
    expect(sweepableTsd(42.5)).toEqual({ send: 42.5, residual: 0 });
    expect(sweepableTsd(0.29)).toEqual({ send: 0.29, residual: 0 }); // 0.29 * 100 is 28.999… in floating point
    expect(sweepableTsd(19.99)).toEqual({ send: 19.99, residual: 0 });
    expect(sweepableTsd(0.004)).toEqual({ send: 0, residual: 0.004 });
    expect(sweepableTsd(0)).toEqual({ send: 0, residual: 0 });
    expect(sweepableTsd(Number.NaN)).toEqual({ send: 0, residual: 0 });
  });
  it("every whole-cent amount is sent unchanged", () => {
    for (let cents = 1; cents <= 200_000; cents += 7)
      expect(sweepableTsd(cents / 100).send).toBe(cents / 100);
  });
  it("shows TXC exactly, including the 0.0001 marker", () => {
    expect(formatTxc(10_000)).toBe("0.0001");
    expect(formatTxc(897_440)).toBe("0.0089744");
    expect(formatTxc(100_000_000)).toBe("1");
    expect(formatTxc(1)).toBe("0.00000001");
    expect(formatTxc(0)).toBe("0");
  });
  it("recognises both ways the builder says an address can't pay its own fee", () => {
    expect(isFeeShortfall(new Error(TOO_LITTLE_TXC))).toBe(true);
    expect(
      isFeeShortfall(
        new Error(`${NO_TXC_FOR_FEE} Send a small amount of TXC to it first, then retry.`),
      ),
    ).toBe(true);
    expect(isFeeShortfall(new Error("rpc sendrawtransaction http 502"))).toBe(false);
  });
});
