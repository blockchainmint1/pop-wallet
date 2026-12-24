# POP Wallet re-review • 7afe7ab

**Conditional approval** for `blockchainmint1/pop-wallet` on `fix/pop-grant-broadcast` at `7afe7ab4fa43a75f3f36bcf532e9f436008298c9`. Both findings from the [initial review](pop-wallet_461b7f5.md) are closed for the reported cases. The owner decides whether to merge. This verdict does not authorize a resend.

Reviewed the [revision](https://github.com/blockchainmint1/pop-wallet/compare/461b7f59431f6efb1c9e4116ec049d75b6093ab4...7afe7ab4fa43a75f3f36bcf532e9f436008298c9) against the previous findings and [handoff](https://github.com/blockchainmint1/pop-wallet/blob/70b65a8becb25384dba2bd4a85e6c79c1eeee14f/docs/handoffs/pop-wallet_7afe7ab.md). The [full branch comparison](https://github.com/blockchainmint1/pop-wallet/compare/5bf9d562686dfa81fb6352e92d9dd6c336cf0de8...7afe7ab4fa43a75f3f36bcf532e9f436008298c9) starts at main, `5bf9d562686dfa81fb6352e92d9dd6c336cf0de8`. The handoff tip adds only documentation. No new dependencies or migrations in this revision. Telegram and referral implementation are unchanged.

## POP-003 · Medium · Closed

An unrelated transaction ID could make the award record misleading and complicate recovery. [Grant broadcast](https://github.com/blockchainmint1/pop-wallet/blob/7afe7ab4fa43a75f3f36bcf532e9f436008298c9/src/lib/grant-broadcast.ts#L57-L71) now returns the locally computed ID on a match. A mismatch triggers one lookup for that ID on the same node. If present, only that ID is recorded. If absent, the award has no transaction ID and a broadcast failure excludes it from automatic resend. No second submission or alternate route was used in these cases.

I ran the revised sender and award tests against 461b7f5. Four failed and 29 passed. All four now pass, covering both lookup outcomes at both layers. A separate mismatched-ID check also passed. These tests use stand-ins. They establish neither token delivery nor the status of the historical award.

## GIVE-003 · Medium · Closed

A stale phone copy could look like confirmed giving, while a failed lookup without a copy could look like a confirmed empty choice. The [tile](https://github.com/blockchainmint1/pop-wallet/blob/7afe7ab4fa43a75f3f36bcf532e9f436008298c9/src/lib/give/selection.ts#L38-L62) now requires a confirmed listed choice for a tick. [Checkout](https://github.com/blockchainmint1/pop-wallet/blob/7afe7ab4fa43a75f3f36bcf532e9f436008298c9/src/lib/give/split-rule.ts#L83-L101) identifies an unconfirmed cached split and explains full payment to the store when the choice cannot be checked and no copy exists.

[State tests](https://github.com/blockchainmint1/pop-wallet/blob/7afe7ab4fa43a75f3f36bcf532e9f436008298c9/src/lib/give/give-persistence.test.ts#L179-L260) passed for active, empty, failed with and without cache, second-device clearing and retry. I verified the failed lookup with a cached choice in mocked Chromium. The tile had no tick and the referral QR opened. The developer reports four browser states. I did not independently drive all four or checkout.

**Policy consequence.** A cause cleared elsewhere can still receive a share while this phone cannot refresh. The [confirmation step](https://github.com/blockchainmint1/pop-wallet/blob/7afe7ab4fa43a75f3f36bcf532e9f436008298c9/src/components/wallet/nectarpay-sheet.tsx#L337-L343) requires review again for a changed split. A change in confirmation status alone does not trigger another review if the payment is identical. A lookup that first fails on final confirmation can therefore leave the original review wording in place.

## Independent checks and limits

TypeScript and production build passed. Vitest passed 563 tests and skipped 25. Three supplemental checks passed, including the browser and sender checks above and a comparison of 36,000 split calculations against main with no differences. POP-001, POP-002, GIVE-001 and GIVE-002 remain closed for their original cases. No production access, live payments, bot changes, resets or deployment.

## Release order and outstanding checks

1. Owner to confirm the cached-choice policy, including the confirmation transition above, before merge. Exercise checkout in a browser with a lookup failure at review and again at confirmation.
2. In staging verify the issuer configuration, hourly timer, PostgREST catch-up selection and concurrent workers. Coordinate other issuers. Verify two successive grants and actual token credits through the intended node, plus refusal and uncertain outcomes without duplicate submission.
3. Keep the missing 1 POP on hold. Before any recovery reconcile the complete transaction ID, award row, recipient, ledger and any prior reissue. A partial hash or missing explorer result is insufficient. Check pending awards before any batch.
4. During controlled rollout verify Telegram webhook destination, link, approval and unlink, phone sharing and QR destination. Test eligible Give checkout below and at the minimum and verify register settlement and recipient credits.
