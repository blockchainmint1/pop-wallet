// Emptying and removing a card, run end to end against a pretend chain with
// the real transaction builder, the real on-device check and the real signer.
// The promise under test: a card is never shut down until its transfer is
// confirmed and its pocket reads empty.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginRemoval,
  continueEmptying,
  devicePendingStore,
  forceRemove,
  keepCard,
  memoryPendingStore,
  moveBack,
  reconcile,
  MISSING_GRACE_MS,
  type Outcome,
  type PendingTransfer,
} from "./card-removal";
import { fakeChain, feeFor } from "../test-support/fake-chain";
import { removedText } from "./card-removal-text";

afterEach(() => vi.unstubAllGlobals());

const sent = (o: Outcome): PendingTransfer => {
  if (o.kind !== "sent") throw new Error(`expected a transfer to be sent, got ${o.kind}`);
  return o.transfer;
};
/** A stand-in for the browser's storage. */
function fakeStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    raw: m,
  };
}

describe("Lost/Remove: the card leaves only when its funds are confirmed home", () => {
  it("turns the card off, sends everything, waits, then removes it", async () => {
    const chain = fakeChain({ coins: [600_000, 300_000], tsd: 42.5 });
    const deps = chain.deps();
    const card = chain.card();

    const t = sent(await beginRemoval(deps, card));
    expect(chain.state.disabled).toEqual([card.id]);
    expect(chain.state.killed).toEqual([]); // broadcast is not arrival
    expect(deps.store.get(card.id)?.txid).toBe(t.txid);
    expect(deps.store.removing(card.id)).toBe(true);
    expect(t.tsd).toBe(42.5);
    expect(t.txcSats).toBe(900_000 - feeFor(2, "tsd")); // the whole output, not just the rider
    expect(t.feeSats).toBe(feeFor(2, "tsd"));

    expect((await reconcile(deps, card)).kind).toBe("waiting");
    expect(chain.state.killed).toEqual([]);

    chain.confirm(t.txid);
    const done = await reconcile(deps, card);
    expect(done.kind).toBe("removed");
    expect(chain.state.killed).toEqual([card.id]);
    expect(chain.state.walletTsd).toBe(42.5);
    expect(chain.state.walletSats).toBe(900_000 - feeFor(2, "tsd"));
    expect(deps.store.tracked()).toEqual([]);
  });

  it("does not turn off a card that is already off", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 1 });
    await beginRemoval(chain.deps(), chain.card(false));
    expect(chain.state.disabled).toEqual([]);
    expect(chain.state.broadcasts).toHaveLength(1);
  });

  it("stops completely if the card cannot be turned off", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 1 });
    chain.state.failDisable = "Server unreachable";
    const deps = chain.deps();
    await expect(beginRemoval(deps, chain.card())).rejects.toThrow("Server unreachable");
    expect(chain.state.broadcasts).toEqual([]);
    expect(chain.state.killed).toEqual([]);
    expect(deps.store.tracked()).toEqual([]);
  });

  it("removes an empty card at once, with nothing to send", async () => {
    const chain = fakeChain({ coins: [], tsd: 0 });
    expect((await beginRemoval(chain.deps(), chain.card())).kind).toBe("removed");
    expect(chain.state.broadcasts).toEqual([]);
    expect(chain.state.killed).toHaveLength(1);
  });

  it("treats fee dust as empty", async () => {
    const chain = fakeChain({ coins: [11_000], tsd: 0 });
    expect((await beginRemoval(chain.deps(), chain.card())).kind).toBe("removed");
    expect(chain.state.broadcasts).toEqual([]);
  });

  it("does not call a pocket empty while something is still confirming into it", async () => {
    const chain = fakeChain({ coins: [], tsd: 0 });
    const deps = chain.deps();
    chain.addCoin(11_000, false); // dust arriving, unconfirmed
    expect((await beginRemoval(deps, chain.card())).kind).toBe("busy");
    expect(chain.state.killed).toEqual([]);
    chain.confirmAll();
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
  });

  it("keeps the card when its balance can't be read", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    chain.state.balanceUnreadable = true;
    const deps = chain.deps();
    const out = await beginRemoval(deps, chain.card());
    expect(out.kind).toBe("unknown");
    expect(chain.state.killed).toEqual([]);
    expect(chain.state.broadcasts).toEqual([]);
    expect(deps.store.removing(chain.card().id)).toBe(true); // the wish is remembered
    chain.state.balanceUnreadable = false;
    expect((await reconcile(deps, chain.card(false))).kind).toBe("holding");
    expect(chain.state.killed).toEqual([]); // reconcile never sends or removes a funded card
    const t = sent(await continueEmptying(deps, chain.card(false)));
    chain.confirm(t.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
  });

  it("keeps the card when the network refuses the transfer, and finishes on a later try", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    chain.state.refuseBroadcast = "The TEXITcoin network is busy right now.";
    const deps = chain.deps();
    await expect(beginRemoval(deps, chain.card())).rejects.toThrow("busy right now");
    expect(chain.state.killed).toEqual([]);
    expect(deps.store.get(chain.card().id)).toBeNull();
    expect(deps.store.removing(chain.card().id)).toBe(true);
    chain.state.refuseBroadcast = null;
    const t = sent(await beginRemoval(deps, chain.card(false)));
    chain.confirm(t.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.walletTsd).toBe(3);
  });

  it("retries the final step when shutting the card down fails", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    chain.confirm(t.txid);
    chain.state.failKill = "Server unreachable";
    const failed = await reconcile(deps, chain.card(false));
    expect(failed).toMatchObject({ kind: "remove-failed", why: "Server unreachable" });
    expect(deps.store.removing(chain.card().id)).toBe(true);
    chain.state.failKill = null;
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.broadcasts).toHaveLength(1); // nothing was sent twice
  });

  it("keeps the card visible when the transfer's status can't be checked", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    chain.confirm(t.txid);
    chain.state.offline = true;
    expect((await reconcile(deps, chain.card(false))).kind).toBe("unknown");
    expect(chain.state.killed).toEqual([]);
    chain.state.offline = false;
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
  });
});

describe("a pending transfer is never duplicated", () => {
  it("refuses to send again while the first is on its way", async () => {
    const chain = fakeChain({ coins: [500_000, 400_000], tsd: 3 });
    const deps = chain.deps();
    sent(await beginRemoval(deps, chain.card()));
    expect((await beginRemoval(deps, chain.card(false))).kind).toBe("waiting");
    expect((await moveBack(deps, chain.card(false))).kind).toBe("waiting");
    expect((await continueEmptying(deps, chain.card(false))).kind).toBe("waiting");
    expect(chain.state.broadcasts).toHaveLength(1);
  });

  it("refuses to send again when the first can't be checked", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const deps = chain.deps();
    sent(await moveBack(deps, chain.card()));
    chain.state.offline = true;
    expect((await continueEmptying(deps, chain.card())).kind).toBe("unknown");
    expect(chain.state.broadcasts).toHaveLength(1);
  });

  it("waits out a transfer the network has not listed yet, then offers to send again", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    chain.drop(t.txid); // the network forgot it
    expect((await reconcile(deps, chain.card(false))).kind).toBe("waiting"); // too early to say
    expect((await continueEmptying(deps, chain.card(false))).kind).toBe("waiting");
    chain.state.now += MISSING_GRACE_MS + 1;
    expect((await reconcile(deps, chain.card(false))).kind).toBe("not-found");
    expect(chain.state.killed).toEqual([]);
    // Same coins, same amounts: the retry spends exactly what the lost transfer
    // would have, so the two can never both arrive.
    const again = sent(await continueEmptying(deps, chain.card(false)));
    expect(chain.state.broadcasts).toHaveLength(2);
    chain.confirm(again.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.walletTsd).toBe(3); // arrived once, not twice
    expect(chain.state.walletSats).toBe(500_000 - feeFor(1, "tsd"));
  });
});

describe("reopening the wallet picks the removal up again", () => {
  it("finishes from the record kept on the device", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const storage = fakeStorage();
    const first = chain.deps(devicePendingStore(chain.wallet, storage));
    const t = sent(await beginRemoval(first, chain.card()));

    // The app is closed and opened again: a new store over the same storage.
    const second = chain.deps(devicePendingStore(chain.wallet, storage));
    expect(second.store.get(chain.card().id)).toEqual(t);
    expect(second.store.removing(chain.card().id)).toBe(true);
    expect((await reconcile(second, chain.card(false))).kind).toBe("waiting");
    chain.confirm(t.txid);
    expect((await reconcile(second, chain.card(false))).kind).toBe("removed");
    expect(storage.raw.size).toBe(0);
  });

  it("keeps wallets apart and ignores damaged records", () => {
    const storage = fakeStorage();
    const a = devicePendingStore("Taaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", storage);
    const b = devicePendingStore("Tbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", storage);
    a.setRemoving("card-1", true);
    expect(b.removing("card-1")).toBe(false);
    expect(a.tracked()).toEqual(["card-1"]);
    storage.setItem("cryptopop.nfc.cardRemoval.v1.Taaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "{not json");
    expect(a.tracked()).toEqual([]);
    storage.setItem(
      "cryptopop.nfc.cardRemoval.v1.Taaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      JSON.stringify({ transfers: { x: { cardId: "x", txid: "nope" } }, removing: [7, "ok"] }),
    );
    expect(a.all()).toEqual([]);
    expect(a.tracked()).toEqual(["ok"]);
  });

  it("works without any storage at all: nothing is remembered, nothing is removed by mistake", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const deps = chain.deps(devicePendingStore(chain.wallet, null));
    sent(await beginRemoval(deps, chain.card()));
    expect((await reconcile(deps, chain.card(false))).kind).toBe("idle");
    expect(chain.state.killed).toEqual([]);
  });
});

describe("pockets with more coins than one transfer carries", () => {
  for (const [count, transfers] of [
    [99, 1],
    [100, 1],
    [101, 2],
    [201, 3],
  ] as const) {
    it(`${count} coins: ${transfers} transfer${transfers > 1 ? "s" : ""}, removed only after the last`, async () => {
      const chain = fakeChain({ coins: Array(count).fill(1_000_000), tsd: 5 });
      const deps = chain.deps();
      let out = await beginRemoval(deps, chain.card());
      for (let batch = 1; batch <= transfers; batch++) {
        const t = sent(out);
        expect(t.moreCoins).toBe(batch < transfers);
        expect(chain.state.killed).toEqual([]);
        chain.confirm(t.txid);
        out = await reconcile(deps, chain.card(false));
        if (batch < transfers) {
          expect(out.kind).toBe("more-coins"); // a partial batch is never "complete"
          expect(chain.state.killed).toEqual([]);
          out = await continueEmptying(deps, chain.card(false));
        }
      }
      expect(out.kind).toBe("removed");
      expect(chain.state.broadcasts).toHaveLength(transfers);
      expect(chain.spendable()).toEqual([]);
      const fees = [...chain.txs.values()].reduce(
        (a, t) => a + (t.spends.reduce((s, c) => s + c.value, 0) - t.txcToWallet),
        0,
      );
      expect(chain.state.walletSats).toBe(count * 1_000_000 - fees);
      expect(chain.state.walletTsd).toBe(5);
    });
  }

  it("an interruption between batches loses nothing: reopening shows the rest and carries on", async () => {
    const chain = fakeChain({ coins: Array(101).fill(1_000_000) });
    const storage = fakeStorage();
    const first = chain.deps(devicePendingStore(chain.wallet, storage));
    const t = sent(await beginRemoval(first, chain.card()));
    chain.confirm(t.txid);
    // Closed here, before the second batch. Reopened later:
    const second = chain.deps(devicePendingStore(chain.wallet, storage));
    const rest = await reconcile(second, chain.card(false));
    expect(rest).toMatchObject({ kind: "more-coins", txc: 0.01 });
    expect(chain.state.killed).toEqual([]);
    const t2 = sent(await continueEmptying(second, chain.card(false)));
    chain.confirm(t2.txid);
    expect((await reconcile(second, chain.card(false))).kind).toBe("removed");
  });
});

describe("when the TSD does not arrive", () => {
  it("the token layer refuses it: the card stays, asks for a fee, and finishes after a top-up", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 12 });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    chain.confirm(t.txid, { omniRejects: true }); // TXC moved, TSD did not
    const stuck = await reconcile(deps, chain.card(false));
    expect(stuck).toMatchObject({ kind: "needs-fee", tsd: 12 });
    expect(chain.state.killed).toEqual([]);
    expect(chain.state.walletTsd).toBe(0);

    chain.addCoin(1_000_000, false); // the owner sends 0.01 TXC for the fee
    const t2 = sent(await continueEmptying(deps, chain.card(false)));
    chain.confirm(t2.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.walletTsd).toBe(12);
    expect(chain.state.walletSats).toBe(500_000 - feeFor(1, "tsd") + 1_000_000 - feeFor(1, "tsd")); // unused fee money came back
  });

  it("says the network refused the TSD part when fee money is still there", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 12 });
    const deps = chain.deps();
    const t = sent(await moveBack(deps, chain.card()));
    chain.addCoin(300_000);
    chain.confirm(t.txid, { omniRejects: true });
    expect(await reconcile(deps, chain.card())).toMatchObject({
      kind: "tsd-left",
      tsd: 12,
      rejected: true,
    });
  });

  it("a pocket with TSD and no TXC at all asks for a fee before anything is sent", async () => {
    const chain = fakeChain({ coins: [], tsd: 12 });
    const deps = chain.deps();
    expect(await beginRemoval(deps, chain.card())).toMatchObject({
      kind: "needs-fee",
      tsd: 12,
      txc: 0,
    });
    expect(chain.state.killed).toEqual([]);
    expect(await reconcile(deps, chain.card(false))).toMatchObject({ kind: "needs-fee" });
  });
});

describe("amounts", () => {
  it("TSD with a fraction of a cent: whole cents go home, the fraction stays and is reported", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 1.001 });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    expect(t.tsd).toBe(1);
    expect(t.tsdResidual).toBe(0.001);
    chain.confirm(t.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.walletTsd).toBe(1);
    expect(chain.state.tsd).toBe(0.001);
  });

  it("less than a cent of TSD is not worth a transfer on its own", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 0.004 });
    const deps = chain.deps();
    const t = sent(await moveBack(deps, chain.card()));
    expect(t.tsd).toBe(0);
    expect(t.txcSats).toBe(500_000 - feeFor(1, "txc")); // plain TXC transfer
  });

  it("a large pocket whose TXC can't be written exactly still goes through (auditor's case)", async () => {
    const chain = fakeChain({ coins: [15_000_000_006 + feeFor(1, "tsd")], tsd: 1 });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    expect(15_000_000_006 - t.txcSats).toBeLessThan(64); // a few satoshis join the fee
    chain.confirm(t.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.walletSats).toBe(t.txcSats);
  });

  it("TXC only", async () => {
    const chain = fakeChain({ coins: [80_000, 40_000] });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    expect(t).toMatchObject({
      tsd: 0,
      txcSats: 120_000 - feeFor(2, "txc"),
      feeSats: feeFor(2, "txc"),
    });
    chain.confirm(t.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
  });
});

describe("Move back, keeping a card, and the override", () => {
  it("Move back sends everything and never touches the card itself", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 7.25 });
    const deps = chain.deps();
    const t = sent(await moveBack(deps, chain.card()));
    expect((await reconcile(deps, chain.card())).kind).toBe("waiting");
    chain.confirm(t.txid);
    expect(await reconcile(deps, chain.card())).toMatchObject({
      kind: "done",
      transfer: { txid: t.txid },
    });
    expect(chain.state.disabled).toEqual([]);
    expect(chain.state.killed).toEqual([]);
    expect(deps.store.tracked()).toEqual([]);
    expect(await reconcile(deps, chain.card())).toEqual({ kind: "idle" });
  });

  it("Move back on an empty pocket says so", async () => {
    const chain = fakeChain();
    expect(await moveBack(chain.deps(), chain.card())).toEqual({ kind: "nothing", tsdResidual: 0 });
  });

  it("Lost/Remove during a Move back adopts the transfer already on its way", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 2 });
    const deps = chain.deps();
    const t = sent(await moveBack(deps, chain.card()));
    expect((await beginRemoval(deps, chain.card())).kind).toBe("waiting");
    expect(chain.state.disabled).toHaveLength(1);
    expect(chain.state.broadcasts).toHaveLength(1);
    chain.confirm(t.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("removed");
  });

  it("Keep card: the funds still come home, the card is not removed", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 2 });
    const deps = chain.deps();
    const t = sent(await beginRemoval(deps, chain.card()));
    keepCard(deps, chain.card(false));
    chain.confirm(t.txid);
    expect((await reconcile(deps, chain.card(false))).kind).toBe("done");
    expect(chain.state.killed).toEqual([]);
  });

  it("Remove anyway shuts the card down whatever it holds, and only when asked", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 2 });
    const deps = chain.deps(memoryPendingStore());
    sent(await beginRemoval(deps, chain.card()));
    expect(chain.state.killed).toEqual([]);
    expect((await forceRemove(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.killed).toHaveLength(1);
    expect(deps.store.tracked()).toEqual([]);
  });
});

// Round 2 review: pressing Lost/Remove again must follow the same rule as Check now.
describe("Lost/Remove pressed again while a transfer is on record", () => {
  /** A transfer went out and confirmed; later the lookup cannot find it. */
  async function lostTrack() {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const deps = chain.deps();
    const transfer = sent(await beginRemoval(deps, chain.card()));
    chain.confirm(transfer.txid);
    chain.state.now += MISSING_GRACE_MS + 1;
    const lookup = deps.status;
    deps.status = async () => ({ state: "missing" });
    return { chain, deps, transfer, restore: () => void (deps.status = lookup) };
  }

  it("keeps the card when the transfer cannot be found, exactly as Check now does", async () => {
    const { chain, deps, transfer } = await lostTrack();
    const check = await reconcile(deps, chain.card(false));
    const again = await beginRemoval(deps, chain.card(false));
    expect(check).toEqual({ kind: "not-found", transfer });
    expect(again).toEqual(check);
    expect(chain.state.killed).toEqual([]);
    expect(deps.store.get(chain.card().id)?.txid).toBe(transfer.txid);
    expect(deps.store.removing(chain.card().id)).toBe(true);
  });

  it("no order or number of presses removes it while the transfer is unaccounted for", async () => {
    const { chain, deps } = await lostTrack();
    for (let n = 0; n < 3; n++) {
      expect((await beginRemoval(deps, chain.card(false))).kind).toBe("not-found");
      expect((await moveBack(deps, chain.card(false))).kind).toBe("not-found");
      expect((await continueEmptying(deps, chain.card(false))).kind).toBe("not-found");
      expect((await reconcile(deps, chain.card(false))).kind).toBe("not-found");
    }
    expect(chain.state.killed).toEqual([]);
    expect(chain.state.broadcasts).toHaveLength(1); // nothing was sent a second time either
  });

  it("removes it normally once the transfer is confirmed again, from either button", async () => {
    for (const press of [reconcile, beginRemoval]) {
      const { chain, deps, transfer, restore } = await lostTrack();
      expect((await beginRemoval(deps, chain.card(false))).kind).toBe("not-found");
      restore();
      const out = await press(deps, chain.card(false));
      expect(out).toMatchObject({ kind: "removed", transfer: { txid: transfer.txid } });
      expect(chain.state.killed).toHaveLength(1);
      expect(deps.store.tracked()).toEqual([]);
    }
  });

  it("the explicit override still removes it, and only the override", async () => {
    const { chain, deps } = await lostTrack();
    expect((await beginRemoval(deps, chain.card(false))).kind).toBe("not-found");
    expect(chain.state.killed).toEqual([]);
    expect((await forceRemove(deps, chain.card(false))).kind).toBe("removed");
    expect(chain.state.killed).toHaveLength(1);
  });

  it("while the transfer is still confirming, pressing again waits and removes nothing", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 3 });
    const deps = chain.deps();
    sent(await beginRemoval(deps, chain.card()));
    expect((await beginRemoval(deps, chain.card(false))).kind).toBe("waiting");
    expect(chain.state.killed).toEqual([]);
  });

  it("a card that was already empty, with nothing on record, is still removed at once", async () => {
    const chain = fakeChain({ coins: [], tsd: 0 });
    const deps = chain.deps();
    expect(await beginRemoval(deps, chain.card())).toEqual({ kind: "removed", transfer: undefined, tsdResidual: 0 });
    expect(chain.state.killed).toHaveLength(1);
  });
});

describe("TSD under a cent that cannot be sent is always reported at removal", () => {
  it("when no transfer was needed: a pocket holding only a fraction of a cent", async () => {
    const chain = fakeChain({ coins: [], tsd: 0.004 });
    const deps = chain.deps();
    const out = await beginRemoval(deps, chain.card());
    expect(out).toEqual({ kind: "removed", transfer: undefined, tsdResidual: 0.004 });
    expect(chain.state.broadcasts).toEqual([]);
    expect(removedText("Coffee card", out as Extract<Outcome, { kind: "removed" }>)).toBe(
      '"Coffee card" removed. 0.004 TSD was too small to send and was left in the card\'s pocket.',
    );
  });

  it("when a transfer was needed: 1.001 TSD sends 1 and reports the rest", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 1.001 });
    const deps = chain.deps();
    const transfer = sent(await beginRemoval(deps, chain.card()));
    chain.confirm(transfer.txid);
    const out = await reconcile(deps, chain.card(false));
    expect(out).toMatchObject({ kind: "removed", tsdResidual: 0.001 });
    const text = removedText("Coffee card", out as Extract<Outcome, { kind: "removed" }>, true);
    expect(text).toContain("1.00 TSD and");
    expect(text).toContain("is back in your wallet.");
    expect(text).toContain("0.001 TSD was too small to send and was left in the card's pocket.");
  });

  it("says nothing extra when nothing was left", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 2 });
    const deps = chain.deps();
    const transfer = sent(await beginRemoval(deps, chain.card()));
    chain.confirm(transfer.txid);
    const out = (await reconcile(deps, chain.card(false))) as Extract<Outcome, { kind: "removed" }>;
    expect(out.tsdResidual).toBe(0);
    expect(removedText("Coffee card", out)).toBe('"Coffee card" removed.');
  });

  it("the override reports what the recorded transfer left, without reading the pocket", async () => {
    const chain = fakeChain({ coins: [500_000], tsd: 1.001 });
    const deps = chain.deps();
    sent(await beginRemoval(deps, chain.card()));
    chain.state.offline = true;
    expect(await forceRemove(deps, chain.card(false))).toMatchObject({ kind: "removed", tsdResidual: 0.001 });
  });
});
