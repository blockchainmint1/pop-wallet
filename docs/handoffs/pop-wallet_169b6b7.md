# Review handoff — pop-wallet at `169b6b7` (re-submission after "Changes requested" on `4e18d1c`)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/award-tx-unique` |
| **Implementation commit to review** | **`169b6b75f1569b4c0e7155c59926c6febaddcb22`** |
| Previous submission | `4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b` — verdict: Changes requested (POP-004, POP-005 open; REF-001 closed) |
| Audit report answered | `docs/audits/pop-wallet_4e18d1c.md` on `auditor/reports` at `353bd3524c44b6b741c2ca1a95c44609f3991589` (read through GitHub, not merged) |
| Base | `main` at `61862d0db83a3a529f18f11ae1053d79694e0f43` |
| Change since the previous submission | https://github.com/blockchainmint1/pop-wallet/compare/4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b...169b6b75f1569b4c0e7155c59926c6febaddcb22 — application code: 12 files, +933 / −203 |
| Whole change against base | https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...169b6b75f1569b4c0e7155c59926c6febaddcb22 — application code: 14 files, +1,187 / −44 |
| Dependencies | None added. |
| Database | **Two migrations.** `0021_pop_award_writeoffs.sql` changes five named award rows and creates `pop_award_writeoffs`. `0022_pop_award_tx_unique.sql` adds the unique index and changes no award. (`0021_pop_award_tx_unique.sql` from `4e18d1c` no longer exists; it was never merged or applied.) |
| Status | Not merged, not deployed, not applied. No production data was changed. No award was reset, deleted or resent. |

Commits after `169b6b7` on this branch change files under `docs/` only. Commits since `4e18d1c`:

| Commit | What |
|---|---|
| `8551e00` | POP-005: id saved before sending, every ledger change confirmed, settling run |
| `d82b872` | POP-004: guarded write-off migration split from the unique index (row values still placeholders; marked not for review) |
| `169b6b75f1569b4c0e7155c59926c6febaddcb22` | POP-004: the six production rows put in |

The reconciliation in [`pop-wallet_4e18d1c.md`](pop-wallet_4e18d1c.md), section 3, still stands and is not
repeated. REF-001 is closed and its files are unchanged since `4e18d1c`.

## Production rows (read by the owner, 2026-12-25)

Output of the read-only query from the previous handoff, with full recipients added. The second statement,
`select status, count(*) from pop_awards group by 1`, returned `sent | 87` and nothing else: no award is
currently `pending` or `failed`.

| Row id | Created (UTC) | Status | POP | Recipient | Source | Source reference | Transaction id |
|---|---|---|---|---|---|---|---|
| `f30e564c-0ea5-4b81-91ad-28c20efac547` | 2026-06-25 13:28:30 | sent | 10 | `Tqez7PQ4toutzfZTLeHrh6Sh8SsPkoxj5R` | event_signup | `2bdd6a66-01ab-4f65-aada-0a86152a9ea9` | `3e508a011a72f0b460a5b7f5992262a6140874649f75f99bf5659983946d5ab8` |
| `29b17fa6-6a0e-4214-9302-d31c69ba9adb` | 2026-06-25 19:39:29 | sent | 10 | `TqPJxWqrUc9nArogSfcByJ1HuhXpysoQoc` | event_signup | `6c986274-ad4c-4217-a7c5-a228c78abf94` | `a7b8c9ccf41ce7ca6bc7dd3ccdc0bda5690f0966504d3c952ed9a8c18e23c4bd` |
| `d91531ea-54bb-4469-a48d-870afce338eb` | 2026-06-26 15:07:28 | sent | 10 | `Tpmvp6fwnJaE7eC6qAnLq63X1riZzYHkDe` | event_signup | `628552ab-4146-4374-b31e-8e05cabd5005` | `2060af59ffa3e69c80369f1529037f475eadc27ec3ce7ccc551fe9dbdbbefa8b` |
| `d06d6a33-49c1-47d8-98ca-fff48f7ecda8` | 2026-06-26 21:43:36 | sent | 10 | `TkoSHiKKhb9kUKDauFZJwXrnTSuHnV4SFS` | event_signup | `dabeefa4-b795-4a7d-8629-86f9b1e41781` | `4a51fc03218cb2f3d4e85e45c820195a2e027f5f9c705fac5d302e7d039502dc` |
| `e629e01f-67d6-427a-ade2-f4727db5d063` | 2026-12-05 18:41:06 | sent | 1 | `Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo` | nectarpay | `591afab0-0061-4188-ab54-c893d4fc12fe` | `58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004` |
| `50ba3e5c-e982-431b-aaee-fe59a8a00487` | 2026-12-05 18:41:10 | sent | 1 | `Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo` | nectarpay | `f763349b-be2d-4ef2-965d-56a0f98ce136` | `58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004` |

The query's second branch selects every transaction id on more than one award. It returned only the December
pair, so at the time of the query there was no other shared id in the table.

**The December question.** The two awards carry different source references, created four seconds apart. In
this wallet a `nectarpay` award's reference is the NectarPay invoice id, one award per sale. On that evidence
they are two sales, and the second award was a second entitlement that was never delivered. Whether NectarPay
issued two invoices for what was one purchase cannot be told from the wallet's records.

## Owner's decisions (2026-12-25)

- All five undelivered awards: not to be recovered ("early test awards… delete, and move on").
- The developer proposed keeping the rows marked written off instead of deleting them. The auditor supported
  that, subject to the owner's approval. **The owner has not yet replied on that one point.** If the owner
  wants deletion instead, that is a different migration and a new submission.

## Responses by finding ID

### POP-004 (High) — write-offs extend beyond the reviewed five

**Accepted and fixed.** Reproduced first: the migration from `4e18d1c`, applied to the auditor's pair (an
earlier `failed` row and a later `sent` row of 12 POP sharing another id), turned the `sent` row `failed`.

The historical cleanup is now separate from the general rule.

**`0021_pop_award_writeoffs.sql`** — one transaction (the server's `bin/migrate` applies each file with
`--single-transaction`):

1. `SET LOCAL lock_timeout = '15s'`, then `LOCK TABLE public.pop_awards IN SHARE ROW EXCLUSIVE MODE`. No other
   session can insert, update or delete awards until the file commits or rolls back; readers are not blocked.
   If the lock cannot be had in 15 seconds the file fails and nothing changes.
2. Creates `pop_award_writeoffs` (`award_id` primary key referencing `pop_awards`, `written_off_at`,
   `decision`, `before jsonb`), row-level security on, no policies, all rights revoked from `anon` and
   `authenticated`, granted to `service_role` — the pattern of `0020`.
3. One `DO` block holding the approved set as a constant: six entries, each with row id, action (`absent` ×4,
   `duplicate` ×1, `keep` ×1), full transaction id, recipient, amount, source and source reference — the table
   above. In order it:
   - refuses to run unless its own list is five write-offs and one kept award with six distinct ids;
   - **safe repeat:** if `pop_award_writeoffs` already holds exactly the five and those awards are in the
     written-off state, changes nothing and returns; if the archive holds anything else, or the five are no
     longer in that state, raises;
   - raises unless all six rows exist with `status = 'sent'` and the listed transaction id, recipient, amount,
     source and source reference (`IS NOT DISTINCT FROM`, so a missing reference is not a match);
   - raises if any award outside the list carries a listed transaction id;
   - raises if any transaction id outside the list is on more than one award, **whatever the statuses**;
   - copies each of the five rows whole (`to_jsonb`) into `pop_award_writeoffs`;
   - updates the five by row id: `status = 'failed'`, `tx_hash = NULL`, `sent_at = NULL`, and a note beginning
     `broadcast failed:` that names the transaction id it carried and ends `written off by the owner
     2026-12-25, not to be resent`; raises unless exactly five rows changed.

   The kept December award is checked and not changed. No statement in the file can change any other row.

**`0022_pop_award_tx_unique.sql`** — same lock; raises, naming the ids, if any transaction id is still on more
than one award; otherwise `CREATE UNIQUE INDEX IF NOT EXISTS pop_awards_tx_hash_key ON public.pop_awards
(tx_hash) WHERE tx_hash IS NOT NULL`. It changes no award. There is no general rule for which award keeps a
shared id any more; a future duplicate has to be decided row by row and reviewed.

If `0021` stops, `bin/migrate` stops with it, so `0022` does not run.

Against the acceptance criteria (`src/lib/pop-award-tx-unique.pg.test.ts`, 15 cases on a real PostgreSQL 16;
the approved set is parsed out of the migration file, so the test exercises the rows the file names, and one
case pins those rows to the table above):

| Criterion | Test |
|---|---|
| Bound to exact row ids and full hashes, statuses, recipients, amounts, source references, including the survivor | "a listed award that has changed since review, in any reviewed field, stops it": six fields × three targets (a June award, the December duplicate, the December survivor), 18 runs. "the same award under a different row id does not satisfy it". |
| Prevent concurrent changes during validation and mutation, in one transaction | "a writer in flight is waited for, and its change is then seen": an uncommitted change to a listed award makes the migration wait; once it commits, the migration sees the drift and stops. "while it runs, a writer waits and then meets the finished result". |
| Abort on drift or additional duplicates | The drift cases; "audit POP-004: an unrelated pair…" (the auditor's reproduction, both files); "two extra sent awards sharing another id"; "another award carrying one of the listed ids". |
| Preserve the before-state | "the expected five": the archive holds exactly the five, each with the row as it stood (status, id, recipient, source, reference, amount, `sent_at`, email); no rights for `anon` or `authenticated`; row-level security on. |
| The expected five | Same case: exact notes; every other row, the survivor included, identical before and after; nothing deleted; `0022` then creates the index. |
| Failed earlier row | The auditor's reproduction: earlier `failed`, later `sent`. |
| Changed or missing rows | Drift cases; "a listed award that is missing stops it" (a write-off and the survivor). |
| Rollback | "if anything after the changes fails, nothing from the file is kept". |
| Safe repeat | "a second run changes nothing; a second run after a written-off award was altered stops". |
| Unexpected data leaves all awards unchanged | Every stopping case asserts the whole table equals its earlier state, the archive table does not exist and the index does not exist. |

Also run by hand: both files piped through `psql --single-transaction` with the prefix and suffix
`bin/migrate` adds (`set role postgres; … reset role;`), against a local table holding the six rows above plus
one ordinary award. Result: the five `failed` with their notes, the survivor and the ordinary award unchanged,
five archive rows, the index present.

### POP-005 (Medium) — failed fallback writes go unnoticed

**Accepted and fixed** in `8551e00`.

**Order of work** (`sendAward`, `src/lib/email-wallet.server.ts`; hook in `src/lib/txc.server.ts`):

1. `mintGrant` takes `beforeBroadcast(txid)`. `buildAndBroadcastLocked` calls it with the signed grant's own
   id after signing and before `broadcastGrant`. If it throws, that build is not sent. A rebuild after a coin
   conflict calls it again with the new id.
2. `sendAward`'s hook saves that id on the award, which stays `pending`. Only then is the grant sent.
3. On success the award is marked `sent`.

So from the moment a broadcast can become uncertain, the award row itself carries the transaction id.

**Every transition is verified** (`changePendingAward`): the update is conditional on `status = 'pending'` and
on the transaction id last saved (or none), and asks for the changed row back. It is believed only when exactly
one row is named. On an error or no row, the award is read back by id: if the intended state is there (the
reply was lost, or the settling run got there first) it counts as done and nothing is rewritten; if the award is
readable and in some other state, it is left alone; otherwise one more try. An unconfirmed result is logged with
`UNRESOLVED`, the award id and the transaction id. Nothing is ever overwritten that was not `pending` with the
expected id.

**Outcomes**

| What happened | Award afterwards | Sent again automatically? |
|---|---|---|
| Id cannot be saved | Nothing sent. `failed`, `grant not sent: its transaction id could not be saved first (…)`, no id | Yes — nothing went out |
| Id saved, grant accepted, marked `sent` | `sent` with the id | — |
| Id saved, grant accepted, marking cannot be confirmed (or the server stops) | `pending` with the id | **No.** Settled by the run below |
| Id saved, broadcast-step failure | `failed`, `broadcast failed…`, id kept | No (as before) |
| Id saved, broadcast-step failure, failure cannot be written | `pending` with the id | No. Settled or surfaced by the run below |
| Failure proving nothing went out (missing key, no coins) | `failed`, that reason, id cleared | Yes (as before) |

**Recovery** (`settleReservedAwards`, called from `retryDueClaims` before the catch-up, so hourly and after
claims): for each award `pending` with an id, the node is asked whether it holds that transaction
(`getrawtransaction`, mempool or chain). If yes, the award is marked `sent`, conditionally on still being
`pending` with that id. If no, or the node cannot be asked, nothing is changed and nothing is sent; the award is
logged `UNRESOLVED` on every run until a person resolves it. No code path sends a `pending` award: the catch-up
and repeated claims take only `failed` awards with a not-sent reason.

**What the caller is told.** When the grant went out and only the ledger mark is unconfirmed, `sendAward`
returns `sent`: that is the truth about the grant, and it stops the claim queue from trying the sale again. The
award shows `pending` until the settling run.

Against the acceptance criteria (`email-wallet.server.test.ts`, "audit POP-005", 14 cases; the database
stand-in now takes a list of faults per update — refused, applied with the reply lost, no row named, process
death — and can make reads fail):

| Criterion | Test |
|---|---|
| Errors and affected rows verified on every transition | "a write that names no row is not believed…"; "marking sent names no row because the settling run already did it…" |
| Durable association before a broadcast can become uncertain | "the id is on the award, still pending, at the moment the grant is sent" |
| Both writes failing | "the grant goes out and then every write fails…"; "the audit's case: a send that fails at the broadcast step, and the failure cannot be written either" (the auditor's reproduction: both end `pending` **with** the id, then settle or stay surfaced) |
| Zero rows | The two cases in the first row |
| Committed write with a lost reply | "marking sent goes in but the reply is lost…" (not written twice, not reported); "saving the id goes in but the reply is lost…" (sent once) |
| Recovery after restart with one mint only | "the server stops right after the grant goes out…": the update throws as a dead process; afterwards a repeated claim, the catch-up and two settling runs produce one build and one broadcast in all |
| Reconcile by award id and transaction id without overwriting a committed success | "settling never overwrites a result recorded in the meantime"; the conditional update |
| Unresolved writes surfaced and excluded from automatic minting | "the server stops after saving the id and before sending…" (unresolved on every run, never sent); `UNRESOLVED` log lines asserted |

Further cases: the id cannot be saved (nothing sent; sent on a later run; and with the failure also unwritable,
`pending` with no id and nothing sent); a rebuild replaces the saved id and only the sent id is recorded; a
not-sent failure clears a saved id while a broadcast-step failure keeps it.

Evidence the tests detect the defect: with the three source files from `4e18d1c` put back, 16 of the 40 tests
in the file fail.

**The retry rule (the report's note on collisions).** Accepted. The same transaction as another award is now
caught at step 2, before anything is sent (the unique index refuses the id). It is sent again automatically only
when both awards carry a source reference and the references differ. Otherwise it is recorded `held for review:
same transaction as another award (<id>); two separate sales could not be confirmed`, which nothing resends.
Tests: the earlier collision cases (different references → resent once), "an award with no sale reference that
collides is held…", "the same transaction is caught before it is sent: one broadcast for two awards". The index
covers this table only, as the report says.

Two side changes in `8551e00`: taking a failed award for resending clears any id on it (those failures prove
no grant of its own exists); the point history shows a transaction link only for awards marked `sent`, since a
`pending` or `failed` award may now carry an id.

**Limits.**

- The hook's place in `buildAndBroadcastLocked` (one line before `broadcastGrant`) is not exercised by an
  automated test; no test builds a real transaction, as before. The tests' sender stand-in follows the same
  order: hand over the id, then send.
- An award `pending` with **no** id is not handled automatically. Under this code that means nothing was sent
  (the id is saved first), but an award left `pending` by older code cannot be told apart, so it is left for a
  person. Production has none today (`sent | 87`).
- A `failed` award with a broadcast-step note now keeps its id, but nothing rechecks it against the node later.
- The settling run asks only the node. A node that cannot be asked counts as "not shown".
- `getrawtransaction` finds confirmed transactions only on a node with a transaction index. Omni nodes run
  with one; not verified on the production node.

### REF-001

Closed by the auditor. Unchanged.

## Test results at `169b6b7`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 55 files passed, 3 skipped; **593 tests passed**, 40 skipped (25 browser cases and the 15 real-database cases, run separately) |
| `AWARD_PG_URL=… vitest run src/lib/pop-award-tx-unique.pg.test.ts` | **15 passed**, local PostgreSQL 16, each migration file applied in one transaction |
| New since `4e18d1c` | Default run +15 (POP-005 14, collision 2, replacing 1). Real-database cases 7 → 15. |
| Award tests against the sender code from `4e18d1c` | 16 of 40 failed |
| Migration from `4e18d1c` on the auditor's pair | later `sent` row became `failed` (the defect) |
| Both files through `psql --single-transaction` as `bin/migrate` runs them | applied; result as described under POP-004 |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Browser suites | not re-run; one line of the POP page changed (the history link condition) |

## Unresolved checks

- **Owner's confirmation** that the five are kept as written off, not deleted.
- Not rehearsed on a copy of production, with real PostgREST or with overlapping workers. The local table was
  written from the repository's migrations; `org_id` and the table's own policies were left out. The app relies
  on PostgREST returning code `23505` and on `update … select` returning the changed rows.
- The file must run with production unchanged since the query above. If any of the six rows has changed, or a
  new shared id has appeared, it stops and changes nothing; that is the intended behaviour, and the rows would
  need reviewing again.
- The report's release order, step 3 (pause award writers and catch-up, take a recoverable snapshot, apply,
  verify the exact row changes and the index, deploy the matching sender, resume). The lock covers the
  migration's own transaction; pausing and the snapshot are for the owner at deployment. The sender at this
  commit works with or without the index, so there is no unsafe window between applying the files and
  restarting the app.
- Token-ledger confirmation of the five and of the 82 delivered grants; matching the 115 other issuer grants to
  the hub's records; whether NectarPay issued two invoices for one purchase on 5 December.
- One genuine referral through Honest Money.
- From earlier reports: refusal and uncertain outcomes on the real node, the hourly timer, coordination with
  the other holder of the issuer key.
