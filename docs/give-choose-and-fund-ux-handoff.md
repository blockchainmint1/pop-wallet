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
