# Review handoff — pop-wallet at `fec492f` (re-submission after "Changes requested" on `9f1ef53`)

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `fix/loose-ends-dec24` |
| **Implementation commit to review** | **`fec492fc4f88e6fb002ab4baed799deb8a298038`** |
| Previous submission | `9f1ef539ec03c8e364c38153aab0e554647c148b` — verdict: Changes requested (POP-001, POP-002, GIVE-001) |
| Base | `main` at `2af9d16195db51b24e5eafb52c85c98258c8c74b` (the version deployed today) |
| Change since the previous submission | https://github.com/blockchainmint1/pop-wallet/compare/9f1ef539ec03c8e364c38153aab0e554647c148b...fec492fc4f88e6fb002ab4baed799deb8a298038 — application code: 2 files, +144 / −8 (`src/lib/email-wallet.server.ts` and its test); the rest is `docs/` |
| Whole change against base | https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...fec492fc4f88e6fb002ab4baed799deb8a298038 |
| Status | Not merged, not deployed. No production data changed, no funds moved. |

Commits after `fec492f` on this branch change files under `docs/` only. Scope, dependencies and the
"where to look hardest" notes of the previous submission still apply: see
[`pop-wallet_9f1ef53.md`](pop-wallet_9f1ef53.md).

## Responses by finding ID

The developer has seen only the audit summary (finding IDs, severities and one-line titles). The full report
was not yet published on `auditor/reports` when this was written, so the acceptance criteria in the report have
not been read. The responses below are to the findings as titled.

### POP-001 (High) — overlapping reward retries can attempt a second payment after an uncertain broadcast

**Accepted and fixed.**

Cause, as the developer understands it: `takeFailedAward` checked the award's status and failure text on a copy
read earlier, but its database update required only `status = 'failed'`. A second run holding an older copy
(failure "key not configured") could therefore take an award that a first run had meanwhile taken, sent, and put
back as failed with a `broadcast failed …` error, and send it again.

Fix (`src/lib/email-wallet.server.ts`, `takeFailedAward`): the update now also requires `error = <the failure
text the caller read>`. If the recorded failure has changed in any way, the update matches no row and nobody
sends. This covers both callers: the hourly catch-up (`retryFailedAwards`) and the repeat-claim path in
`awardPop` (`resendFailedAward`). A null failure text is refused outright.

Tests (`src/lib/email-wallet.server.test.ts`, "audit POP-001"):
- a second catch-up run that read the award before the first run's uncertain broadcast does not send it;
- the same when the out-of-date reader is a repeated `awardPop` call;
- an award that failed again for a *safe* reason (issuer has no coins) can still be taken by a later run.

The first two fail against `9f1ef53` (sender called twice) and pass at `fec492f`. The test stand-in for the
table now hands out copies of rows, as a database does, and can hold a reader after its read.

Residual, unchanged and by design: an award left `pending` because the process stopped mid-send is never sent
again automatically.

### POP-002 (Medium) — fifty older excluded failures can prevent eligible POP rewards from being processed

**Accepted and fixed.**

Cause: `retryFailedAwards` read the 50 oldest failed awards and filtered them afterwards in memory.

Fix: the query itself now selects only resendable failures — the failure text must contain one of the allowed
phrases and must not begin with `broadcast failed`. The phrases come from one list (`NOT_SENT_FAILURES`) that
also drives `neverLeftServer`, and `neverLeftServer` is still applied to every row as the final check, so the
query can only narrow what is looked at, never widen what is sent.

Tests ("audit POP-002"):
- an eligible award behind sixty older excluded failures is sent, and none of the sixty is touched (fails
  against `9f1ef53`);
- a broadcast-step failure whose text also mentions a missing setting is excluded by the query and by the
  final check.

Not verified: the `.or(...)` / `.not(...)` filter syntax against a real PostgREST server. The tests use an
in-memory stand-in that understands the same filter strings.

### GIVE-001 (Medium) — previous Give selection issue remains unresolved

**Not addressed in this commit; needs the report.**

The summary does not say which earlier issue this is, and the developer cannot tell from the title. Once the
report is readable (published on `auditor/reports`, or supplied by the owner), this will be answered in a
further submission. No Give code changed between `9f1ef53` and `fec492f`.

## Test results at `fec492f`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 47 files passed, 2 skipped; **487 tests passed**, 25 skipped (browser cases, run separately) |
| `src/lib/email-wallet.server.test.ts` | 15 passed (10 before, 5 added) |
| Same test file against the code at `9f1ef53` | 3 failed (both POP-001 cases and the first POP-002 case), 12 passed |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Card page browser suite | not re-run; no browser code changed since it passed at `1b523e0` |

## Unresolved checks

Unchanged from the previous submission (live POP grant and catch-up, the hourly timer, Telegram against the real
bot, the map with the real key, the install card on a real phone, a live Give save and sale, Honest Money
sign-in end to end, and no check that `MINTER_WIF` belongs to the token's issuer), plus:

- GIVE-001 is open.
- The new database filter has not been run against the real database.
