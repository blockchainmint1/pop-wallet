# CryptoPOP Wallet — combined release on main (auditor handoff)

- **Date:** 2026-12-24
- **main:** `5d9cf53c56cad33d66dfee1f80d940cf64568f05` (was `8f8baff`)
- **Merged at the owner's instruction** ("push it all live"), after audit round 3. Not deployed by the developer; deployment is the owner's step.

## What main now contains

| Merge | Branch | Code reviewed in round 3 |
| --- | --- | --- |
| 1 | `fix/give-program-wallet` (contains `fix/give-list-signer`) | `a76a5db`, `fbea314` |
| 2 | `feat/card-remove-and-sweep` | `76c69c6` |
| 3 | `feat/card-funding-split` | `4bdd059` |
| 4 | `feat/hme-sso` | `79ef701` |
| 5 | `chore/remove-native-shell` | `0683be6` **plus `cdbc989`, made after round 3** |

## Not reviewed by the auditor

`cdbc989` (round-3 privacy findings, owner chose "delete stored tokens"):

- `src/routes/privacy.tsx`: section 12 retitled "POP Wallet on the web" and rewritten from the auditor's suggested text, plus one sentence ("We never receive your recovery phrase or private keys"). Notifications item: stored tokens have been deleted. Section 13: account deletion removes sign-in and encrypted cloud backup. "Last updated" set to December 24, 2026.
- `supabase/migrations/20261224170000_clear_push_tokens.sql`: `DELETE FROM public.push_devices;` once. The table is kept. Reason: the old registration code never wrote `user_id`, so account deletion could not remove these rows. Tried on a local PostgreSQL 16: rows removed, table and `push_campaigns` untouched. It sits in `supabase/migrations` so it does not touch the drizzle journal that `feat/hme-sso` also extends.

## The two overlaps, resolved as the auditor did

- `src/lib/send.server.ts`: option list keeps both `sweepTxc` and `txcParts`; return type keeps `recipientSats` and `remainingInputs`.
- `src/components/nfc/nfc-page.tsx`: keeps the card removal helper imports; card reading comes from `@/lib/wallet/nfc-reader`.

## Verification at `5d9cf53`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 42 files, 446 tests pass (23 browser tests skipped by default) — the same total the auditor's combined checkout reported |
| `vite build` (node-server preset) | succeeds; no native traces, no old login screen, no old Give program address in the output |
| Frozen-lockfile dry run | accepted |
| Browser suites on the combined main | **not re-run by the developer** (the auditor ran 20 on the same combination) |

## Owner checks still outstanding from round 3

1. Signer `Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5` compared with NectarPay admin. If it is wrong, Give stays off (the list fails verification); nothing is paid to a wrong address.
2. Give test sale: three receipts, program share to `TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg`.
3. Funding split live check: 1 TSD in the pocket, two 105,000-satoshi TXC outputs.
4. Honest Money: site code, `sso:sign` permission and return address; a returning member; an earlier account with a real code email.
5. Phone checks: card reading, Face ID / fingerprint, installed layout.

## Deployment order

Database changes first (`0020_hme_link_confirmations`, `20261224170000_clear_push_tokens`), then the app.

## Correction after the release review (`02a413c`, merged into main at `8dcb466` with the owner's approval)

The release review found the sentence added in `cdbc989`, "We never receive your recovery phrase or private keys", too broad: linking a Tap-to-Pay card sends that card's own pocket key to the server (`src/components/nfc/nfc-page.tsx`, `nfcLinkCard` in `src/lib/nfc-cards.functions.ts`), where it is stored encrypted. Agreed; the sentence was the developer's addition, not the auditor's text.

`src/routes/privacy.tsx`, section 12, text only:

- "We never receive your recovery phrase or your main wallet's private keys."
- Cloud backup: encrypted on the device before upload, so the stored copy cannot be opened without the password.
- Card item now says the phone sends the card's own pocket key to the server, which stores it encrypted.

No code path changes.

