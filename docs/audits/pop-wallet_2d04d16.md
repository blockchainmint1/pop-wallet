# POP Wallet re-review • 2d04d16

**Conditional approval.** GIVE-002 is closed for the reported failures. All four prior code findings are closed. This commit is ready for the owner's merge decision. Complete the payment-policy and staging checks below before rollout.

| Review record | Value |
|---|---|
| Repository and branch | blockchainmint1/pop-wallet · fix/loose-ends-dec24 |
| Reviewed implementation | [2d04d1651f4d880bd7033d83be9081aaf33ff48f](https://github.com/blockchainmint1/pop-wallet/commit/2d04d1651f4d880bd7033d83be9081aaf33ff48f) |
| Verified base | [main at 2af9d16195db51b24e5eafb52c85c98258c8c74b](https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...2d04d1651f4d880bd7033d83be9081aaf33ff48f) |
| Previous review | [91f9065 report](pop-wallet_91f9065.md) · [Changes since that review](https://github.com/blockchainmint1/pop-wallet/compare/91f906595ffdcf7d177f6a6f7a74fcf336369740...2d04d1651f4d880bd7033d83be9081aaf33ff48f) |
| Developer handoff | [816ee102f9e7071cec8442f7652d6b26a73b55e0](https://github.com/blockchainmint1/pop-wallet/blob/816ee102f9e7071cec8442f7652d6b26a73b55e0/docs/handoffs/pop-wallet_2d04d16.md) |

The revision covers Give persistence, page state, user messages and tests. No dependency or migration changes. The source branch tip adds only handoff documentation.

## Findings

**GIVE-002 · Medium · Closed.** A failed read or delete previously appeared to confirm that giving was off. [The server helpers](https://github.com/blockchainmint1/pop-wallet/blob/2d04d16/src/lib/give/recipient.server.ts#L20-L39) now throw on returned database errors. A successful empty read or already-empty delete still succeeds. [Client choice handling](https://github.com/blockchainmint1/pop-wallet/blob/2d04d16/src/lib/give/choice-client.ts) preserves the saved copy after failure. [The Give page](https://github.com/blockchainmint1/pop-wallet/blob/2d04d16/src/components/give/give-view.tsx#L35-L84) distinguishes unconfirmed state from a confirmed empty choice and offers retry and Stop giving.

Both original handler regressions passed independently. In Chromium, a persistent simulated lookup failure with no local copy showed the uncertainty warning. Check again recovered. After choosing a cause, a simulated failed delete kept the saved address and Stop giving visible. A successful retry cleared the choice. Reopening the wallet and returning to Give showed no cause and an empty local cache. The repository test separately verifies that the next eligible payment no longer splits.

| Prior ID | Severity | Status and evidence |
|---|---|---|
| GIVE-001 | Medium | Closed. Shared cause matching remains in place. Address, short-code and removal regressions pass. |
| POP-001 | High | Closed for the stale-worker case. Conditional claim unchanged and tests passed. Confirm through staging PostgREST. |
| POP-002 | Medium | Closed for the blocked backlog case. Query unchanged and tests passed. Confirm filtering and send limits in staging. |

## Checkout policy to confirm before release

GIVE-002 required preserving the local copy for display. It did not require using that copy to determine a payment. The developer correctly identified a change in behavior when a database lookup fails.

- [QR checkout](https://github.com/blockchainmint1/pop-wallet/blob/2d04d16/src/components/wallet/nectarpay-sheet.tsx#L298-L344) can fall back to the phone's last choice. If the member stopped or changed giving elsewhere, the cached choice may be stale. A split still requires a qualifying invoice and verified list. The [payment review](https://github.com/blockchainmint1/pop-wallet/blob/2d04d16/src/components/wallet/nectarpay-sheet.tsx#L532-L543) displays the proposed recipient and amounts. A changed split requires confirmation again.
- [Card taps](https://github.com/blockchainmint1/pop-wallet/blob/2d04d16/src/routes/api/public/card/pay.ts#L80-L88) use no split when the lookup yields no recipient.

Confirm whether the owner accepts this difference. Test a choice cleared on a second device followed by a failed lookup on the first. Verify the recipient and amounts shown before confirmation and the card outcome. If a cached split is permitted, I recommend identifying the choice as unconfirmed at checkout. Otherwise require a fresh lookup before using it. This is a release decision separate from the closed display issue.

## Verification and limitations

The developer reported 519 passing tests and a browser load with a live list. I independently ran the repository suite on the exact implementation with the existing lockfile-matched dependencies. All 519 tests passed across 50 files, with 25 browser cases skipped by default. TypeScript and the production node-server build passed. The two handler checks and the Chromium scenario above ran separately. The first browser simulation failed only one request and a second lookup succeeded. The repeat held the simulated outage until the retry click. Browser responses and the database were simulated using a captured signed list. No real database outage, production write, live sale or grant was attempted.

## Release order

1. Owner decides whether to merge. Confirm checkout policy and test the stale-device case before deployment.
2. Before automatic POP retries can run, verify issuer identity, reconcile uncertain broadcasts and confirm the hourly timer. In staging, use actual PostgREST with overlapping workers and an eligible award behind 60 excluded failures. Require one claim, no repeat after an uncertain result, untouched excluded rows and the configured send cap. New sales also trigger retries.
3. Confirm the canonical app domain and Honest Money return configuration. After controlled deployment verify real Give save, stop, reload and merchant settlement, a POP receipt, split card funding, Telegram linking and approvals, Maps, installed-phone behavior and Honest Money sign-in. Retain the [original release checklist](pop-wallet_9f1ef53.md#release-order-and-outstanding-checks).
