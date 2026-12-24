/**
 * What to tell a member when Sign in with Honest Money does not finish.
 * The server answers with a short reason code (see hme.functions.ts); this
 * turns it into words and says whether trying again can help.
 */
export type SsoProblem = { message: string; retry: boolean };

export function ssoProblem(reason: unknown): SsoProblem {
  const code = typeof reason === "string" ? reason : reason instanceof Error ? reason.message : "";
  switch (code) {
    case "missing_ticket":
      return { message: "Sign-in didn't finish. Start again from the wallet.", retry: true };
    case "expired":
    case "ticket_already_used":
    case "bad_ticket":
      return { message: "That sign-in took too long or was already used. Please try again.", retry: true };
    case "bad_signature":
    case "wrong_ticket_destination":
    case "Honest Money site key not configured":
    case "Honest Money site code is not valid":
      return {
        message: "CryptoPOP and Honest Money aren't connected properly right now. This isn't something you did. Please try again later.",
        retry: false,
      };
    case "code_expired":
      return { message: "That code has expired or was already used. Sign in again and we'll email you a new one.", retry: true };
    case "code_locked":
      return { message: "Too many wrong codes. Sign in again and we'll email you a new one.", retry: true };
    case "too_many_codes":
      return { message: "We've already emailed several codes to this address in the last hour. Please wait a while, then sign in again.", retry: false };
    case "code_not_sent":
      return { message: "We couldn't send the confirmation email just now. Please try again later.", retry: false };
    case "identity_conflict":
      return {
        message: "This Honest Money membership doesn't match the CryptoPOP account on file. Please contact support.",
        retry: false,
      };
    default:
      return { message: "Sign-in didn't finish. Please try again.", retry: true };
  }
}
