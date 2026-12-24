import { describe, expect, it } from "vitest";
import { linkReply, readLinkMessage } from "./telegram-link";

const CODE = "CPPSKUY8W5";

describe("readLinkMessage", () => {
  it("takes the code from the wallet's link, typed commands, or the code on its own", () => {
    for (const t of [`/start ${CODE}`, `/start@cryptopop_notify_bot ${CODE}`, `/link ${CODE}`, CODE, `  ${CODE}  `, CODE.toLowerCase(), `/START   ${CODE.toLowerCase()}`]) {
      expect(readLinkMessage(t)).toEqual({ kind: "code", code: CODE });
    }
  });

  it("a bare /start, or one followed by something that is not a code, asks for the code", () => {
    for (const t of ["/start", "/start ", "/link", "/start hello", "/start CP123", `/start ${CODE}X`]) {
      expect(readLinkMessage(t)).toEqual({ kind: "start" });
    }
  });

  it("anything else is ignored, so ordinary chat gets no reply", () => {
    for (const t of ["hello", "thanks!", "CP", "CPPSKUY8W", `${CODE} please`, "CPPSKUY8W0", "/help", "x".repeat(200)]) {
      expect(readLinkMessage(t)).toEqual({ kind: "other" });
    }
  });
});

describe("linkReply", () => {
  it("says different things for a code that isn't current and a problem on our side", () => {
    expect(linkReply("no-match")).toMatch(/isn't current/);
    expect(linkReply("error")).toMatch(/problem on our side/);
    expect(linkReply("error")).not.toBe(linkReply("no-match"));
    expect(linkReply("need-code")).toMatch(/starts with CP/);
    expect(linkReply("linked")).toMatch(/You're linked/);
  });
});
