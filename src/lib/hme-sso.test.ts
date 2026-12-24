import { describe, expect, it } from "vitest";
import { ssoProblem } from "./hme-sso";

describe("what a member is told when sign-in does not finish", () => {
  it("a stale or reused sign-in can simply be tried again", () => {
    for (const code of ["expired", "ticket_already_used", "bad_ticket", "missing_ticket"]) expect(ssoProblem(code).retry).toBe(true);
  });
  it("a set-up fault between the two sites is not the member's to fix, and retrying is not offered", () => {
    for (const code of ["bad_signature", "wrong_ticket_destination", "Honest Money site key not configured", "Honest Money site code is not valid"]) {
      const p = ssoProblem(new Error(code));
      expect(p.retry).toBe(false);
      expect(p.message).toContain("isn't something you did");
    }
  });
  it("an earlier CryptoPOP account with the same email is explained, not blamed on the link", () => {
    const p = ssoProblem(new Error("existing_account"));
    expect(p.message).toContain("already has a CryptoPOP account");
    expect(p.retry).toBe(false);
  });
  it("anything unexpected gets a plain message and never echoes what the server said", () => {
    const p = ssoProblem(new Error('relation "auth.users" does not exist at 10.0.0.4'));
    expect(p).toEqual({ message: "Sign-in didn't finish. Please try again.", retry: true });
    expect(ssoProblem(undefined).retry).toBe(true);
  });
  it("no message sends anyone to a CryptoPOP login page", () => {
    for (const code of ["expired", "bad_signature", "existing_account", "identity_conflict", "x"]) expect(ssoProblem(code).message).not.toMatch(/log ?in page|magic link|sign in to that account/i);
  });
});
