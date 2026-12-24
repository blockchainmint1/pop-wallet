# CryptoPOP Wallet — NectarPay partner key rename (auditor handoff)

- **Date:** 2026-12-24
- **Code commit:** `dbdf839` (branch `fix/nectarpay-key-name`, based on main `9e99539`)
- **Status:** implemented and unit-tested; not published. Third-party review and a live card-tap test are required before deployment.

## Why

NectarPay moved to a self-hosted server and now issues one per-partner signing key per wallet from its admin Wallets page (stored in its `card_partners.secret`). CryptoPOP is also self-hosted now, and the operator chose the environment variable name `NECTARPAY_KEY` for that value. Until this change the wallet read `NECTARPAY_PARTNER_KEY`, then `NFC_PAY_SECRET`. A mismatched legacy value on NectarPay's new server is the agreed cause of the current "Bad signature" on card taps; both sides confirmed from code that the signing contract itself (`HMAC-SHA256(secret, ts + "." + rawBody)` over `x-hme-timestamp` / `x-hme-signature`, 300 s skew) is unchanged and identical.

## What changed

| File | Change |
| --- | --- |
| `src/lib/nectarpay-key.server.ts` | Key resolves from `NECTARPAY_KEY` first, then `NECTARPAY_PARTNER_KEY`, then `NFC_PAY_SECRET` (fallbacks for migration only). Value is trimmed. New `nectarPayPartnerKeySource()` returns the variable name that supplied the key, never the value. |
| `src/lib/nfc-card.server.ts` | The existing card/pay rejection log gains `secretSource` (the variable name) beside the existing `secretFp` (first 8 hex of SHA-256 of the key), so a deployment still on a fallback is visible in logs. |
| `src/lib/nfc-card.server.test.ts` | Fixture sets `NECTARPAY_KEY`. |
| `src/lib/nectarpay-sticker.server.ts`, `src/lib/pop-claim.server.ts` | Comment text only. |
| `README.md`, `AGENTS.md`, `roadmap.md` | Documentation of the variable name. |

No request or response format, endpoint, signing string, database schema, key custody or payment rule changed. Every NectarPay call in both directions (card pay, QR lookup, stickers, POP claims, progress notices) continues to use this single key, which matches NectarPay's statement that one key per partner covers all its endpoints.

## Security notes for the reviewer

- Trimming the value is new. NectarPay trims its stored secret and fingerprints the trimmed value; the wallet previously hashed the raw variable. Any deployment whose variable carried stray whitespace would previously have failed to verify and now succeeds; no other behaviour changes.
- The fallback order means a server that sets both the new and an old name uses `NECTARPAY_KEY`. Removing the two fallback names is a follow-up change once every server has migrated; it is intentionally not in this commit so a rollback of the environment does not lock out taps.
- The diagnostic log line exposes the variable *name* and an 8-hex fingerprint, as before. The fingerprint was already logged; it allows operators of both systems to compare copies without revealing the secret.

## Verification

- `tsc --noEmit`: passes.
- Full test suite (`vitest run` at `dbdf839`): 29 files, 232 tests, all passing. The two directly affected files (`nfc-card.server.test.ts`, `nectarpay-progress.test.ts`) account for 27 of them.
- Not verified: a live card tap against the production NectarPay server. That is the acceptance test once `NECTARPAY_KEY` holds the same value on both servers.

## Deployment steps (operator)

1. In NectarPay admin, create the CryptoPOP wallet key (done by the operator on 2026-12-24) and confirm the CryptoPOP `card_partners` row is active, is the default partner, and no longer uses the legacy env secret.
2. On the CryptoPOP server set `NECTARPAY_KEY` to the same value and restart the service; this is a self-hosted deployment, so the process must be restarted for the new variable to be read.
3. Tap a card. On failure, compare `secretFp` in the CryptoPOP server log with the fingerprint shown on the CryptoPOP row in NectarPay admin (both are the first 8 hex of SHA-256 of the trimmed key).

## Related open items (not in this change)

- The wallet's public `getNectarInvoice` and `lookupNectarQr` server functions send a partner-signed `paying` notice when anyone fetches an open invoice, and NectarPay displays `paying` with no time limit. Proposed follow-up: send `paying` only when the request carries the register nonce. Needs operator approval and review.
- Legacy fallback names to be removed from both systems after migration.
