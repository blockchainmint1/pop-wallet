# POP Wallet re-review • 91f9065

**Changes requested.** GIVE-001 is closed. Hold the merge for GIVE-002. A database error can still make the wallet tell a member that giving stopped when the saved choice may remain active.

| Review record | Value |
|---|---|
| Repository and branch | blockchainmint1/pop-wallet · fix/loose-ends-dec24 |
| Implementation | [91f906595ffdcf7d177f6a6f7a74fcf336369740](https://github.com/blockchainmint1/pop-wallet/commit/91f906595ffdcf7d177f6a6f7a74fcf336369740) |
| Base | [main at 2af9d16195db51b24e5eafb52c85c98258c8c74b](https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...91f906595ffdcf7d177f6a6f7a74fcf336369740) |
| Prior submission | [fec492f report](pop-wallet_fec492f.md) · [Compare changes](https://github.com/blockchainmint1/pop-wallet/compare/fec492fc4f88e6fb002ab4baed799deb8a298038...91f906595ffdcf7d177f6a6f7a74fcf336369740) |
| Developer response | [Handoff at de962610ba707fe3aa49d8b487182dcc55ab973b](https://github.com/blockchainmint1/pop-wallet/blob/de962610ba707fe3aa49d8b487182dcc55ab973b/docs/handoffs/pop-wallet_91f9065.md) |

The revision changes the Give route, view, selection helper and rendering tests. No new dependencies or migrations. The branch tip adds documentation only. This review follows the choice through display, saving, clearing and payment selection.

## GIVE-002 · Medium · Open · Failed database operations appear to confirm that giving is off

**Impact.** The saved cause may still receive a share on the next eligible payment after the member sees “Give is off.” This issue predates the view change. It is separate from short-code matching.

**Evidence.** In [recipient.functions.ts lines 25–27 and 39–46](https://github.com/blockchainmint1/pop-wallet/blob/91f9065/src/lib/give/recipient.functions.ts#L25-L46), the delete ignores the returned error and the lookup reads only data. Both return a null code on a database error. [The route at lines 39–48 and 65–75](https://github.com/blockchainmint1/pop-wallet/blob/91f9065/src/routes/give.tsx#L39-L75) treats null as a confirmed empty choice, removes the local record and, after a delete, announces success.

**Reproduction.** Invoke each real handler with the owner check stubbed and a database stand-in. Have delete().eq() resolve with data null and a non-null error. Separately have select().eq().maybeSingle() return the same result. Both independent tests expected an error and instead received { code: null }. These were simulated failures. No live member payment was observed.

**Acceptance criteria**

1. Check the returned error on both operations. Report failure separately from a successful lookup with no row or an already-cleared choice.
2. On a failed delete, retain the saved selection and Stop giving control. Show a retry message without claiming success. On a failed read, preserve any cached choice and indicate that the current status could not be confirmed, including on a device with no cached choice.
3. Add regression tests covering both returned errors and successful empty results. After a successful retry, reload and verify the saved choice is absent and the next eligible payment does not split.

## Prior findings

- **GIVE-001 · Medium · Closed.** [Selection](https://github.com/blockchainmint1/pop-wallet/blob/91f9065/src/lib/give/selection.ts) uses the same matchCause helper as payments. [GiveView](https://github.com/blockchainmint1/pop-wallet/blob/91f9065/src/components/give/give-view.tsx) marks both lists by resolved address and keeps Stop giving available for a saved choice even if the list is unavailable or the cause is removed. The original independent rendering regression now passes. The submitted tests also cover removal, restoration, exact case and the no-split result after clearing.
- **POP-001 · High · Closed for the reported case.** The stale-claim correction and tests are unchanged. Verify overlapping workers in staging.
- **POP-002 · Medium · Closed for the reported case.** The backlog correction and tests are unchanged. Verify the generated PostgREST request in staging.

## Verification and limits

I independently ran the default suite (499 passed across 48 files, 25 browser cases skipped), TypeScript and the production node-server build. All passed. Separately, the original rendering test and a Chromium test using a captured signed list and simulated server responses passed. The browser test clicked Choose and Stop giving, checked the clear request, reloaded and verified the empty display and cleared local choice. The two supplemental database-error tests failed outside the default suite.

The developer reports a live-list browser check without a live save. I did not access production, make a payment or verify real database persistence.

## Release order

1. Address GIVE-002 and submit a new implementation SHA with test results. Owner approval remains separate.
2. Before enabling automatic retries, confirm issuer identity, reconcile uncertain awards, check the hourly timer and verify two workers and the excluded-row backlog through staging PostgREST. New sales can trigger retries.
3. Confirm the canonical domain and Honest Money return settings. Test real sign-in, Give save and clear across reloads, a merchant sale with all three receipts and full settlement, a controlled POP receipt and card funding. Retain the [service and phone checks](pop-wallet_9f1ef53.md#release-order-and-outstanding-checks) for Telegram, Maps and installed devices.
