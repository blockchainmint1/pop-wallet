# POP Wallet review • 461b7f5

**Changes requested.** Hold the combined release for POP-003 and GIVE-003. The Telegram and referral changes have no blocking findings in this review. Their live checks are outstanding.

| Review record | Value |
|---|---|
| Repository and branch | blockchainmint1/pop-wallet · fix/pop-grant-broadcast |
| Implementation | [461b7f59431f6efb1c9e4116ec049d75b6093ab4](https://github.com/blockchainmint1/pop-wallet/commit/461b7f59431f6efb1c9e4116ec049d75b6093ab4) |
| Verified base | [main at 5bf9d562686dfa81fb6352e92d9dd6c336cf0de8](https://github.com/blockchainmint1/pop-wallet/compare/5bf9d562686dfa81fb6352e92d9dd6c336cf0de8...461b7f59431f6efb1c9e4116ec049d75b6093ab4) |
| Handoff | [Submission at e27b53806ebcdf6ba82e664b01354a04cbcfaa2b](https://github.com/blockchainmint1/pop-wallet/blob/e27b53806ebcdf6ba82e664b01354a04cbcfaa2b/docs/handoffs/pop-wallet_461b7f5.md) |

The source tip adds only handoff documentation. The implementation changes 22 files with no package, lockfile or migration changes. The base includes the [previously reviewed 2d04d16](pop-wallet_2d04d16.md).

## POP-003 · Medium · Open · A different transaction ID can be recorded as the grant

[grant-broadcast.ts lines 37–66](https://github.com/blockchainmint1/pop-wallet/blob/461b7f5/src/lib/grant-broadcast.ts#L37-L66) · [txc.server.ts lines 389–392](https://github.com/blockchainmint1/pop-wallet/blob/461b7f5/src/lib/txc.server.ts#L389-L392) · [email-wallet.server.ts lines 90–97](https://github.com/blockchainmint1/pop-wallet/blob/461b7f5/src/lib/email-wallet.server.ts#L90-L97)

The builder passes the locally computed transaction ID to broadcastGrant. On acceptance the helper returns the node's ID without comparing it to that local ID. The award writer uses the returned value to mark the award sent. In an independent test the node stand-in returned a different valid-format ID. The helper returned that unrelated ID even though the stand-in did not hold the expected transaction. This could misidentify an award and prevent reconciliation. No evidence establishes that such a reply occurred in the reported production incident.

**Acceptance.** Test matching and mismatching IDs. When a different ID is returned, handle the result as uncertain and check only the expected ID through the same node. Record success only for the expected transaction if present. Otherwise retain a broadcast failure excluded from automatic resend. Assert one submission, no alternate route and no unrelated hash in the award row. The shared builder also handles managed-property issuance.

## GIVE-003 · Medium · Open · Unconfirmed Give status appears confirmed

[use-give-selection.ts lines 20–41](https://github.com/blockchainmint1/pop-wallet/blob/461b7f5/src/lib/give/use-give-selection.ts#L20-L41) · [selection.ts lines 37–54](https://github.com/blockchainmint1/pop-wallet/blob/461b7f5/src/lib/give/selection.ts#L37-L54) · [checkout lines 300–339](https://github.com/blockchainmint1/pop-wallet/blob/461b7f5/src/components/wallet/nectarpay-sheet.tsx#L300-L339)

The tile discards the confirmation state returned by loadChoice. A verified list proves a cause is listed, not that the account still supports it. In Chromium, with a cached cause, a valid captured list and a failed account lookup, the tile displayed “Giving to” and a checkmark. A member who stopped giving on another phone could see a false confirmation.

The new checkout explanation has the converse problem. By inspection, a failed lookup without a local choice can produce “No cause picked” because the error is discarded before the split reason is computed. With a cache, checkout may still offer the cached split. The existing confirmation screen displays the proposed recipients. This finding concerns the certainty of the new messages.

**Acceptance.** Carry the account lookup state into the tile and checkout. Show a positive tick only after confirmation. Mark a cached choice as unconfirmed on lookup failure. With no cache, say the choice could not be checked rather than asserting no cause was selected. Test both cache states, successful empty and successful active lookups, a choice cleared on a second device and recovery on retry. Preserve the owner's chosen payment policy and the re-confirmation step if the proposed split changes.

## Independent evidence and limits

- TypeScript, the production node-server build and 545 tests across 53 files passed. The default run skipped 25 browser cases. Separately, 11 Chromium card cases passed with three conditional skips. An additional mocked browser check opened the referral QR. The two supplemental assertions described above failed outside the default suite.
- **D-1.** The reviewed grant path submits to the configured node only. An uncertain result triggers a check for the expected ID. A conflict can still cause a fresh rebuild. Node acceptance does not establish mining or valid token delivery. The developer's account of the lost award, the other issuer and the transaction history was not independently verified.
- **D-2.** Reviewed typed codes, bot commands, database outcome messages and code creation and unlink handling. The parser and card page checks do not prove a live webhook, approval delivery or the cause of the earlier failure.
- **D-3.** Share, clipboard fallback and QR use the same invite link. No referral award logic was added. The developer reports a successful QR decode. I verified display only. Attribution and native sharing remain unverified.
- **D-4.** Compared the actual previous and current split functions across 36,000 combinations of amounts, rates, merchant minimums and recipient choices. All produced equal splits. At 10% with no higher merchant minimum and an eligible saved cause, 0.23 TSD goes fully to the store. At 0.50 TSD the shares are 0.45, 0.04 and 0.01. This supports the explanation without proving the original invoice settings.
- No production reads, live sends, resets, bot messages or deployments were performed. POP-001, POP-002, GIVE-001 and GIVE-002 remain closed for their original cases. GIVE-003 concerns newly added displays. Prior staging and payment-policy conditions remain outstanding where unverified.

## Release order

1. Address both findings and resubmit with responses by ID. Confirm the stale-device checkout policy. The owner makes the merge decision.
2. Before any recovery, establish whether the prior award was already reissued. Reconcile the full transaction ID, award record, intended recipient and token ledger. Avoid using a hash prefix alone or treating an explorer miss as proof. Check for other pending awards before running a batch. Verify the hourly timer, PostgREST selection and overlapping workers, and coordinate other systems issuing from the same wallet.
3. In a controlled environment verify two successive grants through the actual node and confirm both token credits. Check refusal and uncertain results without a second submission. Test real Telegram link, approval and unlink, native sharing and QR destination, and eligible Give checkout below and at the threshold with register settlement. The owner reports sign-in and Maps working. This review did not repeat those checks.
