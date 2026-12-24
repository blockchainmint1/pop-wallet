// Non-custodial send: server builds an UNSIGNED transaction for the user's
// own address, the device signs it locally, the server relays the signed hex.
// The private key never leaves the phone.
import { NO_TXC_FOR_FEE, sweepRecipientSats } from "./send-sweep";
import * as bitcoin from "bitcoinjs-lib";
import * as ecc from "@bitcoinerlab/secp256k1";
import { TXC_NETWORK } from "./txc.server";
import { isRelayableOmniPayload } from "./wallet/transaction-policy";
import { MAX_TXC_PARTS, splitSats } from "./txc-parts";

bitcoin.initEccLib(ecc);

const DUST_SATS = 10_000;
/** Never go below this — 5 sat/vB gets stuck in the mempool at the register. */
const FEE_FLOOR = 10;
const MEMPOOL_BASE = "https://mempool.texitcoin.org/api";

let feeCache: { rate: number; at: number } | null = null;
/** Live fastest fee rate, floored to the node minimum and our 10 sat/vB floor. */
async function getFeeRate(): Promise<number> {
  if (feeCache && Date.now() - feeCache.at < 60_000) return feeCache.rate;
  let rate = FEE_FLOOR;
  try {
    const res = await fetch(`${MEMPOOL_BASE}/v1/fees/recommended`, { signal: AbortSignal.timeout(2500) });
    if (res.ok) {
      const j = (await res.json()) as { fastestFee?: number; minimumFee?: number };
      rate = Math.max(Number(j.fastestFee) || 0, Number(j.minimumFee) || 0, FEE_FLOOR);
    }
  } catch { /* keep floor */ }
  rate = Math.min(Math.ceil(rate), 200);
  feeCache = { rate, at: Date.now() };
  return rate;
}

/** Turn raw node/explorer errors into plain, actionable messages. */
export function friendlyBroadcastError(raw: string): string {
  const m = raw.toLowerCase();
  const tail = ` (node said: ${raw.replace(/<[^>]+>/g, "").slice(0, 160)})`;
  if (m.includes("<html") || m.includes("cloudflare")) return "The TEXITcoin network is busy right now. Please try again in a moment.";
  if (m.includes("mempool-conflict") || m.includes("missingorspent"))
    return "Some coins you were spending were just used by another send. Please try again." + tail;
  if (m.includes("already-in-mempool") || m.includes("already in block chain"))
    return "This payment was already sent — check your activity before sending again." + tail;
  if (m.includes("min relay fee") || m.includes("insufficient fee"))
    return "The network fee was too low. Please try again." + tail;
  if (m.includes("dust")) return "That amount is too small for the network to accept." + tail;
  return raw;
}

type Utxo = { txid: string; vout: number; value: number };

async function rpc<T = unknown>(method: string, params: unknown[]): Promise<T> {
  const url = process.env.TXC_RPC_URL ?? process.env.TXC_RPC_ADDRESS;
  const user = process.env.TXC_RPC_USER;
  const pass = process.env.TXC_RPC_PASS;
  if (!url || !user || !pass) throw new Error("TXC RPC not configured");
  const fullUrl = url.startsWith("http") ? url : `https://${url}`;
  const auth = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
  const res = await fetch(fullUrl, {
    method: "POST",
    headers: { "content-type": "text/plain", authorization: auth },
    body: JSON.stringify({ jsonrpc: "1.0", id: "cp", method, params }),
  });
  if (!res.ok) throw new Error(`rpc ${method} http ${res.status}`);
  const json = (await res.json()) as { result: T; error: { message: string } | null };
  if (json.error) throw new Error(`rpc ${method}: ${json.error.message}`);
  return json.result;
}

/**
 * Is this specific output still unspent (mempool included)? One cheap REST call
 * per coin, run in parallel — the old per-UTXO `gettxout` RPC walk was the main
 * source of checkout latency.
 */
async function isUnspent(txid: string, vout: number): Promise<boolean> {
  try {
    const res = await fetch(`${MEMPOOL_BASE}/tx/${txid}/outspend/${vout}`);
    if (!res.ok) return true; // indexer hiccup — let the node be the judge
    const j = (await res.json()) as { spent?: boolean };
    return j.spent !== true;
  } catch {
    return true;
  }
}

/**
 * Coins the server itself knows about before the explorer does: change from a
 * transaction it broadcast moments ago. Server-internal only; never accepted
 * from a client.
 */
type KnownCoin = { txid: string; vout: number; value: number; hex: string };

async function getSpendableUtxos(addr: string, exclude: Set<string> = new Set(), known: KnownCoin[] = []): Promise<Utxo[]> {
  const res = await fetch(`${MEMPOOL_BASE}/address/${addr}/utxo`);
  if (!res.ok) throw new Error(`utxo fetch http ${res.status}`);
  const raw = (await res.json()) as Array<{
    txid: string;
    vout: number;
    value: number;
    status: { confirmed: boolean };
  }>;
  const checked = await Promise.all(
    raw.filter((u) => !exclude.has(`${u.txid}:${u.vout}`)).map(async (u) => ({
      txid: u.txid,
      vout: u.vout,
      value: u.value,
      confirmed: u.status.confirmed,
      ok: await isUnspent(u.txid, u.vout),
    })),
  );
  const listed = checked
    .filter((u) => u.ok)
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || b.value - a.value)
    .map(({ txid, vout, value }) => ({ txid, vout, value }));
  // Known coins go last: confirmed coins are always spent first.
  const have = new Set(listed.map((u) => `${u.txid}:${u.vout}`));
  for (const k of known) {
    const id = `${k.txid}:${k.vout}`;
    if (have.has(id) || exclude.has(id)) continue;
    have.add(id);
    txHexCache.set(k.txid, k.hex); // the explorer may not serve it yet
    listed.push({ txid: k.txid, vout: k.vout, value: k.value });
  }
  return listed;
}

/** Previous-tx hex is immutable per txid — cache it for the process lifetime. */
const txHexCache = new Map<string, string>();

async function getTxHex(txid: string): Promise<string> {
  const hit = txHexCache.get(txid);
  if (hit) return hit;
  let hex: string | null = null;
  const res = await fetch(`${MEMPOOL_BASE}/tx/${txid}/hex`);
  if (res.ok) {
    const t = (await res.text()).trim();
    if (/^[0-9a-fA-F]+$/.test(t)) hex = t;
  }
  if (!hex) hex = await rpc<string>("getrawtransaction", [txid]);
  txHexCache.set(txid, hex);
  return hex;
}

/** TSD (Texas Stable Dollar) Omni property id. */
function tsdPropertyId(): number {
  const raw = process.env.TXC_TSD_TOKEN_ID ?? "39";
  const n = Number(raw);
  if (n !== 39) {
    throw new Error("TSD is not configured on this network yet.");
  }
  return n;
}

// Divisibility is fixed at issuance. Known defaults keep the register fast even
// on a cold worker; the chain is still authoritative and refreshes the cache.
const divisibleCache = new Map<number, boolean>([
  [37, false], // POP — indivisible
  // TSD is looked up from the chain on first use, then cached — divisibility
  // is fixed at issuance, and guessing it wrong misprices every send by 1e8.

]);

async function isDivisible(id: number): Promise<boolean> {
  const hit = divisibleCache.get(id);
  if (hit !== undefined) return hit;
  const prop = await rpc<{ divisible?: boolean }>("omni_getproperty", [id]);
  const d = prop.divisible !== false;
  divisibleCache.set(id, d);
  return d;
}


/**
 * Omni Simple Send payload (20 bytes), built locally — no RPC round trip:
 *   "omni" | version(2) | type(2) | propertyId(4 BE) | amount(8 BE)
 */
function simpleSendPayload(id: number, amountUnits: bigint): Buffer {
  if (!Number.isInteger(id) || id <= 0 || id > 0xffffffff) throw new Error("Invalid token id");
  if (amountUnits <= 0n || amountUnits > 0x7fffffffffffffffn) throw new Error("Invalid amount");
  const out = Buffer.alloc(20);
  out.write("omni", 0, "ascii");
  out.writeUInt32BE(id, 8);
  out.writeBigUInt64BE(amountUnits, 12);
  return out;
}

/** The wallet's on-device checker refuses transactions with more inputs than this. */
const SWEEP_MAX_INPUTS = 100;

export type UnsignedSend = {
  psbtBase64: string;
  feeSats: number;
  inputCount: number;
  /** Total sats leaving the wallet (fee + any dust/value outputs). */
  totalSats: number;
  /** "txid:vout" of every coin spent. */
  inputs: string[];
  feeRate: number;
};

/**
 * Build an unsigned P2PKH transaction spending `from`.
 * asset "pop" / "tsd" → Omni simple send (OP_RETURN + dust to recipient)
 * asset "txc"  → plain value transfer
 */
export async function buildUnsignedSend(opts: {
  asset: "tsd" | "txc";
  from: string;
  to: string;
  /** POP: whole tokens. TXC: whole coins. */
  amount: number;
  /** Extra TXC delivered to the same recipient inside a TSD send — one
   *  transaction instead of two, so back-to-back sends can't collide. */
  txcAmount?: number;
  /** "txid:vout" coins this device just spent — skip them. */
  exclude?: string[];
  /** Server-internal: unconfirmed change this server just created for `from`. */
  known?: KnownCoin[];
  /** Empty the address: spend every coin and deliver all TXC left after the
   *  fee to the recipient, with no change output. For a TSD send the TXC rides
   *  along in the same transaction; for a TXC send `amount` is ignored. The
   *  caller reads the exact figure from `recipientSats` and checks it on-device. */
  sweepTxc?: boolean;
  /** Deliver the recipient's TXC as this many separate coins (2 to 8) of the
   *  same total. Used when funding a card pocket; the wallet checks the exact
   *  coins on-device. */
  txcParts?: number;
}): Promise<UnsignedSend & { recipientSats: number; remainingInputs: number }> {
  const network = TXC_NETWORK;
  if (opts.asset !== "tsd" && opts.asset !== "txc") throw new Error("POP rewards cannot be sent or spent");
  if (opts.sweepTxc && opts.txcAmount !== undefined)
    throw new Error("Emptying an address cannot also name a TXC amount");
  if (opts.txcAmount !== undefined && opts.asset !== "tsd")
    throw new Error("Extra TXC can only ride along with a TSD send");
  const feeRatePromise = getFeeRate();

  let opReturnScript: Buffer | null = null;
  let opReturnLen = 0;
  let recipientSats = DUST_SATS;

  // Prepare the token payload and fetch coins at the same time.
  const utxosPromise = getSpendableUtxos(opts.from, new Set(opts.exclude ?? []), opts.known);

  if (opts.asset === "tsd") {
    // Omni reads the recipient from a legacy output — a bech32 (txc1…) target
    // confirms on-chain but silently never moves the tokens.
    if (/^txc1/i.test(opts.to.trim())) {
      throw new Error("Token sends need a T… address — txc1 addresses aren't supported by Omni.");
    }
    if (opts.amount <= 0) throw new Error("Amount must be greater than zero");
    const id = tsdPropertyId();
    const divisible = await isDivisible(id);
    const units = divisible
      ? BigInt(Math.round(opts.amount * 1e8))
      : BigInt(Math.round(opts.amount));
    if (units <= 0n) throw new Error("Amount is too small to send");
    const data = simpleSendPayload(id, units);
    const embedded = bitcoin.payments.embed({ data: [data] }).output;
    if (!embedded) throw new Error("Could not build the token payload");
    opReturnScript = Buffer.from(embedded);
    opReturnLen = data.length;
    if (opts.txcAmount !== undefined) {
      if (!Number.isFinite(opts.txcAmount) || opts.txcAmount <= 0) throw new Error("Invalid TXC amount");
      const extra = Math.round(opts.txcAmount * 1e8);
      if (Math.abs(opts.txcAmount * 1e8 - extra) > 1e-6)
        throw new Error("TXC amounts must use at most eight decimal places");
      recipientSats += extra;
    }
  } else if (!opts.sweepTxc) {
    recipientSats = Math.round(opts.amount * 1e8);
    if (!Number.isFinite(recipientSats) || recipientSats < DUST_SATS) {
      throw new Error(`Minimum TXC send is ${(DUST_SATS / 1e8).toFixed(8)} TXC`);
    }
  }

  const utxos = await utxosPromise;
  if (utxos.length === 0) {
    throw new Error(`${NO_TXC_FOR_FEE} Send a small amount of TXC to it first, then retry.`);
  }
  const FEE_SATS_PER_VBYTE = await feeRatePromise;


  const psbt = new bitcoin.Psbt({ network });
  const used: Utxo[] = [];
  let inputSats = 0;

  // The recipient's coins: one, unless asked for the same total as several.
  const parts = opts.txcParts ?? 1;
  if (opts.txcParts !== undefined && opts.asset === "tsd" && opts.txcAmount === undefined)
    throw new Error("There is no TXC to deliver as several coins");
  if (opts.txcParts !== undefined && (!Number.isInteger(parts) || parts < 2 || parts > MAX_TXC_PARTS))
    throw new Error("Invalid number of coins");

  const vsizeFor = (n: number) =>
    10 + 148 * n + 34 * (1 + parts) + (opReturnScript ? 10 + opReturnLen : 0);

  // Pick coins first (no network), then fetch every prev-tx hex in parallel.
  if (opts.sweepTxc) {
    // Every coin, up to the 100 inputs the wallet's own checker accepts.
    for (const u of utxos.slice(0, SWEEP_MAX_INPUTS)) {
      used.push(u);
      inputSats += u.value;
    }
  } else {
    for (const u of utxos) {
      used.push(u);
      inputSats += u.value;
      const estFee = vsizeFor(used.length) * FEE_SATS_PER_VBYTE;
      if (inputSats >= recipientSats + estFee + DUST_SATS) break;
    }
  }

  const hexes = await Promise.all(used.map((u) => getTxHex(u.txid)));
  used.forEach((u, i) => {
    const previous = hexes[i];
    if (!previous) throw new Error("Missing previous transaction");
    psbt.addInput({ hash: u.txid, index: u.vout, nonWitnessUtxo: Buffer.from(previous, "hex") });
  });


  const fee = vsizeFor(used.length) * FEE_SATS_PER_VBYTE;
  if (opts.sweepTxc) {
    recipientSats = sweepRecipientSats(inputSats, fee, opts.asset);
  }
  const change = inputSats - recipientSats - fee;
  if (change < 0) throw new Error("Not enough TXC to cover the amount plus network fee.");

  if (opReturnScript) psbt.addOutput({ script: opReturnScript, value: 0n });
  // Every coin goes to the one recipient, and change stays last, exactly where
  // it is in an unsplit send, so the token layer reads the same recipient.
  // The sizes are worked out here, from the final recipient amount.
  const pieces = splitSats(BigInt(recipientSats), parts);
  if (pieces.some((sats) => sats < BigInt(DUST_SATS))) throw new Error("That is too little TXC to deliver as several coins");
  for (const sats of pieces) psbt.addOutput({ address: opts.to, value: sats });
  if (change >= DUST_SATS) psbt.addOutput({ address: opts.from, value: BigInt(change) });

  return {
    psbtBase64: psbt.toBase64(),
    // An emptied address has no change output, so anything shaved off the
    // recipient's figure is paid as fee too.
    feeSats: opts.sweepTxc ? inputSats - recipientSats : fee,
    inputCount: used.length,
    totalSats: opts.sweepTxc ? inputSats : recipientSats + fee,
    recipientSats,
    // Spendable coins this transaction did not take. After emptying, anything
    // above zero means another batch is needed (at most 100 coins fit in one).
    remainingInputs: utxos.length - used.length,
    inputs: used.map((u) => `${u.txid}:${u.vout}`),
    feeRate: FEE_SATS_PER_VBYTE,
  };
}

/**
 * Build an unsigned Omni Send-To-Many (type 7) TSD payment: one transaction
 * paying several recipients exact amounts. Layout:
 *   [OP_RETURN payload, recipient 1..n (dust), change]
 */
export async function buildUnsignedSplitSend(opts: {
  from: string;
  recipients: { to: string; amount: number }[];
  exclude?: string[];
  /** Server-internal: unconfirmed change this server just created for `from`. */
  known?: KnownCoin[];
}): Promise<UnsignedSend> {
  const network = TXC_NETWORK;
  const n = opts.recipients.length;
  if (n < 1 || n > 10) throw new Error("A split payment needs 1–10 recipients");
  const id = tsdPropertyId();
  const feeRatePromise = getFeeRate();
  const utxosPromise = getSpendableUtxos(opts.from, new Set(opts.exclude ?? []), opts.known);
  const data = Buffer.alloc(13 + n * 9);
  data.write("omni", 0, "ascii");
  data.writeUInt16BE(7, 6);
  data.writeUInt32BE(id, 8);
  data.writeUInt8(n, 12);
  opts.recipients.forEach((r, i) => {
    if (/^txc1/i.test(r.to.trim())) throw new Error("Token sends need a T… address");
    const cents = Math.round(r.amount * 100);
    if (!(cents > 0) || Math.abs(r.amount * 100 - cents) > 1e-6) throw new Error("Invalid split amount");
    data.writeUInt8(i + 1, 13 + i * 9);
    data.writeBigUInt64BE(BigInt(cents) * 1_000_000n, 14 + i * 9);
  });
  const embedded = bitcoin.payments.embed({ data: [data] }).output;
  if (!embedded) throw new Error("Could not build the token payload");

  const utxos = await utxosPromise;
  if (utxos.length === 0) throw new Error("This address has no TXC to pay the network fee.");
  const rate = await feeRatePromise;
  const outSats = DUST_SATS * n;
  const vsizeFor = (k: number) => 10 + 148 * k + 34 * (n + 1) + 11 + data.length;
  const used: Utxo[] = [];
  let inputSats = 0;
  for (const u of utxos) {
    used.push(u);
    inputSats += u.value;
    if (inputSats >= outSats + vsizeFor(used.length) * rate + DUST_SATS) break;
  }
  const psbt = new bitcoin.Psbt({ network });
  const hexes = await Promise.all(used.map((u) => getTxHex(u.txid)));
  used.forEach((u, i) => {
    const previous = hexes[i];
    if (!previous) throw new Error("Missing previous transaction");
    psbt.addInput({ hash: u.txid, index: u.vout, nonWitnessUtxo: Buffer.from(previous, "hex") });
  });
  const fee = vsizeFor(used.length) * rate;
  const change = inputSats - outSats - fee;
  if (change < 0) throw new Error("Not enough TXC to cover the network fee.");
  psbt.addOutput({ script: Buffer.from(embedded), value: 0n });
  for (const r of opts.recipients) psbt.addOutput({ address: r.to, value: BigInt(DUST_SATS) });
  if (change >= DUST_SATS) psbt.addOutput({ address: opts.from, value: BigInt(change) });
  return {
    psbtBase64: psbt.toBase64(),
    feeSats: fee,
    inputCount: used.length,
    totalSats: outSats + fee,
    inputs: used.map((u) => `${u.txid}:${u.vout}`),
    feeRate: rate,
  };
}

export class CoinsSpentError extends Error {
  constructor(public outpoints: string[]) {
    super("Some coins you were spending were just used by another send. Please try again.");
  }
}

export async function broadcastRaw(rawHex: string): Promise<string> {
  // Last-moment check: are the exact coins we signed still unspent?
  const tx = bitcoin.Transaction.fromHex(rawHex);
  for (const output of tx.outs) {
    if (output.script[0] !== bitcoin.opcodes.OP_RETURN) continue;
    const chunks = bitcoin.script.decompile(output.script);
    const payload = chunks?.[1];
    if (!(payload instanceof Uint8Array) || !isRelayableOmniPayload(payload)) {
      throw new Error("This wallet only relays TSD or TXC payments; POP rewards cannot be sent or spent.");
    }
  }
  const outs = tx.ins.map((i) => ({ txid: Buffer.from(i.hash).reverse().toString("hex"), vout: i.index }));
  const status = await Promise.all(outs.map((o) => isUnspent(o.txid, o.vout)));
  const spent = outs.filter((_, i) => !status[i]).map((o) => `${o.txid}:${o.vout}`);
  if (spent.length) throw new CoinsSpentError(spent);
  const res = await fetch(`${MEMPOOL_BASE}/tx`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: rawHex,
  });
  const text = (await res.text()).trim();
  if (!res.ok || text.startsWith("<")) {
    try {
      return await rpc<string>("sendrawtransaction", [rawHex]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(friendlyBroadcastError(text.startsWith("<") ? msg : text || msg));
    }
  }
  return text;
}
