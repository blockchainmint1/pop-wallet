// Runs migrations 0021 and 0022 against a real Postgres. Skipped unless AWARD_PG_URL points at a
// throwaway database whose name starts with "award_test" (the test recreates public.pop_awards).
//
//   AWARD_PG_URL=postgres://postgres@127.0.0.1:54329/award_test ./node_modules/.bin/vitest run src/lib/pop-award-tx-unique.pg.test.ts
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

const URL_ = process.env.AWARD_PG_URL ?? "";
const usable = /\/award_test[^/]*$/.test(URL_);
const file = (name: string) => readFileSync(new URL(`../../drizzle/migrations/${name}`, import.meta.url), "utf8");
const WRITEOFFS = file("0021_pop_award_writeoffs.sql");
const UNIQUE = file("0022_pop_award_tx_unique.sql");

type Approved = { id: string; action: "absent" | "duplicate" | "keep"; tx_hash: string; wallet_address: string; amount: number; source: string; source_id: string | null };
/** The approved set is read from the migration itself, so the test always exercises the rows the file names. */
const APPROVED: Approved[] = JSON.parse(/\$approved\$([\s\S]*?)\$approved\$/.exec(WRITEOFFS)![1]);
const WRITTEN_OFF = APPROVED.filter((a) => a.action !== "keep");
const KEPT = APPROVED.find((a) => a.action === "keep")!;

// The table as production has it: the original definition plus the later status list, label and claimed_at.
const TABLE = `
  DROP TABLE IF EXISTS public.pop_award_writeoffs;
  DROP TABLE IF EXISTS public.pop_awards;
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
  END $$;
  CREATE TABLE public.pop_awards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL,
    wallet_address TEXT NOT NULL,
    amount NUMERIC NOT NULL CHECK (amount > 0),
    source TEXT NOT NULL,
    source_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text])),
    tx_hash TEXT,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ,
    claimed_at TIMESTAMPTZ,
    label TEXT,
    UNIQUE (source, source_id)
  );`;

const GOOD = "0cff9081db1695d56da59fa2435f9f18b52df0fd9db53b2f5f2cd5df68282241";
const OTHER = "ab".repeat(32);

describe.skipIf(!usable)("migrations 0021 and 0022 on a real Postgres", () => {
  const sql = usable ? postgres(URL_, { max: 4, onnotice: () => {} }) : (null as unknown as ReturnType<typeof postgres>);
  afterAll(async () => { if (usable) await sql.end(); });

  /** The way bin/migrate applies a file: the whole file in one transaction. */
  const apply = (text: string) => sql.begin((tx) => tx.unsafe(text));
  const awards = () => sql`select * from public.pop_awards order by created_at, id`;
  const award = async (id: string) => (await sql`select * from public.pop_awards where id = ${id}`)[0];
  const archiveExists = async () => (await sql`select to_regclass('public.pop_award_writeoffs') as t`)[0].t !== null;
  const indexExists = async () => (await sql`select 1 from pg_indexes where indexname = 'pop_awards_tx_hash_key'`).length === 1;
  let n = 0;
  const add = (o: { id?: string; status?: string; tx?: string | null; error?: string | null; at: string; amount?: number; source?: string; sourceId?: string | null; wallet?: string }) =>
    sql`insert into public.pop_awards (id, email, wallet_address, amount, source, source_id, status, tx_hash, error, created_at, sent_at)
        values (${o.id ?? sql`gen_random_uuid()`}, 'x@wallet.cryptopop.org', ${o.wallet ?? "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg"}, ${o.amount ?? 1}, ${o.source ?? "nectarpay"},
                ${o.sourceId === undefined ? `other-${++n}` : o.sourceId}, ${o.status ?? "sent"}, ${o.tx ?? null}, ${o.error ?? null}, ${o.at},
                ${(o.status ?? "sent") === "sent" ? o.at : null})`;
  /** Nothing in the table moved, the archive does not exist, and the index does not exist. */
  const expectUntouched = async (before: Awaited<ReturnType<typeof awards>>) => {
    expect(await awards()).toEqual(before);
    expect(await archiveExists()).toBe(false);
    expect(await indexExists()).toBe(false);
  };

  beforeEach(async () => {
    await sql.unsafe(TABLE);
    // Production as reviewed: the six listed awards, plus ordinary ones around them.
    for (const [i, a] of APPROVED.entries()) {
      await add({ id: a.id, tx: a.tx_hash, amount: a.amount, source: a.source, sourceId: a.source_id, wallet: a.wallet_address, at: `2026-0${6 + (i > 3 ? 3 : 0)}-25T10:0${i}:00Z` });
    }
    await add({ tx: "113975e1e4d562a6e795c95f8ff986b2c754a8ba293863452fb0433f2da4aac5", at: "2026-06-24T00:30:00Z", amount: 10, source: "signup" });
    await add({ tx: GOOD, at: "2026-12-24T22:23:00Z" });
    await add({ status: "pending", at: "2026-12-24T23:00:00Z" });
    await add({ status: "failed", error: "MINTER_WIF (or TXC_WIF) not configured", at: "2026-12-24T23:01:00Z" });
    await add({ status: "failed", error: "broadcast failed: 502", at: "2026-12-24T23:02:00Z" });
  });

  it("the file lists five write-offs and one kept award, with the reconciled transaction ids", () => {
    expect(WRITTEN_OFF).toHaveLength(5);
    expect(APPROVED.filter((a) => a.action === "absent").map((a) => a.tx_hash)).toEqual([
      "3e508a011a72f0b460a5b7f5992262a6140874649f75f99bf5659983946d5ab8",
      "a7b8c9ccf41ce7ca6bc7dd3ccdc0bda5690f0966504d3c952ed9a8c18e23c4bd",
      "2060af59ffa3e69c80369f1529037f475eadc27ec3ce7ccc551fe9dbdbbefa8b",
      "4a51fc03218cb2f3d4e85e45c820195a2e027f5f9c705fac5d302e7d039502dc",
    ]);
    const dup = APPROVED.find((a) => a.action === "duplicate")!;
    expect(dup.tx_hash).toBe("58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004");
    expect(KEPT.tx_hash).toBe(dup.tx_hash);
    expect(new Set(APPROVED.map((a) => a.id)).size).toBe(6);
    expect(WRITEOFFS).not.toMatch(/PLACEHOLDER/);
    // As the owner read them from production on 2026-12-25.
    expect(APPROVED.map((a) => [a.id, a.action, a.amount, a.wallet_address, a.source, a.source_id])).toEqual([
      ["f30e564c-0ea5-4b81-91ad-28c20efac547", "absent", 10, "Tqez7PQ4toutzfZTLeHrh6Sh8SsPkoxj5R", "event_signup", "2bdd6a66-01ab-4f65-aada-0a86152a9ea9"],
      ["29b17fa6-6a0e-4214-9302-d31c69ba9adb", "absent", 10, "TqPJxWqrUc9nArogSfcByJ1HuhXpysoQoc", "event_signup", "6c986274-ad4c-4217-a7c5-a228c78abf94"],
      ["d91531ea-54bb-4469-a48d-870afce338eb", "absent", 10, "Tpmvp6fwnJaE7eC6qAnLq63X1riZzYHkDe", "event_signup", "628552ab-4146-4374-b31e-8e05cabd5005"],
      ["d06d6a33-49c1-47d8-98ca-fff48f7ecda8", "absent", 10, "TkoSHiKKhb9kUKDauFZJwXrnTSuHnV4SFS", "event_signup", "dabeefa4-b795-4a7d-8629-86f9b1e41781"],
      ["e629e01f-67d6-427a-ade2-f4727db5d063", "keep", 1, "Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo", "nectarpay", "591afab0-0061-4188-ab54-c893d4fc12fe"],
      ["50ba3e5c-e982-431b-aaee-fe59a8a00487", "duplicate", 1, "Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo", "nectarpay", "f763349b-be2d-4ef2-965d-56a0f98ce136"],
    ]);
  });

  it("the expected five: written off, their records as they stood are kept, and no other award moves", async () => {
    const before = await awards();
    await apply(WRITEOFFS);
    const after = await awards();
    expect(after).toHaveLength(before.length); // nothing deleted
    for (const a of WRITTEN_OFF) {
      const r = await award(a.id);
      expect(r).toMatchObject({ status: "failed", tx_hash: null, sent_at: null });
      expect(r.error).toBe(
        a.action === "absent"
          ? `broadcast failed: recorded transaction ${a.tx_hash} is not on chain; written off by the owner 2026-12-25, not to be resent`
          : `broadcast failed: transaction ${a.tx_hash} was already recorded for an earlier award; this award was not delivered; written off by the owner 2026-12-25, not to be resent`,
      );
    }
    const ids = new Set(WRITTEN_OFF.map((a) => a.id));
    expect(after.filter((r) => !ids.has(r.id))).toEqual(before.filter((r) => !ids.has(r.id))); // the kept award included
    expect(await award(KEPT.id)).toMatchObject({ status: "sent", tx_hash: KEPT.tx_hash });

    // The before-state: each written-off award exactly as it stood, and only those.
    const kept = await sql`select award_id, decision, before from public.pop_award_writeoffs order by award_id`;
    expect(kept.map((k) => k.award_id).sort()).toEqual([...ids].sort());
    for (const k of kept) {
      const was = before.find((r) => r.id === k.award_id)!;
      expect(k.before).toMatchObject({ id: was.id, status: "sent", tx_hash: was.tx_hash, wallet_address: was.wallet_address, source: was.source, source_id: was.source_id, email: was.email, error: null });
      expect(Number(k.before.amount)).toBe(Number(was.amount));
      expect(new Date(k.before.sent_at).getTime()).toBe(new Date(was.sent_at).getTime());
      expect(k.decision).toMatch(/written off by the owner 2026-12-25, not to be resent$/);
    }
    // Only the server reads the archive.
    const grants = await sql`select grantee from information_schema.role_table_grants where table_name = 'pop_award_writeoffs' and grantee in ('anon', 'authenticated')`;
    expect(grants).toHaveLength(0);
    expect((await sql`select relrowsecurity from pg_class where relname = 'pop_award_writeoffs'`)[0].relrowsecurity).toBe(true);

    await apply(UNIQUE);
    expect(await indexExists()).toBe(true);
  });

  it("audit POP-004: an unrelated pair, an earlier failed award and a later sent one sharing another id, stops both files and nothing changes", async () => {
    await add({ status: "failed", tx: OTHER, error: "broadcast failed: no answer", amount: 12, at: "2026-11-01T10:00:00Z" });
    await add({ status: "sent", tx: OTHER, amount: 12, at: "2026-11-01T10:05:00Z" });
    const before = await awards();
    await expect(apply(WRITEOFFS)).rejects.toThrow(/outside the reviewed list are on more than one award: abab/);
    await expectUntouched(before);
    await expect(apply(UNIQUE)).rejects.toThrow(/still on more than one award, resolve these first: abab/);
    await expectUntouched(before);
    expect(before.filter((r) => r.tx_hash === OTHER).map((r) => r.status).sort()).toEqual(["failed", "sent"]);
  });

  it("two extra sent awards sharing another id stop it too", async () => {
    await add({ tx: OTHER, amount: 12, at: "2026-11-01T10:00:00Z" });
    await add({ tx: OTHER, amount: 12, at: "2026-11-01T10:05:00Z" });
    const before = await awards();
    await expect(apply(WRITEOFFS)).rejects.toThrow(/outside the reviewed list/);
    await expectUntouched(before);
  });

  it("another award carrying one of the listed ids stops it", async () => {
    await add({ tx: KEPT.tx_hash, at: "2026-12-05T18:42:00Z" });
    const before = await awards();
    await expect(apply(WRITEOFFS)).rejects.toThrow(/awards outside the reviewed list carry a listed transaction id/);
    await expectUntouched(before);
  });

  it("a listed award that has changed since review, in any reviewed field, stops it", async () => {
    const drift: [string, ReturnType<typeof sql>][] = [
      ["status", sql`status = 'failed'`],
      ["transaction id", sql`tx_hash = ${OTHER}`],
      ["recipient", sql`wallet_address = 'TbMELaDs18ANkWuF21iCWt7xYdmWx7GS9S'`],
      ["amount", sql`amount = amount + 1`],
      ["source", sql`source = 'something-else'`],
      ["source reference", sql`source_id = 'changed'`],
    ];
    for (const target of [WRITTEN_OFF[0], WRITTEN_OFF[4], KEPT]) {
      for (const [what, change] of drift) {
        await sql.unsafe(TABLE);
        for (const [i, a] of APPROVED.entries()) await add({ id: a.id, tx: a.tx_hash, amount: a.amount, source: a.source, sourceId: a.source_id, wallet: a.wallet_address, at: `2026-06-25T10:0${i}:00Z` });
        await sql`update public.pop_awards set ${change} where id = ${target.id}`;
        const before = await awards();
        await expect(apply(WRITEOFFS), `${target.action} award, ${what}`).rejects.toThrow(/missing or differ from what was reviewed|outside the reviewed list/);
        await expectUntouched(before);
      }
    }
  });

  it("a listed award that is missing stops it", async () => {
    for (const target of [WRITTEN_OFF[1], KEPT]) {
      await sql.unsafe(TABLE);
      for (const [i, a] of APPROVED.entries()) await add({ id: a.id, tx: a.tx_hash, amount: a.amount, source: a.source, sourceId: a.source_id, wallet: a.wallet_address, at: `2026-06-25T10:0${i}:00Z` });
      await sql`delete from public.pop_awards where id = ${target.id}`;
      const before = await awards();
      await expect(apply(WRITEOFFS)).rejects.toThrow(/1 of the 6 listed awards are missing or differ/);
      await expectUntouched(before);
    }
  });

  it("the same award under a different row id does not satisfy it", async () => {
    const a = WRITTEN_OFF[0];
    await sql`delete from public.pop_awards where id = ${a.id}`;
    await add({ tx: a.tx_hash, amount: a.amount, source: a.source, sourceId: a.source_id, wallet: a.wallet_address, at: "2026-06-25T10:00:00Z" });
    const before = await awards();
    await expect(apply(WRITEOFFS)).rejects.toThrow();
    await expectUntouched(before);
  });

  it("if anything after the changes fails, nothing from the file is kept", async () => {
    const before = await awards();
    await expect(apply(WRITEOFFS + "\nSELECT 1/0;")).rejects.toThrow(/division by zero/);
    await expectUntouched(before);
  });

  it("a second run changes nothing; a second run after a written-off award was altered stops", async () => {
    await apply(WRITEOFFS);
    const once = await awards();
    const archive = await sql`select * from public.pop_award_writeoffs order by award_id`;
    await apply(WRITEOFFS);
    expect(await awards()).toEqual(once);
    expect(await sql`select * from public.pop_award_writeoffs order by award_id`).toEqual(archive);
    await apply(UNIQUE);
    await apply(UNIQUE);
    await apply(WRITEOFFS);
    expect(await awards()).toEqual(once);

    await sql`update public.pop_awards set status = 'pending', error = null where id = ${WRITTEN_OFF[2].id}`;
    const altered = await awards();
    await expect(apply(WRITEOFFS)).rejects.toThrow(/no longer in the written-off state/);
    expect(await awards()).toEqual(altered);
  });

  it("awards cannot change while it checks and applies: a writer in flight is waited for, and its change is then seen", async () => {
    const before = await awards();
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    // Another connection changes a listed award and has not committed yet.
    const writer = sql.begin(async (tx) => {
      await tx`update public.pop_awards set amount = 99 where id = ${WRITTEN_OFF[0].id}`;
      await held;
    });
    await new Promise((r) => setTimeout(r, 150));
    let finished = false;
    const migration = apply(WRITEOFFS).then(() => "applied", (e: Error) => e.message).finally(() => { finished = true; });
    await new Promise((r) => setTimeout(r, 400));
    expect(finished).toBe(false); // waiting for the writer, not validating a stale picture
    release();
    await writer;
    expect(await migration).toMatch(/missing or differ from what was reviewed/);
    const after = await awards();
    expect(after.find((r) => r.id === WRITTEN_OFF[0].id)!.status).toBe("sent");
    expect(after.filter((r) => r.id !== WRITTEN_OFF[0].id)).toEqual(before.filter((r) => r.id !== WRITTEN_OFF[0].id));
    expect(await archiveExists()).toBe(false);
  });

  it("while it runs, a writer waits and then meets the finished result", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    const migration = sql.begin(async (tx) => { await tx.unsafe(WRITEOFFS); await held; });
    await new Promise((r) => setTimeout(r, 300));
    let wrote = false;
    // A sender marking a different award: blocked until the migration commits.
    const writer = sql`update public.pop_awards set error = 'touched' where tx_hash = ${GOOD}`.then(() => { wrote = true; });
    await new Promise((r) => setTimeout(r, 300));
    expect(wrote).toBe(false);
    release();
    await migration;
    await writer;
    expect(wrote).toBe(true);
  });

  it("the notes it writes are never picked up for resending", async () => {
    const { neverLeftServer } = await import("./email-wallet.server");
    await apply(WRITEOFFS);
    const written = await sql`select error from public.pop_awards where id in ${sql(WRITTEN_OFF.map((a) => a.id))}`;
    expect(written).toHaveLength(5);
    for (const r of written) expect(neverLeftServer(r.error)).toBe(false);
    // The catch-up's own database filter (see retryFailedAwards) finds none of them either.
    const picked = await sql`
      select error from public.pop_awards
      where status = 'failed'
        and (error ilike '%not configured%' or error ilike '%issuer has no UTXOs%' or error ilike '%insufficient TXC funds%'
             or error ilike '%grant not sent: same transaction as another award%' or error ilike '%grant not sent: its transaction id could not be saved first%')
        and not (error ilike 'broadcast failed%')`;
    expect(picked.map((r) => r.error)).toEqual(["MINTER_WIF (or TXC_WIF) not configured"]);
  });

  describe("after both files", () => {
    beforeEach(async () => { await apply(WRITEOFFS); await apply(UNIQUE); });

    it("the database refuses a second award with the same transaction id, by update or by insert", async () => {
      const pending = (await sql`select id from public.pop_awards where status = 'pending'`)[0].id;
      await expect(sql`update public.pop_awards set tx_hash = ${GOOD} where id = ${pending}`).rejects.toMatchObject({ code: "23505", constraint_name: "pop_awards_tx_hash_key" });
      await expect(add({ tx: GOOD, at: "2026-12-25T00:00:00Z" })).rejects.toMatchObject({ code: "23505" });
      expect(await award(pending)).toMatchObject({ status: "pending", tx_hash: null });
      // Awards with no transaction yet are not limited, and an award may be written again with its own id.
      await add({ status: "pending", at: "2026-12-25T00:01:00Z" });
      await sql`update public.pop_awards set error = null, tx_hash = ${GOOD} where tx_hash = ${GOOD}`;
    });

    it("two connections saving the same transaction id at the same moment: exactly one is kept", async () => {
      await add({ status: "pending", at: "2026-12-25T00:02:00Z", sourceId: "race-a" });
      await add({ status: "pending", at: "2026-12-25T00:02:01Z", sourceId: "race-b" });
      // Each holds its transaction open for a moment after writing, so the two overlap.
      const write = (sourceId: string) =>
        sql.begin(async (tx) => {
          await tx`update public.pop_awards set tx_hash = ${OTHER} where source_id = ${sourceId} and status = 'pending' and tx_hash is null`;
          await tx`select pg_sleep(0.3)`;
        });
      const results = await Promise.allSettled([write("race-a"), write("race-b")]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "23505" });
      expect(await sql`select source_id from public.pop_awards where tx_hash = ${OTHER}`).toHaveLength(1);
    });
  });
});
