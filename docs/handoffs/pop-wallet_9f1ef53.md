# Review handoff — pop-wallet at `9f1ef53`

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/loose-ends-dec24` |
| **Implementation commit to review** | **`9f1ef539ec03c8e364c38153aab0e554647c148b`** |
| Base | `main` at `2af9d16195db51b24e5eafb52c85c98258c8c74b` (the version deployed today) |
| Comparison | https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...9f1ef539ec03c8e364c38153aab0e554647c148b |
| Size | 29 files, +944 / −132 |
| Status | Not merged, not deployed. No production data changed, no funds moved. |

Commits after `9f1ef53` on this branch change files under `docs/` only (handoff text). The reviewed
application version is `9f1ef53`.

## Scope

Two stacked pieces of work, each with its own detailed handoff in this folder.

### A. Give "Choose" fix and card Fund layout — [`give-choose-and-fund-ux.md`](give-choose-and-fund-ux.md)

| Commit | What |
|---|---|
| `74713ffa6cc4ba80e183ebd486b7b5931686a4ae` | Saving a Give cause failed on the live site: causes currently have no short code, the wallet uses the cause's address (34 characters) as its code, and the save limit was 20. Limit is now 64, and a cause is matched by exact code, then address, then case-insensitive short code. Card page: the Fund panel opens directly under the buttons with one clear send button. |
| `cab2cff66b2d235432ad330a0422540127dd0b1d` | Tests only: one Give sale run through the real build, validate and sign code with NectarPay's real signed causes list. |

### B. Loose ends and POP rewards — [`loose-ends-dec24.md`](loose-ends-dec24.md)

| Commit | What |
|---|---|
| `1b523e0a6a393cabc47da00fd35e8f4d9dd1dd81` | Telegram is called directly when `TELEGRAM_BOT_TOKEN` is set (the Lovable gateway stays as fallback); Telegram setup moved to the top of the Tap to Pay page. Google Maps browser key read from the server at run time. Installed app recognised in `fullscreen` mode. Seeds sellers show "Online" only when online. One log line when a sign-in ticket is accepted. |
| `9f1ef539ec03c8e364c38153aab0e554647c148b` | POP rewards: an award whose first send provably never left the server (issuer key or node login missing, no coins for the fee) is sent on the next try, and the hourly retry catches up such awards from the last 31 days. A failure at the broadcast step is never sent again. |

## Dependencies

- No new packages; `package.json` and `bun.lock` are unchanged against the base.
- No database migrations.
- New server settings read by this version (all optional; absent means the old behaviour):
  `TELEGRAM_BOT_TOKEN`, `GOOGLE_MAPS_BROWSER_KEY`. `MINTER_WIF` already existed in the code and has now been
  set on the server by the owner.
- Outside services touched: `api.telegram.org` (new, direct), Google Maps JavaScript (key source changed only).

## Test results at `9f1ef53`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 47 files passed, 2 skipped; **482 tests passed**, 25 skipped (browser cases, run separately) |
| Card page browser suite, real Chromium (`e2e/card-page.browser.test.ts`) | **11 passed**, 3 conditional skips. Run at `1b523e0`; `9f1ef53` changes no browser code |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Browser-file leak check | `GOOGLE_MAPS_SERVER_KEY` and `api.telegram.org` do not appear in any file served to browsers |

New tests in this range: `src/lib/give/charities.test.ts` (5 cases added), `src/lib/give/give-payment-flow.test.ts` (6),
`src/lib/wallet/card-funding-text.test.ts`, `src/lib/telegram.server.test.ts` (7), `src/lib/maps-key.test.ts` (2),
`src/lib/installed-app.test.ts` (3 added), `src/lib/email-wallet.server.test.ts` (10).

## Where to look hardest

1. **POP resend (`src/lib/email-wallet.server.ts`)**: the only path to a second send. Check the allow-list in
   `neverLeftServer`, the one-winner update in `takeFailedAward`, and that the recorded wallet and amount are
   used. The tests use an in-memory stand-in for the table, not a real database.
2. **Telegram token (`src/lib/telegram.server.ts`)**: token shape check, no logging of the request address,
   webhook secret now derived from the token.
3. **Map key function (`src/lib/maps-key.functions.ts`)**: unauthenticated by design; must only ever return
   the browser key.
4. **Give code limit (`src/lib/give/recipient.functions.ts`, `charities.ts`)**: the wider limit and the
   matching order.

## Unresolved checks (not verified by the developer)

- A real POP grant with the restored issuer key, and the catch-up of real failed awards on the server.
- That the hourly `pop-claims-retry` timer exists in the self-hosted database.
- Telegram against the real bot (token set, webhook registered again).
- The map with the owner's real Google key on the live site (the key is now set on the server).
- The install card on a really installed phone (modes were simulated in the browser check).
- Saving a Give cause against the live site, and one live Give sale to confirm the merchant treats it as paid in full.
- Honest Money sign-in end to end: still failing for the owner. The wallet's log shows no attempt reaching it,
  which points at Honest Money's side of the hand-back.
- Known gap, not addressed here: the wallet does not check that `MINTER_WIF` belongs to the POP token's issuer.
- Two live addresses serve this app. On 24 Dec 2026 the server's main address (where the sign-in service
  lives) was `wallet.cryptopop.org`, and on `app.cryptopop.org` the last step of member sign-in was blocked by
  the site's own content security policy (`connect-src 'self'` does not cover the other address). Observed from
  the live response headers; no application code is involved. The owner's decision: `app.cryptopop.org` becomes
  the main address and `wallet.cryptopop.org` redirects to it (a server setting, outside this repository).

## Responses by finding ID

No audit report exists yet for this change, so there are no finding IDs to answer. Findings from earlier
reviews (final release audit and its addendum for `2af9d16`) were closed before this work started.
