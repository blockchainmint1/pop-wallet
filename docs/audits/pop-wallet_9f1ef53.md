# POP Wallet review • 9f1ef53

**Changes requested. Hold the merge.** Resolve POP-001 before enabling any automatic award retries. POP-002 and GIVE-001 also remain open.

| Review record | Value |
|---|---|
| Repository | blockchainmint1/pop-wallet |
| Source branch | fix/loose-ends-dec24 |
| Reviewed implementation | [9f1ef539ec03c8e364c38153aab0e554647c148b](https://github.com/blockchainmint1/pop-wallet/commit/9f1ef539ec03c8e364c38153aab0e554647c148b) |
| Verified base | main at 2af9d16195db51b24e5eafb52c85c98258c8c74b |
| Changes | [Compare base to implementation](https://github.com/blockchainmint1/pop-wallet/compare/2af9d16195db51b24e5eafb52c85c98258c8c74b...9f1ef539ec03c8e364c38153aab0e554647c148b) |
| Handoff | [Submission at d1ade096e8ab5b96619ceb947686d82f651a0d5f](https://github.com/blockchainmint1/pop-wallet/blob/d1ade096e8ab5b96619ceb947686d82f651a0d5f/docs/handoffs/pop-wallet_9f1ef53.md) |

The branch stacks the Give and card funding work on main, then adds service and display changes and automatic POP retries. The two commits after the implementation change documentation only. No package, lockfile or migration changes. No existing auditor/reports branch or main audit index was found. The earlier Give finding from the local review receives ID GIVE-001 here.

## Open findings

### POP-001 · High · A retry can repeat an award after an uncertain broadcast

[Claim and send paths, email-wallet.server.ts lines 90–148](https://github.com/blockchainmint1/pop-wallet/blob/9f1ef53/src/lib/email-wallet.server.ts#L90-L148) and [queue entry points, pop-claim.server.ts lines 162–184](https://github.com/blockchainmint1/pop-wallet/blob/9f1ef53/src/lib/pop-claim.server.ts#L162-L184).

The handoff says an uncertain broadcast can never be retried. The code decides eligibility from an earlier read, then claims the row by ID and failed status alone. Another worker can complete an intervening attempt and leave the status failed again with a different reason. The original worker then acts on obsolete information. Serializing broadcasts does not prevent two sequential submissions for one award.

**Observed.** In a local test using independent copies of database results, the first worker paused after reading an eligible failure. A second worker recorded a broadcast timeout. The first resumed and the mock grant function was called twice. A timeout can follow network acceptance, so a duplicate grant is possible. No actual duplicate payment was observed.

**Acceptance.** Make the claim conditional on the current eligible failure and its version or equivalent attempt identity in one database operation. Reproduce the interleaving with independent snapshots. Require exactly one grant call, preserve the uncertain result for reconciliation and prove the same outcome for overlapping scheduled and sale-triggered retries. Verify with an isolated database before enabling catch-up.

### POP-002 · Medium · Older excluded failures can block the entire queue

[Email-wallet.server.ts lines 156–180](https://github.com/blockchainmint1/pop-wallet/blob/9f1ef53/src/lib/email-wallet.server.ts#L156-L180).

The query takes the oldest 50 failures before filtering for eligibility. If those records all require manual review, every run can stop before reaching a later owed award. The 31-day eligibility window can close while the award waits.

**Observed.** With 50 older broadcast timeouts and one newer eligible award, the newer row remained failed after two runs in the repository's in-memory database stand-in.

**Acceptance.** Select eligible rows before limiting or page past excluded records in stable order. With the same 51 rows, process the eligible award exactly once, leave the excluded rows untouched and respect the per-run send cap.

### GIVE-001 · Medium · Open from the previous review

[Give page lines 63–142](https://github.com/blockchainmint1/pop-wallet/blob/9f1ef53/src/routes/give.tsx#L63-L142) and [payment resolution](https://github.com/blockchainmint1/pop-wallet/blob/9f1ef53/src/lib/give/split-rule.ts#L5-L10).

Payments still recognize an address saved before a cause acquired a short code. The page compares only codes and can report no choice while hiding Stop giving. A member may keep contributing without realizing it. The latest branch still fails the prior isolated rendering test. The new payment tests do not render this page.

**Acceptance.** Resolve the current choice with the same matcher as payments. After an address-only cause gains a short code, reload and verify the correct name, both Chosen indicators and Stop giving. Clear the selection, reload and confirm the next eligible purchase no longer splits.

## Evidence and limits

- Independently ran the default suite on the documentation tip with the same application code and existing lockfile-matched dependencies. All 482 tests passed in 47 files. The 25 browser cases were skipped. TypeScript and the production node-server build passed with build warnings. Three additional checks described above failed outside that suite.
- The developer reports 11 passing Chromium card cases on 1b523e0. I did not rerun those in this review. The Give test uses a captured signed list and a modeled invoice. It checks split construction and signing without a real database save, QR scan, broadcast or register settlement.
- Reviewed the Telegram direct and gateway paths, runtime browser Maps key, installed display modes, Seeds online label, SSO acceptance logging and funding layout. The compiled public files did not contain the server Maps setting name or direct Telegram API host. This does not establish live service behavior.
- The prior main-release privacy wording finding remains closed. The disclosure is unchanged. Earlier live acceptance items remain unverified. No production data, funds or service configuration were changed. This is a functional release review.

## Release order and outstanding checks

1. Correct the three findings and submit a new implementation SHA with test evidence and responses by ID. Repeat the full build and affected browser suites. The owner decides release.
2. Before the new app can process claims, reconcile uncertain awards and confirm the configured issuer matches the POP issuer. The handoff reports no automated issuer identity check. Verify the hourly timer, actual backlog size, fee funding and duplicate prevention. New sales can also trigger retries, so pausing the timer alone is insufficient.
3. Confirm the NectarPay signer and Honest Money configuration independently. After controlled rollout, verify one POP receipt at the token layer and reconcile the backlog. Test a real Give save and reload, one eligible sale with all three receipts and full payment status at the register, and split card funding.
4. Re-register the Telegram webhook if switching credentials. Verify bot delivery, Maps on the production origin, installed-phone behavior and a real Honest Money return and email confirmation. The new success log alone cannot locate the reported sign-in failure.
