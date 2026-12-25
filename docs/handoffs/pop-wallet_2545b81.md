# Review handoff — pop-wallet at `2545b81`

| | |
|---|---|
| Repository | `blockchainmint1/pop-wallet` (also reachable as `blockchainmint1/cryptopop-app`; one repository, two names) |
| Branch | `feat/refer-live` |
| **Implementation commit to review** | **`2545b8139f8375564fb772a5e809019702800d7d`** |
| Base | `main` at `31f963ea32aef5c9f402b87b4a9395f403bfed06` (deployed 2026-12-24; contains the conditionally approved `7afe7ab`) |
| Change against base | https://github.com/blockchainmint1/pop-wallet/compare/31f963ea32aef5c9f402b87b4a9395f403bfed06...2545b8139f8375564fb772a5e809019702800d7d — 3 files, +77 / −28 |
| Dependencies | None added or changed. No migrations, secrets or settings. |
| Status | Not merged, not deployed. |

Commits after `2545b81` on this branch change files under `docs/` only. One commit, display only. No open
findings are answered here; the last report (`pop-wallet_7afe7ab.md`) has none.

## Scope

Owner's instruction, 2026-12-24: the Refer card works, so turn it on; referrals that go to Honest Money are
Honest Money's to track and credit; remove the "coming soon" wording.

| File | Change |
|---|---|
| `src/lib/refer-card.ts` (new) | `referState(...)`: `ready` (with the link), `checking`, `sign-in`, `unavailable`. `ready` requires a link that starts with `https://honest.money/r/`. |
| `src/lib/refer-card.test.ts` (new) | 4 tests. |
| `src/routes/leaderboard.tsx` | The "soon" badge and "Referral POP isn't live yet…" are removed. With the member's Honest Money link in hand the card shows "On", the link, Share, the QR code and "Referrals are tracked and credited by Honest Money." Without it, the card asks the member to sign in to Honest Money (button), or says the link is being checked or is unavailable (Try again). |

**One behaviour change beyond wording.** A member not signed in to Honest Money used to be shown
`<site>/?ref=<their wallet address>` as an invite link. Nothing in the wallet records or credits that form (the
`ref` value is forwarded to Honest Money's hub only when a new member supplies an email, and a wallet address is
not an Honest Money code). With the "not live yet" notice gone, showing it would present an uncredited link as a
working referral, so it is no longer offered; such members are asked to sign in instead. The owner asked for the
wording change; this consequence is the developer's reading of "if it refers to honest.money it should be on"
and has been reported to the owner.

Not changed: reading an incoming `?ref=` (`hmeRef`), the hub event at wallet creation, `hme-affiliate.ts`
(the link still forwards to `https://app.cryptopop.org/`), Share and QR behaviour (reviewed at `461b7f5`).
The wallet awards no POP for referrals. The earn list in `wallet-home.tsx` still has a "Brought a friend,
+25 POP" entry, which this wallet's code never awards; left as it is and raised with the owner.

## Test results at `2545b81`

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | 54 files passed, 2 skipped; **567 tests passed**, 25 skipped (browser cases, run separately) |
| New tests | 4 (`refer-card.test.ts`): on with the Honest Money link; sign-in when not signed in; never `ready` for a wallet-address link, another site's link, or an empty one; checking and unavailable |
| Production build (`NITRO_PRESET=node-server vite build`) | passed |
| Real-browser check (development server, simulated server replies; script not in the repository) | Not signed in: no "soon" badge, no "isn't live yet" text, no `?ref=` link on the page, no Share or QR buttons, the sign-in prompt and button shown, no page errors |

## Unresolved checks

- The `ready` state was not driven in a browser at this commit, because it needs a signed-in Honest Money
  session. Its link, Share and QR markup is the code reviewed at `461b7f5`; the owner reported Share and the QR
  code working on a phone on the deployed `7afe7ab`.
- Whether Honest Money credits a referral that arrives through the member's link was not tested from here.

## Live results since `7afe7ab` was deployed (for the record; not part of this change)

Reported by the owner, with the developer's read of the public explorer:

- **Two successive grants through the real node:** awards sent at 23:46:12 and 23:47:07 UTC. On chain, both are
  in block 401973 from the issuer `TbMELaDs18ANkWuF21iCWt7xYdmWx7GS9S`:
  `870856c201ce8cc89688465ea9ea7ad7628eab800cf77ddf7d1c3d9792976f6e` (8 POP) and
  `e7dead8d054ee5de75323752623625f86e2a1c3de7586d7bde77ba3a4a7bc9a1` (4 POP), the second spending the first's
  change. No issuer coin is spent by more than one of the last 14 grants. Token credits were read from the
  transactions' payloads, not from the token ledger.
- **Give checkout** at a real Give store: reported working by the owner.
- **Share and QR** on a phone, and the Give tile: reported working by the owner.
- **Telegram linking:** still failing for the owner. Cause not established; the bot's registered webhook
  address has not been read.

**The missing 1 POP — a grant matching it is already on chain.** Before the auditor's hold, a grant of 1 POP to
`Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo` with the catch-up's memo was confirmed in block 401950 at 22:35 UTC:
`5e19810b4a47c539f0f8c2a5b2c6993baaab032e1af63021338ff807dd8af1e6`. It appears in the owner's award listing as
`sent`. This is consistent with the reset the developer first suggested having been run once, before it was
withdrawn. It is not yet reconciled: which award row carries this hash, whether any row still carries
`764d70d0f5ef79ff4e72d56293462795a2b846eabc0cf1d547c082b9fea8f33e`, and the wallet's token balance have not
been read. No further resend is proposed.

## After the review (added 2026-12-25; the reviewed commit is unchanged)

Audit verdict on `2545b81`: **Conditional approval**, report `docs/audits/pop-wallet_2545b81.md` on
`auditor/reports` at `b375091997eaeecf0519a7061052b2baba97b4ba`. One finding, REF-001 (Low): the POP page's
description still lists referrals as a way to earn POP. Accepted; to be fixed in a separate audited change
before public promotion, as the auditor recommended. The owner forwarded the auditor's instruction to merge
this commit on 2026-12-25.

Telegram linking, open in earlier handoffs: resolved on 2026-12-25. The bot's registered webhook still pointed
at the retired hosting address; the owner re-registered it for `app.cryptopop.org` and the link succeeded.
No code change was involved.

One genuine referral through Honest Money has not been verified. No award was reset or resent.

