// A pretend TEXITcoin chain for tests: one card pocket with coins and TSD,
// served to the real unsigned-send builder through a stubbed `fetch`, and to
// the card removal rules through the same lookups the card page uses.
// Test support only; nothing here ships in the app.
import { vi } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { deriveTxcAddress } from "../wallet";
import { pocketAddress, signPocketSend } from "../wallet/nfc-cards";
import { buildUnsignedSend } from "../send.server";
import type { PendingStore, PocketCard, RemovalDeps } from "../wallet/card-removal";
import { memoryPendingStore } from "../wallet/card-removal";

export const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
export const NETWORK = {
  messagePrefix: "",
  bech32: "txc",
  bip32: { public: 0x0488b21e, private: 0x0488ade4 },
  pubKeyHash: 0x42,
  scriptHash: 0x32,
  wif: 0xc1,
};
export const RATE = 10;
/** The builder's fee for a transfer with this many coins. */
export const feeFor = (inputs: number, asset: "tsd" | "txc") =>
  (10 + 148 * inputs + 68 + (asset === "tsd" ? 10 + 20 : 0)) * RATE;

type Coin = {
  txid: string;
  vout: number;
  value: number;
  hex: string;
  confirmed: boolean;
  spentBy: string | null;
};
type Tx = {
  txid: string;
  state: "pending" | "confirmed" | "dropped";
  spends: Coin[];
  tsd: number;
  txcToWallet: number;
  omniValid: boolean | null;
};

export function fakeChain(opts: { index?: number; coins?: number[]; tsd?: number } = {}) {
  const index = opts.index ?? 7;
  const wallet = deriveTxcAddress(MNEMONIC);
  const pocket = pocketAddress(MNEMONIC, index);
  const coins: Coin[] = [];
  const txs = new Map<string, Tx>();
  let seq = 0;
  const state = {
    tsd: opts.tsd ?? 0,
    walletTsd: 0,
    walletSats: 0,
    offline: false, // status and balance lookups fail
    balanceUnreadable: false, // balance answers with nulls
    refuseBroadcast: null as string | null,
    failDisable: null as string | null,
    failKill: null as string | null,
    disabled: [] as string[],
    killed: [] as string[],
    broadcasts: [] as string[],
    now: 1_800_000_000_000,
  };

  function addCoin(value: number, confirmed = true) {
    const tx = new bitcoin.Transaction();
    const marker = Buffer.alloc(32);
    marker.writeUInt32LE(++seq, 0);
    tx.addInput(marker, 0);
    tx.addOutput(bitcoin.address.toOutputScript(pocket, NETWORK), BigInt(value));
    coins.push({ txid: tx.getId(), vout: 0, value, hex: tx.toHex(), confirmed, spentBy: null });
  }
  for (const v of opts.coins ?? []) addCoin(v);

  const spendable = () => coins.filter((c) => !c.spentBy);
  const pendingTxs = () =>
    [...txs.values()].filter((t) => t.state === "pending").length +
    coins.filter((c) => !c.confirmed && !c.spentBy).length;

  const reply = (body: unknown, text = false, status = 200) =>
    new Response(text ? String(body) : JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/fees/recommended")) return reply({ fastestFee: RATE, minimumFee: 1 });
      if (url.endsWith(`/address/${pocket}/utxo`))
        return reply(
          spendable().map((c) => ({
            txid: c.txid,
            vout: c.vout,
            value: c.value,
            status: { confirmed: c.confirmed },
          })),
        );
      const outspend = url.match(/\/tx\/([0-9a-f]{64})\/outspend\/(\d+)$/);
      if (outspend) return reply({ spent: !!coins.find((c) => c.txid === outspend[1])?.spentBy });
      const hex = url.match(/\/tx\/([0-9a-f]{64})\/hex$/);
      if (hex) return reply(coins.find((c) => c.txid === hex[1])!.hex, true);
      if (init?.method === "POST" && String(init.body).includes("omni_getproperty"))
        return reply({ result: { divisible: true }, error: null });
      throw new Error(`unexpected request: ${url}`);
    }),
  );
  process.env.TXC_RPC_URL = "https://node.invalid";
  process.env.TXC_RPC_USER = "u";
  process.env.TXC_RPC_PASS = "p";

  /** What the network does with a signed transaction: the pocket's coins must be unspent. */
  function broadcast(rawHex: string): { ok: true; txid: string } | { ok: false; error: string } {
    if (state.refuseBroadcast) return { ok: false, error: state.refuseBroadcast };
    const tx = bitcoin.Transaction.fromHex(rawHex);
    const spends: Coin[] = [];
    for (const input of tx.ins) {
      const id = Buffer.from(input.hash).reverse().toString("hex");
      const coin = coins.find((c) => c.txid === id && c.vout === input.index);
      if (!coin || coin.spentBy)
        return { ok: false, error: "Some coins you were spending were just used by another send." };
      spends.push(coin);
    }
    let tsd = 0,
      txcToWallet = 0;
    for (const out of tx.outs) {
      if (out.script[0] === 0x6a) tsd = Number(Buffer.from(out.script).readBigUInt64BE(14)) / 1e8;
      else if (bitcoin.address.fromOutputScript(out.script, NETWORK) === wallet)
        txcToWallet += Number(out.value);
      else if (bitcoin.address.fromOutputScript(out.script, NETWORK) !== pocket)
        throw new Error("test chain: unexpected recipient");
    }
    const txid = tx.getId();
    for (const c of spends) c.spentBy = txid;
    txs.set(txid, { txid, state: "pending", spends, tsd, txcToWallet, omniValid: null });
    state.broadcasts.push(txid);
    return { ok: true, txid };
  }

  /** A block arrives. The token layer accepts the TSD part unless told otherwise or the pocket lacks it. */
  function confirm(txid: string, o: { omniRejects?: boolean } = {}) {
    const t = txs.get(txid);
    if (!t || t.state !== "pending") throw new Error("test chain: nothing pending with that id");
    t.state = "confirmed";
    state.walletSats += t.txcToWallet;
    if (t.tsd > 0) {
      t.omniValid = !o.omniRejects && t.tsd <= state.tsd + 1e-9;
      if (t.omniValid) {
        state.tsd = Math.round((state.tsd - t.tsd) * 1e8) / 1e8;
        state.walletTsd = Math.round((state.walletTsd + t.tsd) * 1e8) / 1e8;
      }
    }
    for (const c of coins) if (!c.spentBy) c.confirmed = true;
  }
  const confirmAll = () => {
    for (const t of txs.values()) if (t.state === "pending") confirm(t.txid);
    for (const c of coins) c.confirmed = true;
  };
  /** The network forgets a transaction: its coins are spendable again. */
  function drop(txid: string) {
    const t = txs.get(txid);
    if (!t || t.state !== "pending") throw new Error("test chain: nothing pending with that id");
    t.state = "dropped";
    for (const c of t.spends) c.spentBy = null;
  }

  function deps(store: PendingStore = memoryPendingStore()): RemovalDeps {
    return {
      wallet,
      balance: async () => {
        if (state.offline) throw new Error("Network unreachable");
        if (state.balanceUnreadable) return { tsd: null, txc: null, txcPendingTxs: null };
        return {
          tsd: state.tsd,
          txc: spendable().reduce((a, c) => a + c.value, 0) / 1e8,
          txcPendingTxs: pendingTxs(),
        };
      },
      prepare: (input) => buildUnsignedSend(input),
      sign: (psbt, i, intent) => signPocketSend(psbt, MNEMONIC, i, intent),
      broadcast: async (raw) => broadcast(raw),
      status: async (txid) => {
        if (state.offline) return { state: "unknown" };
        const t = txs.get(txid);
        if (!t || t.state === "dropped") return { state: "missing" };
        return { state: t.state, omniValid: t.omniValid };
      },
      disable: async (id) => {
        if (state.failDisable) throw new Error(state.failDisable);
        state.disabled.push(id);
      },
      kill: async (id) => {
        if (state.failKill) throw new Error(state.failKill);
        state.killed.push(id);
      },
      store,
      now: () => state.now,
    };
  }

  const card = (enabled = true): PocketCard => ({
    id: "11111111-2222-4333-8444-555555555555",
    index,
    address: pocket,
    enabled,
  });
  return {
    wallet,
    pocket,
    state,
    coins,
    txs,
    addCoin,
    spendable,
    broadcast,
    confirm,
    confirmAll,
    drop,
    deps,
    card,
  };
}
