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
  it("a code that expired or ran out of tries leads to a fresh sign-in, which sends a new code", () => {
    for (const code of ["code_expired", "code_locked"]) {
      const p = ssoProblem(new Error(code));
      expect(p.retry).toBe(true);
      expect(p.message).toContain("Sign in again");
    }
  });
  it("too many codes, or a mail fault, says to wait and does not offer an immediate retry", () => {
    expect(ssoProblem(new Error("too_many_codes"))).toMatchObject({ retry: false });
    expect(ssoProblem(new Error("code_not_sent"))).toMatchObject({ retry: false });
  });
  it("anything unexpected gets a plain message and never echoes what the server said", () => {
    const p = ssoProblem(new Error('relation "auth.users" does not exist at 10.0.0.4'));
    expect(p).toEqual({ message: "Sign-in didn't finish. Please try again.", retry: true });
    expect(ssoProblem(undefined).retry).toBe(true);
  });
  it("no message sends anyone to a CryptoPOP login page", () => {
    for (const code of ["expired", "bad_signature", "code_expired", "code_locked", "too_many_codes", "code_not_sent", "identity_conflict", "x"]) expect(ssoProblem(code).message).not.toMatch(/log ?in page|magic link|sign in to that account/i);
  });
});
