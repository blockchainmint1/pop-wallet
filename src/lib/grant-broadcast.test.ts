import { describe, expect, it, vi } from "vitest";
import { broadcastGrant, readNodeAnswer, type GrantNode, type NodeSendResult } from "./grant-broadcast";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("./txc.server", () => ({ mintGrant: async () => ({}) }));

const TXID = "a".repeat(64);
const noWait = async () => {};
function node(answer: NodeSendResult, has = false) {
  const send = vi.fn(async () => answer);
  const hasTx = vi.fn(async () => has);
  return { node: { send, has: hasTx } satisfies GrantNode, send, hasTx };
}

describe("broadcastGrant: one route, and a refusal is final", () => {
  it("accepted: returns the node's transaction id", async () => {
    const n = node({ kind: "accepted", txid: TXID });
    await expect(broadcastGrant("00", TXID, n.node, noWait)).resolves.toBe(TXID);
    expect(n.send).toHaveBeenCalledTimes(1);
  });

  it("audit POP-003: an acceptance naming a different id, and the node does not hold ours: fails, and the other id is never returned", async () => {
    const STRANGER = "b".repeat(64);
    const n = node({ kind: "accepted", txid: STRANGER }, false);
    const e = (await broadcastGrant("00", TXID, n.node, noWait).catch((x: Error) => x)) as Error;
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toMatch(/^broadcast failed: the node answered with a different transaction id/);
    expect(e.message).not.toContain(STRANGER);
    expect(n.send).toHaveBeenCalledTimes(1); // one submission, no other route
    expect(n.hasTx).toHaveBeenCalledTimes(1);
    expect(n.hasTx).toHaveBeenCalledWith(TXID); // only our own id is looked up
  });

  it("audit POP-003: an acceptance naming a different id, but the node does hold ours: success under our id", async () => {
    const n = node({ kind: "accepted", txid: "b".repeat(64) }, true);
    await expect(broadcastGrant("00", TXID, n.node, noWait)).resolves.toBe(TXID);
    expect(n.send).toHaveBeenCalledTimes(1);
    expect(n.hasTx).toHaveBeenCalledWith(TXID);
  });

  it("a matching id is not looked up again", async () => {
    const n = node({ kind: "accepted", txid: TXID });
    await broadcastGrant("00", TXID, n.node, noWait);
    expect(n.hasTx).not.toHaveBeenCalled();
  });

  it("refused: fails, is sent exactly once, and nothing else is tried", async () => {
    const n = node({ kind: "refused", reason: "txn-mempool-conflict" });
    await expect(broadcastGrant("00", TXID, n.node, noWait)).rejects.toThrow(/^broadcast failed: node refused: txn-mempool-conflict$/);
    expect(n.send).toHaveBeenCalledTimes(1);
    expect(n.hasTx).not.toHaveBeenCalled();
  });

  it("refused because the node already holds this same transaction: that is a success", async () => {
    for (const reason of ["txn-already-in-mempool", "Transaction already in block chain", "txn-already-known"]) {
      await expect(broadcastGrant("00", TXID, node({ kind: "refused", reason }).node, noWait)).resolves.toBe(TXID);
    }
  });

  it("no answer, but the node turns out to have it: success", async () => {
    const n = node({ kind: "no-answer", reason: "TimeoutError" }, true);
    await expect(broadcastGrant("00", TXID, n.node, noWait)).resolves.toBe(TXID);
    expect(n.hasTx).toHaveBeenCalledWith(TXID);
  });

  it("no answer and the node does not have it: fails as possibly sent", async () => {
    const n = node({ kind: "no-answer", reason: "http 502" }, false);
    await expect(broadcastGrant("00", TXID, n.node, noWait)).rejects.toThrow(/^broadcast failed: no answer from the node \(http 502\)/);
  });

  it("every failure is one the award code never sends again on its own", async () => {
    const { neverLeftServer } = await import("./email-wallet.server");
    for (const answer of [{ kind: "refused", reason: "bad-txns-inputs-missingorspent" }, { kind: "no-answer", reason: "TypeError" }] as NodeSendResult[]) {
      const e = (await broadcastGrant("00", TXID, node(answer).node, noWait).catch((x: Error) => x)) as Error;
      expect(neverLeftServer(e.message)).toBe(false);
    }
  });
});

describe("readNodeAnswer", () => {
  it("a transaction id on HTTP 200 is an acceptance", () => {
    expect(readNodeAnswer(true, 200, { result: TXID, error: null })).toEqual({ kind: "accepted", txid: TXID });
  });
  it("an error object is a refusal whatever the HTTP status (the node uses 500)", () => {
    expect(readNodeAnswer(false, 500, { result: null, error: { code: -26, message: "txn-mempool-conflict" } })).toEqual({ kind: "refused", reason: "txn-mempool-conflict" });
    expect(readNodeAnswer(true, 200, { result: null, error: { code: -25, message: "bad-txns-inputs-missingorspent" } }).kind).toBe("refused");
  });
  it("anything else is no answer: a gateway page, an empty body, a result that is not a transaction id", () => {
    expect(readNodeAnswer(false, 502, null)).toEqual({ kind: "no-answer", reason: "http 502" });
    expect(readNodeAnswer(false, 401, null).kind).toBe("no-answer");
    expect(readNodeAnswer(true, 200, { result: "ok" }).kind).toBe("no-answer");
    expect(readNodeAnswer(true, 200, "<html>").kind).toBe("no-answer");
  });
});

/**
 * The incident of 24 December 2026, in miniature. Two places can hold a
 * waiting transaction, our node and the public explorer, and they do not tell
 * each other in time. Each refuses a transaction that spends a coin it already
 * saw spent, or a coin it has never heard of.
 */
type Tx = { id: string; spends: string; change: string };
function holder(confirmed: string[]) {
  const known = new Set(confirmed); // coins this holder knows exist
  const spent = new Set<string>();
  const held: Tx[] = [];
  return {
    held,
    take(tx: Tx): NodeSendResult {
      if (!known.has(tx.spends)) return { kind: "refused", reason: "bad-txns-inputs-missingorspent" };
      if (spent.has(tx.spends)) return { kind: "refused", reason: "txn-mempool-conflict" };
      spent.add(tx.spends); known.add(tx.change); held.push(tx);
      return { kind: "accepted", txid: tx.id };
    },
    /** The issuer coin this holder believes is free. */
    freeCoin: () => [...known].find((c) => !spent.has(c))!,
  };
}
const COIN = "confirmed-coin";
/** Build grant n the way the wallet does: on the coin the NODE says is free. */
const build = (n: number, nodeView: ReturnType<typeof holder>): Tx => ({ id: `grant-${n}`, spends: nodeView.freeCoin(), change: `change-${n}` });
const spentTwice = (...holders: ReturnType<typeof holder>[]) => {
  const seen = new Map<string, string>(); const clashes: string[] = [];
  for (const h of holders) for (const t of h.held) {
    if (seen.has(t.spends) && seen.get(t.spends) !== t.id) clashes.push(`${seen.get(t.spends)} and ${t.id} both spend ${t.spends}`);
    seen.set(t.spends, t.id);
  }
  return clashes;
};

describe("back-to-back grants", () => {
  it("the old route (explorer first, node after a refusal) puts two grants on one coin", () => {
    const ourNode = holder([COIN]); const explorer = holder([COIN]);
    const oldRoute = (tx: Tx) => { const e = explorer.take(tx); return e.kind === "accepted" ? e : ourNode.take(tx); };
    const sent = [1, 2].map((n) => oldRoute(build(n, ourNode)).kind);
    expect(sent).toEqual(["accepted", "accepted"]); // both awards were marked sent
    expect(spentTwice(ourNode, explorer)).toEqual([`grant-2 and grant-1 both spend ${COIN}`]); // only one of them can ever confirm
  });

  it("the node-only route chains nine grants, each on the last one's change, with no coin spent twice", async () => {
    const ourNode = holder([COIN]);
    const ids: string[] = [];
    for (let n = 1; n <= 9; n++) {
      const tx = build(n, ourNode);
      ids.push(await broadcastGrant(JSON.stringify(tx), tx.id, { send: async (raw) => ourNode.take(JSON.parse(raw) as Tx), has: async () => false }, noWait));
    }
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `grant-${n}`));
    expect(ourNode.held.map((t) => t.spends)).toEqual([COIN, "change-1", "change-2", "change-3", "change-4", "change-5", "change-6", "change-7", "change-8"]);
    expect(spentTwice(ourNode)).toEqual([]);
  });

  it("a grant built on a coin the node has seen spent is refused and reported, not delivered by another route", async () => {
    const ourNode = holder([COIN]);
    ourNode.take({ id: "someone-else", spends: COIN, change: "their-change" });
    const stale: Tx = { id: "grant-x", spends: COIN, change: "change-x" };
    await expect(broadcastGrant(JSON.stringify(stale), stale.id, { send: async (raw) => ourNode.take(JSON.parse(raw) as Tx), has: async () => false }, noWait))
      .rejects.toThrow(/txn-mempool-conflict/); // this text makes the caller rebuild on a fresh view
    expect(ourNode.held.map((t) => t.id)).toEqual(["someone-else"]);
  });
});
