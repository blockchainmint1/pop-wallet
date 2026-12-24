# CryptoPOP Wallet — top up with Seeds person-to-person sellers, VectorPay removed (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `feat/topup-seeds-p2p`, based on main `f7514d7`
- **Code commit:** `8020f78`
- **Status:** implemented, type-checked, tested, production build passes, and the new sheet was opened in a browser against the live Seeds sellers feed. **Not merged, not deployed. No Seeds trade has been carried out.**

## What changed for the owner

"Top up" on the wallet home now offers:

1. **Buy TSD from a person.** Lists people selling TSD on Seeds (seeds.honest.money, part of the honest.money ecosystem). Each row and the "Open the Seeds marketplace" button link to Seeds with this wallet's own TSD address, so Seeds delivers the coins straight to the wallet. The trade, chat, payment and release all happen on Seeds.
2. **Stablecoins (USDC or PYUSD)** through the TSD bridge. Unchanged.

Bank top-ups through VectorPay are gone. In the previous version that option was already shown as "Coming soon" and could not be started from the screen.

## Source and specification

- Ported from the give wallet (`blockchainmint1/give-wallet` at `e91ce2c`): `seeds-offers.ts`, `seeds-offers.functions.ts`, `seeds-buy-link.ts`, `seeds-sellers-panel.tsx` and their tests.
- Seeds' own instructions, read on the date above: `https://seeds.honest.money/api#p2p` and `/api/public/v1/p2p/info`. No key, sign-up or fee. Buy link: `https://seeds.honest.money/p2p?asset=TSD&offer={id}&to={buyer TSD address}&app={your-key}`. `app` is 2 to 20 lowercase letters, digits or hyphens, saved by Seeds as an unverified note.
- This wallet's app key is `pop-wallet`, its honest.money site code. A test keeps it equal to the server's `HME_SERVICE`.

## Files

| File | Change |
| --- | --- |
| `src/lib/seeds-offers.ts` (new) | Fixed Seeds origin and URLs; strict schema for a sellers row (UUID id, TSD, sell, USD, bounded numbers, handle pattern); anything else is dropped; cheapest first, at most 25. Unchanged from the give wallet. |
| `src/lib/seeds-offers.functions.ts` (new) | `listSeedsTsdOffers`: one public GET to Seeds from the server, no input, no wallet data, redirects not followed, 12 s limit, any failure reported as "unavailable". Unchanged from the give wallet. |
| `src/lib/seeds-buy-link.ts` (new) | `seedsBuyUrl`: builds the link on the fixed origin; adds `offer` only if it is a UUID and `to`/`app` only if the address is a valid TXC/TSD address. Adapted: app key `pop-wallet`. |
| `src/components/wallet/seeds-sellers-panel.tsx` (new) | The panel. Nothing is requested from Seeds until "Buy TSD from a person" is tapped. Shows the receiving address before any link is offered, and only when the wallet is unlocked and the address is the wallet's own. Links open in a new tab with `noopener noreferrer`. Adapted: two lines of wording. |
| `src/components/wallet/topup-sheet.tsx` | Rewritten: Seeds panel, stablecoins button, and a read-only list of bank orders placed earlier on this device (shown only if any exist). The amount, details, review and hand-off steps are removed, as is the unused cash-out side. |
| `src/lib/handoff.functions.ts` | Removed `startHandoffOrder` (created an order at VectorPay and a database row) and `getHandoffStatus`. Kept `getOrderStatuses`. |
| `src/lib/handoff.server.ts` | Removed the signed order request (`postOrder`), the order endpoint address and `cashoutDepositAddress`. Kept signature verification for VectorPay's status updates. |
| `src/lib/handoff.ts` | Removed pricing, fee, asset list, disclaimers and order saving. Kept reading earlier order records and status labels. |
| `src/components/wallet/wallet-dashboard.tsx` | Caller no longer passes `side`. |
| `src/routes/privacy.tsx` | The "Payments" item (VectorPay and Plaid) is replaced by one describing Seeds: the list is read without sending anything about the member; tapping a Seeds button passes the wallet's public TSD address to Seeds. **Legal wording: for the owner to review.** |
| `src/routes/help.tsx`, `README.md`, `AGENTS.md` | Help entry "Topping up with TSD"; README feature line; project rule. |

**Left in place on purpose:** `/api/public/vectorpay-status` (signed status updates from VectorPay), the order status page `/wallet/order/$id`, `getOrderStatuses`, the `onramp_orders` table and the device's saved order records. They only serve orders placed before this change. They can be removed once the owner confirms no such order is outstanding.

**Server settings no longer read:** `VECTORPAY_ORDER_WEBHOOK_URL`, `VECTORPAY_WEBHOOK_URL`, `CASHOUT_DEPOSIT_ADDRESSES`. Still read: `VECTORPAY_WEBHOOK_SECRET` (or `VECTORPAY_WEBHOOK`), for status updates only.

**Not changed:** keys, signing, sending, the bridge top-up, the database, anything about cards or payments.

## Points for review

1. **What leaves the wallet.** The sellers read sends nothing about the member. The only data shared is the wallet's public TSD address, placed in a link the member taps, after the address is displayed with an explanation. No key, phrase, balance or account detail is involved.
2. **What comes in from Seeds is treated as untrusted.** Rows are schema-checked and dropped if anything is off; text is rendered as text; link targets are built locally from the fixed origin plus a validated id or handle. Seeds' own `url` fields are ignored.
3. **Delivery address integrity.** The address is put in the link; Seeds then shows "Coins go to" on its trade page. The panel tells the member to check that it matches before paying. The wallet cannot verify what Seeds does with the address.
4. **The wallet takes no part in the trade.** It never asks the member to pay anyone and says so.
5. **Order creation is no longer reachable.** The production build contains no `startHandoffOrder` and no VectorPay order address.

## Verification at `8020f78`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 31 files, 240 tests pass (232 before, 8 new: 4 for the sellers list, 4 for the buy link) |
| `vite build` (node-server preset) | succeeds; order creation absent from the output |
| ESLint on touched files | no findings other than the repository's existing formatting rule |
| Browser run (Chromium, local dev server, wallet created from a test phrase) | Top up opens; no request to Seeds before "Buy TSD from a person" is tapped, one after; the live feed returned two sellers; every Seeds link carried `asset=TSD`, the wallet's own address in `to`, `app=pop-wallet`, and the ad id where applicable; links open in a new tab with `noopener noreferrer`; no mention of VectorPay or bank top-ups; no page errors. All other server calls and all requests to other hosts were blocked in that run. |

## Not verified

- **No purchase was made on Seeds**, so delivery of TSD to the wallet's address has not been observed from this app. The link format is Seeds' published one and the give wallet uses the same.
- Not opened in the installed (native) app or on iOS Safari; how the new-tab links open there has not been checked.
- Whether any member has a VectorPay order outstanding is not known from the code.
- The production server's outbound access to `seeds.honest.money` has not been checked; if it is blocked the panel shows only the "See TSD sellers on Seeds" button.

## Not brought over from the give wallet

The give wallet's top-up also has a USDC deposit panel and a card (Stripe) panel. They were not part of this request and are not included.
