/**
 * Shared rules for emptying an address (used by the server when it builds the
 * transaction and by the wallet when it checks it). No keys, no network.
 */
const DUST_SATS = 10_000;

export const TOO_LITTLE_TXC = "Too little TXC left to cover the network fee.";
export const NO_TXC_FOR_FEE = "This address has no TXC to pay the network fee.";

/** True when the builder refused because the address cannot pay for its own transfer. */
export function isFeeShortfall(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e ?? "");
  return m.includes(TOO_LITTLE_TXC) || m.includes(NO_TXC_FOR_FEE);
}

/**
 * True when a satoshi figure survives the trip to a coin amount and back
 * exactly. The wallet's on-device checker takes TXC as a coin amount with at
 * most eight decimals, and very large figures can miss by a fraction.
 */
export function satsRoundTrip(sats: number): boolean {
  const back = (sats / 1e8) * 1e8;
  return Math.round(back) === sats && Math.abs(back - sats) <= 1e-6;
}

/**
 * The figure the on-device checker reads as a coin amount. For plain TXC it is
 * the whole output. For a TSD send the output is the fixed 10,000 sat token
 * marker plus the TXC riding along, and only the rider is written as coins.
 */
function checkedPart(asset: "tsd" | "txc", recipientSats: number): number {
  return asset === "tsd" ? recipientSats - DUST_SATS : recipientSats;
}
const readable = (asset: "tsd" | "txc", recipientSats: number) => {
  const part = checkedPart(asset, recipientSats);
  return part === 0 || satsRoundTrip(part);
};

/**
 * What the recipient gets when an address is emptied: everything except the
 * fee, so no change is left behind. If the part the wallet reads as a coin
 * amount cannot be written exactly, the figure is lowered by a few satoshis,
 * which join the fee. Below the network's minimum output there is nothing
 * worth moving.
 */
export function sweepRecipientSats(
  inputSats: number,
  feeSats: number,
  asset: "tsd" | "txc",
): number {
  let out = inputSats - feeSats;
  if (!Number.isSafeInteger(out) || out < DUST_SATS) throw new Error(TOO_LITTLE_TXC);
  for (let i = 0; i < 64 && out >= DUST_SATS && !readable(asset, out); i++) out -= 1;
  if (out < DUST_SATS || !readable(asset, out)) throw new Error(TOO_LITTLE_TXC);
  return out;
}

/**
 * TSD is written in whole cents by this wallet. A balance with a smaller
 * fraction (only possible when another wallet sent it) is moved down to the
 * cent; the remainder, worth less than a cent, stays where it is.
 */
export function sweepableTsd(balance: number): { send: number; residual: number } {
  if (!Number.isFinite(balance) || balance <= 0) return { send: 0, residual: 0 };
  const cents = Math.floor(balance * 100 + 1e-6);
  const send = cents / 100;
  const residual = Math.max(0, Math.round((balance - send) * 1e8) / 1e8);
  return { send, residual };
}

export type SweepIntent = { asset: "tsd" | "txc"; to: string; amount: number; txcAmount?: number };

/**
 * The exact payment an emptying transaction must match, built from the figure
 * the server reports. The wallet then checks the transaction against this, so
 * a wrong figure is refused instead of signed.
 *   TSD pocket: the TSD (whole cents), plus whatever TXC is left riding along.
 *   TXC only:   all the TXC left after the fee.
 */
export function sweepIntent(
  asset: "tsd" | "txc",
  to: string,
  tsdAmount: number,
  recipientSats: number,
): SweepIntent {
  if (
    !Number.isSafeInteger(recipientSats) ||
    recipientSats < DUST_SATS ||
    !readable(asset, recipientSats)
  )
    throw new Error("The server's amount for this transfer doesn't add up");
  if (asset === "txc") return { asset, to, amount: recipientSats / 1e8 };
  if (!(tsdAmount > 0)) throw new Error("No TSD to move");
  const extra = recipientSats - DUST_SATS;
  return extra > 0
    ? { asset, to, amount: tsdAmount, txcAmount: extra / 1e8 }
    : { asset, to, amount: tsdAmount };
}

/** A satoshi figure as TXC, exact, without trailing zeros (0.0001, not 0.00010000). */
export function formatTxc(sats: number): string {
  const s = (sats / 1e8).toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
  return s === "" ? "0" : s;
}
