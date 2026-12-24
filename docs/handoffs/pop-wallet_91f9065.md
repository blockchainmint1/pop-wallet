# Review handoff — pop-wallet at `91f9065` (re-submission after "Changes requested" on `fec492f`)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/loose-ends-dec24` |
| **Implementation commit to review** | **`91f906595ffdcf7d177f6a6f7a74fcf336369740`** |
| Previous submission | `fec492fc4f88e6fb002ab4baed799deb8a298038` — verdict: Changes requested (GIVE-001 open; POP-001, POP-002 closed) |
| Audit report answered | `docs/audits/pop-wallet_fec492f.md` on `auditor/reports` at `be99ed9adb16979601e726b3c1fecdd927924c13` (read through GitHub, not merged) |
| Base | `main` at `2af9d16195db51b24e5eafb52c85c98258c8c74b` (the version deployed today) |
| Change since the previous submission | https://github.com/blockchainmint1/pop-wallet/compare/fec492fc4f88e6fb002ab4baed799deb8a298038...91f906595ffdcf7d177f6a6f7a74fcf336369740 — application code: 4 files, +319 / −76; the rest is `docs/` |
| Whole change against base | https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...91f906595ffdcf7d177f6a6f7a74fcf336369740 |
| Status | Not merged, not deployed. No production data changed, no funds moved. |

Commits after `91f9065` on this branch change files under `docs/` only. Scope and dependencies of the
earlier submissions still apply: [`pop-wallet_9f1ef53.md`](pop-wallet_9f1ef53.md),
[`pop-wallet_fec492f.md`](pop-wallet_fec492f.md). No new packages, no migrations.

## Files changed since `fec492f`

| File | Change |
|---|---|
| `src/lib/give/selection.ts` (new) | `giveSelection(saved, list, listState)` resolves the saved value with `matchCause`, the same function `resolveRecipient` in `split-rule.ts` uses for payments. `isChosenCause` compares by address. |
| `src/components/give/give-view.tsx` (new) | The Give page's content, moved out of the route unchanged in layout so it can be rendered in a test. Holds no state. |
| `src/routes/give.tsx` | Keeps loading, saving and navigation; renders `GiveView`. Tracks whether the signed list is loading, verified or unavailable. |
| `src/components/give/give-view.test.tsx` (new) | 12 rendering tests (below). |

## Responses by finding ID

### GIVE-001 (Medium) — saved cause disappears from Give while payments still split

**Accepted and fixed.**

The report's reading is correct: `give.tsx` line 63 found the current cause with `c.code === chosen`, and lines
132 and 142 marked rows the same way, while payments resolve through `matchCause`, which also matches a cause by
its address. A member who chose a cause while it had no short code (saved value = its address) kept giving after
the cause received a short code, while the page said "No cause picked yet" and hid **Stop giving**.

Correction, against each acceptance point in the report:

| Acceptance point | How it is met |
|---|---|
| Use the existing `findByCode` or `matchCause` helper to resolve the saved selection | `giveSelection` calls `matchCause(saved, list)`. There is now one matching rule for the page and for payments. |
| Use that resolved entry for the summary and both lists | The summary shows `selection.cause.name`. Suggested and Search rows are marked with `isChosenCause(selection, c)`, which compares the resolved cause's address with the row's address. |
| Retain case-sensitive address matching | `matchCause` is unchanged: exact code, then exact address, then case-insensitive short code only. Tested. |
| Test: change only the short code, reload with the original address; correct name, Chosen in each applicable list, visible Stop giving | "after only the short code changes…" — name shown, Chosen once in Suggested and once in Search (the cause is featured), Stop giving present, "No cause picked yet" absent. A second case covers a non-featured cause (Chosen in Search only). |
| Clear the choice, reload, verify the payment path no longer splits | "after Stop giving and a reload…" — page shows no cause, no Chosen, no Stop giving, and `giveSplitFor` returns null for a $25 bill at a Give store. |
| Cover a removed cause separately | "a saved cause that is no longer on the list" — three cases: the page says payments go fully to the store, marks nothing Chosen and still offers Stop giving; `resolveRecipient` and `giveSplitFor` return null; if the cause returns, page and payment both show giving on again. |

Beyond the acceptance points, in the same spirit (the page must never say giving is off while something is saved):

- **Stop giving is shown whenever anything is saved**, not only when the saved value resolves. A removed cause
  that later returns to the list would resume receiving its share, and the page now says so and lets the member
  clear it first.
- **While the list is loading** the page says it is checking the saved cause, not "No cause picked yet".
- **If the list cannot be loaded or fails its signature check**, the page says it cannot show the saved cause's
  name and that giving may still be on. An unverified list is never taken as evidence that a cause is gone.
- A sweep test asserts, for eight saved values against four lists, that the page marks a cause Chosen exactly
  when `giveSplitFor` would split the payment.

Evidence that the tests detect the defect: with the old comparison put back inside `giveSelection`
(`list.find((c) => c.code === saved)`), 3 of the 12 tests fail (the short-code case, the returning-cause case and
the sweep); with `matchCause` all 12 pass.

Limits of the test: it renders `GiveView` with `react-dom/server` and inspects the HTML. It does not exercise
the route's loading and saving code or a real click on Stop giving. A real-browser check was also made against
the development server with NectarPay's live signed list (script not in the repository): with nothing saved the
page showed "No cause picked yet" and no Stop giving; with a cause's address saved it showed that cause's name,
one Chosen row and Stop giving; no page errors in either case.

### POP-001 (High) and POP-002 (Medium)

Closed by the auditor for the reported cases at `fec492f`. No change to `src/lib/email-wallet.server.ts` or its
test since. The auditor's remaining conditions are carried under "Unresolved checks".

## Test results at `91f9065`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 48 files passed, 2 skipped; **499 tests passed**, 25 skipped (browser cases, run separately) |
| `src/components/give/give-view.test.tsx` | 12 passed |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Card page browser suite | not re-run; no card page code changed since it passed at `1b523e0` |

## Unresolved checks

From the auditor's release order, none of which the developer can do from here:

- Run the POP catch-up's database filter through the real database interface (PostgREST) in staging: the
  eligible row is returned, the excluded rows are untouched, the send limit holds, and two workers cannot both
  take one award.
- Confirm that `MINTER_WIF` belongs to the POP token's issuer, reconcile awards whose broadcast outcome is
  uncertain, and verify the hourly `pop-claims-retry` timer exists.
- Telegram against the real bot, the map with the real key, the install card on a real phone, a live Give save
  and sale, card funding, and Honest Money sign-in end to end.
- Server setting, outside this repository: the owner has decided `app.cryptopop.org` is the main address and
  `wallet.cryptopop.org` redirects to it. Until that is applied on the server, member sign-in cannot finish on
  `app.cryptopop.org`.
