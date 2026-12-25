# Review handoff — pop-wallet at `5e46067` (re-submission after "Changes requested" on `169b6b7`)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/award-tx-unique` |
| **Implementation commit to review** | **`5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10`** |
| Previous submission | `169b6b75f1569b4c0e7155c59926c6febaddcb22` — verdict: Changes requested (POP-006 open; POP-004, POP-005, REF-001 closed) |
| Audit report answered | `docs/audits/pop-wallet_169b6b7.md` on `auditor/reports` at `113f68864ea6d5e3cdeb4bf3db44afbb8b3020a1` (read through GitHub, not merged) |
| Base | `main` at `61862d0db83a3a529f18f11ae1053d79694e0f43` |
| Change since the previous submission | https://github.com/blockchainmint1/pop-wallet/compare/169b6b75f1569b4c0e7155c59926c6febaddcb22...5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10 — one implementation commit; application code: 7 files, +376 / −25 |
| Whole change against base | https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10 — application code: 17 files, +1,542 / −48 |
| Dependencies | None added. |
| Database | **Three migrations**, in this order. `0021_pop_award_writeoffs.sql` and `0022_pop_award_tx_unique.sql` are byte-for-byte as reviewed at `169b6b7`. **New: `0023_pop_award_tx_checked_at.sql`** adds one nullable column and one partial index and changes no award. |
| Status | Not merged, not deployed, not applied. No production data was changed. No award was reset, deleted or resent. |
| Independent of | `feat/tsd-receiving`. The two branches touch no file in common. |

Commits after `5e46067` on this branch change files under `docs/` only. Everything in
`pop-wallet_169b6b7.md` about POP-004, POP-005, the six production rows, the owner's decisions and the release
steps still stands; this document covers what changed since.

## Response to POP-006 (Medium): unresolved awards block later settlement — fixed

The finding is correct. `settleReservedAwards` read `ORDER BY created_at LIMIT 20` on every run and changed
nothing on a row it could not resolve, so the same twenty came back each time.

**The auditor offered stable pagination or a persisted next-check schedule. This uses the second**, because a
position kept in memory is lost on restart and a position derived from `created_at` alone cannot tell "checked
an hour ago" from "never checked".

| Acceptance point | What `5e46067` does |
|---|---|
| Guarantee progress past unresolved rows | New column `pop_awards.tx_checked_at`. Each run selects pending awards with a saved id `ORDER BY tx_checked_at ASC NULLS FIRST, created_at ASC, id ASC LIMIT n`. Every award looked at and not resolved gets the run's time written to `tx_checked_at`, which puts it behind every award not yet looked at in this round. With N waiting, each is looked at again within `ceil(N / limit)` runs. |
| Bound work per run | Unchanged: at most `limit` (default 20) node lookups per run, plus one count query. |
| Preserve the conditional status and transaction checks | Marking sent still goes through `changePendingAward` (pending and that exact id, exactly one row named, read-back on doubt). The new check-time write is `UPDATE … SET tx_checked_at WHERE id = … AND status = 'pending' AND tx_hash = <that id>`: it touches no other column and cannot land on an award whose outcome was recorded in the meantime. |
| Later known rows must settle | Yes; see the tests. |
| Earlier unknown rows must remain visible for follow-up | They stay `pending` with their id. Each is logged `UNRESOLVED` every time it is looked at. Each run also logs, and returns as `waiting`, the total number still pending with a saved id, so a backlog longer than one run shows up. |
| Settlement must never mint or resend | The function calls only `grantIsKnown` (a node read) and the two conditional updates. It has no path to `mintGrant`. Every POP-006 test runs with a mint stand-in that throws if called, and asserts nothing was broadcast. |

Details worth a reviewer's attention:

- **One time per run.** Every award a run looks at gets the same `tx_checked_at` (the run's start). Order among
  them falls to `created_at, id`. A first version stamped each row with its own clock reading; two fast runs
  could then interleave within a millisecond, so it was changed. Two runs in the same millisecond share a place
  in line: they may look at the same awards, which costs lookups and nothing else.
- **If the check time cannot be written** for an award, that award keeps its place and is logged with "Its
  check time could not be saved". If that persisted for a full batch the line would stall again. It is the same
  table, role and row as the mark-sent write, so a state where one fails and the other succeeds is not
  expected; it is reported here because the guarantee depends on that write.
- **A known grant whose mark-sent write fails** is counted unresolved, stamped, and tried again when its turn
  comes round.
- **Deploy order matters.** Code at `5e46067` against a database without `0023` gets an error from the queue
  query, logs "could not read reserved awards" and settles nothing until the column exists. Creating and
  sending awards do not read the column and are unaffected. The release order already applies migrations first.
- **`0023`** takes a brief exclusive lock to add a nullable column with no default (a catalogue change, no
  table rewrite), under `lock_timeout = 15s`. The partial index covers only pending awards with a saved id,
  normally none or a handful.
- The return value of `settleReservedAwards` gains `waiting`. Its only caller, `retryDueClaims`, ignores the
  return value.
- The five written-off awards are `failed` with no id, so they are never in this line. Not changed, and tested.

Not changed: `retryFailedAwards`, the sender, `0021`, `0022`, anything outside the listed files.

## Scope of `5e46067`

| File | Change |
|---|---|
| `drizzle/migrations/0023_pop_award_tx_checked_at.sql` (new), `meta/_journal.json`, `meta/0023_snapshot.json` | The column and the queue index. |
| `src/integrations/supabase/types.ts` | `tx_checked_at` on `pop_awards` (three places). |
| `src/lib/email-wallet.server.ts` | `settleReservedAwards` only: the order, the check-time write, the waiting count. `AwardPatch` gains the field. |
| `src/lib/email-wallet.server.test.ts` | Stand-in now sorts as a database does (multi-key, nulls first or last) and answers count queries; it records every node lookup. Six existing expectations gain `waiting`. New suite, 12 tests. |
| `src/lib/pop-award-tx-unique.pg.test.ts` | 4 new real-Postgres cases for `0023`. |

## Regression tests

`audit POP-006` suite in `email-wallet.server.test.ts`. Runs are an hour apart on a controlled clock, as the
job is hourly.

| Case asked for | Test |
|---|---|
| The reported case | 21 waiting, distinct timestamps and ids, only the last known to the node. Run 1: 20 looked at, none settled, 21 waiting. Run 2: the last is `sent`. The other 20 are still pending with their ids, each was logged, nothing broadcast. |
| More than one batch | 65 waiting, known ones at positions 24, 43, 64. Four runs look at 20 each; the first 65 lookups are 65 different awards; the fourth run then starts again on the earliest fifteen. All three known are `sent`. |
| Keeps going round | 45 waiting, all looked at once with nothing known. Then a grant becomes known at positions 2, 17, 31 and 44 in turn: each is `sent` within 3 runs (`ceil(45 / 20)`). |
| Tied timestamps | 45 awards with the identical `created_at`: all 45 looked at in three runs; the known one settles. |
| Smaller limit and the waiting count | Limit 3 over 7 awards: exact return values per run and the exact lookup order. |
| Overlap | Two runs in the same instant, four times, over 50 awards: only the three the node holds are marked, each with its own id; all 50 looked at; 50 distinct ids remain; nothing broadcast. |
| Restart | 41 awards; the module is discarded and loaded again between runs, so only the table carries over: the first 41 lookups are 41 different awards and the last one settles on the third run. |
| Conditional writes | An outcome recorded between the read and the write is not touched and gets no check time. An unresolved award changes in `tx_checked_at` and nothing else. |
| Check time cannot be saved | Says so in the log, still settles what the node shows, sends nothing. |
| Out of scope rows | Pending with no id, already sent, and a written-off award: never looked at, never changed. |
| Never mints | The hourly pair (`settleReservedAwards` then `retryFailedAwards`) over 25 waiting awards: the known one settles, the mint stand-in is never called. |

**Run against the previously reviewed code.** With `email-wallet.server.ts` put back to `169b6b7` and the new
test file kept, all 12 POP-006 tests fail (the reported case among them); with the fix, all pass.

Real Postgres (`pop-award-tx-unique.pg.test.ts`, after `0021` and `0022`): `0023` adds one nullable
`timestamptz` column with no default and the index, and changes no award, the archive or the unique index; a
second run changes nothing and keeps check times already written; the queue query returns never-checked first,
then least recently checked, ties by age then id, and advancing two awards brings up the next two; the two
write shapes the code uses behave as intended (a stamp with the wrong id or on a sent award names no row).

## Test results at `5e46067`

| Check | Result |
|---|---|
| `tsc --noEmit` | Clean |
| `vitest run` (no database) | 55 files passed, 3 skipped; **605 tests passed**, 44 skipped (25 browser + 19 real-database). At `169b6b7`: 593 passed, 40 skipped |
| `vitest run` with `AWARD_PG_URL` set (local PostgreSQL 16) | 56 files passed, 2 skipped; **624 tests passed**, 25 skipped |
| `email-wallet.server.test.ts` | 52 passed (40 + 12), run three times in a row |
| `pop-award-tx-unique.pg.test.ts` | 19 passed (15 + 4) |
| `0023` piped through `psql --single-transaction` with `bin/migrate`'s prefix | Applied; index definition as written |
| ESLint on `email-wallet.server.ts` | Formatting (`prettier/prettier`) reports only |
| Production build | Passed |

## Unresolved checks

New:

- The queue order was tested in the stand-in and as SQL on a real Postgres. It was **not** run through real
  PostgREST, so the translation of `.order("tx_checked_at", { ascending: true, nullsFirst: true })` into
  `tx_checked_at.asc.nullsfirst` rests on the client library's documented behaviour. It belongs in the
  rehearsal the auditor already lists (step 2).
- The count query (`select … { count: "exact", head: true }`) likewise ran only in the stand-in. If it fails
  the run falls back to reporting the number it left unresolved.
- An award whose transaction never appears stays in the line indefinitely and is looked at every
  `ceil(N / limit)` runs. That is deliberate (a person decides), and there is no age-out.

Carried over unchanged from `pop-wallet_169b6b7.md`: the rehearsal on a protected copy with real PostgREST,
overlapping workers and an indexed node; verifying the six row identities against an independent export; the
token-ledger and hub reconciliation; the manual review of pending rows without ids and failed broadcast
records; the release sequence (pause writers, snapshot, apply each migration in its own transaction, verify,
deploy the matching sender, resume). The browser suites were not re-run.

## Release notes for the owner

Nothing to run yet. When the auditor clears it and you approve the merge, the database step is now three files
instead of two; `bin/migrate` applies them in order.
