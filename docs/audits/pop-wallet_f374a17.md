# POP Wallet TSD receiving re-review • f374a17

**Changes requested.** The sign-in cleanup is complete. Both findings from the [initial report](pop-wallet_dcd8943.md) remain open. Hold merge and deposits through this version.

Reviewed `blockchainmint1/pop-wallet` on `feat/tsd-receiving` at `f374a17ae8683ba11d5cad770107c7a242810ce9`. [Full comparison with main](https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...f374a17ae8683ba11d5cad770107c7a242810ce9) · [Revision](https://github.com/blockchainmint1/pop-wallet/compare/dcd89435e5a7bdadd510eda7baab7330096b0da7...f374a17ae8683ba11d5cad770107c7a242810ce9) · [Handoff](https://github.com/blockchainmint1/pop-wallet/blob/f4128aebf273c12d367f73dd4e6a9304ec14c126/docs/handoffs/pop-wallet_f374a17.md)

The merge base is `61862d0db83a3a529f18f11ae1053d79694e0f43`. Later commits are documentation only. No new package or migration. The existing bridge setting is reused for cryptopop-wallet. The handoff supersedes the earlier submission. The earlier report remains published at 4673577.

## TSD-001 · High · Open · Guides still recommend an unsupported network

The [guides](https://github.com/blockchainmint1/pop-wallet/blob/f374a17ae8683ba11d5cad770107c7a242810ce9/src/components/wallet/bridge-topup-sheet.tsx#L252-L292), [parser](https://github.com/blockchainmint1/pop-wallet/blob/f374a17ae8683ba11d5cad770107c7a242810ce9/src/lib/tsd-receiving.ts#L68-L93) and [address display](https://github.com/blockchainmint1/pop-wallet/blob/f374a17ae8683ba11d5cad770107c7a242810ce9/src/components/wallet/auto-topup-panel.tsx#L58-L70) are unchanged. Both prior supplemental checks failed again. The real sheet rendered Coinbase and MetaMask Base guides with an Ethereum-only panel stand-in. The parser accepted Ethereum labeled Base. Following those instructions could leave a deposit uncredited. No live loss was observed.

**Acceptance.** Derive names from chain IDs and restrict every guide to networks confirmed for the current wallet. Test no reply, failure, each network alone, both together, conflicting labels and a wallet change. No guide should direct a transfer before support is known.

## TSD-002 · Low · Open · Progress and wait advice remain inaccurate

The [guide](https://github.com/blockchainmint1/pop-wallet/blob/f374a17ae8683ba11d5cad770107c7a242810ce9/src/components/wallet/bridge-topup-sheet.tsx#L285-L292) promises on-screen progress that requires a separate popup connection. The [retry message](https://github.com/blockchainmint1/pop-wallet/blob/f374a17ae8683ba11d5cad770107c7a242810ce9/src/lib/tsd-receiving.ts#L111) assumes a minute even for the reported daily cap. Members could repeat a transfer unnecessarily.

**Acceptance.** Give a working receipt check, advise against sending again while awaiting credit and avoid a specific retry time without a known reset. Verify both limit scenarios and the receiving guide.

## Independent checks and release order

- All five obsolete files were removed and the generated route tree updated. TypeScript and production build passed. Vitest passed 615 tests and skipped 25 browser cases. The two supplemental failures were outside that suite.
- Prior browser and bridge compatibility checks are developer evidence. The reported live nonce check does not establish registration or delivery. I did not register an address, make a deposit or alter Honest Money settings.
- Fix both findings and resubmit. After review and owner approval, check registration, destination, QR, copied address, supported network and limits before one controlled deposit. Verify TSD credit after fees before wider rollout. Retire the obsolete return URL separately if still configured. The award branch is independent.
