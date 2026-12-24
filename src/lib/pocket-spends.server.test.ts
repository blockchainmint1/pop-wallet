// Back-to-back card taps. The explorer here never catches up: it keeps listing
// the coin the pocket started with and never shows the change. The pretend
// node behaves like the real one: it refuses a coin that is already spent and
// accepts a coin made by a transaction it has already taken.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { deriveTxcAddress } from "./wallet";
import { pocketAddress, signPocketSend } from "./wallet/nfc-cards";
import { buildUnsignedSend, buildUnsignedSplitSend } from "./send.server";
import { validateSplitSend } from "./wallet/transaction-policy";
import { createPocketSpends, isCoinConflict, POCKET_SPEND_TTL_MS } from "./pocket-spends.server";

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
const POCKET = pocketAddress(MNEMONIC, 3);
const STORE = deriveTxcAddress(MNEMONIC);
const CHURCH = pocketAddress(MNEMONIC, 90);
const GIVING = pocketAddress(MNEMONIC, 91);

afterEach(() => vi.unstubAllGlobals());

/** A pocket with the given coins, a stale explorer in front of it and a strict node behind it. */
function staleWorld(values: number[]) {
  const start = values.map((value, n) => {
    const tx = new bitcoin.Transaction();
    const marker = Buffer.alloc(32);
    marker.writeUInt32LE(n + 1, 0);
    tx.addInput(marker, 0);
    tx.addOutput(bitcoin.address.toOutputScript(POCKET, NETWORK), BigInt(value));
    return { txid: tx.getId(), vout: 0, value, hex: tx.toHex() };
  });
  const unspent = new Set(start.map((c) => `${c.txid}:${c.vout}`));
  const accepted: bitcoin.Transaction[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const reply = (body: unknown, text = false) =>
        new Response(text ? String(body) : JSON.stringify(body), { status: 200 });
      if (url.endsWith("/v1/fees/recommended")) return reply({ fastestFee: 10, minimumFee: 1 });
      // Stale: always the starting coins, never the change, nothing ever "spent".
      if (url.endsWith(`/address/${POCKET}/utxo`))
        return reply(
          start.map((c) => ({
            txid: c.txid,
            vout: c.vout,
            value: c.value,
            status: { confirmed: true },
          })),
        );
      if (/\/outspend\/\d+$/.test(url)) return reply({ spent: false });
      const hex = url.match(/\/tx\/([0-9a-f]{64})\/hex$/);
      if (hex) {
        const coin = start.find((c) => c.txid === hex[1]);
        return coin
          ? reply(coin.hex, true)
          : new Response("Transaction not found", { status: 404 }); // the explorer has not seen our own transactions yet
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
  /** The node: every input must be an unspent coin it knows. */
  function send(rawHex: string): string {
    const tx = bitcoin.Transaction.fromHex(rawHex);
    const ins = tx.ins.map((i) => `${Buffer.from(i.hash).reverse().toString("hex")}:${i.index}`);
    if (ins.some((o) => !unspent.has(o)))
      throw new Error("sendrawtransaction RPC error: txn-mempool-conflict");
    ins.forEach((o) => unspent.delete(o));
    tx.outs.forEach((o, n) => {
      if (o.script[0] !== 0x6a) unspent.add(`${tx.getId()}:${n}`);
    });
    accepted.push(tx);
    return tx.getId();
  }
  return { start, send, accepted };
}

type Ledger = ReturnType<typeof createPocketSpends>;
/** One tap, the way the card service does it: build from the ledger's view, check, sign, send, remember. */
async function tap(world: ReturnType<typeof staleWorld>, ledger: Ledger | null, amount: number) {
  const intent = { asset: "tsd" as const, from: POCKET, to: STORE, amount };
  const built = await buildUnsignedSend({ ...intent, ...(ledger?.view(POCKET) ?? {}) });
  const raw = signPocketSend(built.psbtBase64, MNEMONIC, 3, { asset: "tsd", to: STORE, amount });
  const txid = world.send(raw);
  ledger?.note(POCKET, raw);
  return { txid, raw, built };
}

describe("two taps in a row while the explorer is behind", () => {
  it("without the memory, the second tap re-spends the first tap's coin and is refused (the reported fault)", async () => {
    const world = staleWorld([1_000_000]);
    await tap(world, null, 5);
    const second = tap(world, null, 7);
    await expect(second).rejects.toThrow("txn-mempool-conflict");
    expect(isCoinConflict(await second.catch((e) => e))).toBe(true);
  });

  it("with it, the second tap spends the first tap's change and goes through", async () => {
    const world = staleWorld([1_000_000]);
    const ledger = createPocketSpends();
    const first = await tap(world, ledger, 5);
    const second = await tap(world, ledger, 7);
    const tx2 = bitcoin.Transaction.fromHex(second.raw);
    expect(Buffer.from(tx2.ins[0]!.hash).reverse().toString("hex")).toBe(first.txid);
    expect(tx2.ins[0]!.index).toBe(2); // [token payload, store, change]
    expect(world.accepted).toHaveLength(2);
  });

  it("ten taps in a row all go through and the pocket's TXC adds up", async () => {
    const world = staleWorld([1_000_000]);
    const ledger = createPocketSpends();
    let fees = 0;
    for (let n = 0; n < 10; n++) fees += (await tap(world, ledger, 1 + n)).built.feeSats;
    const last = world.accepted.at(-1)!;
    expect(world.accepted).toHaveLength(10);
    expect(Number(last.outs[2]!.value)).toBe(1_000_000 - 10 * 10_000 - fees);
  });

  it("spends confirmed coins before its own unconfirmed change", async () => {
    const world = staleWorld([400_000, 300_000]);
    const ledger = createPocketSpends();
    await tap(world, ledger, 5);
    const second = await tap(world, ledger, 5);
    const from = Buffer.from(bitcoin.Transaction.fromHex(second.raw).ins[0]!.hash)
      .reverse()
      .toString("hex");
    expect(from).toBe(world.start[1]!.txid); // the other confirmed coin, not the change
  });

  it("works for a Give tap (several recipients) as well", async () => {
    const world = staleWorld([1_000_000]);
    const ledger = createPocketSpends();
    for (let n = 0; n < 2; n++) {
      const intent = {
        from: POCKET,
        recipients: [
          { to: STORE, amount: 90 },
          { to: CHURCH, amount: 8 },
          { to: GIVING, amount: 2 },
        ],
      };
      const built = await buildUnsignedSplitSend({ ...intent, ...ledger.view(POCKET) });
      validateSplitSend(built.psbtBase64, intent, [POCKET]);
      const { Transaction } = await import("@scure/btc-signer");
      const { base64 } = await import("@scure/base");
      const { derivePrivateKeyAtPath } = await import("./wallet/sign");
      const { nfcPocketPath } = await import("./wallet/nfc-cards");
      const tx = Transaction.fromPSBT(base64.decode(built.psbtBase64), {
        allowUnknownOutputs: true,
      });
      tx.sign(derivePrivateKeyAtPath(MNEMONIC, nfcPocketPath(3)));
      tx.finalize();
      world.send(tx.hex);
      ledger.note(POCKET, tx.hex);
    }
    expect(world.accepted).toHaveLength(2);
  });
});

describe("what the server remembers", () => {
  it("skips what it spent and offers the change it made, for that address only", async () => {
    const world = staleWorld([1_000_000]);
    const ledger = createPocketSpends();
    const first = await tap(world, ledger, 5);
    const view = ledger.view(POCKET);
    expect(view.exclude).toEqual([`${world.start[0]!.txid}:0`]);
    expect(view.known.map((k) => `${k.txid}:${k.vout}`)).toEqual([`${first.txid}:2`]);
    expect(view.known[0]!.hex).toBe(first.raw);
    expect(ledger.view(STORE)).toEqual({ exclude: [], known: [] }); // the store's output is not ours to spend
  });

  it("stops offering change once that change is spent", async () => {
    const world = staleWorld([1_000_000]);
    const ledger = createPocketSpends();
    const first = await tap(world, ledger, 5);
    const second = await tap(world, ledger, 5);
    const view = ledger.view(POCKET);
    expect(view.exclude).toContain(`${first.txid}:2`);
    expect(view.known.map((k) => k.txid)).toEqual([second.txid]);
  });

  it("forgets after ten minutes, and at once when told the network disagrees", async () => {
    const world = staleWorld([1_000_000]);
    let now = 1_000;
    const ledger = createPocketSpends(() => now);
    await tap(world, ledger, 5);
    now += POCKET_SPEND_TTL_MS - 1;
    expect(ledger.view(POCKET).exclude).toHaveLength(1);
    now += 1;
    expect(ledger.view(POCKET)).toEqual({ exclude: [], known: [] });

    await tap(staleWorld([1_000_000]), ledger, 5);
    ledger.forget(POCKET);
    expect(ledger.view(POCKET)).toEqual({ exclude: [], known: [] });
  });

  it("recognises the network's ways of saying a coin is gone", () => {
    for (const m of [
      "txn-mempool-conflict",
      "bad-txns-inputs-missingorspent",
      "Missing inputs",
      "Some coins you were spending were just used by another send. Please try again.",
    ])
      expect(isCoinConflict(new Error(m))).toBe(true);
    expect(isCoinConflict(new Error("Card key didn't match its pocket"))).toBe(false);
    expect(isCoinConflict(new Error("This address has no TXC to pay the network fee."))).toBe(
      false,
    );
  });
});

describe("one payment at a time per pocket", () => {
  it("two taps at the same instant run one after the other, and both succeed", async () => {
    const world = staleWorld([1_000_000]);
    const ledger = createPocketSpends();
    const both = await Promise.all([
      ledger.run(POCKET, () => tap(world, ledger, 5)),
      ledger.run(POCKET, () => tap(world, ledger, 6)),
    ]);
    expect(new Set(both.map((b) => b.txid)).size).toBe(2);
    expect(world.accepted).toHaveLength(2);
  });

  it("without the queue the same two taps collide", async () => {
    const world = staleWorld([1_000_000]);
    const ledger = createPocketSpends();
    const both = await Promise.allSettled([tap(world, ledger, 5), tap(world, ledger, 6)]);
    expect(both.filter((b) => b.status === "rejected")).toHaveLength(1);
  });

  it("a failed payment does not block the next one, and other pockets are not held up", async () => {
    const ledger = createPocketSpends();
    const order: string[] = [];
    const slow = ledger.run("A", async () => {
      await new Promise((r) => setTimeout(r, 30));
      order.push("A1");
      throw new Error("boom");
    });
    const next = ledger.run("A", async () => {
      order.push("A2");
      return "ok";
    });
    const other = ledger.run("B", async () => {
      order.push("B1");
      return "ok";
    });
    await expect(slow).rejects.toThrow("boom");
    expect(await next).toBe("ok");
    expect(await other).toBe("ok");
    expect(order).toEqual(["B1", "A1", "A2"]);
  });
});
