# POP Wallet TSD receiving review • dcd8943

**Changes requested.** Hold merge and deposits through this version. The wallet can instruct a member to send USDC on a network absent from the bridge reply.

Reviewed `blockchainmint1/pop-wallet` on `feat/tsd-receiving` at `dcd89435e5a7bdadd510eda7baab7330096b0da7`. [Comparison with main](https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...dcd89435e5a7bdadd510eda7baab7330096b0da7) · [Updated handoff](https://github.com/blockchainmint1/pop-wallet/blob/a3a4b2e090b0f77ab3ec1c0441a17fb2ace7e95b/docs/handoffs/pop-wallet_dcd8943.md)

The merge base is `61862d0db83a3a529f18f11ae1053d79694e0f43`. Later branch changes are handoff documents only. Nine files cover the receiving protocol, wallet panel, guides, tests and documentation. No dependency or migration changes. The existing server setting now supplies the receiving credential for cryptopop-wallet. The separate award branch and its prior findings are outside this review.

## TSD-001 · High · Open · Deposit instructions can disagree with supported networks

The [reply parser](https://github.com/blockchainmint1/pop-wallet/blob/dcd89435e5a7bdadd510eda7baab7330096b0da7/src/lib/tsd-receiving.ts#L69-L93) accepts a single Ethereum network. Both [provider guides](https://github.com/blockchainmint1/pop-wallet/blob/dcd89435e5a7bdadd510eda7baab7330096b0da7/src/components/wallet/bridge-topup-sheet.tsx#L252-L292) still instruct members to send on Base. The guide filter checks the coin alone. Even with both networks enabled, the warning that another network will go unseen contradicts the panel. Separately, the [panel](https://github.com/blockchainmint1/pop-wallet/blob/dcd89435e5a7bdadd510eda7baab7330096b0da7/src/components/wallet/auto-topup-panel.tsx#L58-L70) prints a free-text label without checking it against the chain. A transfer following the wrong instruction may go uncredited.

**Independent reproduction.** The parser accepted an Ethereum-only fixture. I rendered the real sheet with an Ethereum-only panel stand-in and mocked wallet and sheet dependencies. Both Base guides were present. A second parser check accepted Ethereum labeled Base. Both supplemental assertions failed. These are simulated replies. I have no evidence of a live misdirected deposit.

**Acceptance.** Derive display names from the chain ID. Share the current wallet’s confirmed networks with the guides. Give no unconditional send instructions until support is known. Hide incompatible guides or adapt their steps. Test Ethereum only, Base only, both, inconsistent labels, lookup failure and wallet changes. All visible guidance must agree with the confirmed networks.

## TSD-002 · Low · Open · Progress and retry instructions overpromise

The [last guide step](https://github.com/blockchainmint1/pop-wallet/blob/dcd89435e5a7bdadd510eda7baab7330096b0da7/src/components/wallet/bridge-topup-sheet.tsx#L285-L292) promises progress on this screen. The order list depends on the older popup connection. The new receiving panel never populates it. The [rate-limit message](https://github.com/blockchainmint1/pop-wallet/blob/dcd89435e5a7bdadd510eda7baab7330096b0da7/src/lib/tsd-receiving.ts#L111) also suggests a one-minute retry even for the daily limit reported in the handoff. Members could mistake missing progress for a failed transfer.

**Acceptance.** Direct members to an actual way to check receipt, or provide progress for the new flow. Advise against repeating a transfer while awaiting credit. Use neutral retry wording when the bridge supplies no reset time. Verify the guide and both limit scenarios.

## Evidence and limits

- TypeScript and production build passed. The default run passed 624 tests and skipped 25 browser tests. The receiving suite passed separately. I traced nonce retrieval, wallet approval, destination matching, per-wallet memory storage, QR and copy. No live registration, actual deposit or browser suite was run by the auditor.
- The owner reports a successful standalone nonce request. That supports credential compatibility only. The developer reports simulated browser results. Neither establishes live registration, network availability or TSD delivery.
- The five older files are outside the new panel path. The old /sso-tsd route remains registered. Remove the old flow in a separate cleanup after checking remaining callers and regenerating the route tree. Keep the current review reproducible.

## Release order

1. Correct the network guidance and status copy, add regression tests and submit the new SHA. No database migration is needed for this branch.
2. After re-review and owner approval, verify registration without Honest Money sign-in. Check the destination, supported networks, address, QR and clipboard against the bridge. Repeat after reopening and switching wallets.
3. Only then make one controlled USDC deposit on a confirmed network within the displayed limits. Verify the expected TSD credit after fees before wider rollout. If credit is missing, reconcile the first transfer before sending more.
