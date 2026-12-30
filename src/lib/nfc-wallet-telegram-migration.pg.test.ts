// Runs migration 0024 against a real Postgres. Skipped unless AWARD_PG_URL points at a throwaway
// database whose name starts with "award_test" (the test recreates public.nfc_wallet_telegram).
//
//   AWARD_PG_URL=postgres://postgres@127.0.0.1:54329/award_test ./node_modules/.bin/vitest run src/lib/nfc-wallet-telegram-migration.pg.test.ts
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

const URL_ = process.env.AWARD_PG_URL ?? "";
const usable = /\/award_test[^/]*$/.test(URL_);
const MIGRATION = readFileSync(
  new URL("../../drizzle/migrations/0024_nfc_wallet_telegram.sql", import.meta.url),
  "utf8",
);

// What the table needs around it: the three API roles and the shared updated_at function.
const SURROUNDINGS = `
  DROP TABLE IF EXISTS public.nfc_wallet_telegram;
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
  END $$;
  -- As on the hosted and self-hosted stacks: the server's role is not subject to row security.
  ALTER ROLE service_role BYPASSRLS;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN NEW.updated_at = now(); RETURN NEW; END $$;`;

// The table as production has it, read there on 30 Dec 2026: columns, key, trigger, row security on
// with no policy, and the previous host's default privileges for all three API roles.
const PRODUCTION = `
  CREATE TABLE public.nfc_wallet_telegram (
    owner_address text NOT NULL,
    tg_code text,
    tg_chat_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT nfc_wallet_telegram_pkey PRIMARY KEY (owner_address)
  );
  ALTER TABLE public.nfc_wallet_telegram ENABLE ROW LEVEL SECURITY;
  CREATE TRIGGER nfc_wallet_telegram_updated BEFORE UPDATE ON public.nfc_wallet_telegram
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
    ON public.nfc_wallet_telegram TO anon, authenticated, service_role;`;

const SEVEN = ["DELETE", "INSERT", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"];

describe.skipIf(!usable)("migration 0024 on a real Postgres", () => {
  const sql = usable
    ? postgres(URL_, { max: 4, onnotice: () => {} })
    : (null as unknown as ReturnType<typeof postgres>);
  afterAll(async () => {
    if (usable) await sql.end();
  });

  /** The way bin/migrate applies a file: the whole file in one transaction. */
  const apply = () => sql.begin((tx) => tx.unsafe(MIGRATION));
  const exists = async () =>
    (await sql`select to_regclass('public.nfc_wallet_telegram') as t`)[0].t !== null;
  const rows = () => sql`select * from public.nfc_wallet_telegram order by owner_address`;
  const grantsOf = async (role: string) =>
    (
      await sql`select privilege_type from information_schema.role_table_grants
                where table_schema = 'public' and table_name = 'nfc_wallet_telegram' and grantee = ${role}
                order by privilege_type`
    ).map((r) => r.privilege_type as string);

  /** Everything about the table's shape except who holds which privilege. */
  const shape = async () => ({
    columns: await sql`select column_name, data_type, is_nullable, column_default
                       from information_schema.columns
                       where table_schema = 'public' and table_name = 'nfc_wallet_telegram'
                       order by ordinal_position`,
    constraints:
      await sql`select conname, contype, pg_get_constraintdef(oid) as def from pg_constraint
                           where conrelid = 'public.nfc_wallet_telegram'::regclass order by conname`,
    indexes: await sql`select indexname, indexdef from pg_indexes
                       where schemaname = 'public' and tablename = 'nfc_wallet_telegram' order by indexname`,
    triggers: await sql`select tgname, pg_get_triggerdef(oid) as def from pg_trigger
                        where tgrelid = 'public.nfc_wallet_telegram'::regclass and not tgisinternal order by tgname`,
    security: await sql`select relrowsecurity, relforcerowsecurity from pg_class
                        where oid = 'public.nfc_wallet_telegram'::regclass`,
    policies:
      await sql`select polname from pg_policy where polrelid = 'public.nfc_wallet_telegram'::regclass`,
  });
  const allGrants = () =>
    sql`select grantee, privilege_type from information_schema.role_table_grants
        where table_schema = 'public' and table_name = 'nfc_wallet_telegram' order by grantee, privilege_type`;

  const link = (owner: string, code: string | null, chat: string | null, at: string) =>
    sql`insert into public.nfc_wallet_telegram (owner_address, tg_code, tg_chat_id, created_at, updated_at)
        values (${owner}, ${code}, ${chat}, ${at}, ${at})`;
  const threeLinks = async () => {
    await link("TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg", null, "5550001", "2026-10-27T12:40:00Z");
    await link("TbMELaDs18ANkWuF21iCWt7xYdmWx7GS9S", "K7Q2-M9XA", null, "2026-12-24T18:05:11Z");
    await link("TmmoqqhcfBZWRG8feCTE2c4N4BsADgwD1m", null, null, "2026-11-02T09:00:00Z");
  };

  beforeEach(async () => {
    await sql.unsafe(SURROUNDINGS);
  });

  it("gives a database without the table the same table production has", async () => {
    await sql.unsafe(PRODUCTION);
    const production = await shape();
    await sql`drop table public.nfc_wallet_telegram`;
    expect(await exists()).toBe(false);

    await apply();

    expect(await shape()).toEqual(production);
    expect(production.columns.map((c) => c.column_name)).toEqual([
      "owner_address",
      "tg_code",
      "tg_chat_id",
      "created_at",
      "updated_at",
    ]);
    expect(production.security[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: false });
    expect(production.policies).toEqual([]);
    expect(await grantsOf("service_role")).toEqual(SEVEN);
  });

  it("leaves production's table exactly as it was, rows and privileges included", async () => {
    await sql.unsafe(PRODUCTION);
    await threeLinks();
    const before = { shape: await shape(), grants: await allGrants(), rows: await rows() };
    expect(before.rows).toHaveLength(3);

    await apply();

    expect(await shape()).toEqual(before.shape);
    expect(await allGrants()).toEqual(before.grants);
    expect(await rows()).toEqual(before.rows);
  });

  it("changes nothing more when it is applied a second and third time", async () => {
    await apply();
    await threeLinks();
    const before = { shape: await shape(), grants: await allGrants(), rows: await rows() };

    await apply();
    await apply();

    expect(await shape()).toEqual(before.shape);
    expect(await allGrants()).toEqual(before.grants);
    expect(await rows()).toEqual(before.rows);
  });

  it("turns row security on and adds the trigger where a copy of the table lacks them, keeping its rows", async () => {
    await sql.unsafe(PRODUCTION);
    const production = await shape();
    await sql.unsafe(`
      ALTER TABLE public.nfc_wallet_telegram DISABLE ROW LEVEL SECURITY;
      DROP TRIGGER nfc_wallet_telegram_updated ON public.nfc_wallet_telegram;`);
    await threeLinks();
    const before = await rows();

    await apply();

    expect(await shape()).toEqual(production);
    expect(await rows()).toEqual(before);
  });

  it("the table it creates stamps updated_at on every change", async () => {
    await apply();
    await link("TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg", "K7Q2-M9XA", null, "2026-10-27T12:40:00Z");
    await sql`update public.nfc_wallet_telegram set tg_chat_id = '5550001', tg_code = null`;
    const [row] = await rows();
    expect(row.tg_chat_id).toBe("5550001");
    expect((row.created_at as Date).toISOString()).toBe("2026-10-27T12:40:00.000Z");
    expect((row.updated_at as Date).getTime()).toBeGreaterThan(Date.parse("2026-12-01T00:00:00Z"));
  });

  it("with production's privileges, the public and signed-in roles still read and write no row", async () => {
    await sql.unsafe(PRODUCTION);
    await apply();
    await threeLinks();
    for (const role of ["anon", "authenticated"]) {
      const seen = await sql.begin(async (tx) => {
        await tx.unsafe(`set local role ${role}`);
        return tx`select * from public.nfc_wallet_telegram`;
      });
      expect(seen).toEqual([]);
      const changed = await sql.begin(async (tx) => {
        await tx.unsafe(`set local role ${role}`);
        const u =
          await tx`update public.nfc_wallet_telegram set tg_chat_id = '1' returning owner_address`;
        const d = await tx`delete from public.nfc_wallet_telegram returning owner_address`;
        return u.length + d.length;
      });
      expect(changed).toBe(0);
      await expect(
        sql.begin(async (tx) => {
          await tx.unsafe(`set local role ${role}`);
          await tx`insert into public.nfc_wallet_telegram (owner_address) values ('Tintruder')`;
        }),
      ).rejects.toThrow(/row-level security/);
    }
    expect(await rows()).toHaveLength(3);
  });

  it("the service role, which the server uses, reads and writes rows", async () => {
    await apply();
    const out = await sql.begin(async (tx) => {
      await tx.unsafe("set local role service_role");
      await tx`insert into public.nfc_wallet_telegram (owner_address, tg_code) values ('TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg', 'K7Q2-M9XA')`;
      return tx`select owner_address, tg_code from public.nfc_wallet_telegram`;
    });
    expect(out).toEqual([
      { owner_address: "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg", tg_code: "K7Q2-M9XA" },
    ]);
  });

  it("stops without changing anything when the shared updated_at function is missing", async () => {
    await sql`drop function public.set_updated_at() cascade`;
    await expect(apply()).rejects.toThrow(/set_updated_at/);
    expect(await exists()).toBe(false);
  });
});
