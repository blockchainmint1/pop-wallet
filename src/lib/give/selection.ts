import { matchCause, type Charity } from "./charities";
import type { ServerCheck } from "./choice-client";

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

/**
 * The one line under "Give" on the POP page.
 *
 * `check` is whether the account's saved choice was read from the server.
 * The tick (`on`) appears only for a listed cause that the server confirmed:
 * a verified list proves the cause is in the program, not that this account
 * still supports it. Without confirmation the phone's copy is shown as a
 * last-known value, and an empty copy is not reported as "nothing picked".
 */
export function giveTileLine(selection: GiveSelection, check: ServerCheck): { text: string; on: boolean } {
  if (check === "checking") return { text: "Checking your Give choice…", on: false };
  if (check !== "confirmed") {
    // unconfirmed (the server could not answer) or locked (it was not asked)
    if (selection.state === "chosen") return { text: `Last saved: ${selection.cause.name}. Not confirmed just now.`, on: false };
    if (selection.state === "none") return { text: "Couldn't check your Give choice. Tap to see it.", on: false };
    return { text: "A cause was saved on this phone. Tap to check it.", on: false };
  }
  switch (selection.state) {
    case "chosen":
      return { text: `Giving to ${selection.cause.name}`, on: true };
    case "checking":
      return { text: "Checking your cause…", on: false };
    case "not-listed":
      return { text: "Your cause isn't in the program right now", on: false };
    case "unavailable":
      return { text: "A cause is saved. Tap to see it.", on: false };
    default:
      return { text: "Pick a church or charity to support", on: false };
  }
}
