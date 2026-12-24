# Give cause choice fix and card funding layout — auditor handoff

- **Date:** 2026-12-24
- **Branch:** `fix/give-choose-and-fund-ux` (from main `2af9d16`, which is deployed)
- **Code commit:** `74713ffa6cc4ba80e183ebd486b7b5931686a4ae`
- **Not merged. Not deployed.** No database change, no new secret, no new dependency.

## 1. Choosing a Give cause failed (found by the owner on the live site)

**Symptom:** tapping "Choose" on any cause showed raw validation text: `"too_big", "maximum": 20, "path": ["code"]`.

**Cause:** NectarPay's signed list currently gives every cause `"code": null`. `parseSignedCauses` then uses the cause's address as its code (34 characters). `setGiveRecipient` refused any code longer than 20. Until the signer pin was corrected in this release the list did not load at all, so this path had never run with a real list.

**Change:**

| File | Change |
| --- | --- |
| `src/lib/give/constants.ts` | `GIVE_CODE_MAX = 64` |
| `src/lib/give/recipient.functions.ts` | code limit 20 → `GIVE_CODE_MAX`. The signed owner envelope, the list fetch and the "must be on NectarPay's verified list" check are unchanged; the stored value is still the code taken from the verified list, never the caller's text. |
| `src/lib/give/charities.ts` | new `matchCause`: exact code, then exact address, then a short code regardless of letter case. `findByCode` uses it. New `causeCaption`. |
| `src/lib/give/split-rule.ts` | `resolveRecipient` uses `matchCause` |
| `src/routes/give.tsx` | row caption uses `causeCaption` |

**Behaviour change to review:** matching used to upper-case both sides for every code. Addresses are case-sensitive, so an address is now matched exactly only; loose matching is kept for real short codes. Matching by address also means a choice saved today keeps working if NectarPay later gives that cause a short code. The paid-to address still comes only from the verified signed list.

## 2. Card funding layout (owner request)

`src/components/nfc/nfc-page.tsx`, layout only:

- The Fund / Move back / Lost/Remove row moved above the funding panel; the panel opens directly under it.
- While the panel is open, the Fund button reads "Close" and is not filled, so the send button is the only bright button.
- The send button names the amounts ("Send 100 TSD and 1 TXC to this card") and is disabled with "Enter an amount" when nothing valid is entered (`src/lib/wallet/card-funding-text.ts`).
- The address and QR code for other wallets are folded under "Or send from another wallet".

`loadCard` is untouched: same Face ID / fingerprint approval, same confirmation, same amounts, same TXC split.

## Verification at `74713ffa6cc4ba80e183ebd486b7b5931686a4ae`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 43 files, 454 tests pass (446 before; 5 new Give cases using the real signed list, 3 for the button text) |
| Card page browser suite | 11 pass, 3 conditional skips (9 before; the new case runs in both variants) |
| `vite build` (node-server) | succeeds |
| Not verified | saving a choice against the live NectarPay list; the Give page in a browser |

## 3. Give sale start-to-finish test (added at the owner's request, `cab2cff`, tests only)

`src/lib/give/give-payment-flow.test.ts` runs one sale through the real code with NectarPay's real signed list (`src/lib/test-support/signed-causes.ts`); only chain lookups are stood in for and nothing is broadcast:

1. The member's choice (a cause known by its address) passes the save limit and resolves on the verified list.
2. A $25.00 bill at a Give store (10%) is set up as 22.50 store / 2.00 cause / 0.50 program, totalling 25.00.
3. `buildUnsignedSplitSend` → `validateSplitSend` → `signSplitPsbt`; the signed transaction is decoded and holds one TSD send-to-many instruction with those three amounts, outputs to the store, the cause and the program wallet in that order, and change back to the member.
4. The phone's check refuses a build that moves the cause's share to another address.
5. No cause picked, a store outside Give, or a bill under 50 cents: no split.

Totals now: 44 files, 460 tests pass.

Also checked once by hand on 2026-12-24 19:53 UTC: NectarPay's live list verifies against the pinned signer and gives the same three causes and program wallet as the fixture.

**Not covered, and cannot be from this repository:** whether NectarPay marks the invoice paid in full when the store receives 90%. That is decided by NectarPay; the wallet only sends a `payment_submitted` hint with the transaction id. It needs one live sale.

