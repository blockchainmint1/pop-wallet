# CryptoPOP Wallet — native Android/iOS plumbing removed (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `chore/remove-native-shell`, from main `8f8baff`
- **Code commit:** `0683be6`
- **Status:** implemented, type-checked, tested, production build passes, main pages loaded in a browser. **Not merged, not deployed.**

## Why

The owner's decision: the wallet is distributed only as a web app installed from the browser ("Add to Home Screen"). No Android file and no iOS app will be built. Everything that existed only for a packaged app is removed, so it no longer has to be kept patched or reviewed.

## What was removed

| Area | Removed |
| --- | --- |
| Native shell | `capacitor.config.ts`, `src/lib/native/` (platform, shell, biometric, nfc, push, updates), `native/`, `resources/` (icon and splash sources, iOS privacy manifest), `scripts/patch-native.mjs`, the `html.native` styles |
| Build | `.github/workflows/android-apk.yml`, `.github/workflows/ios-app.yml`, the `cap:*` and `ios:*` package scripts |
| App links | `public/.well-known/assetlinks.json`, `public/.well-known/apple-app-site-association`. Both held placeholders only (`REPLACE_WITH_…`, `TEAMID.…`) and never linked a real app. |
| Push notifications | `src/lib/push.functions.ts`, `src/lib/push.server.ts`, the admin page `/admin/push`, the Notifications switch in Settings, and device registration on the dashboard. Push only ever worked inside the native app. |
| Android file download | `/api/public/apk`, `/api/public/latest-release`, `src/lib/app-release.ts` and its test, the unused `update-check-card.tsx`, and the download-specific request limit |
| Packages | 11 runtime and 4 development packages: `@capacitor/*` (app, app-launcher, browser, core, network, push-notifications, splash-screen, status-bar, android, ios, assets, cli), `@capgo/capacitor-nfc`, `@aparajita/capacitor-biometric-auth`, `@aparajita/capacitor-secure-storage` |

52 files changed, 134 lines added, 3,679 removed.

## What stays, and how it changed

| Feature | Now |
| --- | --- |
| Face ID / fingerprint | The passkey only (`src/lib/wallet/passkey-unlock.ts`), unchanged. The native path that kept the wallet password in the phone's secure store is gone. A small helper `faceIdStatus()` replaces the old combined status call. |
| Payment check (`src/lib/wallet/payment-approval.ts`) | Always `passkeyApprove(session, io)`. Two native branches are gone: the phone's own biometric prompt, and the password-only fallback used inside the native app. The checks before it are unchanged: a locked wallet is refused, and the wallet about to sign must be the unlocked one. |
| Card reading | The browser's own reader (Web NFC, Chrome on Android). The code is byte-for-byte the web half of the old file, moved to `src/lib/wallet/nfc-reader.ts`. |
| Auto-lock | Driven by the page becoming hidden, as before. Only the extra native "app went to background" listener is removed. |
| Install prompt | Unchanged, minus three "already inside the native app" checks. |
| Safe-area padding for the installed app | Kept; the wrapper class is renamed `native-scroll` → `app-shell`. |
| Onboarding | The "Unlock with Face ID / fingerprint" tick box, shown only in the native app, is removed. The activation call reports `client: "wallet-web"`, which is what the web app already sent. |
| Account deletion | Still deletes the member's rows in `push_devices`. |

## Points to review

1. **Payment gate.** `approvePayment` lost its native early return. Confirm no path now skips the gate: the function has one exit through `passkeyApprove`, after the locked-wallet and same-wallet checks.
2. **Unlock screen.** The automatic biometric prompt on open existed only for the native app. The web app keeps a button, because phone browsers allow the prompt only straight after a tap.
3. **Lockfile.** The server builds with `bun install --frozen-lockfile`, so `bun.lock` was regenerated with `bun install --lockfile-only --ignore-scripts`. Compared with the previous lockfile: 311 package versions removed, **no package version present that was not already there**. A frozen dry run accepts it.
4. **Privacy page.** The Notifications item now says the wallet does not send push notifications and that a token stored by an earlier app version is removed when the account is deleted. This is policy wording and needs the owner's approval.
5. **Removed addresses.** `/api/public/apk`, `/api/public/latest-release` and `/admin/push` now return "not found". Any link to the Android file on another site will stop working.

## Left in place deliberately

- Database tables `push_devices`, `push_campaigns`, `app_releases`. Nothing reads or writes them now except account deletion. Dropping them destroys data and is the owner's call.
- Server settings no longer read: `FCM_SERVICE_ACCOUNT_JSON`, `PINATA_GW`. They can be deleted from the server.
- `/api/public/build-id` and the build stamp: web-only, not part of the native shell, now unused by any screen.
- Older documents under `docs/` that mention the native app.

## Verification at `0683be6`

Run with the native packages deleted from the local install, so nothing could resolve them by accident.

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 31 files, 247 tests pass (main: 32 files, 252; the difference is the removed release-feed tests, three native payment-gate tests replaced by one, and the download-limit test) |
| `vite build` (node-server preset) | succeeds; no occurrence of `capacitor`, `/api/public/apk` or `PushNotifications` anywhere in the output |
| Route table | regenerated; the three removed routes are gone |
| Browser (Chromium, emulated phone, local server) | `/`, `/settings`, `/nfc`, `/terms`, `/privacy` load with no page errors and no failed module loads |
| Trial merge with `feat/hme-sso` | no overlap; type-check clean and 310 tests pass together |
| Trial merge with `feat/card-funding-split`, `fix/give-program-wallet` | no overlap |
| Trial merge with `feat/card-remove-and-sweep` | one overlap, in the import lines of `src/components/nfc/nfc-page.tsx`: keep that branch's added imports and the new path `@/lib/wallet/nfc-reader` |

## Not verified

- On a real phone: Face ID / fingerprint setup and unlock, card reading, and the installed app's layout after the style rename. The code for all three is unchanged apart from where it lives.
- A build on the server itself (`bin/up cryptopop`).
