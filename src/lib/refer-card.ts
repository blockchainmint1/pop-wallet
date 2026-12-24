// What the Refer card on the POP page shows.
//
// Referrals belong to Honest Money: it issues the member's code, tracks who
// arrives through it and credits the referrer. The wallet only hands out the
// member's own Honest Money link, so the card is "on" exactly when that link
// is in hand. A wallet address is never offered as an invite link, because
// nothing records or credits one.

export type ReferState =
  /** The member's Honest Money invite link, ready to share. */
  | { kind: "ready"; link: string }
  /** Still finding out whether the member is signed in, or fetching their link. */
  | { kind: "checking" }
  /** Not signed in to Honest Money, so there is no link to give yet. */
  | { kind: "sign-in" }
  /** Signed in, but Honest Money did not return a link. */
  | { kind: "unavailable" };

export function referState(o: { authLoading: boolean; hasHme: boolean; affiliatePending: boolean; walletLink: string | null | undefined }): ReferState {
  if (o.authLoading) return { kind: "checking" };
  if (!o.hasHme) return { kind: "sign-in" };
  if (o.walletLink && o.walletLink.startsWith("https://honest.money/r/")) return { kind: "ready", link: o.walletLink };
  return o.affiliatePending ? { kind: "checking" } : { kind: "unavailable" };
}
