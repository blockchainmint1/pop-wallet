import { matchCause, type Charity } from "./charities";
import { givingMinimumUsd, splitGiving } from "@/lib/wallet/transaction-policy";

/** The cause for a code, taken only from NectarPay's verified signed list (null if not on it). */
export function resolveRecipient(code: string | null | undefined, causes: Charity[] | null | undefined): { code: string; name: string; address: string } | null {
  if (!code || !causes?.length) return null;
  const c = matchCause(code, causes);
  return c ? { code: c.code, name: c.name, address: c.address } : null;
}

type SplitOptions = {
  egiving: { accepted: boolean; discountPct: number | null; merchantMinimumUsd?: number | null; programAddress?: string | null } | null | undefined;
  recipientCode: string | null | undefined;
  causes: Charity[] | null | undefined;
  /** Program 2% wallet from NectarPay's verified signed causes list. Required. */
  programAddress: string | null | undefined;
  total: number;
  merchant: string;
};

/** Why a store payment is not split. */
export type NoSplitReason =
  /** The store is not in Give. */
  | { why: "not-give-store" }
  /** The payer has no cause saved. */
  | { why: "no-cause" }
  /** A cause is saved, and it is not on NectarPay's verified list. */
  | { why: "cause-not-listed" }
  /** The verified list, or the program wallet it carries, could not be had, or the invoice disagrees with it. */
  | { why: "unavailable" }
  /** The bill is too small for both shares to be at least one cent, or under the store's own minimum. */
  | { why: "below-minimum"; minimumUsd: number };

/**
 * A store payment splits ONLY when the store is in Give AND the payer has a
 * Give recipient set. Otherwise the whole amount goes to the store, and the
 * reason is given so the checkout can say so.
 */
export function giveSplitOutcome(opts: SplitOptions): { split: NonNullable<ReturnType<typeof buildSplit>>; reason: null } | { split: null; reason: NoSplitReason } {
  const no = (reason: NoSplitReason) => ({ split: null, reason });
  const pct = opts.egiving?.accepted ? Number(opts.egiving.discountPct) : NaN;
  if (!Number.isFinite(pct)) return no({ why: "not-give-store" });
  if (!opts.recipientCode) return no({ why: "no-cause" });
  if (!opts.causes?.length) return no({ why: "unavailable" });
  const r = resolveRecipient(opts.recipientCode, opts.causes);
  if (!r) return no({ why: "cause-not-listed" });
  // The 2% wallet must come from NectarPay's signed list; if the invoice also
  // names one, both must agree. Otherwise no split — the store is paid in full.
  const program = opts.programAddress;
  if (!program) return no({ why: "unavailable" });
  if (opts.egiving?.programAddress && opts.egiving.programAddress !== program) return no({ why: "unavailable" });
  try {
    const minimumUsd = Math.max(givingMinimumUsd(pct), opts.egiving?.merchantMinimumUsd ?? 0);
    if (!Number.isFinite(minimumUsd)) return no({ why: "unavailable" }); // a discount of zero has no minimum to quote
    if (opts.total < minimumUsd) return no({ why: "below-minimum", minimumUsd });
    const split = buildSplit(opts.total, pct, r, program, opts.merchant);
    return split ? { split, reason: null } : no({ why: "below-minimum", minimumUsd });
  } catch {
    return no({ why: "unavailable" });
  }
}

function buildSplit(total: number, pct: number, r: { name: string; address: string }, program: string, merchant: string) {
  const sp = splitGiving(total, pct);
  if (sp.church <= 0 || sp.platform <= 0) return null;
  return {
    ...sp,
    recipientName: r.name,
    recipientAddress: r.address,
    recipients: [
      { to: merchant, amount: sp.merchant },
      { to: r.address, amount: sp.church },
      { to: program, amount: sp.platform },
    ],
  };
}

/** The split for a store payment, or null when the whole amount goes to the store. */
export function giveSplitFor(opts: SplitOptions) {
  return giveSplitOutcome(opts).split;
}

/**
 * Give at checkout: the split, if any, and the line shown with it.
 *
 * `confirmed` is whether the account's saved choice was read from the server
 * for this payment. When it was not, the choice in hand is this phone's last
 * copy: a split is still offered (the owner's policy, and the review screen
 * names every recipient), but it is labelled as unconfirmed, and an empty
 * copy is never reported as "no cause picked".
 */
export function checkoutGive(opts: SplitOptions, confirmed: boolean): { split: ReturnType<typeof giveSplitFor>; note: string | null } {
  const { split, reason } = giveSplitOutcome(opts);
  if (split) return { split, note: confirmed ? null : "This uses the cause last saved on this phone. We couldn't confirm it with our server just now." };
  if (!confirmed && reason.why === "no-cause")
    return { split: null, note: "We couldn't check your Give choice just now, so this payment goes fully to the store." };
  if (!confirmed && reason.why === "cause-not-listed")
    return { split: null, note: "The cause last saved on this phone isn't in the giving program right now, so this payment goes fully to the store. We couldn't confirm your choice just now." };
  return { split: null, note: noSplitNote(reason) };
}

/** What the checkout says when a payment at a Give store is not split. Null when there is nothing to say. */
export function noSplitNote(reason: NoSplitReason | null): string | null {
  switch (reason?.why) {
    case "below-minimum":
      return `Give starts at $${reason.minimumUsd.toFixed(2)} at this store, so this payment goes fully to the store.`;
    case "no-cause":
      return "No cause picked, so this payment goes fully to the store. Pick one under Give to share future payments.";
    case "cause-not-listed":
      return "Your cause isn't in the giving program right now, so this payment goes fully to the store.";
    case "unavailable":
      return "Give couldn't be checked just now, so this payment goes fully to the store.";
    default:
      return null;
  }
}
