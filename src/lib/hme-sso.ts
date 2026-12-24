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
    case "existing_account":
      return {
        message:
          "This email already has a CryptoPOP account from before Honest Money sign-in, and it hasn't been joined to your Honest Money membership yet. Please contact support so we can join them.",
        retry: false,
      };
    case "identity_conflict":
      return {
        message: "This Honest Money membership doesn't match the CryptoPOP account on file. Please contact support.",
        retry: false,
      };
    default:
      return { message: "Sign-in didn't finish. Please try again.", retry: true };
  }
}
