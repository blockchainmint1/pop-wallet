# Review handoff — pop-wallet at `2d04d16` (re-submission after "Changes requested" on `91f9065`)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/loose-ends-dec24` |
| **Implementation commit to review** | **`2d04d1651f4d880bd7033d83be9081aaf33ff48f`** |
| Previous submission | `91f906595ffdcf7d177f6a6f7a74fcf336369740` — verdict: Changes requested (GIVE-002 open; POP-001, POP-002, GIVE-001 closed) |
| Audit report answered | `docs/audits/pop-wallet_91f9065.md` on `auditor/reports` at `387994deb5dddca6ff100624f9ee47224904955f` (read through GitHub, not merged) |
| Base | `main` at `2af9d16195db51b24e5eafb52c85c98258c8c74b` (the version deployed today) |
| Change since the previous submission | https://github.com/blockchainmint1/pop-wallet/compare/91f906595ffdcf7d177f6a6f7a74fcf336369740...2d04d1651f4d880bd7033d83be9081aaf33ff48f — application code: 8 files, +419 / −28; the rest is `docs/` |
| Whole change against base | https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...2d04d1651f4d880bd7033d83be9081aaf33ff48f |
| Status | Not merged, not deployed. No production data changed, no funds moved. |

Commits after `2d04d16` on this branch change files under `docs/` only. Scope and dependencies of the earlier
submissions still apply ([`pop-wallet_9f1ef53.md`](pop-wallet_9f1ef53.md),
[`pop-wallet_fec492f.md`](pop-wallet_fec492f.md), [`pop-wallet_91f9065.md`](pop-wallet_91f9065.md)).
No new packages, no migrations.

## Files changed since `91f9065`

| File | Change |
|---|---|
| `src/lib/give/recipient.server.ts` (new) | `clearGiveChoice` and `readGiveChoice`: check the database's `error`, log its code only, and throw a member-readable error. A successful empty result is still `{ code: null }`. |
| `src/lib/give/recipient.functions.ts` | The two handlers call those functions. The save (upsert) path already checked its error and is unchanged. |
| `src/lib/give/choice-client.ts` (new) | `loadChoice` and `changeChoice`: the phone's copy and the success message change only after the server confirms. |
| `src/routes/give.tsx` | Uses the two functions above; tracks whether the server has confirmed the choice; adds a re-check. |
| `src/components/give/give-view.tsx` | New `check` input: shows an "unconfirmed" notice with **Check again**, and keeps **Stop giving** available when the status is unknown. |
| Tests | `src/lib/give/recipient.functions.test.ts` (new, 4), `src/lib/give/give-persistence.test.ts` (new, 12), `src/components/give/give-view.test.tsx` (4 added, 16 total). |

## Responses by finding ID

### GIVE-002 (Medium) — failed database operations appear to confirm that giving is off

**Accepted and fixed.** The report's evidence is correct: the delete ignored its returned error and the lookup
read only `data`, so both answered `{ code: null }` on a database error; the route then removed the phone's copy
and, after a delete, announced "Give is off".

Against each acceptance criterion:

**1. Check the returned error on both operations; report failure separately from a successful empty result.**

`clearGiveChoice` and `readGiveChoice` read `error` and throw (`GIVE_OFF_FAILED`, `GIVE_READ_FAILED`). With no
error, a delete that removed nothing and a lookup that found no row both return `{ code: null }` as before. The
database's own error text is not sent to the member; only its code is logged.

**2. Failed delete: keep the saved selection and Stop giving, show a retry message, claim no success. Failed
read: keep any cached choice and say the status could not be confirmed, including with no cached choice.**

- `changeChoice(…, next = null)` returns `{ ok: false, message: "Couldn't turn Give off. Your cause is still
  saved, so please try again." }` on any failure. The route shows that as an error and changes neither its state
  nor the phone's copy, so the cause stays named and **Stop giving** stays on screen for the retry. It also
  refuses to treat a "stop" that comes back with a cause still set as success.
- `loadChoice` keeps the phone's copy on failure and returns `check: "unconfirmed"`. The page then shows the
  cached cause with "We couldn't confirm this with our server just now. This is the last choice saved on this
  phone and may be out of date." and a **Check again** control.
- With no cached choice and a failed read, the page does **not** say "No cause picked yet". It says "We couldn't
  check whether you have a cause saved, so giving may be on.", with **Check again** and **Stop giving**.
- While the server is being asked, an empty phone copy is shown as "Checking your Give choice…". With the wallet
  locked (the server cannot be asked) it says "No cause picked on this phone. Unlock your wallet to check your
  saved choice." Only a confirmed empty answer says "No cause picked yet".

**3. Regression tests for both returned errors and successful empty results; after a successful retry, reload
and verify the choice is absent and the next eligible payment does not split.**

- `recipient.functions.test.ts` calls the **real handlers** (`setGiveRecipient`, `getGiveRecipient`) with the
  owner check stubbed and a database stand-in whose `delete().eq()` and `select().eq().maybeSingle()` resolve
  with `data: null` and a non-null `error`, as in the report's reproduction. Against the handlers at `91f9065`
  the two error cases fail (they receive `{ code: null }`); at `2d04d16` all four pass, including the two
  successful-empty cases.
- `give-persistence.test.ts` covers the server functions directly, the phone-side behaviour, and one start-to-
  finish case: stop fails → reload still shows the cause and a $25 bill at a Give store still splits → retry
  succeeds → the row is gone → reload returns a confirmed empty choice → the same bill does not split.
- `give-view.test.tsx` renders the four "could not confirm" page states.

Limits: the database is a stand-in in every test; no real database error was produced. The handler test replaces
the server-function transport with a pass-through that keeps the input check and the handler, because a server
function cannot be invoked outside the server runtime. The route's wiring (`give.tsx`) is covered by the
type-checker and a real-browser load of the page, not by an automated click test.

**A behaviour change worth knowing** (`src/components/wallet/nectarpay-sheet.tsx`, not edited): the payment
screen already asks `getGiveRecipient` before a store payment and falls back to the phone's copy if the call
fails. Until now a database error came back as "nothing saved", which wiped the phone's copy and paid the store
in full. From `2d04d16` a database error is a failed call, so the existing fallback applies and the payment uses
the phone's last copy. That matches criterion 2 (preserve the cached choice), and it means a payment made during
a database failure can split according to the phone's copy.

**Seen and not changed:** the card-tap path (`src/routes/api/public/card/pay.ts`, line 82) reads the saved
choice with the same pattern and ignores a lookup error. There a failure means no split and the store is paid in
full; nothing tells a member that giving is off. Left as it is; say if you want it handled differently.

### GIVE-001 (Medium), POP-001 (High), POP-002 (Medium)

Closed by the auditor. `selection.ts`, `matchCause`, and `email-wallet.server.ts` are unchanged since they were
closed. `give-view.tsx` gained the `check` input only; the 12 GIVE-001 rendering tests are unchanged and pass.

## Test results at `2d04d16`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 50 files passed, 2 skipped; **519 tests passed**, 25 skipped (browser cases, run separately) |
| New GIVE-002 tests | 20 (4 handler, 12 persistence, 4 rendering) |
| Handler tests against the code at `91f9065` | 2 failed (both database-error cases), 2 passed |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Real-browser load of `/give` (development server, NectarPay's live signed list, script not in the repository) | wallet locked and nothing saved: "No cause picked on this phone…", no Stop giving; a cause's address saved on the phone: its name, one Chosen row, Stop giving; no page errors |
| Card page browser suite | not re-run; no card page code changed since it passed at `1b523e0` |

## Unresolved checks

Unchanged from the auditor's release order: the POP catch-up filter and two-worker claim through the real
database interface in staging; issuer identity for `MINTER_WIF`; reconciling uncertain awards; the hourly timer;
Telegram, Maps, an installed phone, a live Give save, stop and sale, card funding, and Honest Money sign-in end
to end. Server setting outside this repository: `app.cryptopop.org` to become the main address with
`wallet.cryptopop.org` redirecting to it.

## After the review (added 2026-12-24; the reviewed commit is unchanged)

Audit verdict on `2d04d16`: **Conditional approval**, report `docs/audits/pop-wallet_2d04d16.md` on
`auditor/reports` at `1eb8e3c9eb9e6048b565f0013df7e03d088140e1`. GIVE-001, GIVE-002, POP-001 and POP-002 closed.

**Checkout policy — owner's decision.** The report asked the owner to confirm the difference during a failed
lookup of the saved cause: QR checkout can fall back to the phone's last saved cause (shown with its amounts on
the review screen before the member confirms), while a card tap pays the store in full. The owner's answer,
2026-12-24: "this is fine". The behaviour at `2d04d16` is accepted as it is. The auditor's recommendation to
label the cached choice as unconfirmed at checkout is not implemented; it remains available as a follow-up.

**Still open before rollout** (from the report's release order): the stale-device checkout test, the POP staging
checks, issuer identity, reconciling uncertain awards, the hourly timer, the main-address setting, and the live
acceptance checks.
