# POP Wallet combined release review • 41f639e

**Conditional approval.** The integrated implementation matches both reviewed branches. No new code finding. Production migration results are consistent with the planned five write-offs. Live receiving and operational checks remain open.

Reviewed `blockchainmint1/pop-wallet` on `release/tsd-receiving-and-award-guard` at `41f639e583b0f170d96126adc79dae053564599f`. Main at `57611bf4e7f105ce6d82559076e06d39bac5417c` differs only in documentation.

[Comparison with base](https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...41f639e583b0f170d96126adc79dae053564599f) · [Submitted record](https://github.com/blockchainmint1/pop-wallet/blob/69c8d3f38cab68e28c61e74e3a8c5cad39044e28/docs/handoffs/release_41f639e.md#release-record--2026-12-25) · [Backup update](https://github.com/blockchainmint1/pop-wallet/commit/a82b047dfca8bc4127c807b4af372afc07ee885d)

## Independently verified

- Both implementation commits are ancestors. Relative to base, the [award guard](pop-wallet_5e46067.md) and [receiving](pop-wallet_8dee42d.md) each contribute 17 non-documentation paths. The sets are disjoint and their union exactly matches all 34 changes. Each path matches its reviewed version. Both handoff histories remain indexed. No new package or schema changes beyond the three reviewed award migrations.
- The two record commits after main change documentation only. The dated production section supersedes the earlier pre-deployment status at the top of the handoff.
- TypeScript and the production build passed. Combined Vitest run on disposable PostgreSQL 19.0 passed 688 tests, including the migration tests. The 25 browser cases were skipped.
- TSD-001, TSD-002, POP-004, POP-005, POP-006 and REF-001 remain closed for their reported cases. No production database, server, backup, bridge, node or wallet was accessed for this review.

## Production evidence reported in the handoff

The rehearsal copied 87 awards. Migrations 0021–0023 reportedly preserved all 87 rows, leaving 82 sent and five failed with five archived before-images. The rehearsal found no duplicated transaction IDs. Production reportedly matched the rehearsal on counts, indexes and the ordered award checksum. The owner reports no resets or resends. These comparisons support the database change. They do not establish historical token delivery.

The rehearsal omitted some constraints, indexes and policies, live workers and the node. Subsequent production PostgREST checks accepted the ordered read, exact count and a conditional update matching zero rows. They establish request compatibility. A populated queue, a successful timestamp update and overlapping workers were not exercised in production by these checks.

The later record confirms a pre-migration dump file was found. The application stop is inferred from the command sequence. Restore success remains unverified. The five archived records are useful for reconciliation but cannot replace a database backup.

## Remaining acceptance and release order

1. Do not repeat the migration or resend written-off awards. Check the next scheduled run for successful execution even if idle. Verify rotation and conditional writes with a populated test queue and indexed node in isolation. Keep historical ledger and shared-issuer reconciliation separate.
2. Test-restore the dump into an isolated database with no connected payment workers. Verify the pre-migration records. Retire the rehearsal copy when comparison evidence and recovery needs are satisfied.
3. Before wider USDC use, register from the deployed wallet and confirm the TSD destination is the intended wallet. Compare the decoded QR and clipboard with the full USDC deposit address. Verify the supported network, fee and limits. If they agree, use one controlled deposit within those limits and verify the expected TSD credit after fees. Investigate any delay before another transfer.
