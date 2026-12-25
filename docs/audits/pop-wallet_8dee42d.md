# POP Wallet TSD receiving re-review • 8dee42d

**Conditional approval** for `blockchainmint1/pop-wallet` on `feat/tsd-receiving` at `8dee42d4723602ca39b1406e09e4727519989c2d`. Both reported cases are closed. The owner can consider merging this implementation. Confirm live registration and credit before wider rollout.

[Comparison with main](https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...8dee42d4723602ca39b1406e09e4727519989c2d) · [Revision](https://github.com/blockchainmint1/pop-wallet/compare/f374a17ae8683ba11d5cad770107c7a242810ce9...8dee42d4723602ca39b1406e09e4727519989c2d) · [Handoff](https://github.com/blockchainmint1/pop-wallet/blob/86b11611f4077e00af7e0df448f2dfbaf5e9d7a1/docs/handoffs/pop-wallet_8dee42d.md) · [Prior report](pop-wallet_f374a17.md)

The merge base is `61862d0db83a3a529f18f11ae1053d79694e0f43`. The revision covers receiving rules, the panel, guides, refusal messages and tests. Later changes are documentation only. No new package, migration or secret name. The bridge must recognize cryptopop-wallet.

## TSD-001 · High · Closed

The [sheet](https://github.com/blockchainmint1/pop-wallet/blob/8dee42d4723602ca39b1406e09e4727519989c2d/src/components/wallet/bridge-topup-sheet.tsx#L164-L174) now supplies the same confirmed account to the panel and guides. The [network checks](https://github.com/blockchainmint1/pop-wallet/blob/8dee42d4723602ca39b1406e09e4727519989c2d/src/lib/tsd-receiving.ts#L181-L230) derive display names locally and reject a mismatched USDC contract. A previously selected guide must still match the current account. This resolves the risk of directing a transfer to an unsupported network in the reported cases.

I ran an additional rendered test with Ethereum as the sole network, a misleading Base label and a prior Coinbase selection. The deposit address remained visible, the network read Ethereum and no Base instructions appeared. Supplied cases passed for each chain, both together, wrong contracts, missing or failed replies and wallet changes. Ethereum alone has no step-by-step guide.

## TSD-002 · Low · Closed

The [shared guidance](https://github.com/blockchainmint1/pop-wallet/blob/8dee42d4723602ca39b1406e09e4727519989c2d/src/components/wallet/topup-guides.tsx#L79-L81) directs members to the home balance and cautions against sending twice. The [bridge limit](https://github.com/blockchainmint1/pop-wallet/blob/8dee42d4723602ca39b1406e09e4727519989c2d/src/lib/tsd-receiving.ts#L125-L144) no longer promises a reset time. The separate local one-minute limit retains accurate advice. The legacy popup progress list remains outside this receiving path.

## Evidence and release order

- TypeScript and production build passed. Vitest passed 631 tests and skipped 25 browser cases. Independent supplemental rendering used a simulated account hook. The browser walkthrough and live nonce response are handoff evidence. I did not register an address or transfer funds.
- The two current branch tips conflict only in docs/handoffs/README.md in a local merge preview. Preserve both histories and check the integrated result. This verdict covers the named commit.
- After owner approval, deploy the receiving change, verify the wallet destination, QR, clipboard, accepted networks, fee and limits, then reopen the address. Check switching wallets. Only then make one small USDC deposit within the stated limits and confirm the expected TSD credit after fees. Reconcile a delay before sending again. Monitor shared bridge quotas.
