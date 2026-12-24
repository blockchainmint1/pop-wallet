# CryptoPOP Wallet — back-to-back card taps (auditor handoff)

- **Date:** 2026-12-24
- **Branch:** `fix/back-to-back-taps`, based on main `f7514d7`
- **Code commit:** `c0f221b`
- **Status:** implemented, type-checked, tested against a simulated stale explorer. **Not merged, not deployed, not run against the live chain.**

## The fault

After the server move, a card tap succeeded. A second tap on the same card moments later failed with a mempool error from the network.

Cause: every tap payment is built from the block explorer's list of the pocket's coins. The explorer takes a few seconds to notice a new transaction. Inside that window it still lists the coin the first tap spent, and does not yet list the change the first tap sent back to the pocket. The second payment was therefore built on a coin that was already spent, and the network refused it (`txn-mempool-conflict` / `bad-txns-inputs-missingorspent`).

The exact wording the owner saw has not been captured from the server log. The diagnosis rests on reading the code path and on reproducing the refusal in a test with a stale explorer; see "Not verified".

## The fix

The server now remembers, in memory and for ten minutes, what it has itself just broadcast from each card pocket:

- the coins that transaction spent, which are skipped;
- the change it sent back to the pocket, which is offered to the builder together with the raw transaction (so the builder does not need the explorer to serve it).

Confirmed coins the explorer lists are still spent first; the remembered change is used only when they do not cover the payment.

Payments from one pocket are also run one at a time, so two taps at the same instant cannot pick the same coin.

| File | Change |
| --- | --- |
| `src/lib/pocket-spends.server.ts` (new) | `createPocketSpends()`: `note(address, rawHex)`, `view(address)` → `{ exclude, known }`, `forget(address)`, `run(address, job)` (per-address queue). `isCoinConflict(error)`. One process-wide instance, `pocketSpends`. No keys, no network, no storage. |
| `src/lib/send.server.ts` | `buildUnsignedSend` and `buildUnsignedSplitSend` accept optional server-internal `known` coins. `getSpendableUtxos` appends them after the explorer's coins (skipping any that are excluded or already listed) and seeds the previous-transaction cache with their raw hex. Coin order, fee formula and everything else are unchanged; without `known` the functions behave exactly as before. |
| `src/lib/nfc-card.server.ts` | `executePayment` wraps build → on-server validation → sign → broadcast in `pocketSpends.run`, passes `pocketSpends.view` to the builder, and records the transaction after a successful broadcast. On a coin-conflict failure it forgets that pocket's memory so the next attempt starts from the explorer again. The card key is now decrypted after the transaction is built and validated, and wiped in a `finally`. |
| `AGENTS.md` | One rule. |
| `src/lib/pocket-spends.server.test.ts` (new) | 12 tests. |

**Not changed:** the transaction validators (`validateSend`, `validateSplitSend`) and what they accept; the intent each tap is validated against; partner signature checks; limits, PIN and approval logic; the database; anything on the device; the main wallet's own send path.

## Points for review

1. **`known` cannot come from a client.** It is not in `PrepareInput` or `SplitInput` (`send.functions.ts`); both are plain `z.object` schemas, which drop unknown keys. Only `executePayment` passes it.
2. **Recording cannot fail a completed payment.** `note` runs after `broadcastRaw` returns and is wrapped in its own `try/catch`.
3. **The memory can be wrong only in one direction that matters:** if a remembered transaction is later dropped by the network, the next payment built on its change is refused as missing inputs. That failure clears the pocket's memory, and the following attempt uses the explorer's list. No funds move incorrectly; one tap fails.
4. **Scope of the memory:** one server process. After a restart, or with more than one instance, behaviour falls back to what it was before this change. The deployment is a single container.
5. **Chains of unconfirmed payments.** Back-to-back taps now spend each other's change, so they form a chain until a block confirms. Nodes commonly allow about 25 linked unconfirmed transactions; a card would need more than that many taps between two blocks to reach it.
6. **Validation is unchanged and still runs on every payment** before signing, against the same intent as before. The new inputs only widen which of the pocket's own coins may fund the fee.
7. **Queue.** `run` chains jobs per address and continues after a failed job. A payment that hangs would hold later taps on the same card for as long as its network calls take; no timeout was added.

## Verification at `c0f221b`

| Check | Result |
| --- | --- |
| `tsc --noEmit` | clean |
| `vitest run` | 30 files, 244 tests pass (232 before, 12 new) |
| `vite build` (node-server preset) | succeeds; the new module is in the server bundle |
| ESLint on touched files | no findings other than the repository's existing formatting rule |
| Trial merge with `feat/card-remove-and-sweep` | One textual overlap, in the option list of `buildUnsignedSend` (each branch adds an option). Resolved by keeping both; combined: type-check clean, 318 tests pass. Whichever branch merges second needs that one resolution. |

The new tests use an explorer stand-in that never catches up (always lists the starting coins, never the change, never reports a coin spent, and does not serve the new transactions) and a node stand-in that refuses any input that is not an unspent coin it knows. Payments are built by the real builder, checked by the real validator and signed with the real pocket key.

- Without the memory, the second tap is refused with `txn-mempool-conflict` (the reported fault, reproduced).
- With it, the second tap spends the first tap's change; ten taps in a row all go through and the pocket's TXC adds up to the satoshi.
- Confirmed coins are used before unconfirmed change.
- Give taps (several recipients) work the same way.
- What is remembered is per address, stops offering change once spent, expires after ten minutes, and is cleared by `forget`.
- Two simultaneous taps succeed through the queue and collide without it; a failed job does not block the next; other pockets are not held up.

## Not verified

- **Not run against the live explorer, node or server.** The explorer's real delay has not been measured.
- **The owner's exact error text has not been seen.** If it was something other than a coin conflict (for example a limit on linked unconfirmed transactions), this change would not address it. To confirm on the server: `docker logs cryptopop-web-1 --since 2h 2>&1 | grep 'nfc pay'`.
- `executePayment` itself is not covered end to end (it needs the database); its build, validate, sign and remember sequence is what the tests replay.

## Considered and not done: splitting the TXC when a card is funded

Loading a card with its fee TXC in several separate coins would let each tap spend its own confirmed coin. It was not done here because:

- on its own it does not fix this fault: with a stale explorer the builder can still pick the coin that was just spent;
- it requires the on-device transaction check to accept several outputs to one recipient, which is a change to the wallet's most sensitive rule;
- cards that are already funded would not benefit until reloaded.

It remains a possible second layer (each tap independent of earlier unconfirmed ones).
