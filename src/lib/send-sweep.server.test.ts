// The real unsigned-send builder, run against a pretend chain, then checked by
// the wallet's own on-device validator exactly as the card page does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { deriveTxcAddress } from "./wallet";
import { pocketAddress, signPocketSend } from "./wallet/nfc-cards";
import { sweepIntent, TOO_LITTLE_TXC } from "./send-sweep";
import { buildUnsignedSend } from "./send.server";

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const wallet = deriveTxcAddress(MNEMONIC);
const pocket = pocketAddress(MNEMONIC, 7);
const network = {
  messagePrefix: "",
  bech32: "txc",
  bip32: { public: 0x0488b21e, private: 0x0488ade4 },
  pubKeyHash: 0x42,
  scriptHash: 0x32,
  wif: 0xc1,
};
const RATE = 10;

/** Pretend the pocket holds these coins; the fee rate is 10 sat/vB and TSD is divisible. */
function chain(values: number[]) {
  const coins = values.map((value, i) => {
    const tx = new bitcoin.Transaction();
    tx.addInput(Buffer.alloc(32, i + 1), 0);
    tx.addOutput(bitcoin.address.toOutputScript(pocket, network), BigInt(value));
    return { txid: tx.getId(), hex: tx.toHex(), value };
  });
  const reply = (body: unknown, text = false) =>
    new Response(text ? String(body) : JSON.stringify(body), { status: 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/fees/recommended")) return reply({ fastestFee: RATE, minimumFee: 1 });
      if (url.endsWith(`/address/${pocket}/utxo`))
        return reply(
          coins.map((c) => ({
            txid: c.txid,
            vout: 0,
            value: c.value,
            status: { confirmed: true },
          })),
        );
      const outspend = url.match(/\/tx\/([0-9a-f]{64})\/outspend\/0$/);
      if (outspend) return reply({ spent: false });
      const hex = url.match(/\/tx\/([0-9a-f]{64})\/hex$/);
      if (hex) return reply(coins.find((c) => c.txid === hex[1])!.hex, true);
      if (init?.method === "POST" && String(init.body).includes("omni_getproperty"))
        return reply({ result: { divisible: true }, error: null });
      throw new Error(`unexpected request: ${url}`);
    }),
  );
  return coins;
}
const feeFor = (inputs: number, asset: "tsd" | "txc") =>
  (10 + 148 * inputs + 68 + (asset === "tsd" ? 10 + 20 : 0)) * RATE;

beforeEach(() => {
  process.env.TXC_RPC_URL = "https://node.invalid";
  process.env.TXC_RPC_USER = "u";
  process.env.TXC_RPC_PASS = "p";
});
afterEach(() => vi.unstubAllGlobals());

describe("server builder: emptying a card pocket", () => {
  it("spends every coin, sends TSD with all leftover TXC, and leaves no change", async () => {
    chain([600_000, 300_000, 150_000]);
    const built = await buildUnsignedSend({
      asset: "tsd",
      from: pocket,
      to: wallet,
      amount: 42.5,
      sweepTxc: true,
    });
    const fee = feeFor(3, "tsd");
    expect(built.inputCount).toBe(3);
    expect(built.recipientSats).toBe(1_050_000 - fee);
    expect(built.feeSats).toBe(fee);
    expect(built.totalSats).toBe(1_050_000);

    const intent = sweepIntent("tsd", wallet, 42.5, built.recipientSats);
    const tx = bitcoin.Transaction.fromHex(signPocketSend(built.psbtBase64, MNEMONIC, 7, intent));
    expect(tx.ins).toHaveLength(3);
    expect(tx.outs).toHaveLength(2); // token payload + the wallet; nothing back to the pocket
    expect(tx.outs[0]?.value).toBe(0n);
    expect(bitcoin.address.fromOutputScript(tx.outs[1]!.script, network)).toBe(wallet);
    expect(tx.outs[1]?.value).toBe(BigInt(1_050_000 - fee));
  });

  it("moves leftover TXC on its own when the pocket has no TSD", async () => {
    chain([80_000, 40_000]);
    // `amount` is ignored for a TXC sweep; the page passes the balance it saw.
    const built = await buildUnsignedSend({
      asset: "txc",
      from: pocket,
      to: wallet,
      amount: 0.0012,
      sweepTxc: true,
    });
    const fee = feeFor(2, "txc");
    expect(built.recipientSats).toBe(120_000 - fee);
    const intent = sweepIntent("txc", wallet, 0, built.recipientSats);
    const tx = bitcoin.Transaction.fromHex(signPocketSend(built.psbtBase64, MNEMONIC, 7, intent));
    expect(tx.outs).toHaveLength(1);
    expect(tx.outs[0]?.value).toBe(BigInt(120_000 - fee));
  });

  it("says so plainly when only fee dust is left", async () => {
    chain([11_000]);
    await expect(
      buildUnsignedSend({
        asset: "txc",
        from: pocket,
        to: wallet,
        amount: 0.00011,
        sweepTxc: true,
      }),
    ).rejects.toThrow(TOO_LITTLE_TXC);
  });

  it("refuses to empty an address and name a TXC amount at once", async () => {
    chain([600_000]);
    await expect(
      buildUnsignedSend({
        asset: "tsd",
        from: pocket,
        to: wallet,
        amount: 1,
        txcAmount: 0.001,
        sweepTxc: true,
      }),
    ).rejects.toThrow("cannot also name");
  });

  it("leaves ordinary sends exactly as they were: one coin, change back to the sender", async () => {
    chain([600_000, 300_000]);
    const built = await buildUnsignedSend({ asset: "tsd", from: pocket, to: wallet, amount: 5 });
    expect(built.inputCount).toBe(1);
    expect(built.recipientSats).toBe(10_000);
    expect(built.feeSats).toBe(feeFor(1, "tsd"));
    const tx = bitcoin.Transaction.fromHex(
      signPocketSend(built.psbtBase64, MNEMONIC, 7, { asset: "tsd", to: wallet, amount: 5 }),
    );
    expect(tx.outs).toHaveLength(3);
    expect(bitcoin.address.fromOutputScript(tx.outs[2]!.script, network)).toBe(pocket);
    expect(tx.outs[2]?.value).toBe(BigInt(600_000 - 10_000 - feeFor(1, "tsd")));
  });
});
