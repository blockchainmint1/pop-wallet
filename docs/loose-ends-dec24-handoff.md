# POP Wallet — loose ends, 24 Dec 2026 (auditor handoff)

- Repository: `blockchainmint1/pop-wallet` (same repo as `cryptopop-app`)
- Branch: `fix/loose-ends-dec24`
- Code commit to review: `1b523e0`
- Built on: `fix/give-choose-and-fund-ux` at `cf8d099` (not yet merged; its own handoff is
  `docs/give-choose-and-fund-ux-handoff.md`). Live `main` is `2af9d16`.
- Diff for this handoff only: `git diff cf8d099..1b523e0` (14 files, +298 / −89)
- Nothing here is merged or deployed. No production data was changed and no funds were moved.

## What changed and why

| # | Change | Files |
|---|--------|-------|
| 1 | **Telegram reaches Telegram directly.** With `TELEGRAM_BOT_TOKEN` set, the server calls `api.telegram.org` itself. Without it, the old Lovable gateway path is used unchanged. On the self-hosted server the gateway keys do not exist, so linking and approvals could not work at all. | `src/lib/telegram.server.ts`, `src/lib/nfc-card.server.ts` |
| 2 | **Telegram setup can be found.** The block moved from the bottom of the Tap to Pay page to the top, Settings has a row that opens it, and a card's page says "Telegram isn't connected" instead of promising alerts that will not arrive. | `src/components/nfc/nfc-page.tsx`, `src/components/wallet/wallet-settings.tsx` |
| 3 | **Map key read from the server.** New server function returns `GOOGLE_MAPS_BROWSER_KEY`. The self-hosted build has no built-in key (the server's Docker build excludes `.env`), which is why both maps said "couldn't load". The server-set key wins over a built-in one. | `src/lib/maps-key.functions.ts` (new), `src/lib/google-maps.ts` |
| 4 | **Installed app is recognised.** The manifest asks for `fullscreen` first, and the install card only checked `standalone`, so the installed app kept asking to be installed. | `src/lib/installed-app.ts` (new), `src/components/install-app-prompt.tsx` |
| 5 | **Seeds sellers.** "Online" is shown for online sellers; nothing is shown for the rest (was "Offline"). | `src/components/wallet/seeds-sellers-panel.tsx` |
| 6 | **Settings buttons wrap** on narrow phones ("Change password" ran off the card). | `src/components/wallet/wallet-settings.tsx` |
| 7 | **Sign-in log line on success**: `[hme sso] ticket accepted: signed in` or `…: confirmation code needed`. No ticket, email or member number is logged. Until now only refusals were logged, so an empty log could not tell "never reached the wallet" from "worked". | `src/lib/hme.functions.ts` |

## Points for the auditor

1. **Bot token handling.** `telegramBotToken()` accepts only `^\d{5,15}:[A-Za-z0-9_-]{30,60}$`; anything
   else is treated as unset, so a malformed value cannot alter the request address. The method name must
   match `^[A-Za-z]{3,40}$`. The request address (which contains the token in direct mode) is never logged;
   on failure only the method, the HTTP status and up to 300 characters of Telegram's reply are logged, and on
   a network error only the error's name. Calls time out after 10 s (they had no timeout before).
2. **Webhook secret.** `telegramSecret()` is still `base64url(sha256("telegram-webhook:" + credential))`. The
   credential is now the bot token when set, else the gateway connection key. Consequence: after the token is
   set, Telegram's webhook must be registered again with the new secret, or every update is answered 401.
   The comparison is still `safeEqual`.
3. **Behaviour of `tg()`** is unchanged for callers. It still returns Telegram's parsed reply or `null`
   and still never throws. `sendTelegramMessage` (event sign-up notices) now goes through the same function.
4. **Map key.** A Maps JavaScript key is public by design (it is in every page that shows a map) and is
   protected by a website restriction in Google's console. The function returns only
   `GOOGLE_MAPS_BROWSER_KEY`, and only if it matches `^[A-Za-z0-9_-]{20,100}$`. It never returns
   `GOOGLE_MAPS_SERVER_KEY` (used for address lookups). Checked in the production build: the server-only
   names `GOOGLE_MAPS_SERVER_KEY` and `api.telegram.org` do not appear in any browser file.
   The function is unauthenticated on purpose: the maps are on public pages.
5. **Map loader.** A failed load (no key, download error) no longer leaves a rejected promise cached, so a
   later attempt can succeed.
6. **Install card.** Pure display logic; no storage or permissions involved.

## Checks run

- `tsc --noEmit`: clean.
- `vitest run`: 46 files passed, 2 skipped; **472 tests passed**, 25 skipped (browser cases, run separately).
- Card page browser suite (`e2e/card-page.browser.test.ts`, real Chromium): **11 passed**, 3 conditional skips.
  New assertions: the Telegram block is above "Link a card" and offers to connect; the card's page shows the
  "not connected" notice and not the alerts promise.
- Real-browser check (script, not in the repo): the Events page asked Google for the map script with the key
  set on the server; the install card showed in a browser tab and was hidden in `fullscreen` and `standalone`.
  The installed-app modes were simulated by overriding `matchMedia`, not by a real install.
- Production build (`NITRO_PRESET=node-server vite build`): passed.
- New tests: `src/lib/telegram.server.test.ts` (7), `src/lib/maps-key.test.ts` (2), 3 cases added to
  `src/lib/installed-app.test.ts`.

## Not verified

- Telegram against the real bot (needs the token on the server and the webhook registered again).
- The map with a real Google key on `app.cryptopop.org`.
- The install card on a real installed phone.
- Honest Money sign-in end to end. It still fails for the owner, and the evidence so far (no line at all in
  the wallet's log) says the hand-back from Honest Money never reached the wallet's server.

## Deployment notes (owner)

1. Telegram: set the secret `TELEGRAM_BOT_TOKEN` (the bot's token from BotFather) with `bin/secret`, run
   `bin/up cryptopop`, then register the webhook once at
   `https://app.cryptopop.org/api/public/telegram/webhook` with the secret token
   `base64url(sha256("telegram-webhook:" + token))`. The exact commands are in the selfhost guide
   (`docs/hme-wallet.md`, step 8), with this app's address in place of the HME wallet's.
2. Maps: create a Maps JavaScript API key restricted to `https://app.cryptopop.org/*`, set it as
   `GOOGLE_MAPS_BROWSER_KEY`, run `bin/up cryptopop`. Do not reuse the server key.
3. No database migration in this change.
