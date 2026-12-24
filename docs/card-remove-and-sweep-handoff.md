# CryptoPOP Wallet — card "Lost/Remove" and full pocket move-back (auditor handoff, revision 3)

- **Date:** 2026-12-24
- **Branch:** `feat/card-remove-and-sweep`, now merged up to main `8f8baff`
- **Code commit for this review:** `76c69c6` (revision 2 was `07e21ef`, revision 1 was `c97b62e`)
- **Responds to:** "POP Wallet — Four-branch release review" (round 2), which asked for one correction and one message change on `07e21ef`
- **Status:** both round 2 items addressed. Type-checked, tested, production build passes, real page driven in a browser. **Not merged to main, not deployed, not run against the live chain.**

## Round 2: what was asked and what changed

### 1. Lost/Remove pressed again could remove a card that Check now keeps

**Reproduced** on `07e21ef` before changing anything: transfer recorded more than 20 minutes ago, pocket reads empty and settled, transfer lookup answers "missing". `reconcile` (Check now) returned `not-found` and kept the card; `beginRemoval` (Lost/Remove) returned `removed` and shut the card down.

**Cause.** `beginRemoval` shut the card down whenever the pocket read empty and settled. It did not ask where a recorded transfer stood once the 20-minute wait was over.

**Fix** (`src/lib/wallet/card-removal.ts`, `beginRemoval`). With a transfer on record and an empty, settled pocket, `beginRemoval` now returns `reconcile`'s answer, as `moveBack` already did. `reconcile` is the only place that decides a recorded transfer is accounted for. A card with nothing on record and an empty pocket is still removed at once. `forceRemove` ("Remove anyway") is unchanged and remains the only way to remove a card whose transfer is unaccounted for.

**Tests** (`card-removal.test.ts`, "Lost/Remove pressed again while a transfer is on record"):

- the reviewer's case: both actions return the same `not-found`, nothing is shut down, the record and the wish to remove are kept;
- three rounds of Lost/Remove, Move back, Send again and Check now in turn: never removed, nothing broadcast a second time;
- the lookup recovers: the card is removed normally, from either button;
- the override still removes it, and only the override;
- still confirming: pressing again waits;
- nothing on record and already empty: removed at once.

The reviewer's own `retry-audit.test.ts` was not among the files received, so the case was rebuilt from the report's description. Please run the original against this commit.

**In the browser** (`e2e/card-page.browser.test.ts`). The suite now runs twice from a fresh browser. The second run confirms the transfer, makes the lookup answer "missing", ages the saved record past 20 minutes, reloads, and presses Lost/Remove: the card stays listed, no shut-down call is made, nothing is sent again. When the lookup recovers the card is removed. The page also re-checks on a 30-second timer, so in that last step either the button or the timer may do the removing; the button's own path is fixed without a timer in the unit tests above.

### 2. TSD under a cent was not mentioned when no transfer was needed

**Fix.** The `removed` outcome now always carries `tsdResidual`: from the pocket reading at removal, or from the recorded transfer when the override is used. The wording moved from the page into `src/lib/wallet/card-removal-text.ts` (`removedText`) so it can be tested, and every removal message on the page uses it: `"Coffee card" removed. 0.004 TSD was too small to send and was left in the card's pocket.`

**Tests** ("TSD under a cent that cannot be sent is always reported at removal"): no transfer needed; transfer needed (1.001 TSD sends 1, reports 0.001); nothing left (no extra sentence); override.

### 3. Merged up to main

Main now contains the back-to-back tap fix and the Seeds top-up. This branch has main merged in. The one overlap, the option list of `buildUnsignedSend` in `send.server.ts`, keeps both options (`known`, `sweepTxc`) and the wider return type, the resolution the round 2 review also used.

### Verification at `76c69c6`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 36 files, 336 tests pass; the browser file is skipped by default |
| Browser suite (`CARD_PAGE_URL` set, local server, simulated chain) | 9 pass across the two runs, three times in a row |
| `vite build` (node-server preset) | succeeds; no test code in the output |
| ESLint on touched files | no findings other than the repository's existing formatting rule |
| Trial merge with `fix/give-program-wallet` | no overlap |
| Trial merge with `feat/card-funding-split` | the same option-list overlap in `send.server.ts`; keep all three options (`known`, `txcParts`, `sweepTxc`) |

### Observed, not changed

In the reviewer's case the panel reads "The network has no record of this transfer after 20 minutes, so the funds should still be in the pocket" and offers "Send again", while the pocket reads empty. "Send again" finds nothing to send and returns the same panel. The owner's ways forward are to wait for the lookup to recover or to use "Remove anyway". The wording could be made more exact for an empty pocket; it was left as reviewed.

---

The sections below are revision 2, unchanged except where round 2 superseded them.

## What the feature does

"Move back" returns everything in a card's pocket (TSD and the leftover TXC fee balance) to the owner's main address. "Lost/Remove" turns the card off, does the same, and takes the card off the list once the funds are confirmed home.

## Findings and what was done

| # | Finding (severity) | Fix | Where | Proof |
| --- | --- | --- | --- | --- |
| 1 | Removal could hide funds after broadcast (High) | A card is shut down only after its transfer is **confirmed in a block** and a **fresh balance read** shows the pocket empty with nothing still confirming. A broadcast is never treated as arrival. Until then the card stays listed and turned off. | `src/lib/wallet/card-removal.ts` | `card-removal.test.ts`, groups "Lost/Remove", "a pending transfer is never duplicated", "when the TSD does not arrive" |
| 2 | One transaction could leave TXC behind when a pocket holds more than 100 coins (High) | The 100-input limit is unchanged. The builder now reports `remainingInputs`; the page shows what is left and offers the next batch, repeating until only uneconomic dust remains. A partial batch is reported as "more coins", never as complete. | `send.server.ts`, `card-removal.ts` | 99 / 100 / 101 / 201-coin cases at builder level and end to end |
| 3 | A mixed TSD and TXC transfer could be refused on the device for rounding (Medium) | The exactness check now applies to the figure the device actually reads: the TXC riding with a TSD send (output minus 10,000 sat), or the whole output for a plain TXC send. Up to 63 sat are added to the fee when needed. | `send-sweep.ts` `sweepRecipientSats(inputSats, feeSats, asset)` | The 15,000,000,006 sat case signs; 20,000 random sizes |
| 4 | TSD with a fraction of a cent could not be moved (Conditional) | TSD is sent in whole cents. A smaller fraction stays in the pocket and is shown to the owner. The on-device rule (two decimals at most) is unchanged. | `send-sweep.ts` `sweepableTsd` | 1.001 → sends 1.00, reports 0.001 |
| 5 | Success message understated the TXC received (Low) | Messages show the full TXC output and the network fee. | `nfc-page.tsx`, `send-sweep.ts` `formatTxc` | browser run, screenshot text |

The auditor's three probes (`audit-probe.test.ts`) are kept, turned around to assert the agreed behaviour, in `src/lib/send-sweep.server.test.ts` under "release review probes".

## How removal now works

All decisions are in `src/lib/wallet/card-removal.ts`, with the network, signer, server and storage passed in. The page (`nfc-page.tsx`) only displays the outcome and offers the one next action.

1. **Turn the card off** on the server. If this fails, nothing else happens.
2. **Record the wish to remove** on the device.
3. **Read the balance fresh.** Unreadable balance → stop, card stays.
4. **Build, check on-device, sign with the pocket key, broadcast** one transfer to the owner's own main address. The destination is never taken from input: it is the wallet's own address.
5. **Record the transfer** (id, amounts, fee, whether coins remain) on the device.
6. **Wait.** On page load and every 30 seconds the page checks each recorded transfer. Checking never sends anything.
7. **Only when confirmed**, read the balance again:
   - empty and settled → shut the card down, forget the record;
   - TXC remains → "more coins", owner sends the next batch;
   - TSD remains with fee money → "TSD left" (says so if the token layer refused the transfer);
   - TSD remains without fee money → "needs fee", with a button that sends 0.01 TXC from the main wallet after approval;
   - anything unreadable → "unknown", card stays.

States the owner can see: on its way, still confirming, can't be checked, not found on the network, more coins, TSD left, needs fee, final step failed. Each has one action.

**Never duplicated.** No transfer is sent from a pocket while an earlier one is pending, cannot be checked, or has been missing for less than 20 minutes (`MISSING_GRACE_MS`). After that the owner may send again; the retry spends the same coins, so the two cannot both arrive.

**Override.** "Remove anyway" is a separate button with its own confirmation showing the pocket's balance, derivation path and address. It is the only path that removes a card that is funded or unverified (`forceRemove`).

**Keep card.** Cancels the wish to remove; a transfer already sent still completes and is reported as a plain move-back.

## Design decisions to review

- **Where the pending state lives: on the device, backed by chain checks.** No database change. `devicePendingStore` keeps, per wallet address, the last transfer per card and the list of cards being removed, in `localStorage` under `cryptopop.nfc.cardRemoval.v1.<address>`. It holds transaction ids, public amounts and card ids; no keys. Entries are shape-checked on read; unreadable data counts as empty.
  - Consequence: another device shows the card listed and turned off, without the progress panel. Pressing Lost/Remove there is safe: with a transfer still confirming the pocket reads "still confirming"; once confirmed and empty the card is removed.
  - Consequence: if storage is cleared mid-removal the card simply stays listed and turned off.
- **The server-held card key is deleted only at final removal**, not at the first press. Between the two the card is turned off, and the tap endpoint refuses a card that is off. This is the trade-off for being able to finish the transfer and keep the card visible; revision 1 had the same order.
- **New public server lookup `getTransferStatus`** (`chain-public.functions.ts` → `transfer-status.server.ts`): input is a 64-hex transaction id and a flag; output is confirmed / pending / missing / unknown plus the token layer's verdict. It reads the explorer's `GET /tx/:id` (which answers 404 for an unknown id; the `/status` variant answers "unconfirmed" for anything and is not used) and, for a confirmed token transfer, `omni_gettransaction` on the node. An explorer error is "unknown", never "missing". It takes no secrets and returns only public chain data.
- **`getAddressChainSummary` gains `txcPendingTxs`** (the explorer's count of unconfirmed transactions touching the address), used to tell "empty" from "empty but something is still confirming".

## Files

| File | Change |
| --- | --- |
| `src/lib/wallet/card-removal.ts` (new) | The removal and move-back rules, the outcome states, the in-memory and on-device stores. |
| `src/lib/send-sweep.ts` | Asset-aware rounding, `sweepableTsd`, `formatTxc`, shared fee-shortfall messages. |
| `src/lib/send.server.ts` | `sweepTxc` returns `remainingInputs`; uses the shared rounding rule and message. Ordinary sends unchanged (regression test). |
| `src/lib/send.functions.ts` | `prepareSend` passes `sweepTxc` through and returns `recipientSats`, `remainingInputs`. |
| `src/lib/chain-public.functions.ts`, `src/lib/transfer-status.server.ts` (new) | `getTransferStatus`, `txcPendingTxs`. |
| `src/lib/wallet/nfc-cards.ts` | `signPocketSend` intent type accepts the existing optional `txcAmount`. No logic change. |
| `src/components/nfc/nfc-page.tsx` | Uses the module; per-card status panel; "Remove anyway"; button "Lost/Remove". |
| `src/lib/test-support/fake-chain.ts` (new, tests only) | A pretend chain serving the real builder and the removal rules. Verified absent from the production build output. |
| `.github/workflows/wallet-tests.yml` | Adds the production build to CI. |
| `AGENTS.md` | Rule rewritten for the confirmed-before-removal model. |

**Not changed:** the on-device transaction checker (`validateSend`, `tsdScript`, fee caps, 100-input limit), key derivation, the tap-to-pay endpoint, the card server functions (`nfcUpdateCard`, `nfcKillCard`), the database.

## Verification performed at `07e21ef`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 33 files, 306 tests pass; 4 browser tests skipped by default |
| `vite build` (node-server preset) | succeeds; no test code or test phrase in the output |
| ESLint on touched files | no findings other than the repository's existing formatting rule |
| Browser run, `CARD_PAGE_URL=… vitest run e2e/card-page.browser.test.ts` | 4 of 4 pass |

New and changed tests:

- `src/lib/wallet/card-removal.test.ts` — 33 scenarios, each run with the **real builder, real on-device check and real pocket signer** against the pretend chain: enabled and already-off cards; failed turn-off; empty pocket; fee dust; dust still confirming; unreadable balance; refused broadcast then retry; failed final removal then retry; status unavailable; no duplicate while pending or unknown; transfer dropped by the network, within and after the grace period; resume after reload from the on-device record; damaged and missing storage; 99 / 100 / 101 / 201 coins; interruption between batches; token layer rejection; TSD with no fee money and the top-up path; sub-cent TSD; the rounding case; TXC only; Move back; Lost/Remove during a Move back; Keep card; Remove anyway.
- `src/lib/send-sweep.test.ts` (22) and `src/lib/send-sweep.server.test.ts` (13) — rounding, cents, formatting, builder limits, the three former probes.
- `src/lib/transfer-status.server.test.ts` (6) — confirmed, pending, missing, explorer errors, token-layer verdicts.
- `e2e/card-page.browser.test.ts` (4, opt-in) — the real card page in Chromium: card shown; Lost/Remove turns it off, sends, and keeps it listed; a reload keeps the waiting state with no second send; after confirmation "Check now" removes it. Server calls are answered by the test; requests to any other host are blocked. It needs a running dev server and a Playwright Chromium, which are not project dependencies, so it does not run in CI.

## Not verified, and known limits

- **Nothing has run against the live chain, the live explorer or the production server.** In particular, the explorer's `mempool_stats.tx_count` and 404 behaviour, and the node's `omni_gettransaction` reply for an accepted and a rejected transfer, are implemented from their documented shapes and exercised only through stand-ins. A manual pass on a test wallet is still needed: a normal card; an empty card; a card with TSD and no TXC; a pocket with more than 100 coins if one can be made.
- The browser test covers the main removal path only. The other states are covered at module level, not through the page.
- Not tested on iOS Safari or in the installed app.
- While a removal is waiting, the Fund and Move back buttons remain available. Move back reports the transfer already on its way; funding a card that is being removed would make it report "more coins" or "TSD left" rather than lose anything.
- "Keep card" leaves the card turned off; the owner turns it back on with the switch.
- TSD under one cent stays in the pocket indefinitely. It remains the owner's and is reachable from the seed at the pocket path.
- The explorer is the single source for "confirmed". A wrong answer from it could remove a card early; the balance re-read (explorer for TXC, node for TSD) is the second check.

## Acceptance criteria offered for re-review

1. No path other than `forceRemove` calls `kill` unless the last status read was "confirmed" (or no transfer was ever needed) and the last balance read was empty and settled.
2. No path broadcasts while a recorded transfer is pending, unknown, or missing inside the grace period.
3. Every transaction is validated on the device against an intent whose destination is the wallet's own address.
4. A pocket with more than 100 coins is never reported as emptied after one batch.
5. The 15,000,000,006 sat case and the 1.001 TSD case complete.
