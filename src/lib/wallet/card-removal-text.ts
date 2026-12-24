// The words the card page uses for a finished transfer or removal. Kept apart
// from the page so they can be checked without a browser.
import { formatTxc } from "@/lib/send-sweep";
import type { Outcome, PendingTransfer } from "./card-removal";

/** Exactly what the wallet receives from a transfer: the TSD and the whole TXC output. */
export function received(t: PendingTransfer): string {
  const txc = `${formatTxc(t.txcSats)} TXC`;
  return t.tsd > 0 ? `${t.tsd.toFixed(2)} TSD and ${txc}` : txc;
}

/**
 * What to say when a card has been removed. Always names TSD that was too
 * small to send, whether or not a transfer was needed, because once the card
 * is gone this is the last place the owner will see it.
 */
export function removedText(
  label: string,
  out: Extract<Outcome, { kind: "removed" }>,
  withTransfer = false,
): string {
  const parts = [`"${label}" removed.`];
  if (withTransfer && out.transfer) parts.push(`${received(out.transfer)} is back in your wallet.`);
  if (out.tsdResidual > 0)
    parts.push(`${out.tsdResidual} TSD was too small to send and was left in the card's pocket.`);
  return parts.join(" ");
}
