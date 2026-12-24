# Review handoff — pop-wallet at `461b7f5`

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/pop-grant-broadcast` |
| **Implementation commit to review** | **`461b7f59431f6efb1c9e4116ec049d75b6093ab4`** |
| Base | `main` at `5bf9d562686dfa81fb6352e92d9dd6c336cf0de8` (deployed 2026-12-24; contains the conditionally approved `2d04d16`) |
| Change against base | https://github.com/blockchainmint1/pop-wallet/compare/5bf9d562686dfa81fb6352e92d9dd6c336cf0de8...461b7f59431f6efb1c9e4116ec049d75b6093ab4 — 22 files, +692 / −85 |
| Dependencies | None added or changed. No migrations. No new secrets or settings. |
| Status | Not merged, not deployed. No production data changed by the developer. |

Commits after `461b7f5` on this branch change files under `docs/` only.

This is new work, not a response to open findings: the last report (`pop-wallet_2d04d16.md`, conditional
approval) has none open. Item D-1 is a defect found in production after `main` was deployed. D-2 to D-4 are
owner requests from the same day. Each is one commit and can be reviewed, accepted or held on its own.

| ID | Commit | What | Risk area |
|---|---|---|---|
| D-1 | `ff0c609` | POP grants are broadcast through our node only; a refusal is final | **Money path: token issuance** |
| D-2 | `5a0c07c` | Telegram linking accepts the code in any form and reports failures | Card approvals channel |
| D-3 | `cbd94f9` | Refer card: Share button and QR code; invite link target | Display only |
| D-4 | `eb684e6`, `461b7f5` | Checkout says why a Give store payment is not split; POP page names the cause | Display only; touches the audited split rule's file |

## D-1 — POP grants displaced each other (production incident, 2026-12-24)

### What happened

After `main` was deployed the owner ran the catch-up once by hand
(`GET /api/public/pop-claims-retry`). The database then showed all 9 previously failed awards as `sent`
(84 `sent`, 0 `failed`). The public explorer shows otherwise:

| | |
|---|---|
| Issuer | `TbMELaDs18ANkWuF21iCWt7xYdmWx7GS9S` (property 37) |
| Confirmed in block 401947 | 8 grants, chained from coin `eb43a655…:2`: `0cff9081…`, `41f1d5b8…`, `5f234686…`, `b563da4a…`, `1e71d6cd…`, `994ecebd…`, `c18b4190…`, `5f430557…`; 10 POP in total, memo "Purchase @ honest.money" |
| Never confirmed | `764d70d0f5ef79ff4e72d56293462795a2b846eabc0cf1d547c082b9fea8f33e`, 1 POP, memo "Shopping at honest.money". It spent the same coin `eb43a655…:2` as `0cff9081…`, sat alone in the explorer's waiting list while two blocks were mined without it, and is no longer known to the explorer (HTTP 404) |
| All nine | to one wallet, `Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo` |

So one award is marked `sent` with a transaction that can never confirm.

### Cause

`broadcast()` in `src/lib/txc.server.ts` posted each grant to the explorer and, **when the explorer answered
with an error, sent the same transaction through our node**. The coins for the next grant are chosen from the
node's view (`gettxout` with the waiting list, plus `getrawmempool`). The node had not heard of the first grant,
which only the explorer held, so it offered the same coin. The explorer refused the second grant as a conflict;
the fallback pushed it through the node, which accepted it. The node's chain reached the miner and the
explorer's copy was dropped. This predates the catch-up; sending nine grants in a row exposed it. The first
grant came from the claim retry and the other eight from the award catch-up, both inside one request.

This is not POP-001 (a stale worker re-taking an award) and the catch-up's selection behaved as reviewed: each
award was taken once and sent once. The fault is one layer down, in how a signed grant leaves the server.

### Change

- New `src/lib/grant-broadcast.ts`: `broadcastGrant(rawHex, txid, node)`. One route, our node.
  - accepted → the node's transaction id
  - refused (the node returned an error object) → `broadcast failed: node refused: <reason>`. Nothing else is
    tried. The existing rebuild-on-`txn-mempool-conflict` loop in `buildAndBroadcast` still applies, because the
    refusal text is kept; it builds a new transaction from a fresh view, it does not re-route the refused one.
  - refused because the node already holds this same transaction → success
  - no usable answer (network error, 30 s timeout, a reply that is not the node's) → wait 2 s, ask the node once
    whether it has the transaction (`getrawtransaction`); if not, `broadcast failed: no answer from the node …`
- `readNodeAnswer` reads the node's reply by its body, since the node reports a refusal as an error object on
  HTTP 500. The old `rpc()` helper discarded that body; it is unchanged for other calls.
- `txc.server.ts`: `broadcast()` removed; `buildAndBroadcastLocked` calls `broadcastGrant` with the
  transaction's own id. The explorer is still read for the issuer's coin list and raw transactions, as before.
- Every failure starts with `broadcast failed`, which `neverLeftServer` (reviewed under POP-001) treats as
  "may have gone out": never resent automatically.

Availability is not reduced in practice: building a grant already needs the node (`omni_createpayload_grant`),
so the explorer route only ever helped in the instant between building and sending.

### Tests (`src/lib/grant-broadcast.test.ts`, 12)

- `broadcastGrant`: accepted; refused (sent exactly once, existence not even queried); already-held; no answer
  with and without the node holding it; every failure is rejected by the real `neverLeftServer`.
- `readNodeAnswer`: acceptance, refusal on HTTP 500 and 200, and four kinds of non-answer.
- A model of the incident: two holders of waiting transactions that do not inform each other. The old routing,
  written out in the test, marks two grants as accepted on one coin. `broadcastGrant` chains nine grants, each
  on the previous one's change, with no coin spent twice, and reports a grant built on a spent coin as refused
  with `txn-mempool-conflict`.

### Not covered, and residual risk

1. **Nothing here was run against the real node.** The reply shapes are the standard ones; the node's actual
   refusal text for a conflict has not been observed since the old code discarded it.
2. **The lost award is still marked `sent`.** The developer gave the owner a one-row SQL reset keyed on
   `tx_hash like '764d70d0%'` and a re-run of the catch-up. Whether it has been run is not known to the developer.
3. **No reconciliation of `sent` awards against the chain.** An award whose transaction later disappears is not
   detected. Not built here; proposed as follow-up.
4. **Another holder of the issuer key.** The cryptopop.org hub holds the same key and can issue grants. If it
   broadcasts while this wallet does, the same collision is possible across systems. Not addressed.
5. `getMempoolChangeUtxos` inspects only the first 100 waiting transactions on the node. If the issuer's change
   is beyond that, the grant fails with `issuer has no UTXOs`, which is resent later. Unchanged.
6. **The same two-route pattern exists for members' own sends** (`src/lib/send.server.ts`, lines 442–450:
   explorer first, node after an error). Not changed in this submission. It carries the same hazard for
   back-to-back sends from one address and may explain the earlier `txn-mempool-conflict` on card funding.

## D-2 — Telegram linking

Owner report: after unlinking and reconnecting, the bot answered "That code didn't match a wallet".

The webhook accepted only `/start CODE` exactly, **ignored the database error on the linking update**, and gave
that one reply for every miss. The cause of the owner's failure is therefore not known; candidates are a
database error on the update, a stale code, or the bot's webhook still pointing at the previous deployment.

- `src/lib/telegram-link.ts` (new): `readLinkMessage` takes the code on its own, after `/start` or `/link`
  (with or without `@bot`), in any letter case. The pattern is the generator's own alphabet (`CP` + 8 of
  `A–H J–N P–Z 2–9`). A bare `/start` asks for the code. Other text gets no reply, as before.
- `webhook.ts`: checks the update's `error`; replies differently for "code isn't current" and "problem on our
  side"; logs `[telegram link] linked | no-match | error (<code>)`, never the code or chat.
- `nfc-cards.functions.ts`: making a code and unlinking now check the database error and throw.
- `nfc-page.tsx`: shows the code with a Copy button, an "Open @bot" button and "Make a new code".

Security notes: the webhook's secret check and the approval callback are untouched. Linking still requires
possession of a current single-use code (8 characters of 32, about 40 bits); a plain message that is a valid
code now attempts the same update a `/start CODE` did. There is no rate limit on attempts, as before.

Tests: `src/lib/telegram-link.test.ts` (4). The webhook route itself has no automated test. Not tested against
the real bot.

## D-3 — Refer card

- `src/routes/leaderboard.tsx`: Share (the device's share sheet, falling back to copy) and a QR code of the
  invite link, shown under the buttons and scrolled clear of the bottom bar.
- `src/lib/share-link.ts` (new) with 4 tests.
- `src/lib/hme-affiliate.ts`: the Honest Money invite link forwards to `https://app.cryptopop.org/` instead of
  `wallet.cryptopop.org` (owner's decision on the main address). `cryptopop.org` hosts are on Honest Money's
  forwarding list (`ALLOWED_HOST_SUFFIXES`, honest-money `7db05ea`).

No referral crediting is added; the card still says referral POP isn't live. For a member not signed in to
Honest Money the link remains `?ref=<wallet address>`, which the wallet records nowhere unless the new member
gives an email (pre-existing).

## D-4 — Give at checkout and on the POP page

Owner report: at a Give store with a cause picked, a $0.23 payment showed no split. That is the audited rule
(both shares must be at least one cent: $0.50 at a 10% store), but the checkout gave no reason.

- `src/lib/give/split-rule.ts`: `giveSplitOutcome` returns the split or the reason (`not-give-store`,
  `no-cause`, `cause-not-listed`, `unavailable`, `below-minimum` with the amount). **`giveSplitFor` is now
  `giveSplitOutcome(...).split`**; card taps (`card/pay.ts`) still call `giveSplitFor`. The conditions and their
  results are the same; all pre-existing `split-rule` and Give payment-flow tests pass unmodified, and the new
  tests assert `giveSplitFor` equals the outcome's split in every case. Please check this refactor for
  equivalence, since the rule was reviewed in its earlier form.
- `nectarpay-sheet.tsx`: the review screen shows the reason under the amount when there is no split.
- `give-view.tsx`: one sentence added about very small payments.
- POP page: the Give tile says "Giving to <cause>" with a tick (`use-give-selection.ts`, `giveTileLine`). It
  reads the phone's copy, then the account's saved choice through the reviewed `loadChoice`; names come only
  from the verified list. `give.tsx` now imports the phone store from `choice-client.ts` instead of defining it.

Tests: 5 added to `split-rule.test.ts`, 1 to `give-view.test.tsx`. The checkout note's rendering is not covered
by an automated test.

## Test results at `461b7f5`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 53 files passed, 2 skipped; **545 tests passed**, 25 skipped (browser cases, run separately) |
| New tests | 26: grant broadcast 12, Telegram link 4, share 4, split reasons 5, Give tile 1 |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Card page browser suite (`e2e/card-page.browser.test.ts`) | 11 passed, 3 conditional skips; run at `cbd94f9`, card page files unchanged since |
| Real-browser script (development server, simulated server replies, NectarPay's live signed list; not in the repository) | Telegram block: bot link carries the code, Copy code puts it on the clipboard; Give tile: "Giving to Monson Church" with a tick; Refer: QR 208 px, clear of the bottom bar, **decoded from the screenshot to the invite link**; Share fell back to copy on desktop Chromium; no page errors |

## Unresolved checks

- D-1 against the real node and chain: two purchases in quick succession, both grants confirmed.
- D-2 with the real bot: link, an approval request, unlink.
- D-3 on a phone: the native share sheet.
- D-4 at a real Give store: a payment of $0.50 or more showing three recipients, and one under it showing the note.
- Carried over from `pop-wallet_2d04d16.md`: the PostgREST staging checks for POP-001/002 and the stale-device
  checkout test. Since then, live: Honest Money sign-in on `app.cryptopop.org` and the map were reported
  working by the owner; the issuer key is confirmed by the eight grants above.
