# POP Wallet award recovery re-review • 5e46067

**Conditional approval** for `blockchainmint1/pop-wallet` on `fix/award-tx-unique` at `5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10`. POP-006 is closed for the reported backlog. The owner can consider merging. Rehearse the database changes before production. No award resend is authorized.

[Comparison with main](https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10) · [Revision](https://github.com/blockchainmint1/pop-wallet/compare/169b6b75f1569b4c0e7155c59926c6febaddcb22...5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10) · [Handoff](https://github.com/blockchainmint1/pop-wallet/blob/cc8941cb95b41fd8fa63d35267f3b368952104c9/docs/handoffs/pop-wallet_5e46067.md) · [Previous review](pop-wallet_169b6b7.md)

The merge base is `61862d0db83a3a529f18f11ae1053d79694e0f43`. Later changes are documentation only. Scope covers settlement, migration 0023, schema metadata, types and tests. No package change. POP-004, POP-005 and REF-001 remain closed for their reported cases. Migrations 0021 and 0022 are unchanged.

## POP-006 · Medium · Closed

Previously the first 20 unknown grants could prevent a later known payment from appearing as sent. [Settlement](https://github.com/blockchainmint1/pop-wallet/blob/5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10/src/lib/email-wallet.server.ts#L250-L290) now checks unexamined records first and then the least recently checked, with creation time and ID breaking ties. [Migration 0023](https://github.com/blockchainmint1/pop-wallet/blob/5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10/drizzle/migrations/0023_pop_award_tx_checked_at.sql) adds a nullable timestamp and matching partial index. Updates require the same pending award and saved transaction. Checking does not mint.

I reran the original 21-row supplemental test with only the last transaction known. It passed. The supplied second-run check and cases for multiple batches, ties, overlapping runs, restart and conditional updates passed. All 12 new POP-006 cases failed when I substituted the earlier settlement module in the test harness.

**Operational limit.** Rotation depends on successful timestamp writes and advancing check times. A fixed number of runs is not guaranteed under overlapping workers, sustained incoming work or persistent database errors. Monitor failed stamps, unresolved counts and the oldest waiting record. A node lookup alone does not prove token credit.

## Independent checks

- TypeScript passed. Vitest passed 624 tests with disposable PostgreSQL 19.0 enabled and skipped 25 browser tests. The first production build shared a Nitro cache with the concurrent receiving build and failed resolving a generated manifest. An isolated rerun succeeded without source changes.
- With the installed PostgREST client and simulated transport I verified the generated order was tx_checked_at.asc.nullsfirst,created_at.asc,id.asc with limit 20. The count request used HEAD and exact count. Production PostgREST, live node, hub, timer and token ledger were not tested. No live award was changed.

## Release order

1. Preserve both histories when resolving the docs/handoffs/README.md conflict with the receiving branch. Run checks on the integrated result.
2. Rehearse on a protected staging copy through PostgREST with overlapping workers and an indexed node. Verify the six identities independently, five intended write-offs, survivor, cross-system records and the settlement order. Keep the five written off. Review pending records without IDs and broadcast failures separately.
3. After owner approval, pause award writers and catch-up. Take a restorable snapshot. Apply 0021, 0022 and 0023 in order, each in one transaction. Stop on drift. Verify the archived records, unique index, queue column and index before deploying the matching sender. Without 0023 settlement cannot read the queue.
4. Resume and monitor scheduled runs. Confirm known grants settle and unknowns rotate without a second send.
