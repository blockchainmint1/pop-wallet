# POP Wallet award transaction re-review • 169b6b7

**Changes requested.** The revised migrations and pre-broadcast recording address both prior cases. Recovery still skips later awards indefinitely when the first batch stays unresolved. Hold merge and migration until POP-006 is addressed. No resend is requested.

Reviewed `blockchainmint1/pop-wallet` on `fix/award-tx-unique` at `169b6b75f1569b4c0e7155c59926c6febaddcb22`. [Comparison with main](https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...169b6b75f1569b4c0e7155c59926c6febaddcb22) · [Revision](https://github.com/blockchainmint1/pop-wallet/compare/4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b...169b6b75f1569b4c0e7155c59926c6febaddcb22) · [Handoff](https://github.com/blockchainmint1/pop-wallet/blob/84accd58cefb78c48b5dd9c10172c36693352867/docs/handoffs/pop-wallet_169b6b7.md) · [Prior report](pop-wallet_4e18d1c.md)

The merge base is `61862d0db83a3a529f18f11ae1053d79694e0f43`. The branch tip adds documentation only. Scope covers migrations 0021 and 0022, grant recording, claim settlement and history display. No package changes. The receiving branch is independent.

## POP-006 · Medium · Open · Unresolved awards block later settlement

[settleReservedAwards](https://github.com/blockchainmint1/pop-wallet/blob/169b6b75f1569b4c0e7155c59926c6febaddcb22/src/lib/email-wallet.server.ts#L243-L265) always selects the oldest 20 pending rows with a saved ID. Unknown transactions remain in that same set. [Scheduled settlement](https://github.com/blockchainmint1/pop-wallet/blob/169b6b75f1569b4c0e7155c59926c6febaddcb22/src/lib/pop-claim.server.ts#L177-L186) restarts at the beginning. Later grants can remain pending with their history links hidden even when the node confirms them. This is a recording delay, with no evidence of a second payment.

**Reproduced.** I added 21 pending records with distinct timestamps and transaction IDs to the existing test stand-in. Only the last transaction was known to the simulated node. After three default settlement calls the last award was still pending. The additional assertion failed outside the supplied suite.

**Acceptance.** Guarantee progress past unresolved rows using stable pagination or a persisted next-check schedule. Bound work per run and preserve the conditional status and transaction checks. Test more than one batch, tied timestamps, overlap and restart. Later known rows must settle, earlier unknown rows must remain visible for follow-up, and settlement must never mint or resend.

## Prior findings

- **POP-004 · High · Closed for the reported case.** [0021](https://github.com/blockchainmint1/pop-wallet/blob/169b6b75f1569b4c0e7155c59926c6febaddcb22/drizzle/migrations/0021_pop_award_writeoffs.sql) locks the table, checks six specific records, rejects unexpected duplicates and saves five before-images. [0022](https://github.com/blockchainmint1/pop-wallet/blob/169b6b75f1569b4c0e7155c59926c6febaddcb22/drizzle/migrations/0022_pop_award_tx_unique.sql) independently rejects remaining duplicates before creating the index. PostgreSQL tests passed for the earlier failed and later sent pair, drift, rollback, repeat and concurrent writes. The fixture reads the approved set from the migration itself. This proves behavior on matching data without independently verifying the production identities.
- **POP-005 · Medium · Closed for the reported case.** The [sender](https://github.com/blockchainmint1/pop-wallet/blob/169b6b75f1569b4c0e7155c59926c6febaddcb22/src/lib/email-wallet.server.ts#L119-L206) checks affected rows and rereads uncertain writes. The [builder](https://github.com/blockchainmint1/pop-wallet/blob/169b6b75f1569b4c0e7155c59926c6febaddcb22/src/lib/txc.server.ts#L388-L396) awaits durable ID recording before submission. Tests cover lost acknowledgements, failed final writes and restart with one mint. A successful broadcast can still return sent while the database row awaits settlement. POP-006 covers recovery across batches.
- **REF-001 · Low · Closed.** The corrected metadata remains in this branch.

## Independent evidence and release order

TypeScript and production build passed. Vitest passed 608 tests including the disposable PostgreSQL 19.0 suite, with 25 browser cases skipped. The sender and node tests used stand-ins. I did not access production, verify the token ledger or execute a live grant.

1. Fix POP-006 and submit a new SHA. The handoff records owner approval to retain the five write-offs. Keep them out of automatic recovery. Distinct source references alone do not independently establish two underlying purchases.
2. Rehearse with a protected staging copy, real PostgREST, overlapping workers, scheduled settlement and an indexed node. Verify full row identities against an independent export, the shared issuer and the expected five changes. Review pending rows without IDs and failed broadcast records manually.
3. After approval pause writers and catch-up, take a restorable snapshot and apply each migration in its own transaction. Verify the five archived rows, survivor and unique index before deploying the matching sender. Stop on drift. Resume and monitor only after verification.
