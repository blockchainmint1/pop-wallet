# Review handoff — pop-wallet at `e704ba3` (migration for the wallet-level Telegram link table)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/nfc-wallet-telegram-migration` |
| **Commit to review** | **`e704ba39c17bff45eb9d684e34095dbb9591de0f`** |
| Base | `main` at `57611bf4e7f105ce6d82559076e06d39bac5417c` (deployed). The branch starts from `79e2c22` on `release/tsd-receiving-and-award-guard`, which is `main` plus documentation-only commits, so the release record stays in one line of history |
| Change against base, application files | 4 files, +289: `drizzle/migrations/0024_nfc_wallet_telegram.sql`, `drizzle/migrations/meta/0024_snapshot.json`, `drizzle/migrations/meta/_journal.json`, `src/lib/nfc-wallet-telegram-migration.pg.test.ts` |
| Comparison | https://github.com/blockchainmint1/pop-wallet/compare/57611bf4e7f105ce6d82559076e06d39bac5417c...e704ba39c17bff45eb9d684e34095dbb9591de0f |
| Application code | None changed |
| Dependencies | None added or changed |
| Secrets | None |
| Status | **Not merged. Not deployed. Not applied to production.** |

Commits after `e704ba3` on this branch change files under `docs/` only.

## Why

`public.nfc_wallet_telegram` holds the wallet-level Telegram link for tap-to-pay cards: one row per wallet
address, with the one-time link code and, once linked, the chat that receives alerts and approval requests.
The server reads and writes it in `src/lib/nfc-cards.functions.ts`, `src/lib/nfc-card.server.ts` and
`src/routes/api/public/telegram/webhook.ts`, and it is in `src/integrations/supabase/types.ts` since commit
`e3f2714` (27 Oct 2026).

Production has the table. No migration file creates it: it was made through the previous host's tooling. A
database built from this repository's migration files alone would not have it, and linking Telegram would
fail there. Found on 30 Dec 2026 while answering another project's question about porting the page.

## What the migration does

`0024_nfc_wallet_telegram.sql`, one transaction, `lock_timeout` 15 s:

1. `CREATE TABLE IF NOT EXISTS` with the five columns and the primary key, named as production names it.
2. Turns row security on **only where it is off**, and creates the `updated_at` trigger **only where it is
   missing**. On production both conditions are false, so no `ALTER TABLE` runs and no table lock is taken.
3. Grants the server's role the seven table privileges by name (`SELECT, INSERT, UPDATE, DELETE, TRUNCATE,
   REFERENCES, TRIGGER`). Not `ALL`: production runs PostgreSQL 17.6, where `ALL` also means `MAINTAIN`,
   which production's grant does not include.

It adds no index, no policy and no privilege that production lacks, and writes no row.

### Production's definition, as read by the owner on 2026-12-30

```
    Column     |           Type           | Nullable | Default
 owner_address | text                     | not null |
 tg_code       | text                     |          |
 tg_chat_id    | text                     |          |
 created_at    | timestamp with time zone | not null | now()
 updated_at    | timestamp with time zone | not null | now()
Indexes:  "nfc_wallet_telegram_pkey" PRIMARY KEY, btree (owner_address)
Policies (row security enabled): (none)
Triggers: nfc_wallet_telegram_updated BEFORE UPDATE ... FOR EACH ROW EXECUTE FUNCTION set_updated_at()
Grants:   anon, authenticated, postgres, service_role: each DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE
```

`pg_policy` has no row for the table.

## Expected effect on production

None. The table exists, row security is on, the trigger exists, and `service_role` already holds the seven
privileges, so the `CREATE` is skipped, the `DO` block does nothing, and the `GRANT` repeats an existing grant.
`bin/migrate` would report one file applied.

## Tests

`src/lib/nfc-wallet-telegram-migration.pg.test.ts`, 8 tests against a real PostgreSQL, skipped unless
`AWARD_PG_URL` names a throwaway database:

| Test | What it establishes |
|---|---|
| gives a database without the table the same table production has | Columns, key, index, trigger, row security and (absent) policies equal a table built from production's definition; `service_role` holds exactly the seven privileges |
| leaves production's table exactly as it was, rows and privileges included | With production's definition, all four roles' grants and three rows: shape, every grant and every row (including `updated_at`) identical before and after |
| changes nothing more when it is applied a second and third time | Idempotent |
| turns row security on and adds the trigger where a copy of the table lacks them, keeping its rows | The two conditional repairs |
| the table it creates stamps updated_at on every change | The trigger works on a created table |
| with production's privileges, the public and signed-in roles still read and write no row | As `anon` and as `authenticated`, each holding all seven privileges: select returns nothing, update and delete touch nothing, insert is refused by row security |
| the service role, which the server uses, reads and writes rows | |
| stops without changing anything when the shared updated_at function is missing | The transaction rolls back; no table is left behind |

Four deliberate mistakes in the migration, each run against the test file and then reverted:
`tg_chat_id` made `NOT NULL` (4 tests fail), row security disabled (2 fail), trigger on insert not update
(2 fail), a grant of four privileges not seven (1 fails).

## Results at `e704ba3`

| Check | Result |
|---|---|
| `tsc --noEmit` | Clean |
| `vitest run` (no database) | 56 files passed, 4 skipped; **669 tests passed**, 52 skipped (25 browser + 27 real-database) |
| `vitest run` with a local PostgreSQL 16.16 | 58 files passed, 2 skipped; **696 tests passed**, 25 skipped |
| The new test file alone | 8 passed |
| The file through `psql --single-transaction` with `bin/migrate`'s prefix (`set role postgres`) | Applied twice in a row on an empty database: no error; `\d` afterwards matches production's listing above |
| Production build (`NITRO_PRESET=node-server vite build`) | Passed |
| ESLint on the new test file | Clean |

## Unresolved checks and limits

- **Not run on PostgreSQL 17**, which production uses; the local server is 16.16. The reason for naming the
  seven privileges is a version-17 difference and is not exercised here.
- **Not applied to production or to a copy of it.** "No effect on production" rests on the owner's `\d+`,
  policy and grant listings above and on the tests; the table's owner and row count were not read.
- **The "no table lock on production" claim** follows from the conditions in the `DO` block; it was not
  measured. `GRANT` takes a brief lock of its own.
- **Whether the shared function `public.set_updated_at()` is created by a migration on every path** was not
  traced beyond `supabase/migrations/20260512142820_…sql` and its existing use in `0010`.
- **Observation, not changed here:** on production the `anon` and `authenticated` roles hold all seven table
  privileges on this table, from the previous host's default privileges. Row security with no policy keeps
  them from reading or writing any row (tested). `TRUNCATE` is not subject to row security; it is not
  reachable through the REST API, but a tighter grant would be defensible. Revoking would change production
  and likely applies to other tables too, so it is left for a separate decision.
- The 25 browser-suite tests were not run.
- **Other tables:** all 54 tables named in `src/integrations/supabase/types.ts` now have a `CREATE TABLE` in a
  migration file; this was the only one without. That compares table names only. Columns, functions,
  triggers and policies in production were not compared against the migration files.
