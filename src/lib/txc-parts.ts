// Delivering fee TXC to a card pocket as several separate coins instead of one.
//
// Why: every card tap spends a coin from the pocket to pay its network fee and
// gets the rest back as change, which is unconfirmed until the next block. A
// pocket holding one coin therefore makes each tap depend on the tap before
// it. With several coins, back-to-back taps each spend their own confirmed
// coin and stand alone.
//
// Pure arithmetic shared by the server's builder, the wallet's on-device check
// and the card page, so all three agree to the satoshi. No keys, no network.

/** Most coins one funding transaction may deliver. */
export const MAX_TXC_PARTS = 8;
/** Smallest coin worth making: 0.001 TXC, several taps' worth of fees. */
export const MIN_PART_SATS = 100_000;

/** How many coins to deliver `sats` of fee TXC as (1 means: do not split). */
export function txcPartsFor(sats: number): number {
  if (!Number.isSafeInteger(sats) || sats <= 0) return 1;
  return Math.max(1, Math.min(MAX_TXC_PARTS, Math.floor(sats / MIN_PART_SATS)));
}

/** The exact coins: equal shares, with any remainder on the first. Always sums to `total`. */
export function splitSats(total: bigint, parts: number): bigint[] {
  if (!Number.isInteger(parts) || parts < 1 || parts > MAX_TXC_PARTS)
    throw new Error("Invalid number of coins");
  if (total <= 0n) throw new Error("Nothing to split");
  const share = total / BigInt(parts);
  const out = Array<bigint>(parts).fill(share);
  out[0] = share + (total - share * BigInt(parts));
  return out;
}
