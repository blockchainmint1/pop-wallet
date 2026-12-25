# Review handoff — pop-wallet at `8dee42d`

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `feat/tsd-receiving` |
| **Implementation commit to review** | **`8dee42d4723602ca39b1406e09e4727519989c2d`** |
| Base | `main` at `61862d0db83a3a529f18f11ae1053d79694e0f43` |
| Change against base | https://github.com/blockchainmint1/pop-wallet/compare/61862d0db83a3a529f18f11ae1053d79694e0f43...8dee42d4723602ca39b1406e09e4727519989c2d — source: 17 files, +1401 / −494 (the comparison also shows handoff files under `docs/`) |
| Change since the last reviewed commit | https://github.com/blockchainmint1/pop-wallet/compare/f374a17ae8683ba11d5cad770107c7a242810ce9...8dee42d4723602ca39b1406e09e4727519989c2d — one implementation commit, 7 source files |
| Answers | Audit reports `pop-wallet_dcd8943.md` and `pop-wallet_f374a17.md` on `auditor/reports` (read at `113f688`): TSD-001, TSD-002 |
| Dependencies | None added or changed. No migrations. |
| Secrets and settings | Unchanged from `f374a17`: `TSD_PARTNER_SECRET` is the connection key for `cryptopop-wallet`. |
| Status | Not merged, not deployed. No address registered, no deposit made. |
| Independent of | `fix/award-tx-unique`. The two branches touch no file in common. |

Implementation commits on the branch: `dcd8943` (the receiving flow), `f374a17` (removal of the old sign-in
setup, reviewed and reported complete), `8dee42d` (this one). Commits after `8dee42d` change files under `docs/`
only. For the protocol, the signed message, the server checks and the open behaviour notes that this commit
does not change, see `pop-wallet_f374a17.md`.

## Responses by finding

### TSD-001 (High): deposit instructions can disagree with supported networks — fixed

Both parts of the finding were real. The guide list was filtered by coin only, and the panel printed the
bridge's `label` text.

| Acceptance point | What `8dee42d` does |
|---|---|
| Derive display names from the chain ID | `RECEIVING_CHAINS` in `src/lib/tsd-receiving.ts` is the wallet's own table: chain → name and USDC contract. `interpretReceivingReply` builds each network as `{ chain, name, tokens }` with `name` from that table. The reply's `label` must still be present (the bridge sends it and the shape is strict) but is dropped there, so no screen can print it. `networkNames(...)` is the only way the panel and guides name networks, in a fixed order. |
| (Added) Inconsistent replies are refused, not only relabelled | A network whose token contract is not that chain's USDC contract (compared without regard to letter case) makes the whole reply `unexpected`: no address is shown. The two contracts are the ones in the bridge's own `bridge-config.ts` at `c81d430`. |
| Share the current wallet's confirmed networks with the guides | The sheet calls `useDepositAddress(address)` once and passes the same `confirmed` value to `DepositAddressPanel` and `TopupGuides`. There is no second source. |
| No unconditional send instructions until support is known | `TopupGuides` renders nothing when `account` is null. Before a lookup the panel names no coin or network and says "Don't send anything before then." |
| Hide incompatible guides or adapt their steps | `guideFits(guide, account)`: a guide is listed, and can be open, only if the bridge confirmed that guide's coin on that guide's chain. `openGuide(...)` re-checks on every render, so a guide left open is dropped when the address changes. If no guide fits, the sheet says so and names the confirmed network. |
| The warning must not contradict the panel | The old "{network} only … the bridge won't see it" is gone. The guide now says "This guide sends on Base. Your address takes USDC on Base or Ethereum only." using the same `networkNames` value as the panel. |
| Wallet changes | `accountFor(address, candidates)` returns only an address whose `destination` equals the wallet on screen. |

Guide step 1 used to send the member back to fetch the address. A guide can now only be open with a confirmed
address, so the guide shows that address with a copy button instead.

### TSD-002 (Low): progress and retry instructions overpromise — fixed

| Acceptance point | What `8dee42d` does |
|---|---|
| A working receipt check, or progress for the new flow | No progress feed exists for this flow, so none is promised. `AFTER_SENDING`, shown on the panel and in every guide: "This screen doesn't show progress. Your TSD balance on the wallet's home screen goes up once TSD Bridge has processed the transfer. Don't send the same transfer again while you wait." The balance is the receipt check: TSD is delivered to the wallet's own address. |
| Advise against repeating a transfer | Same sentence. |
| Neutral retry wording without a known reset time | The bridge's `rate_limited` now reads "TSD Bridge isn't taking more requests from this wallet app right now. Try again later." The bridge sends the same code, body and a fixed `Retry-After: 60` for its per-minute allowance and its daily new-wallet ceiling, so the wallet reads no time from it. |
| The wallet's own limit | The wallet's per-visitor limit does reset after a minute. It keeps "Wait a minute and try again." under its own code `too_fast` (`OWN_LIMIT_REFUSAL`), so the two cannot be confused. |

"TSD usually lands in a few minutes" is removed as well; it was never measured for this flow.

## Scope of `8dee42d`

| File | Change |
|---|---|
| `src/lib/tsd-receiving.ts` | `RECEIVING_CHAINS`, `ReceivingNetwork.name` (replaces `label`), the contract check, `networkNames`, `accountFor`, `guideFits`, `OWN_LIMIT_REFUSAL`, new `rate_limited` wording. |
| `src/lib/tsd-receiving.functions.ts` | Uses `OWN_LIMIT_REFUSAL` for its own limit. No other change. |
| `src/components/wallet/topup-guides.tsx` (new) | The guide data (moved from the sheet, `network` text replaced by `chain`), `guidesFor`, `openGuide`, `AFTER_SENDING`, and the `TopupGuides` view. |
| `src/components/wallet/auto-topup-panel.tsx` | Split into `useDepositAddress` (state, signing, lookup; logic unchanged) and `DepositAddressPanel` (view). |
| `src/components/wallet/bridge-topup-sheet.tsx` | Guide data and markup removed; renders the panel and guides from one `confirmed` value. The popup-connection code below it is untouched. |
| `src/lib/tsd-receiving.test.ts` | 60 tests (was 57): the limit wording, and the reply now carrying `name`. |
| `src/components/wallet/topup-guides.test.tsx` (new) | 13 tests. |

Unchanged since `f374a17`: `tsd-receiving.server.ts` (the bridge calls and key handling), the signed message,
the server-side signature check, the limits.

## Regression tests

`topup-guides.test.tsx` renders the real `BridgeTopUpSheet`, `DepositAddressPanel` and `TopupGuides` to markup.
Each case starts from a raw bridge reply and passes it through the real `interpretReceivingReply`. Stand-ins
are limited to the wallet context, sign-in state, the sheet's frame (which draws into a browser layer), and the
hook's network calls; the hook stand-in still applies the real `accountFor`.

| Case asked for | Test |
|---|---|
| Ethereum only | No guide buttons; the words Base, Coinbase, MetaMask, PayPal, Venmo appear nowhere; panel says "USDC on Ethereum only" |
| Base only | Coinbase and MetaMask listed; the word Ethereum appears nowhere |
| Both | Both orders of the reply give "Base or Ethereum" and the two Base guides |
| No reply yet | No address, no guides, no coin or network named anywhere |
| Lookup failure | Same, with the failure note shown (two different notes) |
| Wallet change | An address confirmed for one wallet renders nothing for another |
| Inconsistent labels | Ethereum labelled "Base" renders as Ethereum with no Base guide; swapped and hostile labels never appear; the checked reply contains no `label` |
| (Added) Inconsistent contracts | Each chain with the other's contract, and with an unknown contract, is refused |
| Guides | Opened only when coin and network are confirmed; an open guide is dropped when it stops fitting; PYUSD guides never open; every guide × every network combination checked |
| Guide warning | Agrees with the panel for Base only and for both |
| TSD-002 guide | No "progress shows", "usually lands", "few minutes", "Come back here" anywhere; `AFTER_SENDING` on the panel and in each guide |
| TSD-002 both limit scenarios | Per-minute and daily replies give the neutral wording with no time in it, on both bridge calls; the wallet's own limit keeps its one-minute wording under another code |

These tests import the new component and helpers, so they do not run on the `f374a17` tree. The two defects
at `f374a17` are as the auditor reproduced them; the developer did not re-run the auditor's supplemental tests,
which are not in the repository.

## Test results at `8dee42d`

| Check | Result |
|---|---|
| `tsc --noEmit` | Clean |
| `vitest run` | 55 files passed, 2 skipped; **631 tests passed**, 25 skipped (the browser suites). At `f374a17`: 615 |
| `tsd-receiving.test.ts` + `topup-guides.test.tsx` | 73 passed (60 + 13) |
| ESLint on the eight touched files | Formatting (`prettier/prettier`) reports only, plus 6 warnings: the 2 pre-existing hook warnings in the sheet and 4 "fast refresh" notes for helpers exported beside components (development-only) |
| Production build | Passed. The removed progress wording is not in the output |

### In a browser (local dev server, bridge replaced by an in-process stand-in)

Chromium, 420×900, wallet created and unlocked, Top up → Stablecoins (USDC) → Show my deposit address.

- **Stand-in confirms Ethereum only, labelled "Base":** panel says "Send USDC on Ethereum"; "USDC on Ethereum
  only"; no guide buttons; "We don't have a step-by-step guide for Ethereum yet."
- **Stand-in confirms both:** panel says "Base or Ethereum"; Coinbase and MetaMask listed. Opening Coinbase
  shows the deposit address, four steps, "This guide sends on Base. Your address takes USDC on Base or
  Ethereum only.", and the after-sending note.

The cross-check against the bridge's own handler was run at `dcd8943` and not repeated; the server file and the
signed message are unchanged since.

## Unresolved checks

Carried over from `pop-wallet_f374a17.md`, none of them changed by this commit:

- Live registration, and a real deposit and its TSD credit. Only the nonce step has been run against the live
  bridge (owner, 2026-12-25, `200`).
- The bridge's allowance of 20 requests a minute for the whole wallet app, and its daily ceiling of 100 new wallets.
- Whether PYUSD sent to a receiving address is credited. The PayPal and Venmo guides stay in the data and can
  never be shown unless the bridge confirms PYUSD and the wallet's reply check is changed to accept it.
- Honest Money may still list `https://app.cryptopop.org/sso-tsd` as a return address for `pop-wallet`.
- The 25 browser-suite tests were not re-run.

New with this commit:

- If the bridge confirms only Ethereum, the wallet has no step-by-step guide to offer (both USDC guides are
  written for Base). It says so. Writing Ethereum guides is content work, not done here.
- The popup-connection code in `bridge-topup-sheet.tsx` (`tsd-topup-v1`, including its "Top-up progress"
  list) is still in the file and still cannot be started from the sheet. Left as it is.

## Release notes for the owner

No migration and no new secret. After approval and merge: pull, `bin/up cryptopop`. Then the auditor's release
order: check registration, destination, QR, copied address, networks and limits; one small USDC deposit on a
confirmed network; confirm the TSD credit before anything wider.
