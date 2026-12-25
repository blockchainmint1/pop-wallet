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
