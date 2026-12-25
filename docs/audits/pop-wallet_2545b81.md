# POP Wallet Refer card review • 2545b81

**Conditional approval** for `blockchainmint1/pop-wallet` on `feat/refer-live` at `2545b8139f8375564fb772a5e809019702800d7d`. The card correctly gates sharing on an Honest Money link. The wallet cannot establish whether Honest Money credits the referrer.

[Comparison with main](https://github.com/blockchainmint1/pop-wallet/compare/31f963ea32aef5c9f402b87b4a9395f403bfed06...2545b8139f8375564fb772a5e809019702800d7d) · [Handoff](https://github.com/blockchainmint1/pop-wallet/blob/f8338d80c10c12f0112998021a1d0ba19061aec6/docs/handoffs/pop-wallet_2545b81.md) · [Prior review](pop-wallet_7afe7ab.md)

The direct parent is main at `31f963ea32aef5c9f402b87b4a9395f403bfed06`, including 7afe7ab. The three changed files cover the state helper, tests and leaderboard. No dependency, migration, payment or award logic changed. The subsequent handoff commit changes only documentation.

## REF-001 · Low · Open · Page description implies referral POP

The [leaderboard description](https://github.com/blockchainmint1/pop-wallet/blob/2545b8139f8375564fb772a5e809019702800d7d/src/routes/leaderboard.tsx#L41-L54) still lists referrals among ways to earn POP. That text ships in the production build and could appear in search previews. Members may expect a POP payment when the [card](https://github.com/blockchainmint1/pop-wallet/blob/2545b8139f8375564fb772a5e809019702800d7d/src/routes/leaderboard.tsx#L518-L543) assigns credit to Honest Money. This wording predates the change.

**Acceptance.** Describe the invitation separately from POP earnings unless the reward is verified. Check the rendered description for /leaderboard. Suggested copy is “View your POP rank and points history, earn POP at events and shops, and invite friends through Honest Money.”

The [25 POP catalog entry](https://github.com/blockchainmint1/pop-wallet/blob/2545b8139f8375564fb772a5e809019702800d7d/src/components/wallet-home.tsx#L80-L85) is in an unused component. I found no WalletHome consumer or “Brought a friend” string in the production output. Remove or update it before reusing that component.

## Independent checks

- TypeScript and production build passed. Vitest passed 567 tests in 54 files, including four new state tests. The default run skipped 25 browser tests.
- A separate local Chromium check used simulated account and affiliate responses. Signed out, the sign-in button appeared without On or QR. Signed in without a link, retry became available. Retrying with a fixture link displayed On and the expected URL, and opened the QR graphic.
- The [query](https://github.com/blockchainmint1/pop-wallet/blob/2545b8139f8375564fb772a5e809019702800d7d/src/routes/leaderboard.tsx#L120-L131) uses account and member identifiers. The [profile lookup](https://github.com/blockchainmint1/pop-wallet/blob/2545b8139f8375564fb772a5e809019702800d7d/src/lib/hme-affiliate.server.ts#L4-L25) checks the returned member before constructing the link. Copy, Share and QR use the same URL. The wallet-address fallback is gone.
- No real sign-in, native share, QR decoding, external attribution, production database or chain checks were performed. The handoff reports prior phone and merchant success and successive grants based on transaction payloads. Token ledger reconciliation remains separate. Prior POP-003 and GIVE-003 closures stand. Telegram linking remains unresolved.

## Release order

1. Owner to confirm the sign-in requirement and address REF-001 before public promotion. Review any new implementation SHA separately. No database step is needed for this change.
2. With a controlled account, check the shared and scanned links reach the wallet and confirm a qualifying signup is attributed and credited to the correct referrer in Honest Money. If credit cannot be confirmed, limit the wording to sharing an invitation.
3. Independently keep the earlier 1 POP resend on hold. Reconcile the full award record, any replacement and the recipient ledger before recovery. This change requires no reset or Telegram action.
