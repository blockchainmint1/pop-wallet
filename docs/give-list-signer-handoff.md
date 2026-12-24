# CryptoPOP Wallet — new Give list signer (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `fix/give-list-signer`, from main `8f8baff`
- **Code commit:** `fbea314`
- **Status:** implemented, type-checked, tested. **Not merged, not deployed.**

## Why

The wallet offers Give recipients, and splits a Give payment, only from a list NectarPay signs. It accepts that list only when the signature comes from one address built into the app.

NectarPay lost its signing key in a server move. Its list endpoint returned 503 until the owner issued a new key on 2026-12-24. The list is live again but signed by a new address, so the wallet refuses it and shows no Give recipients. That refusal is correct behaviour; the fix is to pin the new address.

| | Address |
| --- | --- |
| Previously pinned | `TmFtZmNYbLmK9uiS3zcXdWUrShB9WqxVdQ` |
| Now pinned | `Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5` |

## Where the new address came from

1. The NectarPay developer session reported the new signer.
2. That report was not relied on. The address was read from the live endpoint, `https://app.nectar-pay.com/api/public/v1/egiving/causes`, twice on 2026-12-24 (16:06 and 16:27 UTC).
3. The wallet's own verifier (`verifyTxcMessage`) confirms the list's signature for that address, and rejects it for the previously pinned one.
4. The owner approved pinning it.

**What this does not prove:** that the key behind the address is the one the owner generated, rather than one placed on NectarPay's server by someone else. Only the owner can confirm that, by comparing the address with the one NectarPay's admin shows for the new key. The auditor should ask for that confirmation.

## Changes

| File | Change |
| --- | --- |
| `src/lib/give/charities.ts` | `NECTARPAY_CAUSES_SIGNER` is the new address. One constant. |
| `src/lib/give/charities.test.ts` | Fixture is now a genuine list signed by the new address. The genuine list signed by the previous address is kept as a refusal case. |
| `AGENTS.md` | One rule on when this address may change. |

## Effect

- Give recipients appear again: at the time of writing, Canyon Church of Christ, Monson Church, and SDOHS Track & Field Booster.
- Lists signed by the previous address are refused. If the old key were ever found by someone else, it could not be used against this version.
- Anyone who saved a Give recipient that is no longer on the list has no split until they choose again; nothing is sent to an address that is not on the current signed list.
- Give splits resume. On this branch alone the program's 2% still goes where main sends it (see `docs/give-program-wallet-handoff.md` on `fix/give-program-wallet`, which is stacked on this branch).

## Verification

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 32 files, 256 tests pass |
| Genuine current list | accepted by the real signature check; three causes read |
| Altered cause address | refused |
| Other signer | refused |
| Genuine list from the previous signer | refused |
| Current list relabelled as the previous signer, and the reverse | refused |

## Not verified

- No Give payment was made.
- `give-wallet` pins the same previous address and needs the same change; it is not part of this branch.
