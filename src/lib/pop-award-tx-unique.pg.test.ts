// Runs migration 0021 against a real Postgres. Skipped unless AWARD_PG_URL points at a
// throwaway database whose name starts with "award_test" (the test recreates public.pop_awards).
//
//   AWARD_PG_URL=postgres://postgres@127.0.0.1:54329/award_test ./node_modules/.bin/vitest run src/lib/pop-award-tx-unique.pg.test.ts
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

const URL_ = process.env.AWARD_PG_URL ?? "";
const usable = /\/award_test[^/]*$/.test(URL_);
const MIGRATION = readFileSync(new URL("../../drizzle/migrations/0021_pop_award_tx_unique.sql", import.meta.url), "utf8");

// The table as production has it: the original definition plus the later status list, label and claimed_at.
const TABLE = `
  DROP TABLE IF EXISTS public.pop_awards;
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

// The four recorded ids that are not on chain, and the id two December awards share.
const JUNE = [
  "3e508a011a72f0b460a5b7f5992262a6140874649f75f99bf5659983946d5ab8",
  "a7b8c9ccf41ce7ca6bc7dd3ccdc0bda5690f0966504d3c952ed9a8c18e23c4bd",
  "2060af59ffa3e69c80369f1529037f475eadc27ec3ce7ccc551fe9dbdbbefa8b",
  "4a51fc03218cb2f3d4e85e45c820195a2e027f5f9c705fac5d302e7d039502dc",
];
const SHARED = "58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004";
const GOOD = "0cff9081db1695d56da59fa2435f9f18b52df0fd9db53b2f5f2cd5df68282241";

describe.skipIf(!usable)("migration 0021 on a real Postgres", () => {
  const sql = usable ? postgres(URL_, { max: 4, onnotice: () => {} }) : (null as unknown as ReturnType<typeof postgres>);
  afterAll(async () => { if (usable) await sql.end(); });

  /** The way bin/migrate applies a file: the whole file in one transaction. */
  const migrate = () => sql.begin((tx) => tx.unsafe(MIGRATION));
  const all = () => sql`select source_id, status, tx_hash, error, sent_at, amount::int as amount from public.pop_awards order by created_at, source_id`;
  const row = async (sourceId: string) => (await sql`select * from public.pop_awards where source_id = ${sourceId}`)[0];
  const add = (sourceId: string, o: { status?: string; tx?: string | null; error?: string | null; at: string; amount?: number; source?: string }) =>
    sql`insert into public.pop_awards (email, wallet_address, amount, source, source_id, status, tx_hash, error, created_at, sent_at)
        values ('x@wallet.cryptopop.org', 'TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg', ${o.amount ?? 1}, ${o.source ?? "nectarpay"}, ${sourceId},
                ${o.status ?? "sent"}, ${o.tx ?? null}, ${o.error ?? null}, ${o.at}, ${o.status === "failed" || o.status === "pending" ? null : o.at})`;

  beforeEach(async () => {
    await sql.unsafe(TABLE);
    for (const [i, tx] of JUNE.entries()) await add(`signup-${i}`, { tx, at: `2026-06-2${5 + (i >> 1)}T10:0${i}:00Z`, amount: 10, source: "signup" });
    await add("june-good", { tx: "113975e1e4d562a6e795c95f8ff986b2c754a8ba293863452fb0433f2da4aac5", at: "2026-06-24T00:30:00Z", amount: 10, source: "signup" });
    await add("dec5-first", { tx: SHARED, at: "2026-12-05T18:40:10Z" });
    await add("dec5-second", { tx: SHARED, at: "2026-12-05T18:40:40Z" });
    await add("dec24-good", { tx: GOOD, at: "2026-12-24T22:23:00Z" });
    await add("pending-1", { status: "pending", at: "2026-12-24T23:00:00Z" });
    await add("failed-no-key", { status: "failed", error: "MINTER_WIF (or TXC_WIF) not configured", at: "2026-12-24T23:01:00Z" });
    await add("failed-broadcast", { status: "failed", error: "broadcast failed: 502", at: "2026-12-24T23:02:00Z" });
  });

  it("keeps every row, writes off the four absent transactions and the later duplicate, and leaves the rest alone", async () => {
    const before = await all();
    await migrate();
    const after = await all();
    expect(after).toHaveLength(before.length); // nothing deleted
    expect(after.reduce((s, r) => s + r.amount, 0)).toBe(before.reduce((s, r) => s + r.amount, 0));

    for (const [i, tx] of JUNE.entries()) {
      const r = await row(`signup-${i}`);
      expect(r).toMatchObject({ status: "failed", tx_hash: null, sent_at: null });
      expect(r.error).toBe(`broadcast failed: recorded transaction ${tx} is not on chain; written off by the owner 2026-12-25, not to be resent`);
    }
    expect(await row("dec5-first")).toMatchObject({ status: "sent", tx_hash: SHARED, error: null });
    const second = await row("dec5-second");
    expect(second).toMatchObject({ status: "failed", tx_hash: null, sent_at: null });
    expect(second.error).toBe(`broadcast failed: transaction ${SHARED} was already recorded for an earlier award; this award was not delivered, not to be resent`);

    const untouched = (rows: Awaited<ReturnType<typeof all>>) =>
      rows.filter((r) => !/^signup-|^dec5-second$/.test(r.source_id)).map((r) => ({ ...r }));
    expect(untouched(after)).toEqual(untouched(before));
  });

  it("the notes it writes are never picked up for resending", async () => {
    const { neverLeftServer } = await import("./email-wallet.server");
    await migrate();
    const written = await sql`select error from public.pop_awards where source_id like 'signup-%' or source_id = 'dec5-second'`;
    expect(written).toHaveLength(5);
    for (const r of written) expect(neverLeftServer(r.error)).toBe(false);
    // The catch-up's own database filter (see retryFailedAwards) finds none of them either.
    const picked = await sql`
      select source_id from public.pop_awards
      where status = 'failed'
        and (error ilike '%not configured%' or error ilike '%issuer has no UTXOs%' or error ilike '%insufficient TXC funds%' or error ilike '%grant not sent: same transaction as another award%')
        and not (error ilike 'broadcast failed%')`;
    expect(picked.map((r) => r.source_id)).toEqual(["failed-no-key"]);
  });

  it("afterwards the database refuses a second award with the same transaction id, by update or by insert", async () => {
    await migrate();
    await expect(sql`update public.pop_awards set status = 'sent', tx_hash = ${GOOD} where source_id = 'pending-1'`).rejects.toMatchObject({ code: "23505", constraint_name: "pop_awards_tx_hash_key" });
    await expect(add("another", { tx: GOOD, at: "2026-12-25T00:00:00Z" })).rejects.toMatchObject({ code: "23505" });
    expect(await row("pending-1")).toMatchObject({ status: "pending", tx_hash: null });
    // Awards with no transaction yet are not limited, and a row may be written again with its own id.
    await add("pending-2", { status: "pending", at: "2026-12-25T00:01:00Z" });
    await sql`update public.pop_awards set tx_hash = ${GOOD}, error = null where source_id = 'dec24-good'`;
    // The written-off id is free again: if that transaction ever did confirm, it could be recorded once.
    await sql`update public.pop_awards set status = 'sent', tx_hash = ${JUNE[0]} where source_id = 'pending-1'`;
  });

  it("two connections recording the same transaction id at the same moment: exactly one is kept", async () => {
    await migrate();
    await add("race-a", { status: "pending", at: "2026-12-25T00:02:00Z" });
    await add("race-b", { status: "pending", at: "2026-12-25T00:02:01Z" });
    const T = "ab".repeat(32);
    // Each holds its transaction open for a moment after writing, so the two overlap.
    const write = (sourceId: string) =>
      sql.begin(async (tx) => {
        await tx`update public.pop_awards set status = 'sent', tx_hash = ${T}, sent_at = now() where source_id = ${sourceId}`;
        await tx`select pg_sleep(0.3)`;
      });
    const results = await Promise.allSettled([write("race-a"), write("race-b")]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "23505" });
    const holders = await sql`select source_id, status from public.pop_awards where tx_hash = ${T}`;
    expect(holders).toHaveLength(1);
    const loser = holders[0].source_id === "race-a" ? "race-b" : "race-a";
    expect(await row(loser)).toMatchObject({ status: "pending", tx_hash: null });
  });

  it("running it a second time changes nothing", async () => {
    await migrate();
    const once = await all();
    await migrate();
    expect(await all()).toEqual(once);
  });

  it("if anything in it fails, nothing from it is kept", async () => {
    // A stray duplicate the file cannot resolve does not exist by construction, so force a failure after its updates.
    await expect(sql.begin((tx) => tx.unsafe(MIGRATION + "\nSELECT 1/0;"))).rejects.toBeTruthy();
    expect((await row("signup-0")).status).toBe("sent");
    expect((await row("dec5-second")).tx_hash).toBe(SHARED);
    const idx = await sql`select 1 from pg_indexes where indexname = 'pop_awards_tx_hash_key'`;
    expect(idx).toHaveLength(0);
  });

  it("with three awards on one id, only the earliest keeps it", async () => {
    await add("dec5-third", { tx: SHARED, at: "2026-12-05T18:41:00Z" });
    await migrate();
    const holders = await sql`select source_id from public.pop_awards where tx_hash = ${SHARED}`;
    expect(holders.map((r) => r.source_id)).toEqual(["dec5-first"]);
    expect((await row("dec5-third")).status).toBe("failed");
  });
});
