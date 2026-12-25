# Review handoff — pop-wallet at `f374a17`

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `feat/tsd-receiving` |
| **Implementation commit to review** | **`f374a17ae8683ba11d5cad770107c7a242810ce9`** |
| Base | `main` at `61862d0db83a3a529f18f11ae1053d79694e0f43` |
| Change against base | https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...f374a17ae8683ba11d5cad770107c7a242810ce9 — source: 15 files, +900 / −365 (the comparison also shows the two handoff files under `docs/`) |
| Supersedes | `dcd8943` (handoff `pop-wallet_dcd8943.md`), which no report has been published for. `f374a17` is `dcd8943` plus one commit that only deletes: https://github.com/blockchainmint1/pop-wallet/compare/dcd89435e5a7bdadd510eda7baab7330096b0da7...f374a17ae8683ba11d5cad770107c7a242810ce9 |
| Dependencies | None added or changed. No migrations. |
| Secrets and settings | `TSD_PARTNER_SECRET` on the wallet server changes meaning: it is now the connection key for `cryptopop-wallet` from the bridge's "Authorized wallets" list (set by the owner on 2026-12-25). No new secret name. |
| Status | Not merged, not deployed. |
| Independent of | `fix/award-tx-unique` (`169b6b7`, awaiting re-review). The two branches touch no file in common. |

Two implementation commits: `dcd8943` (the new flow) and `f374a17` (removal of the old one). The commits between
them and after `f374a17` change files under `docs/` only. No open findings are answered here.

## Why

The owner asked for a TSD deposit address in Top up that needs no Honest Money sign-in. On 2026-12-25 the owner
authorized this wallet on TSD Bridge's admin screen and set the key on the wallet server; the wallet's existing
setup then failed with `401 partner_auth`. Reading the bridge's repository (`tsd-swap` at
`c81d430f7eac10a7207b80545bca3f4fcdcd0737`) showed why:

- The admin screen issues keys for the bridge's **permanent receiving** protocol (`tsd-partner-deposit-v1`,
  `GET …/partner/v1/nonce` and `POST …/partner/v1/deposit-address`).
- The wallet's live code used the bridge's older **sign-in setup** (`POST …/partner/v1/accounts`, an Honest
  Money ticket, a bridge account). The bridge checks that against a secret in its own server environment.
- The bridge routes any request named `pop-wallet` to the older setup (`nonceRequestIsReceiving`), so a
  receiving key registered under that name cannot be accepted. The owner has since authorized the wallet under
  `cryptopop-wallet` instead.

This change moves the wallet to the receiving protocol under the name `cryptopop-wallet`.

## Scope

| File | Change |
|---|---|
| `src/lib/tsd-receiving.ts` (new) | Pure rules. `receivingMessage(...)`: the exact text the wallet signs. `interpretNonceReply`, `interpretReceivingReply`: a strict (zod `.strict()`) description of the only reply that may put a deposit address on screen; everything else becomes a refusal with the wallet's own wording. `feeLabel`. |
| `src/lib/tsd-receiving.server.ts` (new) | The two bridge calls. Reads `TSD_PARTNER_SECRET` (trimmed; must be 64 hex characters or nothing is sent). Headers `X-Partner: cryptopop-wallet`, `X-Timestamp`, `X-Signature` = hex HMAC-SHA256(key, `${timestamp}.${rawBody}`). 20 s timeout. Logs the HTTP status and refusal code only. |
| `src/lib/tsd-receiving.functions.ts` (new) | Two server functions, **no sign-in required**: `getTsdReceivingNonce`, `getTsdDepositAddress`. Per-visitor limit of 4 a minute each. `checkReceivingRequest` runs before anything is forwarded. |
| `src/lib/tsd-receiving.test.ts` (new) | 57 tests. |
| `src/components/wallet/auto-topup-panel.tsx` | Rewritten. One button, "Show my deposit address". The wallet signs on the device, the result is shown with QR code, copy, limits, fee and a USDC-only warning. The Honest Money popup and the "check your email" state are gone. |
| `src/components/wallet/bridge-topup-sheet.tsx` | Guide steps reworded. Only USDC guides are listed (`OFFERED_PROVIDERS`); see "Behaviour changes" below. |
| `src/components/wallet/topup-sheet.tsx`, `src/routes/help.tsx`, `README.md` | Wording: "Stablecoins (USDC)", the help answer, the README's file list and secret description. |
| **Deleted in `f374a17`:** `src/lib/tsd-partner.server.ts`, `src/lib/tsd-partner.functions.ts`, `src/lib/tsd-link-message.ts`, `src/lib/tsd-partner.test.ts` (9 tests), `src/routes/sso-tsd.tsx` | The older sign-in setup, which no screen starts any more. With them go the signed-in server functions `getTsdBridgeNonce` and `linkTsdBridge`, the `POST …/partner/v1/accounts` client, and the `/sso-tsd` approval page. The owner approved the deletion on 2026-12-25. |
| `src/routeTree.gen.ts` | Generated file, rewritten by the build: the `/sso-tsd` route is gone (−21 lines). |

### The flow

1. Browser calls `getTsdReceivingNonce`. The wallet server asks the bridge for a nonce and returns it with an
   issue time taken from the server's clock, set 5 seconds back.
2. The browser builds `receivingMessage({ destination: <own address>, nonce, issuedAt })` and signs it with the
   wallet key on the device. The key bytes are zeroed afterwards. Nothing but the signature leaves the device.
3. Browser calls `getTsdDepositAddress` with `{ address, nonce, issuedAt, signature }`. The input schema is
   strict and has no `message` field.
4. The wallet server rebuilds the message from those fields, requires `0 ≤ age ≤ 5 minutes`, verifies the
   signature against the address with `verifyTxcMessage`, and only then forwards
   `{ destination, nonce, issuedAt, message, signature }` to the bridge.
5. The bridge's reply is shown only if it is `200`, matches the strict shape, and names the same address. The
   browser checks the address again before displaying.

### What the signed message is

```
Texas Stable Dollar — permanent receiving-only registration
Protocol: tsd-partner-deposit-v1
Bridge: https://tsd.honest.money
Partner: cryptopop-wallet
Destination: <the wallet's own address>
Nonce: <bridge nonce>
Issued: <ISO time>
```

It is the bridge's `nectarReceivingMessage(input, partner)` for this partner name, line for line. It names one
destination, the wallet's own address, and is bound to a one-use bridge nonce. Because the server rebuilds the
text itself, the server function cannot be used to have the bridge key vouch for any other message.

## Behaviour changes to weigh

1. **Two server functions are open to visitors who are not signed in.** That is the point of the request. What
   stands between a visitor and the bridge: the per-visitor limits, and for registration a valid signature from
   the address named. A nonce request has no such proof (the nonce is needed before signing), so a visitor can
   make the wallet server spend bridge nonce requests up to the per-visitor limit.
2. **The bridge counts requests per wallet app, not per member.** Its `rateLimit('partner:<name>')` allows 20
   requests a minute for all of `cryptopop-wallet`, and each address lookup costs two. So about 10 lookups a
   minute across every user, and a few visitors hammering the nonce function could use up the allowance and
   lock others out for that minute. The wallet's limiter is per server instance and per IP (existing
   `rate-limit.server.ts`), so it reduces this and does not prevent it. Mitigation in this change: the address
   is kept in memory after the first lookup, so reopening the sheet costs nothing. A larger allowance or a
   per-destination allowance is the bridge's to grant. Not solved here.
3. **PayPal and Venmo guides are off the list.** They told the member to send PYUSD on Ethereum. The bridge
   publishes these deposit addresses as USDC only (its `terms()` filters to USDC on Base and Ethereum), and the
   wallet's reply check refuses any other coin. Whether the bridge would credit PYUSD sent to such an address
   was not established, so the wallet no longer suggests it. The two provider entries remain in the file,
   unlisted. Reported to the owner.
4. **The deposit address is not stored.** It is held in memory for the page's lifetime and fetched again after
   a reload, with a fresh signature. Nothing is written to local storage or the database, so a tampered device
   store cannot substitute an address.
5. **The issue time comes from the wallet server**, so a phone with a wrong clock can still register. The
   server's own check and the bridge's check both still apply.

## Not changed, and left over

- **The older sign-in setup is removed** (see Scope). Nothing in `src/` refers to the deleted files. One test in
  `src/lib/hme.test.ts` still uses the string `/sso-tsd`: it checks that the return-path rule refuses `/sso`
  without refusing a longer path that merely starts the same way, and is correct with or without that page.
  Honest Money may still list `https://app.cryptopop.org/sso-tsd` as a registered return address for
  `pop-wallet`; it now leads to the wallet's not-found page. Removing it is Honest Money's setting, not changed here.
- The popup connection in `bridge-topup-sheet.tsx` (`tsd-topup-v1`, `connect()` / `approve()`): untouched. No
  button starts it from a fresh sheet; it was already unreachable before this change.
- `TOPUP_DEPOSITS_ENABLED` stays `true`. Seeds ("Buy TSD from a person") is untouched.

## Test results at `f374a17`

| Check | Result |
|---|---|
| `tsc --noEmit` | Clean |
| `vitest run` | 54 files passed, 2 skipped; **615 tests passed**, 25 skipped (the browser suites). At `dcd8943`: 55 files, 624 tests; the difference is the deleted file's 9 tests |
| `src/lib/tsd-receiving.test.ts` | 57 passed |
| ESLint on the six touched source files (at `dcd8943`) | Formatting (`prettier/prettier`) reports only, 181 against 192 on the same two components at base; two pre-existing hook warnings in `bridge-topup-sheet.tsx`; nothing else |
| Production build (`NITRO_PRESET=node-server vite build`) | Passed at `f374a17`. Nothing in the output contains `sso-tsd`, `hm_handoff` or the old sign-in message. At `dcd8943`: `Show my deposit address` is in the browser bundle; `TSD_PARTNER_SECRET` and `X-Signature` are not |
| ESLint | Run at `dcd8943` (below); not re-run at `f374a17`, which only deletes |

What the 57 tests cover: the message text; the partner name; the HMAC headers against Node's own `createHmac`;
the nonce request (URL, method, empty body); the registration body (exactly five fields, signature over the
bytes sent); nothing sent when the key is missing, short or not hex; a key with a trailing line break; no
answer from the bridge; logs free of the key, signature, address and nonce; 5 malformed nonce replies; 11
malformed address replies including another coin, a duplicate network, an extra field and another wallet's
address; non-200 statuses carrying a well-formed body; each of the bridge's 8 refusal codes mapped to the
wallet's own wording; 5 forged or mismatched signatures; future and stale issue times; the strict input shape.

### Checked against the bridge's own code (at `dcd8943`; not part of the committed suite)

The bridge's files `nectar-receiving.ts`, `nectar-receiving-handler.server.ts`, `receiving-partners.ts` and
`wallet-signature.server.ts` were copied from `tsd-swap` at `c81d430` with the bridge's own library versions
(zod 3, `@noble/secp256k1` 3, `@noble/hashes` 2), and the wallet's functions were run against the bridge's
`runNectarReceivingRequest` with stand-in storage. 5 of 5 passed:

- `cryptopop-wallet` is routed to receiving, is a valid name, and is not reserved; `pop-wallet` is not routed
  to receiving.
- The wallet's message equals the bridge's for the same input.
- Nonce → on-device signature → wallet server check → registration returns `ready` with the deposit address.
  The bridge's own HMAC check and its own `verifyTxcSignature` accepted the wallet's output.
- A different key is refused `partner_auth`; another wallet's signature is refused `bad_signature`.

### In a browser (at `dcd8943`; local dev server, bridge replaced by an in-process stand-in)

Chromium, 420×900. Wallet created and unlocked, Top up → Stablecoins (USDC) → Show my deposit address.

- With no key on the server: "Deposit addresses aren't switched on yet." No request left the server.
- With a key and the stand-in: the stand-in received one authenticated `GET nonce` and one authenticated
  `POST deposit-address` whose body had exactly `destination, nonce, issuedAt, message, signature`; the panel
  showed the address, QR code, "Minimum $10 · maximum $100,000 per deposit · 0.5% fee", the USDC-only warning
  and the wallet's own address as the destination. Guides listed: Coinbase, MetaMask.

## Unresolved checks

- **Live bridge: the nonce step is confirmed, the registration step is not.** On 2026-12-25 the owner ran a
  signed, empty nonce request as `cryptopop-wallet` from the production web container, using the key stored
  there, and the live bridge answered `200`. That confirms the key, the name and the request signing against
  the deployed bridge. It was a one-off command, not the new code, and it did not register an address. The
  deployed bridge's version was not confirmed to be `c81d430`.
- No real deposit has been made to an address obtained this way. The first one should be a small amount.
- Whether PYUSD sent to a receiving address is credited (bridge question).
- The bridge's 20-a-minute allowance per wallet app (bridge question; see behaviour change 2).
- The bridge's daily ceiling of 100 first-time wallets for this app, as shown on its admin screen: the wallet
  shows "Too many requests. Wait a minute and try again." for `rate_limited`, which is the wrong advice when
  the daily ceiling is the cause. The bridge returns the same code for both.
- Browser suites (the 25 skipped tests) were not re-run.
- The browser walk-through and the cross-check against the bridge's code were run at `dcd8943` and not repeated
  at `f374a17`. The files they exercise are byte-identical in both commits.

## Release notes for the owner

No migration. After approval and merge: pull, `bin/up cryptopop`. The key is already set as
`TSD_PARTNER_SECRET`. The bridge entry `pop-wallet` should stay switched off or be removed on the bridge side.
