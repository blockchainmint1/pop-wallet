# CryptoPOP Wallet — Give program wallet from NectarPay's signed list (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `fix/give-program-wallet`, from main `f7514d7`
- **Code commit:** `0737e98`
- **Status:** implemented, type-checked, tested, production build passes. **Not merged, not deployed, no live payment made.**

## Why

A Give payment splits a store sale three ways: the store, the shopper's chosen cause, and the Give program's 2% share. The owner reported that card taps should pay the program share to NectarPay's program wallet, `TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg`, as NectarPay's invoices state.

What the code on main does:

| Path | Where the program wallet came from |
| --- | --- |
| Card tap | Always the address built into the app, `ToaRhmGqAW7PyvPJvbLJo69mnZwhaaA1vu`. The invoice reader used by taps (`normalize` in `nectarpay.functions.ts`) dropped the invoice's `program_address`, and the tap's payment step used the built-in address regardless. |
| Store checkout by invoice link | Same reader, so also the built-in address. |
| Store checkout by QR code or sticker | The invoice's `program_address`, falling back to the built-in address. |

NectarPay's signed causes list, which the wallet already fetches and verifies to learn the cause wallets, also carries `program_address` inside the signed message. The sister app (`give-wallet`, main `e91ce2c`) already takes the program wallet from there and has no built-in address. This change brings that rule to CryptoPOP unchanged.

## The rule after this change

1. The program wallet is read only from **inside NectarPay's signed causes message**, after the signature is verified against the signer address pinned in the app.
   - Store checkout: verified on the device, from the same message the cause wallets come from.
   - Card tap: verified on the server when the tap arrives, and read again when the payment is built (this also covers taps approved later by the owner).
2. If the invoice also names a program wallet, it must be the same address. A mismatch means no split.
3. With no signed program wallet there is no split. At tap time and at checkout the store is then paid in full. If the wallet is available when a tap is accepted but not when it is paid, the tap fails rather than pay a guessed address.
4. No program wallet address is built into the app. `GIVE_PLATFORM_ADDRESS` and the `GIVE_FEE` server setting are gone.

An invoice on its own can no longer supply or change the program wallet on any path.

## Changes

| File | Change |
| --- | --- |
| `src/lib/give/charities.ts` | New `parseSignedProgramAddress`: same signer and signature check as `parseSignedCauses`, returns the signed `program_address` if it is a TXC address, else null. |
| `src/lib/give/causes.server.ts` | New `fetchVerifiedGive` returns causes and program wallet from one fetch. `fetchVerifiedCauses` is kept and now calls it. |
| `src/lib/give/split-rule.ts` | `giveSplitFor` requires `programAddress`; no split without it or when the invoice names a different one. Identical to `give-wallet`. |
| `src/lib/give/constants.ts` | Built-in program wallet removed. |
| `src/lib/nectarpay.functions.ts` | The invoice reader keeps `egiving.program_address` (validated as a TXC address) so rule 2 can compare it. |
| `src/routes/api/public/card/pay.ts` | The tap decides the split with the signed program wallet. |
| `src/lib/nfc-card.server.ts` | `executePayment` re-reads the signed program wallet for a Give tap; `givingPlan` takes it as an argument and refuses to build without a valid one. |
| `src/components/wallet/nectarpay-sheet.tsx` | Checkout parses the program wallet from the signed message it already fetches and passes it to the split rule. |
| `AGENTS.md` | One rule. |
| Tests | New `give/program-wallet.test.ts` (14); `give/split-rule.test.ts` replaced with the give wallet's (adds small-amount and mismatch cases); `nfc-card.server.test.ts` and `wallet/giving-split.test.ts` updated. |

**Not changed:** the pinned signer address, the on-device transaction checks (`validateSplitSend`), the split percentages, the cause wallet rule, the database.

## Depends on the signer pin (separate decision)

NectarPay's list is currently signed by a new address, `Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5`; the app still pins the previous one, `TmFtZmNYbLmK9uiS3zcXdWUrShB9WqxVdQ`. Until the pin is changed, the wallet refuses the list, so **no Give split happens on any path, with or without this change**. This branch does not change the pin; that is awaiting the owner's decision and its own review.

Checked against the live list on 2026-12-24: the signature verifies for the new signer with the wallet's own verifier, and the signed message states `program_address` = `TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg`. So once the new signer is pinned, this change makes every Give path pay the 2% to that address.

## Verification at `0737e98`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 30 files, 252 tests pass |
| `vite build` (node-server preset) | succeeds; the old built-in address does not appear in the output |
| ESLint on touched files | no findings other than the repository's existing formatting rule |
| Trial merge with `feat/card-funding-split` (includes the tap fix) | One overlap in `executePayment` in `nfc-card.server.ts`: keep the tap fix's version and use the six lines from this branch that read the program wallet and pass it to `givingPlan`. Combined: type-check clean, 292 tests pass. |
| Trial merge with `feat/card-remove-and-sweep`, `feat/topup-seeds-p2p` | no overlap |

New tests cover: the program wallet is read when the signature is good; refused on a bad signature, from another signer (without consulting the signature), when missing or malformed, when a genuine list is altered to add one, and when it is stated outside the signed message; the server fetch returns nothing when NectarPay is down, unreachable or untrusted; the 2% goes to the signed wallet; a matching invoice splits and a mismatching one does not; an invoice cannot supply the wallet alone; the invoice reader keeps a valid program wallet and drops a malformed one; a tap refuses to build without a valid program wallet.

## Not verified

- No Give payment was made on the live network, by tap or checkout.
- `executePayment` itself is not covered by an automated test on this branch (it needs the database); the pieces it calls are.
- The signature-good cases use a stand-in for the signature check, because no list signed by the currently pinned address carries a program wallet. The refusal cases with a genuine list use the real check.

## Behaviour changes to be aware of

- A Give tap makes one more request to NectarPay (the second read of the signed list when the payment is built).
- If NectarPay's list is unavailable between accepting a Give tap and paying it, that tap fails with "No approved Give program wallet from NectarPay for this tap". Before, it would have paid the built-in address.
- Checkout by QR or sticker no longer accepts a program wallet from the invoice alone.
