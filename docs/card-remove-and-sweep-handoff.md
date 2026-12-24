# CryptoPOP Wallet — card "Lost/Remove" and full pocket move-back (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `feat/card-remove-and-sweep`, based on main `f7514d7`
- **Code commit:** see the commit that adds this file (hash is given in the developer's message alongside this document)
- **Status:** implemented, type-checked and unit-tested. Not merged, not deployed, not exercised in a browser against a live server.

## Why

1. The only way to take an NFC card off the Tap to Pay list was a button labelled "Lost". Owners who simply wanted a card gone (for example after the server's card encryption key changed and every card had to be linked again) did not recognise it as the remove action.
2. "Move back" returned a pocket's TSD but left its TXC fee balance behind, with no way in the app to recover it.
3. The old "Lost" flow shut the card down first and moved funds second. If the move failed, the card had already left the list, so its remaining funds could no longer be moved from the app (they stayed derivable from the owner's seed, but invisible).

## What changed

| File | Change |
| --- | --- |
| `src/lib/send-sweep.ts` (new) | Pure, shared rules for emptying an address. `sweepRecipientSats(inputSats, feeSats)`: everything except the fee, refused below the 10,000 sat minimum, lowered by up to 63 sat when the exact figure cannot be written as an eight-decimal coin amount (the shaved satoshis join the fee). `sweepIntent(asset, to, tsd, recipientSats)`: the exact payment the wallet then validates against. No keys, no network. |
| `src/lib/send.server.ts` | `buildUnsignedSend` gains opt-in `sweepTxc`. When set it spends every spendable coin of `from` (capped at 100 inputs, the validator's own limit), sets the recipient output to `inputs − fee` with no change output, and returns the figure as `recipientSats`. Fee formula and fee-rate source are unchanged. Without the flag the function behaves exactly as before (covered by a regression test). `recipientSats` is now returned for all sends. |
| `src/lib/send.functions.ts` | `prepareSend` accepts optional boolean `sweepTxc` and returns `recipientSats`. |
| `src/lib/wallet/nfc-cards.ts` | `signPocketSend`'s intent type accepts the existing optional `txcAmount` (already supported by `validateSend`). No logic change. |
| `src/components/nfc/nfc-page.tsx` | New `emptyPocket`: fresh balance read, one `sweepTxc` transaction (TSD with leftover TXC riding along, or TXC alone when no TSD), validated and signed on-device with the pocket key. "Move back" now uses it. Button "Lost" is now "Lost/Remove" with new confirm text; its order is: turn the card off, empty the pocket, then shut it down. If emptying fails the owner chooses between keeping the card listed (turned off) to retry, or removing it anyway with the pocket path shown. |
| `AGENTS.md` | One rule describing the above. |
| Tests (new) | `src/lib/send-sweep.test.ts` (15 tests) and `src/lib/send-sweep.server.test.ts` (5 tests, the real builder against a mocked chain). |

Not changed: `validateSend` and the rest of `transaction-policy.ts`, the kill/update/link server functions, the card pay endpoint, key custody, database schema.

## Security reasoning for the reviewer

- **The independent on-device check is unchanged and still decides.** The emptying transaction is validated by the existing `validateSend` before signing: every input must spend the pocket's own script (previous transactions are re-hashed), outputs may only be the token payload, one recipient output of the exact expected amount, and at most one change output back to the source, and the fee must be within the existing size-based and absolute caps.
- **The server-reported figure is not trusted for safety.** `recipientSats` only tells the wallet which exact amount to expect. The destination is fixed by the wallet (the owner's own main address from wallet state), so a dishonest or mistaken server can at worst (a) be refused when the built transaction does not match its own figure, or (b) leave value in the pocket as change, which is still the owner's. It cannot redirect funds or raise the fee beyond the existing cap. Tests cover a substituted recipient, a mismatched figure, a wrong TSD amount and an excessive fee.
- **`sweepTxc` on `prepareSend` adds no new authority.** `prepareSend` already builds unsigned transactions for any `from` address without authentication; an unsigned transaction is useless without the key. The flag changes coin selection and the recipient amount only.
- **Lost-card safety is preserved.** Turning a card off is the first step and needs no biometric approval (as before); the pay endpoint refuses disabled cards and `executePayment` re-checks `enabled` on a fresh row, so taps and pending Telegram approvals stop immediately. The final shut-down still deletes the server-held pocket key and declines pending approvals.
- **Approval prompts.** Neither the old "Move back"/"Lost" nor the new flows call `approvePayment`. That is unchanged behaviour: funds only move to the owner's own main address, and removing a card reduces what can be spent. Reviewer may wish to confirm this is still the desired policy now that "Move back" also moves TXC.

## Known behaviour to be aware of

- "Move back" on a card that stays in use now also returns its fee TXC, so the card must be funded with TXC again before its next tap. The success message says so.
- If the Omni layer rejects the TSD part of an emptying transaction (for example the token balance changed between the balance read and confirmation), the TXC still moves and the TSD stays in the pocket without fee money. The owner can fund a little TXC and move back again. The previous flow had the same Omni risk but left the TXC in place.
- A pocket with more than 100 coins is emptied 100 coins at a time.
- A pocket holding only fee dust (less than the fee plus 10,000 sat) is treated as empty.

## Verification

- `tsc --noEmit`: passes.
- `vitest run`: 31 files, 252 tests, all passing (232 before this change, 20 new).
- ESLint on touched files: no problems other than the repository's pre-existing formatting findings.
- Not verified: the flows in a real browser against a live server and chain. Suggested manual test after deployment: on a test card with a small balance, press Move back and confirm one transaction returns both TSD and TXC; link a second test card, press Lost/Remove and confirm it is turned off, emptied, then gone from the list.
