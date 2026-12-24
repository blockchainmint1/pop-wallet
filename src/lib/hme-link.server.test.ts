import { describe, expect, it, vi } from "vitest";
import {
  CODE_MINUTES, MAX_CODES_PER_HOUR, MAX_TRIES, checkLinkCode, codeHash, maskEmail, newCode, startLinkConfirmation,
  type LinkStore, type PendingLink,
} from "./hme-link.server";

const KEY = "audit-test-only-site-key";
const WHO = { memberId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", userId: "11111111-2222-4333-8444-555555555555", email: "jo@example.org" };

/** The table and its one-step try counter, in memory, with the database function's rules. */
function world(start = Date.parse("2026-12-24T12:00:00Z")) {
  const rows: (PendingLink & { created_at: string })[] = [];
  const clock = { now: start };
  const sent: { to: string; code: string }[] = [];
  const store: LinkStore = {
    sentSince: async (userId, since) => rows.filter((r) => r.user_id === userId && r.created_at >= since).length,
    retireMember: async (memberId) => void rows.filter((r) => r.member_id === memberId && !r.used_at).forEach((r) => (r.used_at = new Date(clock.now).toISOString())),
    add: async (row) => void rows.push({ ...row, attempts: 0, used_at: null, created_at: new Date(clock.now).toISOString() }),
    attempt: async (id) => {
      const r = rows.find((x) => x.id === id);
      if (!r || r.used_at || Date.parse(r.expires_at) <= clock.now || r.attempts >= MAX_TRIES) return null;
      r.attempts += 1;
      return { ...r };
    },
    use: async (id) => {
      const r = rows.find((x) => x.id === id);
      if (!r || r.used_at) return false;
      r.used_at = new Date(clock.now).toISOString();
      return true;
    },
    forget: async (before) => {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.created_at < before) rows.splice(i, 1);
    },
  };
  const deps = { store, key: KEY, now: () => clock.now, send: async (to: string, code: string) => void sent.push({ to, code }) };
  return { rows, clock, sent, store, deps };
}
const wrong = (code: string) => (code === "000000" ? "000001" : "000000");

describe("the code", () => {
  it("is always six digits, including leading zeros", () => {
    for (let i = 0; i < 2000; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });
  it("is stored only as a keyed hash tied to its own request", () => {
    const w = world();
    return startLinkConfirmation(w.deps, WHO).then((p) => {
      const row = w.rows[0]!;
      const code = w.sent[0]!.code;
      expect(JSON.stringify(row)).not.toContain(code);
      expect(row.code_hash).toBe(codeHash(KEY, p.id, code));
      expect(row.code_hash).not.toBe(codeHash("another-key", p.id, code)); // useless without the site key
      expect(row.code_hash).not.toBe(codeHash(KEY, "another-id", code)); // and not reusable on another request
    });
  });
  it("the browser is told where it went only in masked form", async () => {
    const w = world();
    const p = await startLinkConfirmation(w.deps, WHO);
    expect(p).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), sentTo: "j•••@example.org", minutes: CODE_MINUTES });
    expect(JSON.stringify(p)).not.toContain(w.sent[0]!.code);
    expect(maskEmail("a@b.co")).toBe("a•••@b.co");
    expect(maskEmail("not-an-address")).toBe("your email");
  });
});

describe("checking the code", () => {
  it("the right code is accepted once, and goes to the account's own email", async () => {
    const w = world();
    const p = await startLinkConfirmation(w.deps, WHO);
    expect(w.sent).toEqual([{ to: "jo@example.org", code: expect.stringMatching(/^\d{6}$/) }]);
    const row = await checkLinkCode(w.deps, p.id, w.sent[0]!.code);
    expect(row).toMatchObject({ member_id: WHO.memberId, user_id: WHO.userId, email: WHO.email });
    await expect(checkLinkCode(w.deps, p.id, w.sent[0]!.code)).rejects.toThrow("code_expired"); // never twice
  });
  it("a wrong code is refused and counted; the right one still works within the limit", async () => {
    const w = world();
    const p = await startLinkConfirmation(w.deps, WHO);
    const code = w.sent[0]!.code;
    for (let i = 0; i < MAX_TRIES - 1; i++) await expect(checkLinkCode(w.deps, p.id, wrong(code))).rejects.toThrow("code_wrong");
    await expect(checkLinkCode(w.deps, p.id, code)).resolves.toMatchObject({ user_id: WHO.userId });
  });
  it("after five wrong tries the code is dead, even for the right code", async () => {
    const w = world();
    const p = await startLinkConfirmation(w.deps, WHO);
    const code = w.sent[0]!.code;
    for (let i = 0; i < MAX_TRIES - 1; i++) await expect(checkLinkCode(w.deps, p.id, wrong(code))).rejects.toThrow("code_wrong");
    await expect(checkLinkCode(w.deps, p.id, wrong(code))).rejects.toThrow("code_locked");
    await expect(checkLinkCode(w.deps, p.id, code)).rejects.toThrow("code_expired");
    expect(w.rows[0]!.attempts).toBe(MAX_TRIES);
  });
  it("guessing cannot beat the limit by trying at the same moment", async () => {
    const w = world();
    const p = await startLinkConfirmation(w.deps, WHO);
    const code = w.sent[0]!.code;
    const guesses = Array.from({ length: 50 }, (_, i) => String(i).padStart(6, "0")).filter((g) => g !== code);
    const results = await Promise.allSettled(guesses.map((g) => checkLinkCode(w.deps, p.id, g)));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(w.rows[0]!.attempts).toBe(MAX_TRIES);
  });
  it("the right code entered twice at the same moment is accepted once", async () => {
    const w = world();
    const p = await startLinkConfirmation(w.deps, WHO);
    const results = await Promise.allSettled([checkLinkCode(w.deps, p.id, w.sent[0]!.code), checkLinkCode(w.deps, p.id, w.sent[0]!.code)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
  it("expires after ten minutes", async () => {
    const w = world();
    const p = await startLinkConfirmation(w.deps, WHO);
    w.clock.now += CODE_MINUTES * 60_000 - 1;
    await expect(checkLinkCode(w.deps, p.id, wrong(w.sent[0]!.code))).rejects.toThrow("code_wrong");
    w.clock.now += 1;
    await expect(checkLinkCode(w.deps, p.id, w.sent[0]!.code)).rejects.toThrow("code_expired");
  });
  it("an unknown reference is refused the same way as an expired one", async () => {
    const w = world();
    await expect(checkLinkCode(w.deps, "0b8f6c1e-2a4d-4e7b-9c3a-5d6e7f8a9b0c", "123456")).rejects.toThrow("code_expired");
  });
  it("a code is good only for its own request, not another member's", async () => {
    const w = world();
    const mine = await startLinkConfirmation(w.deps, WHO);
    const theirs = await startLinkConfirmation(w.deps, { memberId: "other-member", userId: "99999999-2222-4333-8444-555555555555", email: "sam@example.org" });
    const theirCode = w.sent[1]!.code;
    if (theirCode !== w.sent[0]!.code) await expect(checkLinkCode(w.deps, mine.id, theirCode)).rejects.toThrow("code_wrong");
    await expect(checkLinkCode(w.deps, theirs.id, theirCode)).resolves.toMatchObject({ member_id: "other-member" });
  });
  it("without the site key nothing is checked or sent", async () => {
    const w = world();
    await expect(startLinkConfirmation({ ...w.deps, key: "" }, WHO)).rejects.toThrow("sign_in_failed");
    await expect(checkLinkCode({ store: w.store, key: "" }, "x", "123456")).rejects.toThrow("sign_in_failed");
    expect(w.sent).toEqual([]);
  });
});

describe("sending codes", () => {
  it("a new code replaces the earlier one", async () => {
    const w = world();
    const first = await startLinkConfirmation(w.deps, WHO);
    const second = await startLinkConfirmation(w.deps, WHO);
    await expect(checkLinkCode(w.deps, first.id, w.sent[0]!.code)).rejects.toThrow("code_expired");
    await expect(checkLinkCode(w.deps, second.id, w.sent[1]!.code)).resolves.toBeTruthy();
  });
  it("at most three emails an hour to one account, whoever asks", async () => {
    const w = world();
    for (let i = 0; i < MAX_CODES_PER_HOUR; i++) await startLinkConfirmation(w.deps, WHO);
    await expect(startLinkConfirmation(w.deps, WHO)).rejects.toThrow("too_many_codes");
    await expect(startLinkConfirmation(w.deps, { ...WHO, memberId: "another-member-same-inbox" })).rejects.toThrow("too_many_codes");
    expect(w.sent).toHaveLength(MAX_CODES_PER_HOUR);
    w.clock.now += 3600_000 + 1;
    await expect(startLinkConfirmation(w.deps, WHO)).resolves.toBeTruthy();
  });
  it("if the email cannot be sent, the member is told, the code is dead, and the attempt still counts", async () => {
    const w = world();
    const send = vi.fn(async () => { throw new Error("SES send failed (403): secret detail"); });
    await expect(startLinkConfirmation({ ...w.deps, send }, WHO)).rejects.toThrow(/^code_not_sent$/);
    expect(w.rows).toHaveLength(1);
    expect(w.rows[0]!.used_at).not.toBeNull();
    await expect(checkLinkCode(w.deps, w.rows[0]!.id, "123456")).rejects.toThrow("code_expired");
  });
  it("old rows are cleared after a day", async () => {
    const w = world();
    await startLinkConfirmation(w.deps, WHO);
    w.clock.now += 86400_000 + 1;
    await startLinkConfirmation(w.deps, { ...WHO, memberId: "m2", userId: "22222222-2222-4333-8444-555555555555" });
    expect(w.rows).toHaveLength(1);
  });
});
