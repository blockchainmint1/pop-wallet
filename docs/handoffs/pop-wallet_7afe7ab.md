# Review handoff — pop-wallet at `7afe7ab` (re-submission after "Changes requested" on `461b7f5`)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/pop-grant-broadcast` |
| **Implementation commit to review** | **`7afe7ab4fa43a75f3f36bcf532e9f436008298c9`** |
| Previous submission | `461b7f59431f6efb1c9e4116ec049d75b6093ab4` — verdict: Changes requested (POP-003, GIVE-003 open) |
| Audit report answered | `docs/audits/pop-wallet_461b7f5.md` on `auditor/reports` at `7cbbd646ed1e1b4696d74e0d69e68eea05d0993e` (read through GitHub, not merged) |
| Base | `main` at `5bf9d562686dfa81fb6352e92d9dd6c336cf0de8` (deployed) |
| Change since the previous submission | https://github.com/blockchainmint1/pop-wallet/compare/461b7f59431f6efb1c9e4116ec049d75b6093ab4...7afe7ab4fa43a75f3f36bcf532e9f436008298c9 — application code: 10 files, +288 / −39; the rest is `docs/` |
| Whole change against base | https://github.com/blockchainmint1/pop-wallet/compare/5bf9d562686dfa81fb6352e92d9dd6c336cf0de8...7afe7ab4fa43a75f3f36bcf532e9f436008298c9 |
| Status | Not merged, not deployed. No production data changed by the developer. |

Commits after `7afe7ab` on this branch change files under `docs/` only. Scope, dependencies and the
description of D-1 to D-4 in [`pop-wallet_461b7f5.md`](pop-wallet_461b7f5.md) still apply. No new packages, no
migrations. D-2 (Telegram) and D-3 (Refer) are unchanged since `461b7f5`.

## Responses by finding ID

### POP-003 (Medium) — a different transaction ID can be recorded as the grant

**Accepted and fixed.** `broadcastGrant` returned `r.txid`, the id in the node's reply, without comparing it to
the id the builder computed from the signed transaction.

Change, in `src/lib/grant-broadcast.ts`:

- The function returns only the `txid` it was given, the one computed from the signed transaction. No value
  from a reply is ever returned or recorded.
- `accepted` with the same id → success, with no further lookup.
- `accepted` with a different id → handled like no answer: wait, then ask **the same node** whether it holds
  **the expected id** (`node.has(txid)`). If it does, success under the expected id. If not:
  `broadcast failed: the node answered with a different transaction id; the grant may have gone out`.
  The message does not contain the other id.
- That failure starts with `broadcast failed`, so `neverLeftServer` excludes it from automatic resend.

Managed-property issuance uses the same `buildAndBroadcast` and so the same check; nothing separate was needed.

Against the acceptance criteria:

| Criterion | Test |
|---|---|
| Matching and mismatching ids | `grant-broadcast.test.ts`: "a matching id is not looked up again"; two "audit POP-003" cases |
| Different id → uncertain, check only the expected id through the same node | `hasTx` called once, with the expected id |
| Success only for the expected transaction if present | mismatch + node holds ours → resolves to the expected id |
| Otherwise a broadcast failure excluded from automatic resend | mismatch + node does not hold ours → `broadcast failed…`; `neverLeftServer` false |
| One submission, no alternate route | `send` called once; in the award test, once across the first attempt, a catch-up run and a repeated claim |
| No unrelated hash in the award row | `email-wallet.server.test.ts`, "audit POP-003": the real `awardPop` with `mintGrant` ending in the real `broadcastGrant`; the row is `failed`, `tx_hash` null, and the serialized row does not contain the other id |

Evidence the tests detect the defect: with `grant-broadcast.ts` from `461b7f5` put back, 4 of these tests fail
(both helper cases and two of the three award-row cases); with the fix all pass.

Limit: `mintGrant` itself is replaced in the award test by a stand-in that ends in the real `broadcastGrant`;
the transaction building in `txc.server.ts` is not exercised by any automated test, as before.

### GIVE-003 (Medium) — unconfirmed Give status appears confirmed

**Accepted and fixed.** The tile hook discarded `loadChoice`'s `check`, and checkout computed its note from the
phone's copy without knowing whether the lookup had succeeded.

Tile (`use-give-selection.ts`, `selection.ts`, `leaderboard.tsx`):

- The hook returns `{ selection, check }`. `giveTileLine(selection, check)` shows the tick only for a listed
  cause **and** `check === "confirmed"`.
- Lookup failed, cause cached → "Last saved: <cause>. Not confirmed just now.", no tick.
- Lookup failed, nothing cached → "Couldn't check your Give choice. Tap to see it."
- While asking → "Checking your Give choice…". Wallet locked (not asked) → treated like unconfirmed.
- A failed lookup is retried when the phone comes back online or the app returns to the front.

Checkout (`nectarpay-sheet.tsx`, `checkoutGive` in `split-rule.ts`):

- The lookup now goes through the reviewed `loadChoice`, so its state is kept instead of swallowed.
- Lookup failed, nothing cached → "We couldn't check your Give choice just now, so this payment goes fully to
  the store." It no longer says no cause was picked.
- Lookup failed, cause cached → the cached split is still offered, and the review screen adds "This uses the
  cause last saved on this phone. We couldn't confirm it with our server just now."

**Owner's payment policy preserved.** The owner accepted on 2026-12-24 that QR checkout may use the phone's
last saved cause when the lookup fails. `checkoutGive(opts, false).split` equals `checkoutGive(opts, true).split`
and equals `giveSplitFor(opts)` (asserted). Only the wording differs. The re-confirmation step is untouched:
`sameSplit` still compares recipients and amounts, and a changed split still returns the member to review.
`giveSplitFor`, used by card taps, is not changed in this commit.

Against the acceptance criteria (`give-persistence.test.ts`, "GIVE-003", 8 cases; `give-view.test.tsx`, 5 cases):

| Criterion | Test |
|---|---|
| Positive tick only after confirmation | tile cases; "never ticks while checking, with the wallet locked, or for a cause the list does not name" |
| Cached choice marked unconfirmed on lookup failure | "failed lookup with a cached cause" (tile and checkout) |
| No cache: could not be checked, not "no cause" | "failed lookup with no cached cause" (tile and checkout) |
| Successful empty and successful active lookups | first two cases |
| Choice cleared on a second device | two cases: lookup succeeds; lookup fails then recovers |
| Recovery on retry | "recovery on retry with the cause still active" |
| Policy and re-confirmation preserved | "the unconfirmed label changes the wording only" |

Each persistence case runs the real `readGiveChoice` and `loadChoice` against the database stand-in, then the
same two functions the tile and the checkout call. Real-browser check of the tile (development server,
NectarPay's live signed list, simulated account lookup; script not in the repository):

| Account lookup | Phone copy | Tile | Tick |
|---|---|---|---|
| fails | cause | "Last saved: Monson Church. Not confirmed just now." | no |
| fails | none | "Couldn't check your Give choice. Tap to see it." | no |
| succeeds, cause active | cause | "Giving to Monson Church" | yes |
| succeeds, empty (cleared elsewhere) | cause | "Pick a church or charity to support" | no |

Limits: the checkout note's rendering and the hook's retry on reconnect are not covered by an automated or
browser test; the checkout was not driven in a browser.

### POP-001, POP-002, GIVE-001, GIVE-002

Closed by the auditor. `email-wallet.server.ts` is unchanged (its test file gained the POP-003 cases).
`choice-client.ts`, `recipient.server.ts`, `give-view.tsx` and `matchCause` are unchanged in this commit.

## The lost award — recovery on hold

The report's release order asks that nothing be resent until the earlier transaction and any recovery attempt
are reconciled, and that a hash prefix not be used. The developer's earlier instruction to the owner (a reset
keyed on `tx_hash like '764d70d0%'` followed by a catch-up run) is **withdrawn**. The owner has been asked
whether it was already run. No recovery is proposed in this submission.

## Test results at `7afe7ab`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 53 files passed, 2 skipped; **563 tests passed**, 25 skipped (browser cases, run separately) |
| New since `461b7f5` | 18: POP-003 helper 3 and award row 3; GIVE-003 persistence 8 and tile 5, replacing 1 earlier tile test |
| POP-003 tests against `grant-broadcast.ts` from `461b7f5` | 4 failed |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Card page browser suite | not re-run; card page files unchanged since it passed at `cbd94f9` |

## Unresolved checks

Unchanged from `pop-wallet_461b7f5.md` and the report's release order: two successive grants through the real
node with both credits confirmed; refusal and uncertain results on the real node; reconciliation of the lost
award; the hourly timer; PostgREST selection and overlapping workers; coordination with the other holder of the
issuer key; real Telegram link, approval and unlink; native sharing; a Give checkout below and at the threshold
with register settlement; the stale-device checkout test.

Telegram, from the owner's server on 2026-12-24: `nfc_wallet_telegram` has no unique rule on `tg_chat_id`, the
owner's code was stored for the right wallet and remained unlinked. The cause of the failed link is still open;
the bot's registered webhook address has not been read yet.

## After the review (added 2026-12-24; the reviewed commit is unchanged)

Audit verdict on `7afe7ab`: **Conditional approval**, report `docs/audits/pop-wallet_7afe7ab.md` on
`auditor/reports` at `37565adf9721da08057c6e890e767500a25db52f`. POP-003 and GIVE-003 closed.

**Cached Give policy — owner's decision.** The report asked the owner to confirm the cached-choice policy,
including the case where the account lookup succeeds at review and fails at final confirmation: if the split is
identical, the payment proceeds with the review wording already shown. The owner's answer, 2026-12-24: "Accept
and merge". The behaviour at `7afe7ab` is accepted as it is. The auditor's suggested browser exercise of a
lookup failure at review and again at confirmation has not been run.

**Still open before general rollout** (from the report's release order): the staging and real-node checks,
coordination with the other holder of the issuer key, the Telegram webhook destination and live link test,
phone sharing, and Give checkout below and at the minimum with register settlement. **The missing 1 POP award
remains on hold; this merge does not authorise a resend.**
