// Reading the message a member sends the bot to link Telegram to their wallet.
//
// The wallet's link opens the bot with the code attached ("/start CODE"), but
// Telegram does not always pass the code along when the chat already exists,
// and people also type or paste it. So the code is accepted on its own, after
// /start or /link, in any letter case, with stray spaces around it.

/** Codes are "CP" plus 8 characters from the wallet's alphabet (no I, O, 0 or 1). */
const CODE = /^CP[A-HJ-NP-Z2-9]{8}$/;

export type LinkMessage =
  | { kind: "code"; code: string }
  /** /start or /link with nothing usable after it. */
  | { kind: "start" }
  | { kind: "other" };

export function readLinkMessage(text: string): LinkMessage {
  const t = text.trim();
  if (t.length > 64) return { kind: "other" };
  const m = /^\/(start|link)(?:@\w+)?(?:\s+(.*))?$/i.exec(t);
  const candidate = (m ? (m[2] ?? "") : t).trim().toUpperCase();
  if (CODE.test(candidate)) return { kind: "code", code: candidate };
  return m ? { kind: "start" } : { kind: "other" };
}

export type LinkOutcome = "linked" | "no-match" | "error" | "need-code";

export function linkReply(outcome: LinkOutcome): string {
  switch (outcome) {
    case "linked":
      return "You're linked! You'll now get tap alerts and approvals for every card on your CryptoPOP wallet.";
    case "no-match":
      return "That code isn't current. In CryptoPOP open Tap to Pay, make a new code under Telegram alerts, and send it here.";
    case "error":
      return "Couldn't link just now because of a problem on our side. Your code is still good, so please send it again in a minute.";
    case "need-code":
      return "Send me the code from CryptoPOP: open Tap to Pay, look under Telegram alerts, and paste the code that starts with CP here.";
  }
}
