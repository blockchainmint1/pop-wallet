# Review handoffs

One file per submission for review. The file name carries the implementation commit the auditor should review.
Audit reports are published by the auditor on the `auditor/reports` branch under `docs/audits/`.

| Submission | Branch | Commit to review | Base | Status |
|---|---|---|---|---|
| [pop-wallet_e704ba3.md](pop-wallet_e704ba3.md) | `fix/nfc-wallet-telegram-migration` | `e704ba39c17bff45eb9d684e34095dbb9591de0f` | `main` `57611bf` | Awaiting review. Migration `0024` records the existing `nfc_wallet_telegram` table; no application code. Not merged, not applied |
| [release_41f639e.md](release_41f639e.md) | `release/tsd-receiving-and-award-guard` | `41f639e583b0f170d96126adc79dae053564599f` | `main` `61862d0` | Release handoff: `5e46067` and `8dee42d` combined, no new code. Merged into `main` on 2026-12-25 with the owner's approval ("Merge both branches"). Rehearsed on a copy of the production awards, then deployed and migrated on 2026-12-25; production matches the rehearsal (see the release record in the handoff). Conditional approval of the combined release (`docs/audits/pop-wallet_41f639e.md` on `auditor/reports`, published at `b54531f`): no new code finding. Still open, all operational: test-restore of the backup, one observed hourly recovery run, live receiving registration and first deposit |
| [pop-wallet_8dee42d.md](pop-wallet_8dee42d.md) | `feat/tsd-receiving` | `8dee42d4723602ca39b1406e09e4727519989c2d` | `main` `61862d0` | Conditional approval (`docs/audits/pop-wallet_8dee42d.md` on `auditor/reports`). TSD-001 and TSD-002 closed. Live registration and one small deposit to be verified after deploy |
| [pop-wallet_f374a17.md](pop-wallet_f374a17.md) | `feat/tsd-receiving` | `f374a17ae8683ba11d5cad770107c7a242810ce9` | `main` `61862d0` | Changes requested (`docs/audits/pop-wallet_f374a17.md` on `auditor/reports`): TSD-001 and TSD-002 open; old sign-in cleanup complete |
| [pop-wallet_dcd8943.md](pop-wallet_dcd8943.md) | `feat/tsd-receiving` | `dcd89435e5a7bdadd510eda7baab7330096b0da7` | `main` `61862d0` | Changes requested (`docs/audits/pop-wallet_dcd8943.md`): TSD-001 and TSD-002 open. Superseded by `f374a17` |
| [pop-wallet_5e46067.md](pop-wallet_5e46067.md) | `fix/award-tx-unique` | `5e46067ec33d4ccb3a6a34cbc653ba9ef9756d10` | `main` `61862d0` | Conditional approval (`docs/audits/pop-wallet_5e46067.md` on `auditor/reports`). POP-006 closed. Rehearsal on a protected copy required before production |
| [pop-wallet_169b6b7.md](pop-wallet_169b6b7.md) | `fix/award-tx-unique` | `169b6b75f1569b4c0e7155c59926c6febaddcb22` | `main` `61862d0` | Changes requested (`docs/audits/pop-wallet_169b6b7.md` on `auditor/reports`): POP-004 and POP-005 closed; POP-006 open |
| [pop-wallet_4e18d1c.md](pop-wallet_4e18d1c.md) | `fix/award-tx-unique` | `4e18d1cc6c3e4cdf372da92b708ef683f0a4e08b` | `main` `61862d0` | Changes requested: POP-004 and POP-005 open; REF-001 closed |
| [pop-wallet_2545b81.md](pop-wallet_2545b81.md) | `feat/refer-live` | `2545b8139f8375564fb772a5e809019702800d7d` | `main` `31f963e` | Conditional approval (`docs/audits/pop-wallet_2545b81.md` on `auditor/reports`). REF-001 (Low) open, to be fixed separately. Merged to `main` 2026-12-25 |
| [pop-wallet_7afe7ab.md](pop-wallet_7afe7ab.md) | `fix/pop-grant-broadcast` | `7afe7ab4fa43a75f3f36bcf532e9f436008298c9` | `main` `5bf9d56` | Conditional approval (`docs/audits/pop-wallet_7afe7ab.md` on `auditor/reports`). POP-003 and GIVE-003 closed. Cached Give policy accepted by the owner; rollout conditions open; missing 1 POP on hold |
| [pop-wallet_461b7f5.md](pop-wallet_461b7f5.md) | `fix/pop-grant-broadcast` | `461b7f59431f6efb1c9e4116ec049d75b6093ab4` | `main` `5bf9d56` | Changes requested: POP-003 and GIVE-003 open |
| [pop-wallet_2d04d16.md](pop-wallet_2d04d16.md) | `fix/loose-ends-dec24` | `2d04d1651f4d880bd7033d83be9081aaf33ff48f` | `main` `2af9d16` | Conditional approval (`docs/audits/pop-wallet_2d04d16.md` on `auditor/reports`). All four findings closed. Checkout policy accepted by the owner; deployment conditions open |
| [pop-wallet_91f9065.md](pop-wallet_91f9065.md) | `fix/loose-ends-dec24` | `91f906595ffdcf7d177f6a6f7a74fcf336369740` | `main` `2af9d16` | Changes requested: GIVE-001 closed, GIVE-002 open |
| [pop-wallet_fec492f.md](pop-wallet_fec492f.md) | `fix/loose-ends-dec24` | `fec492fc4f88e6fb002ab4baed799deb8a298038` | `main` `2af9d16` | Changes requested: POP-001 and POP-002 closed, GIVE-001 open |
| [pop-wallet_9f1ef53.md](pop-wallet_9f1ef53.md) | `fix/loose-ends-dec24` | `9f1ef539ec03c8e364c38153aab0e554647c148b` | `main` `2af9d16` | Changes requested (POP-001, POP-002, GIVE-001) |

Detail documents referred to by the submission: [give-choose-and-fund-ux.md](give-choose-and-fund-ux.md),
[loose-ends-dec24.md](loose-ends-dec24.md). Handoffs from before 24 Dec 2026 are in `docs/` (`*-handoff.md`).
