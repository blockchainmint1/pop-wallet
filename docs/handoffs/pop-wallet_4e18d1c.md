# Review handoff — pop-wallet at `4e18d1c`

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/award-tx-unique` |
| **Implementation commit to review** | **`4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b`** |
| Base | `main` at `61862d0db83a3a529f18f11ae1053d79694e0f43` (contains the conditionally approved `2545b81`, merged 2026-12-25) |
| Change against base | https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b — application code: 10 files, +437 / −24 |
| Audit report answered | `docs/audits/pop-wallet_2545b81.md` on `auditor/reports` at `b375091997eaeecf0519a7061052b2baba97b4ba` (REF-001), and the auditor's instruction of 2026-12-25 relayed by the owner (duplicate transaction id guard, historical reconciliation, proposed recovery) |
| Dependencies | None added. `postgres` (already a dependency) is used by one new test. |
| Database | **One migration, `0021_pop_award_tx_unique.sql`. It changes five existing award rows and adds a unique index.** |
| Status | Not merged, not deployed. No production data was changed. No award was reset or resent. |

Commits after `4e18d1c` on this branch change files under `docs/` only.

| Commit | What |
|---|---|
| `f407ba98548a53fc045a22312caf8b8c0f0b5a85` | REF-001: page description |
| `4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b` | Transaction id guard, migration, tests |

## 1. REF-001 (Low) — page description implies referral POP

**Accepted and fixed** in `f407ba9`.

- `src/lib/pop-page-meta.ts` (new) holds the POP page's title and descriptions. The description is the
  auditor's suggested copy: "View your POP rank and points history, earn POP at events and shops, and invite
  friends through Honest Money."
- `src/routes/leaderboard.tsx` uses those constants. The share description ("Rank, points, point history, and
  ways to earn POP.") is unchanged; it names no way to earn.
- `src/components/wallet-home.tsx` (unused, as the auditor found): the "Brought a friend, +25 POP" entry is
  removed so it cannot return if the component is reused.

Acceptance — "check the rendered description for /leaderboard": the development server's HTML for
`/leaderboard` contains `<meta name="description" content="View your POP rank and points history, earn POP at
events and shops, and invite friends through Honest Money.">` and no "referr" anywhere in `<head>`. The
production build output contains the new sentence and neither the old sentence nor "Brought a friend".
Tests: `pop-page-meta.test.ts`, 4 cases.

Not changed: the Refer card still sits under the page's "Ways to earn" heading, with its own line
"Referrals are tracked and credited by Honest Money." Reported to the owner; no instruction to move it.

## 2. One transaction id per award

### The defect

Two rows of `pop_awards` in production carry the same `tx_hash`
(`58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004`): two awards of 1 POP to the same wallet,
both `sent`, one grant on chain (block 392866, 2026-12-05 18:41 UTC, memo "Shopping at honest.money").

Mechanism, as far as the code shows: a grant's bytes are fixed by the issuer coin it spends, the recipient, the
amount and the memo. Two awards equal in the last three, built on the same coin, are one and the same
transaction. The node holds it once; the second submission is answered "already known", which the broadcast
step counts as success (reviewed at `7afe7ab`: `ALREADY_HELD`), and nothing stopped the second award recording
the same id. Since `7afe7ab` the builder runs under a lock and reads unconfirmed change from the node, so two
awards landing on the same coin is much less likely, but no rule prevented the record. Whether the December
case arose exactly this way was not established; it happened on the code before `7afe7ab`.

`sendAward` also did not look at the result of writing `sent`: a failed write left the row `pending` with the
grant already out.

### The change (`4e18d1c`)

**Database** — `drizzle/migrations/0021_pop_award_tx_unique.sql`, three statements in one transaction (the
server's `bin/migrate` applies each file with `--single-transaction`):

1. The four awards whose recorded transaction is not on chain (section 3) are written off: `status = 'failed'`,
   `tx_hash = NULL`, `sent_at = NULL`, and `error = 'broadcast failed: recorded transaction <id> is not on
   chain; written off by the owner 2026-12-25, not to be resent'`. Matched by full transaction id and
   `status = 'sent'`.
2. Any transaction id on more than one award: the earliest award (by `created_at`, then `id`) keeps it. Each
   later one keeps its row and gets `status = 'failed'`, `tx_hash = NULL`, `sent_at = NULL`, `error =
   'broadcast failed: transaction <id> was already recorded for an earlier award; this award was not delivered,
   not to be resent'`. Written generally, so a duplicate created between now and deployment is handled too.
3. `CREATE UNIQUE INDEX pop_awards_tx_hash_key ON public.pop_awards (tx_hash) WHERE tx_hash IS NOT NULL`.

No row is deleted. The id each row used to carry stays readable in its note. Both notes begin with
`broadcast failed`, which `neverLeftServer` and the catch-up's database filter exclude, so none of the five is
ever resent.

**Code** — `sendAward` in `src/lib/email-wallet.server.ts` checks the result of writing `sent`:

- Written → `sent`, as before.
- Refused by the unique index (Postgres `23505`; the only unique column this write touches is `tx_hash`) → the
  award is recorded `failed` with `grant not sent: same transaction as another award (<id>)`, no `tx_hash`. That
  phrase is added to the list of failures that are sent again. Reasoning: a transaction id is one grant, and it
  stands on the other award, so this award has no grant of its own; sending it again can create at most the one
  grant it is owed. The next attempt builds on a different coin once the node shows the first as spent. If it
  comes out as the same transaction again, the same thing is recorded and nothing changes on chain.
- Any other write error → `failed` with `broadcast failed: sent as <id> but the ledger could not be updated
  (<reason>)`. Never resent; the id is kept for manual follow-up.

**The auditor may prefer the stricter choice** for the second case (record it, never resend automatically).
That is a one-line change: drop the phrase from `NOT_SENT_FAILURES`. The developer's view is that automatic
resend is safe for the reason given, and the alternative leaves a member's award undelivered until someone
notices.

Not changed: `grant-broadcast.ts`, `txc.server.ts`, the claim queue, the daily cap, any other table.

### Against the auditor's requirements

| Requirement | Where |
|---|---|
| Uniqueness enforced at the database level | Statement 3. Real-Postgres test: update and insert of a second award with a recorded id both fail with `23505`, constraint `pop_awards_tx_hash_key`; awards with no id are not limited. |
| Existing duplicates handled without losing records | Statements 1 and 2. Real-Postgres test: row count and total amount unchanged; exact notes asserted; all other rows byte-identical before and after; three awards on one id leave only the earliest holding it; a second run changes nothing; a failure inside the file keeps nothing from it. |
| Simultaneous awards | App: two `awardPop` calls at once with the same transaction → exactly one `sent`. Database: two connections writing the same id in overlapping transactions → one commits, the other gets `23505`, one holder afterwards. |
| Identical transactions | App: first `sent`; second `failed`, no hash, note names the id; one hash in the table. |
| Retry behaviour | Catch-up sends the second award once under its own id, then finds nothing left. A retry that comes out identical again: one attempt per run, still eligible later, no second hash. A repeated claim for the same sale sends it once; further repeats do nothing. Ledger write failure: never resent across catch-up and repeated claim, one mint call in all. |
| Verify the five against the token ledger before authorising recovery | **Not done, and no recovery is proposed** (section 4). |
| Reconcile grants from both systems sharing the issuer | Chain side only (section 3). The hub's own records were not available. |
| Whether the two December awards are two legitimate entitlements | **Not established** (section 5). |

Evidence the tests detect the gap: with `email-wallet.server.ts` from the base put back, 6 of the 7 new app
tests fail.

Two existing tests ("sends the awards that never left the server…", "two runs at once…") used a mint stand-in
that gave every grant the same id. They now use distinct ids, as separate grants have; their assertions are
unchanged.

## 3. Historical reconciliation (2026-12-25)

**Sources.** The owner's listing of every `pop_awards` row with `status = 'sent'` (date, amount, first 8
characters of the wallet, full `tx_hash`; 87 rows), and the public explorer at `mempool.texitcoin.org`.

**Method.** The explorer reports 199 transactions for the issuer `TbMELaDs18ANkWuF21iCWt7xYdmWx7GS9S`. Each
issuer transaction spends the previous one's change, so the history was walked input by input from the latest
grant back to the funding transaction: 199 transactions, a single chain, matching the explorer's count. Each
was decoded (Omni type, property, amount, memo, recipient). Each award row's `tx_hash` was then looked up
individually and compared on sender, property 37, amount and recipient prefix.

**Issuer history.** 197 grants of property 37 totalling 2,402 POP, first on 2026-06-22, latest in block 401973;
plus the funding transaction and one Omni type 54 (the property's creation).

| | Rows | POP |
|---|---|---|
| Wallet award rows marked `sent` | 87 | 766 |
| Distinct transaction ids on those rows | 86 | |
| Of those, confirmed on chain from the issuer, right amount and recipient prefix | 82 | 725 |
| Recorded ids that do not exist on the explorer (HTTP 404, twice) and are not in the issuer's chain | 4 | 40 |
| Rows sharing an id with an earlier row | 1 | 1 |
| **Marked sent, not delivered** | **5** | **41** |

| Award date | POP | Wallet | Recorded transaction | Finding |
|---|---|---|---|---|
| 2026-06-25 | 10 | `Tqez7PQ4…` | `3e508a011a72f0b460a5b7f5992262a6140874649f75f99bf5659983946d5ab8` | Not on chain. The issuer's only grant to this prefix is 25 POP on 2026-07-04, which is a different award row. |
| 2026-06-25 | 10 | `TqPJxWqr…` | `a7b8c9ccf41ce7ca6bc7dd3ccdc0bda5690f0966504d3c952ed9a8c18e23c4bd` | Not on chain. No issuer grant to this prefix. |
| 2026-06-26 | 10 | `Tpmvp6fw…` | `2060af59ffa3e69c80369f1529037f475eadc27ec3ce7ccc551fe9dbdbbefa8b` | Not on chain. No issuer grant to this prefix. |
| 2026-06-26 | 10 | `TkoSHiKK…` | `4a51fc03218cb2f3d4e85e45c820195a2e027f5f9c705fac5d302e7d039502dc` | Not on chain. The issuer's only grant to this prefix is 25 POP on 2026-07-04, a different award row. |
| 2026-12-05 | 1 | `Tq8hR2Xv…` | `58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004` | On chain once; recorded on two rows. |

The award lost on 2026-12-24 (`764d70d0…`, earlier handoffs) is no longer a discrepancy: no row carries that id
(owner's query, count 0), and that award's row now carries
`5e19810b4a47c539f0f8c2a5b2c6993baaab032e1af63021338ff807dd8af1e6`, 1 POP to the same wallet, confirmed in block
401950. This is the result of the reset the developer suggested before the auditor's hold; it was run once.

**The other system sharing the issuer.** 115 of the 197 grants (1,677 POP, 2026-06-22 to 2026-12-18) are on no
wallet award row. By memo: `event_signup` 56, `wallet_welcome` 23, `Event check-in` 23, `Shopping at …` 10,
`event_checkin` 2, `POP #37 test mint` 1. These are taken to be the cryptopop.org hub's and early tests. They
were not matched against the hub's records, which the developer cannot read. The 82 wallet grants by memo:
`Shopping at …` 27, `CryptoPOP signup` 27, `Event check-in` 13, `Purchase @ …` 9, `event_signup` 6.

**Limits.**

- The explorer is the only chain source. The token ledger (Omni balances and validity) was not read; a grant
  transaction that is confirmed could in principle be invalid at the token layer.
- Recipients were compared on the first 8 characters, which is all the listing carried.
- Rows that are `pending` or `failed` were not in the listing.
- The explorer's address listing returns only the latest 25 transactions, so recipients' full histories could
  not be read; the finding rests on the issuer's complete chain and the individual lookups.
- The working files (the listing, the 199 transactions, the script) are not in the repository.

## 4. Proposed recovery: none

The owner's instruction, 2026-12-25: "in the early days we were doing lots of POP testing, so let's not worry at
all about it not being on chain. Delete, and move on."

Proposed disposition of all five: **written off, not resent.** The migration records that on each row.

This differs from the owner's word in one respect: the rows are **kept and marked** rather than deleted, to meet
the auditor's requirement that historical records are not lost. The effect the owner asked for is the same —
nothing is recovered and nothing is outstanding. This has been put to the owner.

Because no award is to be recovered, the token-ledger check the auditor set as a condition of recovery has not
been done.

Visible effect once deployed: screens that total `sent` and `pending` awards stop counting these five. The four
June wallets each show 10 POP fewer and `Tq8hR2Xv…` shows 1 fewer, which then agrees with the chain.

## 5. Before deployment

Read-only, to confirm the migration will touch exactly the five rows above and to answer the December question
(source and reference of the two awards):

```sql
select id, created_at, sent_at, amount, left(wallet_address, 8) as wallet, source, source_id, label, status, tx_hash
from pop_awards
where tx_hash in (
  '3e508a011a72f0b460a5b7f5992262a6140874649f75f99bf5659983946d5ab8',
  'a7b8c9ccf41ce7ca6bc7dd3ccdc0bda5690f0966504d3c952ed9a8c18e23c4bd',
  '2060af59ffa3e69c80369f1529037f475eadc27ec3ce7ccc551fe9dbdbbefa8b',
  '4a51fc03218cb2f3d4e85e45c820195a2e027f5f9c705fac5d302e7d039502dc')
   or tx_hash in (select tx_hash from pop_awards where tx_hash is not null group by 1 having count(*) > 1)
order by created_at;
```

Expected: six rows (the four June awards and both December awards). After `bin/migrate`: the four June rows and
the later December row are `failed` with the notes above, and
`select count(*) from pg_indexes where indexname = 'pop_awards_tx_hash_key'` is 1.

## Test results at `4e18d1c`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 55 files passed, 3 skipped; **578 tests passed**, 32 skipped (25 browser cases and the 7 real-database cases, run separately) |
| New tests | 18: transaction id guard 7 (`email-wallet.server.test.ts`), page description 4, migration on a real database 7 |
| `AWARD_PG_URL=… vitest run src/lib/pop-award-tx-unique.pg.test.ts` | 7 passed, against a local PostgreSQL 16 with the migration file applied in one transaction |
| New app tests against `email-wallet.server.ts` from the base | 6 of 7 failed |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Rendered `/leaderboard` description | as in section 1 (development server) |
| Card page browser suite | not re-run; no card page file changed |

## Unresolved checks

- The migration has not run against a copy of production. The local table was written from the repository's
  migrations (original definition, later status list, `label`, `claimed_at`); `org_id` and row-level security
  were left out. On the server the file runs as role `postgres`, as `0018` (which altered the same table) did.
- The database stand-in in the app tests imitates the unique index; the app code has not run against PostgREST
  with the real index. It relies on PostgREST returning code `23505`, which `awardPop` already relies on for the
  `(source, source_id)` rule.
- Whether the two December awards are two entitlements (two separate sales) or one recorded twice.
- Token-ledger confirmation of the 82 delivered grants and the 5 undelivered ones.
- Matching the 115 other grants to the hub's records.
- One genuine referral through Honest Money (from `2545b81`).
- From earlier reports and still open: refusal and uncertain outcomes on the real node, the hourly timer,
  overlapping workers in staging, coordination with the other holder of the issuer key.

Closed since the last handoff: Telegram linking (webhook re-registered by the owner; link confirmed); two
successive grants through the real node (both confirmed in block 401973).
