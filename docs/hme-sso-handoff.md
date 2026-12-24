# CryptoPOP Wallet — Sign in with Honest Money (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `feat/hme-sso`, from main `8f8baff`
- **Code commit:** `c45ab58`
- **Status:** implemented, type-checked, tested, production build passes, flow driven in a browser with Honest Money played by the test. **Not merged, not deployed, not tried against the live Honest Money service** (that needs a member signing in).

## What the owner reported

1. Both server settings were updated: `HME_ECOSYSTEM` (this site's key) and `HME_SITE_CODE` (this site's code). The code did not read the second one.
2. Sign-in must come all the way back to the app.
3. A failed sign-in left him on an old CryptoPOP login screen (email and "magic link"). That screen must go.

## What was found

Read against honest.money/api, "Sign in with Honest Money (SSO)", "Site-specific API keys" and "Signing out", on 2026-12-24.

| # | Finding | Effect |
| --- | --- | --- |
| 1 | The site code was written into the code as `pop-wallet` in five places; `HME_SITE_CODE` was not read anywhere. | If the code Honest Money issues the key under differs from `pop-wallet`, every ticket is refused and every signed call is rejected. |
| 2 | Sign-in always opened a second window. On a phone or in the installed app that is a separate browser tab. | On success the tab tried to close itself; on any failure the member was left in that tab, outside the app. |
| 3 | Every failure showed one sentence and a link to `/login`, the old email sign-in screen. | The screen in the owner's screenshot. |
| 4 | Nothing recorded why a sign-in was refused. | The cause of the owner's failed test cannot be recovered. After this change the server log states it. |
| 5 | After a sign-out, the next sign-in did not ask Honest Money to show its sign-in box. | The guide says members are then signed straight back in. |

Already correct and unchanged: the ticket check (signature with this site's key, issuer, site, expiry within 125 seconds, one use per nonce), accounts keyed on the member's permanent id, and the rule that an existing account is not joined to a membership on the strength of its email.

**Not determined:** which of these stopped the owner's test, or whether it was something on the Honest Money side (see "What Honest Money needs").

## Changes

| File | Change |
| --- | --- |
| `src/lib/hme.server.ts` | `hmeSiteCode()` reads `HME_SITE_CODE`: trimmed, lowercase letters, digits and dashes, 2 to 40 characters, `pop-wallet` when unset; any other value is refused rather than sent. Used for the ticket's site check, the `X-HME-Site` header and the `service` field. A ticket for another site is logged by site name. A signed but malformed ticket is refused with a plain code. |
| `src/lib/hme-affiliate.server.ts`, `src/lib/ecosystem/sites.server.ts`, `src/lib/hm-backup.functions.ts` | `X-HME-Site` comes from `hmeSiteCode()`. |
| `src/lib/hme.functions.ts` | The ticket exchange is unchanged in what it accepts. It is wrapped so every refusal is logged as `[hme sso] sign-in refused: <code>`; anything that is not a short code is logged as `unexpected_error`. The two "existing account" refusals now share the code `existing_account`. |
| `src/lib/hme.ts` | `openHmeLogin` goes to Honest Money in the same window unless the page is in a desktop browser tab (fine pointer, not installed, not native), where it still opens a separate window. Before leaving it saves the page to return to. `safeReturnPath` allows only a path on this site, no `//`, no backslash or control characters, not `/sso`, `/login`, `/logout` or `/auth/callback`, at most 512 characters. The path is kept in this tab's session storage and read once; it is never sent to Honest Money. After a sign-out the next sign-in adds `prompt=login`. |
| `src/lib/hme-sso.ts` (new) | Turns the server's reason code into words and says whether trying again can help. Unknown reasons get a fixed sentence; nothing the server said is echoed. |
| `src/routes/sso.tsx` | After a successful exchange: in a separate window, tells the opener and closes; otherwise returns to the saved page. A ticket is exchanged once even if the page renders twice. On failure: the message, "Try again" where useful, and "Back to the wallet". No link to a login screen. |
| `src/routes/login.tsx` | The screen is removed. The address remains as a hand-off: a signed-in visitor goes to the page asked for, anyone else goes to Honest Money and returns there. Kept because the signed-in area, the claim page and emails already sent link to it. |
| `src/components/wallet-signin.tsx`, `src/assets/login-cinematic-bg.jpg` | Deleted. The component was a second, unused email sign-in screen. |
| `src/hooks/use-auth.tsx`, `src/routes/logout.tsx` | Sign-out records that the next sign-in must prompt. The page that opened a desktop sign-in window refreshes its session when told the window has finished. |
| `README.md`, `AGENTS.md` | The setting and the rule. |
| Tests | `hme.server.test.ts` (+7), `hme.test.ts` (14), `hme-sso.test.ts` (5), `e2e/hme-sso.browser.test.ts` (7, opt-in). |

## Consequences to review

1. **Email sign-in is gone.** The only way to sign in to a CryptoPOP account is now Honest Money, which admits existing members only. The wallet itself (keys, sending, cards) never needed an account and is unaffected. Account features are: claims, event pass, leaderboard identity, automatic top-up, admin pages.
2. **An account made earlier by email, with the same email as a membership, cannot be signed in to.** The exchange refuses to join them (`existing_account`), as the guide requires ("an email lookup is a matching aid, not proof of login or ownership"), and the only way to prove ownership was the email sign-in that has been removed. The member is told to contact support. This needs an owner decision; see below.
3. **The sign-in address still carries `popup=1`** in the same-window case, because that is the only form the guide documents. Honest Money redirects to the return address either way.

## What Honest Money needs (owner side)

From the guide; none of this can be checked from the wallet's code.

- `https://app.cryptopop.org/sso` on the sign-in allow-list.
- The key in `HME_ECOSYSTEM` issued under the site code in `HME_SITE_CODE`, with permission `sso:sign`. A key with no permissions blocks sign-in.
- For the wallet's other Honest Money features the same key needs: `activity:write` (activity reports), `profiles:read` (member's affiliate link), `trusted-sites:read` (ecosystem site list), `handoff:issue` (TSD hand-off). Backups use the member's own approval pass.
- Replacing a key invalidates the previous one at once. The app must be restarted (`bin/up cryptopop`) to pick up changed settings.

After deploying, a failed sign-in can be diagnosed with:

```
docker logs cryptopop-web-1 --since 10m 2>&1 | grep 'hme sso'
```

| Log line | Meaning |
| --- | --- |
| `bad_signature` | `HME_ECOSYSTEM` is not the key Honest Money signs this site's tickets with |
| `ticket is for site "x"; this app is "y"` | `HME_SITE_CODE` does not match Honest Money's code for this site |
| `expired` | more than two minutes between Honest Money and the wallet, or the server clock is wrong |
| `ticket_already_used` | the return page was loaded twice with the same ticket |
| `existing_account` | consequence 2 above |
| nothing logged | the browser never reached the wallet: allow-list, or Honest Money did not issue a ticket |

## Verification at `c45ab58`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 34 files, 278 tests pass; the browser file is skipped by default |
| `vite build` (node-server preset) | succeeds; no trace of the old login screen in the output; `HME_SITE_CODE` is read only in server code |
| ESLint on touched files | no findings other than the repository's existing formatting rule and one existing fast-refresh warning in `use-auth.tsx` |
| Trial merges with `feat/card-remove-and-sweep`, `feat/card-funding-split`, `fix/give-program-wallet` | no overlap |

Browser run (Chromium, local server, Honest Money and the account service played by the test, every other host blocked), 7 of 7 pass:

- emulated phone: goes to Honest Money in the same window with exactly the documented address, returns to the page asked for including its query, signed in, and no second tab was ever opened;
- the old login screen never appears: no email box, no "magic link", no link to `/login`;
- a site mismatch says the two sites are not connected, offers no retry, and "Back to the wallet" returns to the page asked for;
- an expired sign-in offers "Try again", which adds `prompt=login` and then succeeds;
- an already signed-in visitor to `/login` is sent on without visiting Honest Money;
- a return address pointing at another site is ignored;
- desktop: a separate window signs in and closes itself; the page that asked does not move and becomes signed in.

The account service in that run is served from the app's own address, as on the self-hosted server. With a different address the page's security policy blocks the last step; that policy lists `*.supabase.co` and the app's own address only.

## Not verified

- A real sign-in with Honest Money, and that Honest Money accepts the return address and issues tickets for this site code.
- The installed app on a real Android or iOS device. The same-window design relies on the installed app showing an outside page inside its own window and dropping back into the app when the address returns to this site.
- **The native Android/iOS app (Capacitor shell).** It opens outside sites in the system browser, so sign-in finishes in the browser and the app is not signed in. This change does not fix that. Allowing honest.money to load inside the app's own web view would also give that site access to the app's native storage, so it was not done. It needs its own design (app links back to `/sso`, or a one-time hand-off code).
- Sign-out does not yet end the Honest Money session (the guide's step 1, `honest.money/logout?return_to=`); only step 2 (`prompt=login`) is implemented.

## Decisions for the owner

1. People with an earlier email-made account whose email matches their membership: join automatically on the Honest Money ticket, confirm once with an emailed code, or handle by hand through support.
2. Whether the native app needs Honest Money sign-in, and which design.
3. Whether sign-out should also sign the member out of Honest Money.
