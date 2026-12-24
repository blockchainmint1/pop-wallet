import { matchCause, type Charity } from "./charities";

/** Whether NectarPay's signed list of causes is in hand yet. */
export type CauseListState = "loading" | "verified" | "unavailable";

/**
 * What the Give page should say about the member's saved choice.
 *
 * The saved value is resolved with matchCause, the same rule the payment path
 * uses (split-rule.ts), so the page and the payment can never disagree about
 * whether giving is on. A choice saved by address keeps resolving after
 * NectarPay gives that cause a short code.
 */
export type GiveSelection =
  | { state: "none" }
  | { state: "chosen"; cause: Charity }
  /** Something is saved, and the list that would name it has not arrived yet. */
  | { state: "checking" }
  /** Something is saved, and it is not on the verified list: payments are not split. */
  | { state: "not-listed" }
  /** Something is saved, and the list could not be loaded, so it cannot be named here. */
  | { state: "unavailable" };

export function giveSelection(saved: string | null | undefined, list: Charity[], listState: CauseListState): GiveSelection {
  if (!saved || !saved.trim()) return { state: "none" };
  const cause = matchCause(saved, list);
  if (cause) return { state: "chosen", cause };
  if (listState === "verified") return { state: "not-listed" };
  return { state: listState === "loading" ? "checking" : "unavailable" };
}

/** True for the list row of the cause the member is supporting. Compared by address, which never changes. */
export function isChosenCause(selection: GiveSelection, c: Charity): boolean {
  return selection.state === "chosen" && selection.cause.address === c.address;
}
