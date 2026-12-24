// Funding a card pocket with its fee TXC as several coins, then tapping it
// several times before the next block. Real builder, real on-device check,
// real keys; a pretend node that refuses anything already spent; and an
// explorer that only knows what was true at the last block.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { deriveTxcAddress } from "./wallet";
import { signPsbt } from "./wallet/sign";
import { pocketAddress, signPocketSend } from "./wallet/nfc-cards";
import { buildUnsignedSend } from "./send.server";
import { createPocketSpends } from "./pocket-spends.server";
import { splitSats, txcPartsFor } from "./txc-parts";

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const NETWORK = {
  messagePrefix: "",
  bech32: "txc",
  bip32: { public: 0x0488b21e, private: 0x0488ade4 },
  pubKeyHash: 0x42,
  scriptHash: 0x32,
  wif: 0xc1,
};
const WALLET = deriveTxcAddress(MNEMONIC);
const POCKET = pocketAddress(MNEMONIC, 3);
const STORE = pocketAddress(MNEMONIC, 77);
const RATE = 10;

afterEach(() => vi.unstubAllGlobals());

type Coin = { txid: string; vout: number; value: number; address: string; hex: string };

function world(walletSats: number) {
  const seed = new bitcoin.Transaction();
  seed.addInput(Buffer.alloc(32, 9), 0);
  seed.addOutput(bitcoin.address.toOutputScript(WALLET, NETWORK), BigInt(walletSats));
  const all = new Map<string, Coin>(); // every coin the node knows
  const unspent = new Set<string>(); // the node's live view
  let atLastBlock = new Set<string>(); // the explorer's view
  const accepted: bitcoin.Transaction[] = [];
  const add = (c: Coin) => {
    all.set(`${c.txid}:${c.vout}`, c);
    unspent.add(`${c.txid}:${c.vout}`);
  };
  add({ txid: seed.getId(), vout: 0, value: walletSats, address: WALLET, hex: seed.toHex() });
  const block = () => {
    atLastBlock = new Set(unspent);
  };
  block();

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const reply = (body: unknown, text = false) =>
        new Response(text ? String(body) : JSON.stringify(body), { status: 200 });
      if (url.endsWith("/v1/fees/recommended")) return reply({ fastestFee: RATE, minimumFee: 1 });
      const list = url.match(/\/address\/([A-Za-z0-9]+)\/utxo$/);
      if (list)
        return reply(
          [...atLastBlock]
            .map((k) => all.get(k)!)
            .filter((c) => c.address === list[1])
            .map((c) => ({
              txid: c.txid,
              vout: c.vout,
              value: c.value,
              status: { confirmed: true },
            })),
        );
      if (/\/outspend\/\d+$/.test(url)) return reply({ spent: false });
      const hex = url.match(/\/tx\/([0-9a-f]{64})\/hex$/);
      if (hex) {
        const coin = [...all.values()].find(
          (c) => c.txid === hex[1] && atLastBlock.has(`${c.txid}:${c.vout}`),
        );
        return coin
          ? reply(coin.hex, true)
          : new Response("Transaction not found", { status: 404 });
      }
      if (init?.method === "POST" && String(init.body).includes("omni_getproperty"))
        return reply({ result: { divisible: true }, error: null });
      if (init?.method === "POST" && String(init.body).includes("getrawtransaction"))
        return reply({
          result: null,
          error: { message: "No such mempool or blockchain transaction" },
        });
      throw new Error(`unexpected request: ${url}`);
    }),
  );
  process.env.TXC_RPC_URL = "https://node.invalid";
  process.env.TXC_RPC_USER = "u";
  process.env.TXC_RPC_PASS = "p";

  function send(rawHex: string) {
    const tx = bitcoin.Transaction.fromHex(rawHex);
    const ins = tx.ins.map((i) => `${Buffer.from(i.hash).reverse().toString("hex")}:${i.index}`);
    if (ins.some((o) => !unspent.has(o)))
      throw new Error("sendrawtransaction RPC error: txn-mempool-conflict");
    ins.forEach((o) => unspent.delete(o));
    tx.outs.forEach((o, vout) => {
      if (o.script[0] === 0x6a) return;
      add({
        txid: tx.getId(),
        vout,
        value: Number(o.value),
        address: bitcoin.address.fromOutputScript(o.script, NETWORK),
        hex: rawHex,
      });
    });
    accepted.push(tx);
    return tx;
  }
  /** Was this input confirmed when the transaction spending it was built? */
  const confirmedAtLastBlock = (tx: bitcoin.Transaction) =>
    tx.ins.every((i) =>
      atLastBlock.has(`${Buffer.from(i.hash).reverse().toString("hex")}:${i.index}`),
    );
  const pocketCoins = () =>
    [...unspent].map((k) => all.get(k)!).filter((c) => c.address === POCKET);
  return { send, block, accepted, pocketCoins, confirmedAtLastBlock };
}

/** What the card page does when the owner presses Fund. */
async function fundCard(w: ReturnType<typeof world>, tsd: number, txc: number) {
  const coins = txcPartsFor(Math.round(txc * 1e8));
  const split = coins > 1 ? { txcParts: coins } : {};
  const intent =
    tsd > 0
      ? { asset: "tsd" as const, from: WALLET, to: POCKET, amount: tsd, txcAmount: txc, ...split }
      : { asset: "txc" as const, from: WALLET, to: POCKET, amount: txc, ...split };
  const built = await buildUnsignedSend(intent);
  const tx = w.send(signPsbt(built.psbtBase64, MNEMONIC, intent)); // the wallet's own check runs inside signPsbt
  return { tx, built, coins };
}

async function tap(
  w: ReturnType<typeof world>,
  ledger: ReturnType<typeof createPocketSpends>,
  amount: number,
) {
  const intent = { asset: "tsd" as const, from: POCKET, to: STORE, amount };
  const built = await buildUnsignedSend({ ...intent, ...ledger.view(POCKET) });
  const raw = signPocketSend(built.psbtBase64, MNEMONIC, 3, { asset: "tsd", to: STORE, amount });
  const tx = w.send(raw);
  ledger.note(POCKET, raw);
  return tx;
}

describe("funding a card with its fee TXC as several coins", () => {
  it("0.01 TXC with TSD arrives as 8 coins, in one transaction, all to the pocket", async () => {
    const w = world(50_000_000);
    const { tx, built, coins } = await fundCard(w, 40, 0.01);
    expect(coins).toBe(8);
    // [token payload, 8 coins, change]
    expect(tx.outs).toHaveLength(10);
    expect(tx.outs[0]!.script[0]).toBe(0x6a);
    const toPocket = tx.outs.slice(1, 9);
    expect(
      toPocket.every((o) => bitcoin.address.fromOutputScript(o.script, NETWORK) === POCKET),
    ).toBe(true);
    expect(toPocket.map((o) => o.value)).toEqual(splitSats(10_000n + 1_000_000n, 8));
    expect(toPocket.reduce((a, o) => a + o.value, 0n)).toBe(1_010_000n); // nothing lost to the split
    // Change is last and is the only output back to the sender, as in an unsplit send,
    // so the token layer reads the pocket as the recipient of the TSD.
    expect(bitcoin.address.fromOutputScript(tx.outs[9]!.script, NETWORK)).toBe(WALLET);
    expect(
      tx.outs.filter(
        (o) =>
          o.script[0] !== 0x6a && bitcoin.address.fromOutputScript(o.script, NETWORK) === WALLET,
      ),
    ).toHaveLength(1);
    // The fee covers the extra outputs and nothing more.
    expect(built.feeSats).toBe((10 + 148 + 34 * 9 + 10 + 20) * RATE);
    expect(w.pocketCoins()).toHaveLength(8);
  });

  it("TXC on its own is split the same way", async () => {
    const w = world(50_000_000);
    const { tx } = await fundCard(w, 0, 0.005);
    expect(tx.outs.slice(0, 5).map((o) => o.value)).toEqual(Array(5).fill(100_000n));
    expect(tx.outs).toHaveLength(6);
  });

  it("a small amount is not split", async () => {
    const w = world(50_000_000);
    const { tx, coins } = await fundCard(w, 40, 0.0015);
    expect(coins).toBe(1);
    expect(tx.outs).toHaveLength(3);
    expect(tx.outs[1]!.value).toBe(160_000n);
  });

  it("the builder refuses a split it was not given TXC for, or one that makes dust", async () => {
    world(50_000_000);
    await expect(
      buildUnsignedSend({ asset: "tsd", from: WALLET, to: POCKET, amount: 5, txcParts: 4 }),
    ).rejects.toThrow("no TXC to deliver");
    await expect(
      buildUnsignedSend({ asset: "txc", from: WALLET, to: POCKET, amount: 0.0005, txcParts: 8 }),
    ).rejects.toThrow("too little TXC");
    await expect(
      buildUnsignedSend({ asset: "txc", from: WALLET, to: POCKET, amount: 0.01, txcParts: 9 }),
    ).rejects.toThrow("Invalid number of coins");
  });
});

describe("tapping a card funded that way", () => {
  it("eight taps before the next block each spend their own confirmed coin", async () => {
    const w = world(50_000_000);
    await fundCard(w, 40, 0.01);
    w.block(); // the funding confirms
    const ledger = createPocketSpends();
    const used = new Set<string>();
    for (let n = 0; n < 8; n++) {
      const tx = await tap(w, ledger, 2);
      expect(tx.ins).toHaveLength(1);
      expect(w.confirmedAtLastBlock(tx)).toBe(true); // never waits on an earlier tap
      used.add(`${Buffer.from(tx.ins[0]!.hash).reverse().toString("hex")}:${tx.ins[0]!.index}`);
    }
    expect(used.size).toBe(8);
  });

  it("the ninth carries on from change, so nothing stops when the coins run out", async () => {
    const w = world(50_000_000);
    await fundCard(w, 40, 0.01);
    w.block();
    const ledger = createPocketSpends();
    for (let n = 0; n < 8; n++) await tap(w, ledger, 2);
    const ninth = await tap(w, ledger, 2);
    expect(w.confirmedAtLastBlock(ninth)).toBe(false);
    expect(w.accepted).toHaveLength(10); // funding + nine taps
  });

  it("compare: funded as one coin, the second tap already depends on the first", async () => {
    const w = world(50_000_000);
    const intent = { asset: "tsd" as const, from: WALLET, to: POCKET, amount: 40, txcAmount: 0.01 };
    const built = await buildUnsignedSend(intent);
    w.send(signPsbt(built.psbtBase64, MNEMONIC, intent));
    w.block();
    const ledger = createPocketSpends();
    expect(w.confirmedAtLastBlock(await tap(w, ledger, 2))).toBe(true);
    expect(w.confirmedAtLastBlock(await tap(w, ledger, 2))).toBe(false);
  });

  it("the pocket's TXC adds up after funding and taps", async () => {
    const w = world(50_000_000);
    await fundCard(w, 40, 0.01);
    w.block();
    const ledger = createPocketSpends();
    let spent = 0;
    for (let n = 0; n < 5; n++) {
      const tx = await tap(w, ledger, 2);
      spent += 10_000 + (10 + 148 + 68 + 30) * RATE; // the store's marker output plus the fee
      expect(tx.outs).toHaveLength(3);
    }
    expect(w.pocketCoins().reduce((a, c) => a + c.value, 0)).toBe(1_010_000 - spent);
  });
});
