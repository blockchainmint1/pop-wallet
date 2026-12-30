# Release handoff — pop-wallet at `41f639e` (both audited branches, combined)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `release/tsd-receiving-and-award-guard` |
| **Combined commit** | **`41f639e583b0f170d96126adc79dae053564599f`** |
| Base | `main` at `61862d0db83a3a529f18f11ae1053d79694e0f43` (unchanged since both branches were cut) |
| Made of | Merge 1: `fix/award-tx-unique` at `cc8941c` (implementation `5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10`). Merge 2: `feat/tsd-receiving` at `86b1161` (implementation `8dee42d4723602ca39b1406e09e4727519989c2d`). Both `--no-ff`, so each branch's history is kept. |
| Audit verdicts | `8dee42d`: Conditional approval (`docs/audits/pop-wallet_8dee42d.md`). `5e46067`: Conditional approval (`docs/audits/pop-wallet_5e46067.md`). Both on `auditor/reports` at `9b298a0d307eeac815d8f0aca8067559dab43ba8`. TSD-001, TSD-002, POP-004, POP-005, POP-006, REF-001 all closed. |
| Change against base | https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...41f639e583b0f170d96126adc79dae053564599f — application code: 34 files, +2,943 / −542 |
| Dependencies | None added or changed. |
| Database | Three migrations from the award branch: `0021`, `0022`, `0023`. None from the receiving branch. |
| Secrets | `TSD_PARTNER_SECRET` is already set to the `cryptopop-wallet` key (owner, 2026-12-25; the live bridge accepted a signed nonce request). Nothing new. |
| Status | **Merged into `main` on 2026-12-25 with the owner's approval (option B below, "Merge both branches"). Not deployed. No migration applied. No address registered, no deposit made, no award reset or resent.** Because `main` now carries the three migrations, no deploy should run until the award-guard rehearsal is done. |

Commits after `41f639e` on this branch change files under `docs/` only.

## What the combined commit is

No new code was written for the combination. The two branches change disjoint sets of source files:

- 17 files come from the award branch and are byte-for-byte the files audited at `5e46067`
  (`git diff 5e46067 41f639e -- <those 17>` is empty).
- 17 files come from the receiving branch and are byte-for-byte the files audited at `8dee42d`
  (`git diff 8dee42d 41f639e -- <those 17>` is empty).
- No file is in both lists.

**The one conflict** was `docs/handoffs/README.md`: each branch had added rows to the handoff index above the
same line. Every row from both is kept (13 submission rows), the receiving rows first. All 15 handoff
documents from both branches are present. Nothing under `docs/audits/` exists on this branch; audit history
stays on `auditor/reports`.

## Combined checks at `41f639e`

| Check | Result |
|---|---|
| `tsc --noEmit` | Clean |
| `vitest run` (no database) | 56 files passed, 3 skipped; **669 tests passed**, 44 skipped (25 browser + 19 real-database) |
| `vitest run` with a local PostgreSQL 16 | 57 files passed, 2 skipped; **688 tests passed**, 25 skipped |
| Migrations through `psql --single-transaction` with `bin/migrate`'s prefix | `0021`, `0022`, `0023` applied in order on the six-row fixture (in the suite) and then applied again in order with no error and no change: 5 archive rows, both indexes present |
| Production build (`NITRO_PRESET=node-server vite build`) | Passed, run on its own. The Top up panel is in the browser bundle; nothing contains `sso-tsd` |
| Browser, local dev server with a stand-in bridge | Top up → Stablecoins (USDC) → Show my deposit address: address shown, "Base or Ethereum", Coinbase and MetaMask listed; the stand-in saw one authenticated nonce request and one authenticated registration. `/leaderboard` answers 200; `/sso-tsd` answers 404 |

Not run on the combined commit: the 25 browser-suite tests; ESLint (run per branch, formatting reports only);
anything against production, the live bridge beyond the owner's nonce check, a live node, or real PostgREST.

## The two halves have different release conditions

| | Receiving (`8dee42d`) | Award guard (`5e46067`) |
|---|---|---|
| Database change | None | Three migrations; `0021` changes five named award rows |
| Auditor's condition before production | None before deploy. After deploy: verify registration, then one small deposit | **Rehearse on a protected copy first.** Then pause writers, snapshot, migrate, verify, deploy |
| If deployed without its migrations | Not applicable | The hourly recovery cannot read its queue and settles nothing until `0023` exists. Sending is unaffected |

Because the server's deploy step is "pull `main`, run `bin/migrate`, run `bin/up`", **anything merged into `main`
is applied to the production database by the next routine deploy.** Merging the award guard into `main`
before its rehearsal means the next deploy either applies `0021`–`0023` unrehearsed or has to skip
`bin/migrate` by hand. Two ways to respect that:

- **A. Receiving first (developer's recommendation).** Merge `feat/tsd-receiving` into `main` now. It is audited
  on its own at `8dee42d`, has no database step, and can be deployed and tested today. Merge the award guard
  after its rehearsal. The resulting `main` has the same source tree as `41f639e`, since the file sets are disjoint.
- **B. Both now.** Fast-forward `main` to this branch. Then no deploy until the rehearsal is done, and the
  first deploy follows the award-guard order below in full.

The auditor recommends approving both merges and leaves the order to the owner.

## Release order

### Receiving

1. Deploy (pull, `bin/up cryptopop`; no migration in option A).
2. In the wallet: Top up → Stablecoins (USDC) → Show my deposit address, with no Honest Money sign-in.
   Check: the delivery address shown is this wallet's own; the networks, fee and limits; the QR code and the
   copied address are the same address; closing and reopening shows the same address; a second wallet gets a
   different address and never sees the first one's.
3. One small USDC deposit on a network the panel names, inside the displayed limits. Confirm the TSD arrives
   in the wallet's balance, less the fee. If it is slow, reconcile before sending anything more.
4. Watch the bridge's allowance (about 10 lookups a minute for the whole app; 100 new wallets a day).

### Award guard

1. **Rehearsal on a protected copy** (auditor's condition; not yet done). At minimum: a copy of the production
   `pop_awards` table in a scratch database, the three files applied in order the way `bin/migrate` applies
   them, and these results checked: exactly five rows changed, each to `failed` with its note; the sixth
   (`e629e01f…`) untouched; 5 rows in `pop_award_writeoffs`; `pop_awards_tx_hash_key` and
   `pop_awards_settle_queue` present; `tx_checked_at` empty everywhere; every other award identical before and
   after. The fuller rehearsal the auditor describes (real PostgREST, overlapping workers, an indexed node)
   needs a second copy of the stack. A command sequence for the scratch-database rehearsal has not been
   written against this server yet; the developer will supply and adjust it step by step with the owner.
2. With the owner's approval for the production step: stop the web container (this pauses every award writer
   and the hourly catch-up, and takes the app offline for the duration).
3. Take a restorable database snapshot.
4. Apply `0021`, `0022`, `0023` in order (`bin/migrate` does this, each file in one transaction, stopping on
   the first error). `0021` stops by itself if any of the six reviewed rows differs from what was reviewed.
5. Verify, before starting the app: the same results as in the rehearsal.
6. Start the app on the matching code (`bin/up cryptopop`).
7. Watch the hourly run: known grants settle, unknown ones rotate, the log's waiting count, any
   "check time could not be saved" line. No grant is sent twice.

**Standing constraints.** The five written-off awards stay written off. No award is reset, deleted or resent.

## Unresolved checks

Carried from the two handoffs and reports; none closed by combining:

- Receiving: live registration; a real deposit and its TSD credit; whether PYUSD is ever credited on these
  addresses; the bridge's shared allowance; Honest Money may still list the retired `/sso-tsd` return address;
  an Ethereum-only reply leaves the wallet with no step-by-step guide.
- Award guard: the rehearsal; the six row identities against an independent export; the token ledger and hub
  reconciliation; pending rows without ids and failed broadcast records to be reviewed by a person; the
  recovery order through real PostgREST (the auditor verified the generated request with a simulated
  transport); rotation depends on the check-time write succeeding, so failed stamps and the oldest waiting
  award should be monitored.
- The 25 browser-suite tests were not re-run on any of these commits.

## Release record — 2026-12-25

Run by the owner on the production server; outputs were pasted to the developer, who did not have access to
the server. `main` was at `57611bf4e7f105ce6d82559076e06d39bac5417c` (this branch, fast-forwarded; source
identical to `41f639e`).

### Before anything was changed (read-only)

PostgreSQL 17.6. `pop_awards` owned by `postgres`. 87 awards, all `sent`. None pending with a saved id. No
`pop_award_writeoffs` table, no `pop_awards_tx_hash_key`, no `pop_awards_settle_queue`. Database size 15 MB.

### Rehearsal on a copy of the production awards

A scratch database `award_rehearsal` (owner `postgres`) on the same server. `pop_awards` copied with
`pg_dump --section=pre-data --section=data` (87 rows, owner `postgres`), then its primary key and
`UNIQUE (source, source_id)` added, and a `pop_awards_before` copy kept. The three files were read from
`main` and applied the way `bin/migrate` applies them (`set role postgres`, one transaction per file, stop on
error). All three applied.

| Check | Result |
|---|---|
| Awards before / after | 87 / 87 |
| By status after | `failed` 5, `sent` 82 |
| Rows differing from the before-copy (ignoring the new empty column) | 5 |
| Those five | `f30e564c`, `29b17fa6`, `d91531ea`, `d06d6a33`: `sent → failed`, id cleared, note "recorded transaction … is not on chain; written off by the owner 2026-12-25, not to be resent". `50ba3e5c`: `sent → failed`, id cleared, note "transaction 58ac3b7c… was already recorded for an earlier award; this award was not delivered; written off by the owner 2026-12-25, not to be resent" |
| Kept award `e629e01f` | `sent`, id `58ac3b7c…` |
| `pop_award_writeoffs` rows | 5 |
| Indexes | `pop_awards_settle_queue`, `pop_awards_tx_hash_key` |
| `tx_checked_at` filled in | 0 |
| Transaction ids on more than one award | 0 |

**Limits of this rehearsal.** The copy had the table's rows, columns, check constraints and two key
constraints; not its row-security policies, other indexes, or its link to the organisations table. It was not
run through PostgREST and had no overlapping workers or node. It establishes what the three files do to the
real award rows. It is not the fuller staging rehearsal the report for `5e46067` describes.

### Production

| Step | Result |
|---|---|
| Stop the app and take a `pg_dump` backup (developer's step 1) | Backup file confirmed afterwards: `/root/cryptopop-before-award-guard-2026-12-25-0250.dump`, 607K, custom format, timestamped 02:50 on 25 Dec (server time). The step is one chained command (`docker stop cryptopop-web-1 && pg_dump …`), so the file existing implies the stop ran first; the stop's own output was not seen by the developer. The backup has not been test-restored |
| Pull and migrate | Source at `57611bf`. `bin/migrate`: "applying 0021_pop_award_writeoffs", "applying 0022_pop_award_tx_unique", "applying 0023_pop_award_tx_checked_at", "done: 3 applied, 94 already in place" |
| Start the app | `bin/up cryptopop`: image built, `cryptopop-web-1` healthy on the new code |
| Production against the rehearsed copy | Identical on all four lines: `failed=5, sent=82`; 5 archived; both indexes; and the same checksum over every award row (`md5` of all rows as JSON, ordered by id): `8a897a4e60642b3ba019f4fcd609cb46` in both databases. Taken after the app was started |

### Recovery queries through the production PostgREST

From inside the web container, with the app's own service credentials, against `cryptopop-rest-1`
(PostgREST v14.18, not restarted for this release):

| Request, as the recovery code makes it | Answer |
|---|---|
| `GET pop_awards?select=id,tx_hash&status=eq.pending&tx_hash=not.is.null&order=tx_checked_at.asc.nullsfirst,created_at.asc,id.asc&limit=20` | `200 []` |
| `HEAD pop_awards?select=id&status=eq.pending&tx_hash=not.is.null` with `Prefer: count=exact` | `200`, `Content-Range: */0` |
| `PATCH pop_awards?id=eq.<an id that does not exist>&status=eq.pending&tx_hash=eq.none` with `{"tx_checked_at": …}` | `200 []` (the API knows the column; no award matched, none changed) |

This shows the production API accepts the order, the count and the new column. With nothing waiting, it does
not show rotation on real rows.

### Still open

- **Receiving, live:** registration through the wallet, the QR and copied address, and one small deposit with
  its TSD credit. Not yet done.
- The backup has not been test-restored. The five before-images are also in `pop_award_writeoffs`.
- The hourly run on the new code has not been observed yet.
- The scratch database `award_rehearsal` is still on the server.
- No award was reset or resent. The five stay written off.

## After the combined release audit (`docs/audits/pop-wallet_41f639e.md`, Conditional approval)

Run by the owner on the production server on 2026-12-25; outputs pasted to the developer.

### Backup test-restore (awards table)

A new scratch database `backup_check` on the same server. From
`/root/cryptopop-before-award-guard-2026-12-25-0250.dump`, `public.pop_awards` was restored with
`pg_restore --no-owner -n public -t pop_awards --section=pre-data --section=data`.

| Check | Result |
|---|---|
| Restore command | Completed |
| `TABLE DATA` entries listed in the dump (`pg_restore --list`) | 87 (a count of tables in the file; it equals the number of awards by coincidence) |
| Restored awards | 87, all `sent` |
| Checksum over every restored award row (`md5` of all rows as JSON, ordered by id) | `f099dd60edf07fbcbc6cde234a851ab0` |
| Same checksum over `award_rehearsal.pop_awards_before` (copied from production before the rehearsal) | `f099dd60edf07fbcbc6cde234a851ab0` — identical |

So the dump is readable, and its awards are the pre-migration awards, row for row. **Limits:** one table was
restored, not the whole database; roles, extensions, policies and the other 86 tables were not exercised. The
restore went into a database with no application connected to it.

### Hourly recovery run

Not yet evidenced. The owner ran the check but kept only its last line: the web container's log for the
previous three hours had no `awardPop`, `pop claim retry` or `pop award settle` line. The timer listing, the
run history and the stored HTTP answer were not captured, so whether a scheduled run happened on the new
code is still open.

### Still open

- One observed hourly run (timer present, run recorded, `200 {"ok":true}`).
- Live receiving: registration, QR and copied address, one small deposit and its TSD credit.
- Rotation and the check-time write on a populated queue, in isolation (auditor's item 1).
- Since this release, the owner has given Give Wallet the same issuer key on its own server. The two apps do
  not share the mint lock. Not part of this release; noted for the shared-issuer reconciliation.
- Scratch databases `award_rehearsal` and `backup_check` remain on the server.

## Operational findings — 2026-12-30

Run by the owner on the production server; outputs pasted to the developer. Bridge facts are as reported by
the TSD Bridge developer session from its own database reads and logs; the developer did not access the bridge.

### The hourly timers did not exist (found, then restored)

| Check | Result |
|---|---|
| `cron.job` in the production database | Empty: no timer of any kind |
| `bin/job cryptopop list` (the server's own job list) | "no jobs for cryptopop"; 0 timetable lines |
| `pg_cron` loaded, timer database | true, `postgres` |

Migrations `0006` and `0017` define the two timers, but on this self-hosted database they were recorded as
already applied when the schema was brought over from the previous host, and scheduled jobs do not come across
in that move. So since the move, nothing had called `/api/public/pop-claims-retry` or
`/api/public/nectarpay-sync` on a schedule; earlier recovery runs were triggered by hand. This predates the
release and is not caused by it. The handoffs for `9f1ef53`, `91f9065` and the 24 Dec loose ends listed
"that the hourly timer exists" as unverified; it did not.

Restored by the owner on 2026-12-30 at about 16:12 UTC, with the same names, schedules, addresses and
timeouts as the two migrations, as role `postgres`:

| Timer | Schedule | Calls | State |
|---|---|---|---|
| `pop-claims-retry` | `41 * * * *` | `GET https://app.cryptopop.org/api/public/pop-claims-retry` (60 s) | active, runs as `postgres` |
| `nectarpay-directory-sync` | `23 * * * *` | `GET https://app.cryptopop.org/api/public/nectarpay-sync` (90 s) | active, runs as `postgres` |

A test call from the database to the app's `/api/public/build-id` answered `200 {"buildId":"1798645305072"}`,
so the database can reach the app. No application code changed. **A scheduled run has not been observed yet.**

Not restored: two timers from the previous host's email setup (`process-email-queue`, `cryptopop-blast-drain`).
Both call that host's email service, which this server does not use.

### Live receiving against the bridge

| Step | Result |
|---|---|
| First attempt from the owner's wallet | Refused `partner_auth`. Cause, per the bridge session: the bridge moved to a new server on 25 Dec about 14:34 UTC and its key-protection secret was generated anew, so the key stored for `cryptopop-wallet` at 01:55 UTC that day could no longer be opened. Nothing wrong on the wallet's side |
| Remedy | The owner replaced the key in the bridge console (bridge audit log 15:39:44 UTC) and set the new value as `TSD_PARTNER_SECRET` on the wallet's server. The developer never saw the value |
| Second attempt, same wallet | Authenticated, then refused `binding_conflict` (409). Cause, per the bridge session: that address has a connection from the older sign-in top-up, and the bridge allows one route per address. Designed behaviour on the bridge |
| Wallet's wording for both refusals | As built and audited: "TSD Bridge didn't recognise this wallet app. We're on it." and "TSD Bridge needs to review the address saved for this wallet. Don't send funds." No address was shown in either case |

Consequences noted, none of them a code change in this release:

- The owner's own wallet cannot complete the live registration test until the bridge serves existing routes.
  The owner has asked the bridge for that change; it is a separate bridge release with its own review.
- Per the bridge session's count, about 384 member-side addresses (365 payout or inbox addresses, 18 linked
  wallets, 1 sign-in top-up connection) are in a state that gets the same 409. The live wallet no longer has
  the sign-in top-up route (removed in `f374a17`), so such a member's only path today is the bridge's own site.
- A first-time registration through receiving has not been demonstrated on the bridge's new server.
- The bridge currently reports a 0% mint fee; the wallet displays what the bridge reports.

### Still open

- One observed scheduled run of each timer.
- Live receiving from a never-registered wallet: registration, QR and copied address, one small deposit and
  its TSD credit.
- Rotation and the check-time write on a populated queue, in isolation.
- Shared-issuer reconciliation (Give Wallet mints from the same key on its own server).
- Scratch databases `award_rehearsal` and `backup_check` remain on the server.

### Later on 2026-12-30: scheduled runs observed, first-time registration shown

Outputs and a screenshot from the owner.

**Scheduled runs** (database clock):

| Timer | Runs recorded | App's answer |
|---|---|---|
| `pop-claims-retry` | 18:41 and 19:41, both `succeeded` | `200 {"ok":true}` both times |
| `nectarpay-directory-sync` | 18:23 and 19:23, both `succeeded` | `200 {"status":"ok","written":0,…}` then `200 {"status":"ok","written":1,"count":1,…}` |

So both timers fire on schedule, the database reaches the app, and the hourly recovery completes on the
released code. With no award waiting, these runs do not show settlement or rotation on real rows.

**First-time registration through receiving**, from a new wallet that had never been connected to the bridge:
the panel showed "Your TSD deposit address", "Send USDC on Base or Ethereum to this address. It arrives in
this wallet as TSD", a QR code, a `0x…` address with the copy control, "Minimum $10 · maximum $100,000 per
deposit · No fee", the USDC-only warning and the note that the screen does not show progress. The owner
described it as fast. This is the first first-time registration shown on the bridge's new server.

Not yet reported for that wallet: that the decoded QR and the copied text equal the address shown, that the
delivery address is that wallet's own, that reopening shows the same address, and a deposit with its TSD credit.

### Still open

- For the new wallet: QR and clipboard comparison, reopen, then one small USDC deposit and its TSD credit.
- The owner's main wallet: refused by the bridge's one-route rule until the bridge serves existing routes.
- Rotation and the check-time write on a populated queue, in isolation.
- Shared-issuer reconciliation (Give Wallet mints from the same key on its own server).
- Scratch databases `award_rehearsal` and `backup_check` remain on the server.

### First deposit through a receiving address (2026-12-30, reported by the owner)

From the new wallet registered above: the owner sent $13 of USDC to the address the panel showed and
reported "bridge worked fine". The wallet's home screen then showed, under recent activity, "Received TSD ·
pending  +13 TSD" and "Received  +0.10000000 TXC" dated 12/30/2026. The amount matches the deposit with the
0% fee the panel displayed.

At the time of the screenshot the TSD entry was still marked pending and the balance read 0.00, so the
confirmed credit in the balance has not been shown to the developer yet. Which network the deposit used,
and the comparison of the QR and copied text with the displayed address, were not reported.

Open for this item: the pending entry confirming and the balance reading 13.00.
