import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearGiveChoice, readGiveChoice, GIVE_OFF_FAILED, GIVE_READ_FAILED, type GiveDb } from "./recipient.server";
import { changeChoice, loadChoice, STOP_FAILED, type ChoiceStore } from "./choice-client";
import { giveSplitFor } from "./split-rule";
import type { Charity } from "./charities";

/**
 * Audit finding GIVE-002: a database failure must never look like "giving is
 * off". The server functions are the real ones; the database is a stand-in
 * that can be told to fail, and the phone's copy is a plain variable.
 */

const OWNER = "TpSaAdcdekunSpEFbXkx6NTr4RGvqioYxR";
const MONSON = "Tni4twubgTnpAWSTuKGgNqMj83dEF1yh6L";
const PROGRAM = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const causes: Charity[] = [{ code: MONSON, name: "Monson Church", city: "Monson", blurb: "", address: MONSON, featured: true }];
const DB_ERROR = { code: "57014", message: "canceling statement due to statement timeout" };

/** One saved row per owner, with switches to make the next delete or read fail the way the database client reports it. */
function database(initial: Record<string, string> = {}) {
  const rows = new Map(Object.entries(initial));
  const fail = { delete: 0, read: 0 };
  const db: GiveDb = {
    from: () => ({
      delete: () => ({
        eq: async (_c, owner) => {
          if (fail.delete > 0) { fail.delete--; return { data: null, error: DB_ERROR }; }
          rows.delete(owner);
          return { data: null, error: null };
        },
      }),
      select: () => ({
        eq: (_c, owner) => ({
          maybeSingle: async () => {
            if (fail.read > 0) { fail.read--; return { data: null, error: DB_ERROR }; }
            return { data: rows.has(owner) ? { charity_code: rows.get(owner)! } : null, error: null };
          },
        }),
      }),
    }),
  };
  return { db, rows, fail };
}

function phone(initial: string | null = null) {
  let value = initial;
  const store: ChoiceStore = { get: () => value, set: (v) => { value = v; } };
  return { store, get value() { return value; } };
}

/** Would a $25 bill at a Give store be split for this saved value? */
const splits = (saved: string | null) =>
  giveSplitFor({ egiving: { accepted: true, discountPct: 10 }, recipientCode: saved, causes, programAddress: PROGRAM, total: 25, merchant: OWNER }) !== null;

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("GIVE-002 on the server: a database error is an error, not an empty answer", () => {
  it("a delete the database refuses throws, and the saved cause is still there", async () => {
    const { db, rows, fail } = database({ [OWNER]: MONSON });
    fail.delete = 1;
    await expect(clearGiveChoice(db, OWNER)).rejects.toThrow(GIVE_OFF_FAILED);
    expect(rows.get(OWNER)).toBe(MONSON);
  });

  it("a read the database refuses throws, and does not answer that nothing is saved", async () => {
    const { db, fail } = database({ [OWNER]: MONSON });
    fail.read = 1;
    await expect(readGiveChoice(db, OWNER)).rejects.toThrow(GIVE_READ_FAILED);
  });

  it("successful empty results are still plain successes", async () => {
    const { db } = database();
    await expect(readGiveChoice(db, OWNER)).resolves.toEqual({ code: null }); // nothing saved
    await expect(clearGiveChoice(db, OWNER)).resolves.toEqual({ code: null }); // already cleared
  });

  it("a successful read returns the saved cause, and a successful delete removes it", async () => {
    const { db, rows } = database({ [OWNER]: MONSON });
    await expect(readGiveChoice(db, OWNER)).resolves.toEqual({ code: MONSON });
    await expect(clearGiveChoice(db, OWNER)).resolves.toEqual({ code: null });
    expect(rows.has(OWNER)).toBe(false);
  });

  it("the database's own error text is not passed on to the member", async () => {
    const { db, fail } = database({ [OWNER]: MONSON });
    fail.delete = 1;
    const e = await clearGiveChoice(db, OWNER).catch((x: Error) => x);
    expect((e as Error).message).not.toContain("statement timeout");
  });
});

describe("GIVE-002 on the phone: a failed stop or a failed check changes nothing and says so", () => {
  it("failed stop: no success message, the phone keeps the cause, and the next payment still splits", async () => {
    const { db, fail } = database({ [OWNER]: MONSON });
    const p = phone(MONSON);
    fail.delete = 1;
    const r = await changeChoice(() => clearGiveChoice(db, OWNER), p.store, null);
    expect(r).toEqual({ ok: false, message: STOP_FAILED });
    expect(r.message).not.toMatch(/Give is off/);
    expect(p.value).toBe(MONSON);
    expect(splits(p.value)).toBe(true); // consistent with the server, which still has it
  });

  it("a server that answers a stop with a cause still saved is not treated as success", async () => {
    const p = phone(MONSON);
    const r = await changeChoice(async () => ({ code: MONSON }), p.store, null);
    expect(r.ok).toBe(false);
    expect(p.value).toBe(MONSON);
  });

  it("failed check with a copy on the phone: the copy is kept and marked unconfirmed", async () => {
    const { db, fail } = database({ [OWNER]: MONSON });
    const p = phone(MONSON);
    fail.read = 1;
    expect(await loadChoice(() => readGiveChoice(db, OWNER), p.store)).toEqual({ saved: MONSON, check: "unconfirmed" });
    expect(p.value).toBe(MONSON);
  });

  it("failed check with nothing on the phone: reported as unconfirmed, not as a confirmed empty choice", async () => {
    const { db, fail } = database({ [OWNER]: MONSON });
    const p = phone(null);
    fail.read = 1;
    expect(await loadChoice(() => readGiveChoice(db, OWNER), p.store)).toEqual({ saved: null, check: "unconfirmed" });
  });

  it("a successful check with nothing saved is a confirmed empty choice and clears a stale phone copy", async () => {
    const { db } = database();
    const p = phone(MONSON);
    expect(await loadChoice(() => readGiveChoice(db, OWNER), p.store)).toEqual({ saved: null, check: "confirmed" });
    expect(p.value).toBeNull();
  });

  it("a successful check on a new phone brings the saved cause over", async () => {
    const { db } = database({ [OWNER]: MONSON });
    const p = phone(null);
    expect(await loadChoice(() => readGiveChoice(db, OWNER), p.store)).toEqual({ saved: MONSON, check: "confirmed" });
    expect(p.value).toBe(MONSON);
  });
});

describe("GIVE-002 start to finish: stop fails, retry succeeds, reload", () => {
  it("after the successful retry and a reload the choice is gone and the next payment does not split", async () => {
    const { db, rows, fail } = database({ [OWNER]: MONSON });
    const p = phone(MONSON);
    const stop = () => changeChoice(() => clearGiveChoice(db, OWNER), p.store, null);
    const reload = () => loadChoice(() => readGiveChoice(db, OWNER), p.store);

    fail.delete = 1;
    expect((await stop()).ok).toBe(false);
    // Reload after the failure: still giving, on the page and in payment.
    expect(await reload()).toEqual({ saved: MONSON, check: "confirmed" });
    expect(splits(p.value)).toBe(true);

    const second = await stop();
    expect(second).toEqual({ ok: true, saved: null, message: "Give is off. Store payments go fully to the store." });
    expect(rows.has(OWNER)).toBe(false);

    expect(await reload()).toEqual({ saved: null, check: "confirmed" });
    expect(p.value).toBeNull();
    expect(splits(p.value)).toBe(false);
  });
});
