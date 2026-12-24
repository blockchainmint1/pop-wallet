# POP Wallet re-review • fec492f

**Changes requested.** GIVE-001 remains open. Both POP code corrections pass the reported regressions. Verify the production database interface in staging before enabling catch-up.

| Review record | Value |
|---|---|
| Repository and branch | blockchainmint1/pop-wallet • fix/loose-ends-dec24 |
| Reviewed implementation | [fec492fc4f88e6fb002ab4baed799deb8a298038](https://github.com/blockchainmint1/pop-wallet/commit/fec492fc4f88e6fb002ab4baed799deb8a298038) |
| Base | [main at 2af9d16195db51b24e5eafb52c85c98258c8c74b](https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...fec492fc4f88e6fb002ab4baed799deb8a298038) |
| Prior review | [Full report](pop-wallet_9f1ef53.md) · [Changes since 9f1ef53](https://github.com/blockchainmint1/pop-wallet/compare/9f1ef539ec03c8e364c38153aab0e554647c148b...fec492fc4f88e6fb002ab4baed799deb8a298038) |
| Developer response | [Handoff at 782dc26e038a2f2c1dc41fe1d2b0585e089834a4](https://github.com/blockchainmint1/pop-wallet/blob/782dc26e038a2f2c1dc41fe1d2b0585e089834a4/docs/handoffs/pop-wallet_fec492f.md) |

The re-review covers the two retry changes and the outstanding Give behavior. Only email-wallet.server.ts and its test changed outside documentation since the previous submission. The later handoff commit changes documentation only. No dependency or migration changes.

## GIVE-001 · Medium · Open · Saved cause disappears from Give while payments still split

**Reproduction.** Save a signed-list cause that has no short code. Its address becomes the saved identifier. Later the list assigns it a short code while keeping the same address. Reload Give with the old saved address.

**Observed.** [The Give route](https://github.com/blockchainmint1/pop-wallet/blob/fec492f/src/routes/give.tsx#L63-L142) looks up the current cause at line 63 using code equality. Lines 132 and 142 use that same comparison for Suggested and Search. The page says “No cause picked yet”, omits the Chosen indicators and hides Stop giving. [Payment resolution](https://github.com/blockchainmint1/pop-wallet/blob/fec492f/src/lib/give/split-rule.ts#L5-L10) still matches by address. This can leave contributions active while the member believes they are off. The independent rendering test still failed at this exact commit. The developer reported no Give changes.

**Correction and acceptance.** Use the existing findByCode or matchCause helper from [charities.ts](https://github.com/blockchainmint1/pop-wallet/blob/fec492f/src/lib/give/charities.ts#L73-L86) to resolve the saved selection. Use that resolved entry for the summary and both lists. Retain case-sensitive address matching. Add a test that changes only the short code, reloads with the original address, and confirms the correct name, Chosen in each applicable list and a visible Stop giving control. Clear the choice, reload and verify the payment path no longer splits. Cover a removed cause separately.

## POP-001 · High · Closed for the reported stale-read case

The developer added a comparison against the failure text read by the worker. [The conditional update](https://github.com/blockchainmint1/pop-wallet/blob/fec492f/src/lib/email-wallet.server.ts#L137-L148) now checks ID, failed status and the same error together. An intervening uncertain broadcast changes the error, so the stale worker cannot claim that row. This addresses possible duplicate submissions from both the scheduled and repeat-claim paths.

**Acceptance evidence.** Both stale-reader tests failed on 9f1ef53 and passed on fec492f. The tests require one send and preservation of the uncertain result. An independent disposable PostgreSQL engine check using equivalent predicates returned zero rows for the stale update. Verify the same result with two workers through the deployed database interface in staging.

## POP-002 · Medium · Closed for the reported queue case

[The backlog query](https://github.com/blockchainmint1/pop-wallet/blob/fec492f/src/lib/email-wallet.server.ts#L168-L185) selects eligible failure messages and excludes broadcast failures before applying the 50-row limit. This lets newer owed awards progress. The final application check remains.

**Acceptance evidence.** The 60-excluded-row test failed on 9f1ef53 and passed on fec492f. Equivalent SQL in an isolated PGlite database selected only the eligible row behind 60 excluded rows. Confirm the actual PostgREST filter returns that row, leaves the 60 unchanged and respects the send limit.

## Independent verification and release order

- Repeated the developer's comparison using the resubmitted test file. On the old code 12 passed and 3 failed. On the new code all 15 passed within the 487 passing tests. TypeScript and the production build passed. The default run skipped 25 browser cases. The separate Give regression is outside those 487.
- The SQL checks used synthetic data and equivalent predicates. They did not run the generated request through PostgREST. No production data, live awards, purchases, messages or service configuration were used.
- First resolve GIVE-001 and submit a new implementation SHA with a response by ID. Before enabling retries, complete the staging checks above, confirm issuer identity, reconcile uncertain awards and verify the hourly timer. New sales also trigger retries.
- Retain the [previous release checks](pop-wallet_9f1ef53.md#release-order-and-outstanding-checks) for Telegram, Maps, installed phones, Honest Money sign-in, Give settlement and card funding. Owner approval remains separate from this review.
