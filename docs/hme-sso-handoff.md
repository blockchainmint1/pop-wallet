# CryptoPOP Wallet — Sign in with Honest Money (auditor handoff, revision 2)

- **Date:** 2026-12-24
- **Branch:** `feat/hme-sso`, from main `8f8baff`
- **Code commit:** `79ef701` (revision 1 was `c45ab58`; revision 2 adds the emailed confirmation code)
- **Status:** implemented, type-checked, tested, production build passes, flow driven in a browser with Honest Money played by the test, database change applied to a local PostgreSQL 16. **Not merged, not deployed, not tried against the live Honest Money service or a real mailbox.**

## What the owner asked for

1. Both server settings were updated: `HME_ECOSYSTEM` (this site's key) and `HME_SITE_CODE` (this site's code). The code did not read the second one.
2. Sign-in must come all the way back to the app.
3. A failed sign-in left him on an old CryptoPOP login screen (email and "magic link"). That screen must go.
4. (Revision 2) A member whose email already has a CryptoPOP account confirms ownership with a one-time emailed code, then the two are joined.

## What was found

Read against honest.money/api, "Sign in with Honest Money (SSO)", "Site-specific API keys" and "Signing out", on 2026-12-24.

| # | Finding | Effect |
| --- | --- | --- |
| 1 | The site code was written into the code as `pop-wallet` in five places; `HME_SITE_CODE` was not read anywhere. | If the code Honest Money issues the key under differs from `pop-wallet`, every ticket is refused and every signed call is rejected. |
| 2 | Sign-in always opened a second window. On a phone or in the installed app that is a separate browser tab. | On success the tab tried to close itself; on any failure the member was left in that tab, outside the app. |
| 3 | Every failure showed one sentence and a link to `/login`, the old email sign-in screen. | The screen in the owner's screenshot. |
| 4 | Nothing recorded why a sign-in was refused. | The cause of the owner's failed test cannot be recovered. After this change the server log states it. |
| 5 | After a sign-out, the next sign-in did not ask Honest Money to show its sign-in box. | The guide says members are then signed straight back in. |
| 6 | With the email screen gone, a member whose email already had a CryptoPOP account could not get in at all: the exchange refuses to join on the email alone, and the only proof of ownership was the removed email sign-in. | Addressed in revision 2. |

Already correct and unchanged: the ticket check (signature with this site's key, issuer, site, expiry within 125 seconds, one use per nonce), accounts keyed on the member's permanent id, and the rule that an existing account is not joined to a membership on the strength of its email.

**Not determined:** which of these stopped the owner's test, or whether it was something on the Honest Money side (see "What Honest Money needs").

## How the emailed code works

Applies only when the ticket's email already belongs to a CryptoPOP account that is not yet joined to any membership, and this browser is not signed in to that account.

1. The ticket is verified and spent exactly as before.
2. The server looks the account up. If it already belongs to another membership, the answer is `identity_conflict` and no code is sent.
3. A six-digit code from the system random source is emailed to the account's address. The browser receives only a random reference and the masked address (`j•••@example.org`). Nothing is joined and no sign-in token is issued.
4. The member types the code into the same page. The server checks it and only then joins the account and issues the sign-in token.

| Property | Value | Where enforced |
| --- | --- | --- |
| Lifetime | 10 minutes | `expires_at`, checked in the database function |
| Tries | 5, then dead even for the right code | `hme_link_attempt`: one `UPDATE … RETURNING`, so simultaneous tries cannot share a count |
| Uses | one | conditional update on `used_at` |
| Emails | at most 3 an hour per account, whoever asks | `sentSince` before sending |
| At rest | HMAC-SHA256 of `hme-link-code:<reference>:<code>` keyed with the site key; compared in constant time | `codeHash`, `checkLinkCode` |
| Scope | joins only the account it was sent to, for the member it was sent for | `mustBeUser` and the membership checks in `finish` |
| A newer code | retires earlier unused ones for that member | `retireMember` |
| Mail fault | member is told; the row is marked used and still counts toward the hourly limit | `startLinkConfirmation` |
| Logging | reason codes only; never the code, ticket, key or address | `refusalsLogged` |

Guessing odds: 5 tries in 1,000,000 per code, 3 codes an hour.

The page keeps the reference and masked address in this tab's session storage (no secret) and removes the spent ticket from the address, so a member who leaves to read the email and returns to a reloaded page is asked for the code again instead of replaying the ticket.

## Changes

| File | Change |
| --- | --- |
| `src/lib/hme.server.ts` | `hmeSiteCode()` reads `HME_SITE_CODE`: trimmed, lowercase letters, digits and dashes, 2 to 40 characters, `pop-wallet` when unset; any other value is refused rather than sent. Used for the ticket's site check, the `X-HME-Site` header and the `service` field. A ticket for another site is logged by site name. A signed but malformed ticket is refused with a plain code. |
| `src/lib/hme-affiliate.server.ts`, `src/lib/ecosystem/sites.server.ts`, `src/lib/hm-backup.functions.ts` | `X-HME-Site` comes from `hmeSiteCode()`. |
| `src/lib/hme-exchange.server.ts` (new) | The exchange, moved out of `hme.functions.ts` with its dependencies passed in so it can be tested. Same order of checks as before. The one behavioural change: where it used to refuse with "existing account", it now sends the code and returns `{ confirm }`. `confirmLink` checks the code and finishes. `finish` is the unchanged joining and token step, shared by both paths, with one added check (`mustBeUser`). |
| `src/lib/hme-link.server.ts` (new) | The code: creation, hashing, limits, checking, and the database-backed store. |
| `src/lib/hme.functions.ts` | Two server functions, `exchangeHmeTicket` and `confirmHmeLink` (input: a UUID and exactly six digits), both wrapped so every refusal is logged as `[hme sso] sign-in refused: <code>`. Builds the dependencies, including the mailer. |
| `src/lib/email-templates/link-confirmation.tsx` (new) | The email: the code, ten minutes, enter it only on the page that asked, never share it, ignore if not you. No link. |
| `drizzle/migrations/0020_hme_link_confirmations.sql` (new) | Table `hme_link_confirmations` and function `hme_link_attempt(uuid)`. Row security on, no access for `anon` or `authenticated`, table and function granted to `service_role` only. Journal and snapshot updated; types added to `src/integrations/supabase/types.ts`. |
| `src/lib/hme.ts` | `openHmeLogin` goes to Honest Money in the same window unless the page is in a desktop browser tab (fine pointer, not installed), where it still opens a separate window. Before leaving it saves the page to return to. `safeReturnPath` allows only a path on this site, no `//`, no backslash or control characters, not `/sso`, `/login`, `/logout` or `/auth/callback`, at most 512 characters. The path is kept in this tab's session storage and read once; it is never sent to Honest Money. After a sign-out the next sign-in adds `prompt=login`. Helpers for the awaited code (`rememberConfirmation`, `pendingConfirmation`, `clearConfirmation`) validate what they read back. |
| `src/lib/hme-sso.ts` (new) | Turns the server's reason code into words and says whether trying again can help. Unknown reasons get a fixed sentence; nothing the server said is echoed. |
| `src/routes/sso.tsx` | Three states: working, code entry, problem. After success: in a separate window, tells the opener and closes; otherwise returns to the saved page. A ticket is exchanged once even if the page renders twice. A wrong code keeps the member on the code screen; a dead code leads to a fresh sign-in. No link to a login screen. |
| `src/routes/login.tsx` | The screen is removed. The address remains as a hand-off: a signed-in visitor goes to the page asked for, anyone else goes to Honest Money and returns there. The hand-off runs exactly once. Kept because the signed-in area, the claim page and emails already sent link to it. |
| `src/components/wallet-signin.tsx`, `src/assets/login-cinematic-bg.jpg` | Deleted. The component was a second, unused email sign-in screen. |
| `src/hooks/use-auth.tsx`, `src/routes/logout.tsx` | Sign-out records that the next sign-in must prompt. The page that opened a desktop sign-in window refreshes its session when told the window has finished. |
| `README.md`, `AGENTS.md` | The setting and the rules. |

## Points to review

1. **Email sign-in is gone.** The only way to sign in to a CryptoPOP account is Honest Money, which admits existing members only. The wallet itself (keys, sending, cards) never needed an account and is unaffected.
2. **The code is a second factor on top of a valid ticket, not a way in by itself.** `confirmHmeLink` needs a reference that is only ever returned to the browser that presented a valid ticket for that member. The reference is not secret from that browser, and the code is not secret from the mailbox; both are needed.
3. **Who can cause an email.** Only someone holding a valid Honest Money ticket whose email equals the account's. If Honest Money did not verify that email, such a person could cause up to three code emails an hour to the account holder and still could not join without the code. The email says to ignore it if unexpected.
4. **Account lookup side effect.** The account is found with the account service's `generateLink`, as the existing code already did. That call also creates a sign-in token for the account, which is discarded unseen in the code step. If no account exists for the address the service creates one; this only happens when account creation has just failed for a reason other than "already exists".
5. **The sign-in address still carries `popup=1`** in the same-window case, because that is the only form the guide documents.
6. **Database change.** Must be applied before this code is deployed (`bin/migrate`), or the code step fails with `sign_in_failed`. New members and returning members do not touch the new table.

## What Honest Money needs (owner side)

From the guide; none of this can be checked from the wallet's code.

- `https://app.cryptopop.org/sso` on the sign-in allow-list.
- The key in `HME_ECOSYSTEM` issued under the site code in `HME_SITE_CODE`, with permission `sso:sign`. A key with no permissions blocks sign-in.
- For the wallet's other Honest Money features the same key needs: `activity:write`, `profiles:read`, `trusted-sites:read`, `handoff:issue`.
- Replacing a key invalidates the previous one at once, and any code still waiting in an inbox with it. The app must be restarted (`bin/up cryptopop`) to pick up changed settings.
- Outgoing email (`AWS_SES_*`) working on the server, for the code.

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
| `confirmation code sent for an existing account` | the code step began |
| `code_not_sent` | the mailer failed |
| `code_wrong`, `code_locked`, `code_expired`, `too_many_codes` | the code step, as named |
| `identity_conflict` | the account or the membership is already joined elsewhere |
| nothing logged | the browser never reached the wallet: allow-list, or Honest Money did not issue a ticket |

## Verification at `79ef701`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 36 files (the browser file skipped by default), 315 tests pass |
| `vite build` (node-server preset) | succeeds; no trace of the old login screen; the site key, site code setting, code hashing and database function name appear only in server code |
| ESLint on touched files | no findings other than the repository's existing formatting rule |
| Database change on a local PostgreSQL 16 | applies in one transaction; `anon` and `authenticated` cannot read the table or call the function; an expired or used row returns nothing; **40 simultaneous tries: exactly 5 returned the row and the count ended at 5** |
| Trial merges with `chore/remove-native-shell`, `feat/card-remove-and-sweep`, `feat/card-funding-split`, `fix/give-program-wallet` | no overlap |

New unit tests: site code and malformed tickets (8), browser helpers (19), messages (6), the code (16), the joining decision (15). The joining tests cover: new member; returning member whose Honest Money email changed, including to someone else's address; ticket replay; existing account with no session (nothing joined, no token, code sent to the account); right code; wrong code; browser already signed in to that account; browser signed in to a different account or with a made-up session; account belonging to another membership, by metadata and by table; account taken by another membership while the code is in the inbox; member joined elsewhere meanwhile; address moved to a different account meanwhile; forged ticket.

Browser run (Chromium, local server, Honest Money and the account service played by the test, every other host blocked), 11 of 11 pass, four consecutive runs:

- emulated phone: goes to Honest Money in the same window with exactly the documented address, returns to the page asked for including its query, signed in, no second tab;
- the old login screen never appears;
- a site mismatch says the two sites are not connected, offers no retry, and "Back to the wallet" works;
- an expired sign-in offers "Try again", which adds `prompt=login` and then succeeds;
- an already signed-in visitor to `/login` is sent on without visiting Honest Money;
- a return address pointing at another site is ignored;
- existing account: the code screen appears, nothing is signed in before the code, the spent ticket is gone from the address, the right code signs in and returns to the page asked for;
- a reload on the code screen still asks for the code and does not spend the ticket again;
- a wrong code says so and allows another try; letters cannot be typed;
- after five wrong codes the screen stops asking, and stays stopped after a reload;
- desktop: a separate window signs in and closes itself; the page that asked does not move and becomes signed in.

One real fault was found by this run and fixed: `/login` could ask Honest Money twice when its effect ran again while the browser was already leaving.

## Not verified

- A real sign-in with Honest Money, and that Honest Money accepts the return address and issues tickets for this site code.
- A real code email arriving (the mailer is the one the app already uses; the template was not sent anywhere).
- The installed app on a real Android or iOS device. The same-window design relies on the installed app showing an outside page inside its own window and dropping back into the app when the address returns to this site.
- Sign-out does not yet end the Honest Money session (the guide's step 1, `honest.money/logout?return_to=`); only step 2 (`prompt=login`) is implemented.

## Decision for the owner

Whether sign-out should also sign the member out of Honest Money.
