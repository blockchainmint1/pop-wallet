# POP Wallet award transaction review • 4e18d1c

**Changes requested.** Hold the combined merge and migration. The unique index works in the tested races. Two additional tests showed that the migration can write off an unrelated award and the sender can report failure while leaving an accepted grant pending. No recovery is authorized.

Reviewed `blockchainmint1/pop-wallet` on `fix/award-tx-unique` at `4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b`. [Comparison with main](https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b) · [Developer handoff](https://github.com/blockchainmint1/pop-wallet/blob/dc6a8bb5a0e1047a1daeb0c7966f1518a5aeea3a/docs/handoffs/pop-wallet_4e18d1c.md) · [Prior Refer review](pop-wallet_2545b81.md)

The merge base is main at `61862d0db83a3a529f18f11ae1053d79694e0f43`. The tip after the implementation changes only handoff documents. Scope covers migration 0021, award recording and retry, referral metadata and tests. No package change. The sender relies on the new index and PostgREST returning 23505.

## POP-004 · High · Open · Write-offs extend beyond the reviewed five

[Migration 0021, lines 9–38](https://github.com/blockchainmint1/pop-wallet/blob/4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b/drizzle/migrations/0021_pop_award_tx_unique.sql#L9-L38) matches the June entries by hash and status, then clears every later duplicate in the table. Neither side of the second comparison requires sent status. The earlier row wins even if it is failed. The migration clears the later timestamp and hash, replaces the note and excludes the award from catch-up. The preflight query runs separately and cannot enforce the approved set at migration time.

**Reproduced on PostgreSQL.** I added an unrelated pair to the supplied fixture, an earlier failed row and a later sent row for 12 POP sharing a different hash. After migration the sent row was failed. This is a synthetic case, not a claim about production. Even two extra sent rows would trigger an unreviewed write-off.

**Acceptance.** Bind the decision to the exact approved row IDs and expected full hashes, statuses, recipients, amounts and source references, including the December survivor. In one transaction prevent concurrent changes during validation and mutation, abort on drift or additional duplicates, and preserve the before-state for reconciliation. Test the expected five, an unexpected pair, a failed earlier row, changed or missing rows, rollback and a safe repeat. Unexpected data must leave all awards unchanged.

## POP-005 · Medium · Open · Failed fallback writes go unnoticed

[sendAward, lines 100–130](https://github.com/blockchainmint1/pop-wallet/blob/4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b/src/lib/email-wallet.server.ts#L100-L130) checks the first write error but ignores the result of both fallback updates. No update verifies that one row was affected. A sustained outage can leave the award pending without a transaction reference in the row. The caller receives failed, while the failed-row retry worker cannot see that pending record. The console log may be the only link to the grant.

**Reproduced with the database stand-in.** In the existing successful mint test I returned connection failure for both the sent write and the failed write. The expected failed row remained pending. The supplied test simulates only the first failure. This observation does not establish a second payout.

**Acceptance.** Verify affected rows and errors on every transition. Preserve a durable association between the award and expected transaction before a broadcast can become uncertain, or demonstrate equivalent crash recovery. On lost acknowledgement reconcile by award ID and transaction ID without overwriting an already committed success. Surface unresolved writes for manual review and exclude them from automatic minting. Test both writes failing, zero rows, a committed write with a lost reply, and recovery after restart with one mint only.

## REF-001 · Low · Closed

The [new description](https://github.com/blockchainmint1/pop-wallet/blob/4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b/src/lib/pop-page-meta.ts#L7-L10) separates invitations from earning POP. I verified the route wiring, tests and new wording in both browser and server build output. The unused 25 POP entry is removed. Real Honest Money attribution remains unverified.

## Independent evidence and reconciliation limits

- TypeScript and production build passed. The default run passed 578 tests and skipped 32. Separately all seven database tests passed on disposable PostgreSQL 19.0, including concurrent connections, rollback and repeat application. The two supplemental cases above failed. No production data, live node, browser or deployed PostgREST was used.
- The [retry rule](https://github.com/blockchainmint1/pop-wallet/blob/4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b/src/lib/email-wallet.server.ts#L139-L150) treats a collision as a separate entitlement. A unique transaction establishes one recorded grant. It cannot prove two purchases. Verify distinct source entitlements before permitting automatic replacement, otherwise hold the collision for review. This index covers this table only.
- The handoff reports 87 sent rows, 82 matched grants and five proposed write-offs totaling 41 POP. The underlying listing and explorer export were unavailable, recipients were matched by prefix, and token validity, the December sale references and 115 other issuer grants remain unverified. I cannot certify the five balances or the hub attribution. Keeping failed rows retains source references and differs from deletion. Neither operation moves tokens.
- Earlier POP and Give closures remain scoped to their reported cases. Telegram linking was reported resolved by the owner.

## Release order

1. Fix both findings and resubmit. Keep historical cleanup separate from the general uniqueness rule. Confirm the exact write-off set and retention decision with the owner. Do not resend the five awards.
2. Rehearse on a protected staging copy with actual PostgREST and overlapping workers. Verify legitimate distinct sales, duplicate claims and uncertain outcomes. Coordinate with the hub. Reconcile full records and token credits before considering any recovery.
3. After approval, pause award writers and catch-up, preserve a recoverable snapshot, apply the guarded migration atomically, verify the exact row changes and unique index, deploy the matching sender, then resume and monitor. Abort on any discrepancy.
