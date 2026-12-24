/**
 * Shared rules for emptying an address (used by the server when it builds the
 * transaction and by the wallet when it checks it). No keys, no network.
 */
const DUST_SATS = 10_000;

export const TOO_LITTLE_TXC = "Too little TXC left to cover the network fee.";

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
 * What the recipient gets when an address is emptied: everything except the
 * fee, so no change is left behind. If that exact figure cannot be written as
 * a coin amount, it is lowered by a few satoshis, which join the fee. Below
 * the network's minimum output there is nothing worth moving.
 */
export function sweepRecipientSats(inputSats: number, feeSats: number): number {
  let out = inputSats - feeSats;
  if (!Number.isSafeInteger(out) || out < DUST_SATS) throw new Error(TOO_LITTLE_TXC);
  for (let i = 0; i < 64 && !satsRoundTrip(out); i++) out -= 1;
  if (!satsRoundTrip(out) || out < DUST_SATS) throw new Error(TOO_LITTLE_TXC);
  return out;
}

export type SweepIntent = { asset: "tsd" | "txc"; to: string; amount: number; txcAmount?: number };

/**
 * The exact payment an emptying transaction must match, built from the figure
 * the server reports. The wallet then checks the transaction against this, so
 * a wrong figure is refused instead of signed.
 *   TSD pocket: all the TSD, plus whatever TXC is left riding along.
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
    !satsRoundTrip(recipientSats)
  )
    throw new Error("The server's amount for this transfer doesn't add up");
  if (asset === "txc") return { asset, to, amount: recipientSats / 1e8 };
  if (!(tsdAmount > 0)) throw new Error("No TSD to move");
  const extra = recipientSats - DUST_SATS;
  return extra > 0
    ? { asset, to, amount: tsdAmount, txcAmount: extra / 1e8 }
    : { asset, to, amount: tsdAmount };
}
