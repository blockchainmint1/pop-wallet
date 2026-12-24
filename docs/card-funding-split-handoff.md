# CryptoPOP Wallet — fund a card's fee TXC as several coins (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `feat/card-funding-split`, stacked on `fix/back-to-back-taps` (`c0f221b`), which is based on main `f7514d7`
- **Code commit:** `4bdd059`
- **Review order:** after, or together with, the back-to-back tap fix. This branch contains that fix.
- **Status:** implemented, type-checked, tested, production build passes. **Not merged, not deployed, not run against the live chain. This change extends the on-device transaction check.**

## Why

Each card tap spends one coin from the card's pocket to pay the network fee and gets the remainder back as change, which is unconfirmed until the next block. A pocket funded with one coin makes every tap depend on the tap before it. The owner asked for the fee TXC to be split when a card is funded, so taps made close together each spend their own confirmed coin.

The companion fix (`fix/back-to-back-taps`) already stops the reported error by remembering what the server just spent. This change removes the dependency itself for the first several taps after funding.

## What changes for the owner

Pressing **Fund** on a card still sends one transaction and asks for one approval. The fee TXC now arrives in the pocket as up to eight coins:

| Fee TXC sent | Coins |
| --- | --- |
| under 0.002 | 1 (not split) |
| 0.002 to 0.0029… | 2 |
| 0.005 | 5 |
| 0.008 or more | 8 |

One coin per 0.001 TXC, at most eight. The coins are equal; any remainder goes on the first. The total delivered is unchanged to the satoshi. Each extra coin adds 34 bytes to the funding transaction (340 satoshi at the usual 10 sat/vB).

Cards that are already funded keep their single coin until they are next funded.

## Changes

| File | Change |
| --- | --- |
| `src/lib/txc-parts.ts` (new) | `txcPartsFor(sats)`: how many coins. `splitSats(total, parts)`: the exact sizes. Pure arithmetic, no keys, no network; used by the builder, the page and the on-device check so all three agree. |
| `src/lib/wallet/transaction-policy.ts` | **On-device check.** `SendIntent` gains optional `txcParts`. See "The on-device rule" below. |
| `src/lib/send.server.ts` | `buildUnsignedSend` accepts `txcParts` (2 to 8). It writes one output per coin to the single recipient, then change, and sizes the fee for the extra outputs. It refuses a split with no TXC component, a count outside 2 to 8, and any coin under the 10,000 sat network minimum. Without `txcParts` the transaction is byte-for-byte what it was. |
| `src/lib/send.functions.ts` | `prepareSend` accepts `txcParts` as an integer from 2 to 8. |
| `src/components/nfc/nfc-page.tsx` | `loadCard` works out the count with `txcPartsFor` and includes it in the request it then validates and signs. Three lines. |
| `AGENTS.md` | One rule. |
| Tests | `txc-parts.test.ts` (6), 14 new cases in `transaction-policy.test.ts`, `card-funding-split.server.test.ts` (8). |

**Not changed:** card tap payments (their request never carries `txcParts`), giving splits, ordinary sends, key handling, the tap endpoint, the database.

## The on-device rule

Before, `validateSend` required exactly one output to the recipient, of exactly the approved amount (10,000 sat plus any TXC riding with a TSD send, or the TXC amount for a plain TXC send).

Now:

1. Without `txcParts`, nothing changes: exactly one recipient output of exactly that amount. An existing test and a new one confirm a split transaction is refused against an unsplit request, so the server cannot split an ordinary payment.
2. With `txcParts`:
   - it must be an integer from 2 to 8;
   - a TSD request must also carry `txcAmount` (there has to be TXC to split);
   - the wallet computes the expected coins itself, `splitSats(total, txcParts)`, from the approved total; nothing about the sizes is taken from the transaction or the server;
   - every expected coin must be at least 10,000 sat;
   - each output to the recipient must equal one not-yet-matched expected coin, and every expected coin must be matched exactly once. Order does not matter;
   - any other output is still refused unless it is the single token payload or the single change output back to the source (unchanged rules).
3. The fee allowance by size becomes `(10 + 148 × inputs + 34 × (1 + coins) + 30 if token) × 200 + 9,999`. For one coin this is the previous formula. The absolute cap of 0.01 TXC is unchanged.

The recipient address, the TSD amount, the token property and the source-ownership checks are untouched.

## Which address receives the TSD

A TSD send names its recipient through the transaction's ordinary outputs: the token layer takes the outputs that are not the token payload, sets aside the sender's change, and reads the recipient from what remains. In a split funding transaction every remaining output pays the card pocket, and change is the last output and the only one back to the sender, exactly as in today's unsplit transaction. Whichever of the remaining outputs the token layer picks, it is the pocket.

**This has been reasoned from the token layer's rules and checked structurally in tests; it has not been confirmed on the live network.** See "Not verified".

## Verification at `4bdd059`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 32 files, 272 tests pass (244 on the tap-fix branch, 28 new) |
| `vite build` (node-server preset) | succeeds |
| ESLint on touched files | no findings other than the repository's existing formatting rule |
| Trial merge with `feat/card-remove-and-sweep` | The same one textual overlap in the option list of `buildUnsignedSend`. Resolved by keeping all options; combined: type-check clean, 346 tests pass, including that branch's tests for emptying pockets that hold many coins. |
| Trial merge with `feat/topup-seeds-p2p` | no overlap |

On-device check, new cases: accepts the exact coins in any order, for TSD with TXC and for TXC alone, and signs. Rejects a satoshi moved between coins; one coin to another address; a missing coin (even with the difference returned as change); an extra coin; one large coin when several were approved; several coins when one was approved; a count different from the approved one; a count outside 2 to 8; a TSD split with no TXC; coins under the network minimum; a fee one satoshi over the size allowance (and confirms the unsplit allowance is unchanged).

End to end, with the real builder, the real on-device check and real keys against a node stand-in that refuses spent coins and an explorer stand-in that only knows the last block:

- 0.01 TXC with TSD arrives as 8 coins in one transaction, all to the pocket, change last, nothing lost, fee equal to the formula;
- TXC alone splits the same way; a small amount is not split; bad requests are refused by the builder;
- after the funding confirms, eight taps before the next block each spend a different confirmed coin; the ninth continues from change;
- funded as one coin, the second tap already depends on the first (the behaviour being improved);
- the pocket's TXC adds up after funding and five taps.

## Not verified

- **No funding transaction of this shape has been sent on the live network.** Before relying on it, fund one card with a small amount (for example 1 TSD and 0.002 TXC, which makes two coins) and confirm the TSD appears in the card's pocket. Alternatively, decode a signed funding transaction on the node with `omni_decodetransaction` and check its `referenceaddress` is the pocket.
- The funding screen was not driven in a browser for this change; the page passes three extra lines into the same request, check and signing path the tests exercise.
- Not tried on iOS Safari or in the installed app.

## Trade-offs

- More coins in a pocket means "Move back" spends more inputs (a slightly larger fee). The card-removal branch already handles up to 100 coins per transaction and more in batches.
- Independence lasts for as many taps as there are confirmed coins. Beyond that, taps continue from change as they do today (and, with the tap fix, without the conflict error).
- The split is fixed policy (0.001 TXC per coin, eight at most). It is not an owner setting.
