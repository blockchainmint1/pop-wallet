import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string; status: string };
const table: Row[] = [];
const mint = vi.fn();
/** Lets a test hold a reader after it has read its rows, the way a slow network would. */
let afterRead: (() => Promise<void>) | null = null;
/** Makes the next write of a "sent" result fail the way a lost database connection would. */
let failNextSentWrite: { code: string; message: string } | null = null;
const copy = (rows: Row[]) => rows.map((r) => ({ ...r }));
const like = (value: unknown, pattern: string) => {
  const p = pattern.toLowerCase(), v = String(value ?? "").toLowerCase();
  const core = p.replace(/^\*|\*$/g, "");
  if (p.startsWith("*") && p.endsWith("*")) return v.includes(core);
  return p.endsWith("*") ? v.startsWith(core) : v === core;
};

/** Just enough of the database client for the award code: filter, insert once per sale, update, select. */
function query() {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Record<string, unknown> | null = null;
  let inserted: { data: unknown; error: unknown } | null = null;
  let max = Infinity;
  let writeError: { code: string; message: string } | null = null;
  const run = () => {
    const rows = table.filter((r) => filters.every((f) => f(r))).slice(0, max);
    if (patch && rows.length) {
      if (patch.status === "sent" && failNextSentWrite) {
        writeError = failNextSentWrite; failNextSentWrite = null;
        return [];
      }
      // The unique index on tx_hash: a transaction id already on another award is refused and nothing is written.
      if (patch.tx_hash != null && table.some((r) => !rows.includes(r) && r.tx_hash === patch!.tx_hash)) {
        writeError = { code: "23505", message: 'duplicate key value violates unique constraint "pop_awards_tx_hash_key"' };
        return [];
      }
    }
    if (patch) for (const r of rows) Object.assign(r, patch);
    return rows;
  };
  const q = {
    insert(v: Record<string, unknown>) {
      if (v.source_id && table.some((r) => r.source === v.source && r.source_id === v.source_id)) {
        inserted = { data: null, error: { code: "23505", message: "duplicate" } };
      } else {
        const row = { id: `a${table.length + 1}`, created_at: new Date().toISOString(), error: null, ...v } as unknown as Row;
        table.push(row);
        inserted = { data: { id: row.id }, error: null };
      }
      return q;
    },
    update(v: Record<string, unknown>) { patch = v; return q; },
    select() { return q; },
    eq(k: string, v: unknown) { filters.push((r) => r[k] === v); return q; },
    gte(k: string, v: string) { filters.push((r) => String(r[k]) >= v); return q; },
    or(expr: string) {
      const parts = expr.split(",").map((x) => /^(\w+)\.ilike\.(.+)$/.exec(x)!);
      filters.push((r) => parts.some((m) => like(r[m[1]], m[2])));
      return q;
    },
    not(k: string, op: string, pattern: string) {
      if (op !== "ilike") throw new Error("only ilike is stood in for");
      filters.push((r) => !like(r[k], pattern));
      return q;
    },
    order() { return q; },
    limit(n: number) { max = n; return q; },
    single: async () => inserted ?? { data: copy(run())[0] ?? null, error: null },
    // Rows are handed out as copies, as a real database does: a reader keeps what it read.
    maybeSingle: async () => {
      const data = copy(run())[0] ?? null;
      const hold = afterRead; afterRead = null;
      if (hold) await hold();
      return { data, error: null };
    },
    then(resolve: (v: { data: Row[]; error: { code: string; message: string } | null }) => void) {
      const data = copy(run());
      const hold = patch ? null : afterRead;
      if (hold) { afterRead = null; void hold().then(() => resolve({ data, error: writeError })); }
      else resolve({ data, error: writeError });
    },
  };
  return q;
}

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => query() } }));
vi.mock("./txc.server", () => ({ mintGrant: (...a: unknown[]) => mint(...a) }));

const WALLET = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const NO_KEY = "MINTER_WIF (or TXC_WIF) not configured";
/** A mint stand-in that gives every grant its own transaction id, as separate grants have. */
let minted = 0;
const distinctGrants = (delayMs = 0) => async () => {
  if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  return { txHash: (++minted).toString(16).padStart(64, "0"), minterAddress: "issuer" };
};
const sale = (sourceId: string, amount = 5) => ({
  email: "x@wallet.cryptopop.org", amount, source: "nectarpay", sourceId, memo: "Shopping at Test Store", label: "Purchase @ Test Store", walletOverride: WALLET,
});

beforeEach(() => {
  afterRead = null;
  failNextSentWrite = null;
  table.length = 0;
  mint.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("which failed sends may be sent again", () => {
  it("only failures that prove nothing was broadcast", async () => {
    const { neverLeftServer } = await import("./email-wallet.server");
    expect(neverLeftServer(NO_KEY)).toBe(true);
    expect(neverLeftServer("TXC_RPC_URL (or TXC_RPC_ADDRESS) not configured")).toBe(true);
    expect(neverLeftServer("issuer has no UTXOs — needs funding")).toBe(true);
    expect(neverLeftServer("insufficient TXC funds for tx fee")).toBe(true);
  });
  it("never a failure at the broadcast step, even if the node login was also missing", async () => {
    const { neverLeftServer } = await import("./email-wallet.server");
    expect(neverLeftServer("broadcast failed: explorer error page; node: TXC_RPC_URL (or TXC_RPC_ADDRESS) not configured")).toBe(false);
    expect(neverLeftServer("broadcast failed: 502; node: rpc sendrawtransaction http 500")).toBe(false);
    expect(neverLeftServer("txn-mempool-conflict")).toBe(false);
    expect(neverLeftServer(null)).toBe(false);
    expect(neverLeftServer("")).toBe(false);
  });
});

describe("POP for a store sale when the first send failed", () => {
  it("a sale whose send failed for a missing key is sent on the next try, once", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mint.mockRejectedValueOnce(new Error(NO_KEY));
    expect((await awardPop(sale("inv-1"))).status).toBe("failed");
    expect(table[0]).toMatchObject({ status: "failed", error: NO_KEY });

    mint.mockResolvedValue({ txHash: "ab".repeat(32), minterAddress: "issuer" });
    expect((await awardPop(sale("inv-1"))).status).toBe("sent");
    expect(table).toHaveLength(1);
    expect(table[0]).toMatchObject({ status: "sent", tx_hash: "ab".repeat(32), error: null });

    // A third call finds it sent and does not send again.
    expect((await awardPop(sale("inv-1"))).status).toBe("duplicate");
    expect(mint).toHaveBeenCalledTimes(2);
  });

  it("uses the recorded wallet and amount, not the repeat caller's", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mint.mockRejectedValueOnce(new Error(NO_KEY));
    await awardPop(sale("inv-2", 5));
    mint.mockResolvedValue({ txHash: "cd".repeat(32), minterAddress: "issuer" });
    await awardPop({ ...sale("inv-2", 999), walletOverride: "Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5" });
    expect(mint).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 5, toAddress: WALLET }));
  });

  it("a failure at the broadcast step is never sent again", async () => {
    const { awardPop, retryFailedAwards } = await import("./email-wallet.server");
    mint.mockRejectedValueOnce(new Error("broadcast failed: 502; node: rpc sendrawtransaction http 500"));
    await awardPop(sale("inv-3"));
    mint.mockResolvedValue({ txHash: "ef".repeat(32), minterAddress: "issuer" });
    expect((await awardPop(sale("inv-3"))).status).toBe("duplicate");
    expect(await retryFailedAwards()).toEqual({ sent: 0, failed: 0 });
    expect(mint).toHaveBeenCalledTimes(1);
    expect(table[0].status).toBe("failed");
  });

  it("an award already in flight or already sent is left alone", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: "12".repeat(32), minterAddress: "issuer" });
    await awardPop(sale("inv-4"));
    table.push({ id: "p1", status: "pending", source: "nectarpay", source_id: "inv-5", wallet_address: WALLET, amount: 5, error: null, created_at: new Date().toISOString() });
    expect((await awardPop(sale("inv-4"))).status).toBe("duplicate");
    expect((await awardPop(sale("inv-5"))).status).toBe("duplicate");
    expect(mint).toHaveBeenCalledTimes(1);
  });
});

describe("catching up the backlog", () => {
  const failed = (id: string, error: string, ageDays = 1): Row => ({
    id, status: "failed", source: "nectarpay", source_id: `inv-${id}`, wallet_address: WALLET, amount: 7, label: "Purchase @ Test Store", error,
    created_at: new Date(Date.now() - ageDays * 24 * 3600 * 1000).toISOString(),
  });

  it("sends the awards that never left the server, up to the limit, and marks them sent", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push(failed("a", NO_KEY), failed("b", NO_KEY), failed("c", NO_KEY));
    mint.mockImplementation(distinctGrants());
    expect(await retryFailedAwards(2)).toEqual({ sent: 2, failed: 0 });
    expect(table.map((r) => r.status)).toEqual(["sent", "sent", "failed"]);
    expect(mint).toHaveBeenCalledWith(expect.objectContaining({ amount: 7, toAddress: WALLET, memo: "Purchase @ Test Store" }));
  });

  it("stops at the first new failure and leaves the rest for the next run", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push(failed("a", NO_KEY), failed("b", NO_KEY));
    mint.mockRejectedValue(new Error("issuer has no UTXOs — needs funding"));
    expect(await retryFailedAwards()).toEqual({ sent: 0, failed: 1 });
    expect(mint).toHaveBeenCalledTimes(1);
    expect(table.map((r) => r.status)).toEqual(["failed", "failed"]);
  });

  it("skips old failures and ones that may have been broadcast", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push(failed("old", NO_KEY, 40), failed("maybe", "broadcast failed: 502; node: timeout"));
    mint.mockImplementation(distinctGrants());
    expect(await retryFailedAwards()).toEqual({ sent: 0, failed: 0 });
    expect(mint).not.toHaveBeenCalled();
  });

  it("two runs at once send each award only once", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push(failed("a", NO_KEY), failed("b", NO_KEY));
    mint.mockImplementation(distinctGrants(5));
    const [x, y] = await Promise.all([retryFailedAwards(), retryFailedAwards()]);
    expect(x.sent + y.sent).toBe(2);
    expect(mint).toHaveBeenCalledTimes(2);
  });
});

describe("audit POP-001: a reader holding an out-of-date copy cannot send again", () => {
  const UNCERTAIN = "broadcast failed: 502; node: rpc sendrawtransaction http 500";
  const stale = (): Row => ({
    id: "a", status: "failed", source: "nectarpay", source_id: "inv-a", wallet_address: WALLET, amount: 7, label: "Purchase @ Test Store",
    error: NO_KEY, created_at: new Date(Date.now() - 3600_000).toISOString(),
  });
  /** Holds the next reader after its read until the returned function is called. */
  const holdNextReader = () => {
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    afterRead = () => gate;
    return release;
  };

  it("hourly catch-up: a second run that read the award before the first run's uncertain broadcast does not send it", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push(stale());
    const release = holdNextReader();
    const slow = retryFailedAwards(); // reads "failed: no key", then is held
    await Promise.resolve();
    mint.mockRejectedValueOnce(new Error(UNCERTAIN));
    expect(await retryFailedAwards()).toEqual({ sent: 0, failed: 1 }); // takes it, broadcast outcome unknown
    expect(table[0]).toMatchObject({ status: "failed", error: UNCERTAIN });

    mint.mockResolvedValue({ txHash: "9a".repeat(32), minterAddress: "issuer" });
    release();
    expect(await slow).toEqual({ sent: 0, failed: 0 });
    expect(mint).toHaveBeenCalledTimes(1);
    expect(table[0]).toMatchObject({ status: "failed", error: UNCERTAIN });
  });

  it("repeat claim: the same holds when the out-of-date reader is a repeated award call", async () => {
    const { awardPop, retryFailedAwards } = await import("./email-wallet.server");
    table.push(stale());
    const release = holdNextReader();
    const slow = awardPop(sale("inv-a", 7)); // duplicate → reads the failed award, then is held
    await new Promise((r) => setTimeout(r, 0));
    mint.mockRejectedValueOnce(new Error(UNCERTAIN));
    await retryFailedAwards();
    expect(table[0].error).toBe(UNCERTAIN);

    mint.mockResolvedValue({ txHash: "9b".repeat(32), minterAddress: "issuer" });
    release();
    expect((await slow).status).toBe("duplicate");
    expect(mint).toHaveBeenCalledTimes(1);
    expect(table[0]).toMatchObject({ status: "failed", error: UNCERTAIN });
  });

  it("an award that failed again for a safe reason can still be taken by a later run", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push(stale());
    mint.mockRejectedValueOnce(new Error("issuer has no UTXOs — needs funding"));
    expect(await retryFailedAwards()).toEqual({ sent: 0, failed: 1 });
    mint.mockResolvedValue({ txHash: "9c".repeat(32), minterAddress: "issuer" });
    expect(await retryFailedAwards()).toEqual({ sent: 1, failed: 0 });
    expect(table[0].status).toBe("sent");
  });
});

describe("audit POP-002: failures that are never resent cannot crowd out the ones that are", () => {
  it("an eligible award behind sixty older excluded failures is still sent", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
    for (let i = 0; i < 60; i++) {
      table.push({
        id: `x${i}`, status: "failed", source: "nectarpay", source_id: `inv-x${i}`, wallet_address: WALLET, amount: 1, label: null,
        error: i % 2 ? "broadcast failed: 502; node: timeout" : "invalid_wallet_address", created_at: at(10_000 - i),
      });
    }
    table.push({ id: "ok", status: "failed", source: "nectarpay", source_id: "inv-ok", wallet_address: WALLET, amount: 9, label: "Purchase @ Test Store", error: NO_KEY, created_at: at(5) });
    mint.mockResolvedValue({ txHash: "9d".repeat(32), minterAddress: "issuer" });
    expect(await retryFailedAwards()).toEqual({ sent: 1, failed: 0 });
    expect(table.find((r) => r.id === "ok")!.status).toBe("sent");
    expect(mint).toHaveBeenCalledTimes(1);
    expect(table.filter((r) => r.id !== "ok").every((r) => r.status === "failed")).toBe(true);
  });

  it("a broadcast-step failure that also mentions a missing setting is left out by the query and by the final check", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push({
      id: "m", status: "failed", source: "nectarpay", source_id: "inv-m", wallet_address: WALLET, amount: 1, label: null,
      error: "broadcast failed: explorer error page; node: TXC_RPC_URL (or TXC_RPC_ADDRESS) not configured", created_at: new Date().toISOString(),
    });
    mint.mockResolvedValue({ txHash: "9e".repeat(32), minterAddress: "issuer" });
    expect(await retryFailedAwards()).toEqual({ sent: 0, failed: 0 });
    expect(mint).not.toHaveBeenCalled();
  });
});

describe("audit POP-003: the hash written on an award is the grant's own", () => {
  const OURS = "a".repeat(64);
  const STRANGER = "b".repeat(64);
  /** mintGrant as the real one ends: the signed grant goes through broadcastGrant with its own id. */
  const mintThrough = (answer: { kind: "accepted"; txid: string }, nodeHoldsOurs: boolean) => {
    const send = vi.fn(async () => answer);
    mint.mockImplementation(async () => {
      const { broadcastGrant } = await import("./grant-broadcast");
      return { txHash: await broadcastGrant("00", OURS, { send, has: async () => nodeHoldsOurs }, async () => {}), minterAddress: "issuer" };
    });
    return send;
  };

  it("node names another transaction and does not hold ours: the award fails at the broadcast step, carries no hash, and is never resent", async () => {
    const { awardPop, retryFailedAwards, neverLeftServer } = await import("./email-wallet.server");
    const send = mintThrough({ kind: "accepted", txid: STRANGER }, false);
    await awardPop(sale("inv-mismatch"));
    const row = table.find((r) => r.source_id === "inv-mismatch")!;
    expect(row.status).toBe("failed");
    expect(String(row.error)).toMatch(/^broadcast failed/);
    expect(neverLeftServer(row.error as string)).toBe(false);
    expect(row.tx_hash ?? null).toBeNull();
    expect(JSON.stringify(row)).not.toContain(STRANGER);
    await retryFailedAwards(10);
    await awardPop(sale("inv-mismatch")); // a repeated claim for the same sale
    expect(send).toHaveBeenCalledTimes(1); // one submission in all
    expect(table.find((r) => r.source_id === "inv-mismatch")!.status).toBe("failed");
  });

  it("node names another transaction but holds ours: the award is sent under our hash", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mintThrough({ kind: "accepted", txid: STRANGER }, true);
    await awardPop(sale("inv-held"));
    const row = table.find((r) => r.source_id === "inv-held")!;
    expect(row.status).toBe("sent");
    expect(row.tx_hash).toBe(OURS);
  });

  it("matching id: sent under that hash", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mintThrough({ kind: "accepted", txid: OURS }, false);
    await awardPop(sale("inv-match"));
    expect(table.find((r) => r.source_id === "inv-match")).toMatchObject({ status: "sent", tx_hash: OURS });
  });
});

describe("one transaction id stands on one award only", () => {
  const T1 = "c".repeat(64);
  const T2 = "d".repeat(64);
  const SAME = /^grant not sent: same transaction as another award/;
  const byId = (sourceId: string) => table.find((r) => r.source_id === sourceId)!;
  const hashes = () => table.map((r) => r.tx_hash).filter(Boolean);

  it("two awards that come out as the same transaction: the first is sent, the second is recorded as not sent", async () => {
    const { awardPop, neverLeftServer } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    expect((await awardPop(sale("tap-1", 1))).status).toBe("sent");
    expect((await awardPop(sale("tap-2", 1))).status).toBe("failed");
    expect(byId("tap-1")).toMatchObject({ status: "sent", tx_hash: T1 });
    const second = byId("tap-2");
    expect(second.status).toBe("failed");
    expect(second.tx_hash ?? null).toBeNull();
    expect(second.sent_at ?? null).toBeNull();
    expect(String(second.error)).toMatch(SAME);
    expect(String(second.error)).toContain(T1); // which transaction it collided with stays readable
    expect(neverLeftServer(second.error as string)).toBe(true);
    expect(hashes()).toEqual([T1]);
  });

  it("the catch-up sends the second award on its own transaction, once", async () => {
    const { awardPop, retryFailedAwards } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    await awardPop(sale("tap-1", 1));
    await awardPop(sale("tap-2", 1));
    mint.mockClear();
    mint.mockResolvedValue({ txHash: T2, minterAddress: "issuer" });
    expect(await retryFailedAwards(10)).toEqual({ sent: 1, failed: 0 });
    expect(mint).toHaveBeenCalledTimes(1);
    expect(mint.mock.calls[0][0]).toMatchObject({ amount: 1, toAddress: WALLET });
    expect(byId("tap-1")).toMatchObject({ status: "sent", tx_hash: T1 });
    expect(byId("tap-2")).toMatchObject({ status: "sent", tx_hash: T2, error: null });
    expect(await retryFailedAwards(10)).toEqual({ sent: 0, failed: 0 }); // nothing left to send
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it("a retry that comes out as the same transaction again changes nothing and is tried once per run", async () => {
    const { awardPop, retryFailedAwards, neverLeftServer } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    await awardPop(sale("tap-1", 1));
    await awardPop(sale("tap-2", 1));
    mint.mockClear();
    expect(await retryFailedAwards(10)).toEqual({ sent: 0, failed: 1 });
    expect(mint).toHaveBeenCalledTimes(1);
    const second = byId("tap-2");
    expect(second.status).toBe("failed");
    expect(second.tx_hash ?? null).toBeNull();
    expect(neverLeftServer(second.error as string)).toBe(true); // still eligible on a later run
    expect(hashes()).toEqual([T1]);
  });

  it("two awards at the same moment with the same transaction: exactly one is recorded as sent", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    const results = await Promise.all([awardPop(sale("tap-a", 1)), awardPop(sale("tap-b", 1))]);
    expect(results.map((r) => r.status).sort()).toEqual(["failed", "sent"]);
    expect(table.filter((r) => r.status === "sent")).toHaveLength(1);
    expect(hashes()).toEqual([T1]);
    expect(String(table.find((r) => r.status === "failed")!.error)).toMatch(SAME);
  });

  it("a repeated claim for the second sale sends it, and a further repeat does nothing", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    await awardPop(sale("tap-1", 1));
    await awardPop(sale("tap-2", 1));
    mint.mockClear();
    mint.mockResolvedValue({ txHash: T2, minterAddress: "issuer" });
    expect((await awardPop(sale("tap-2", 1))).status).toBe("sent");
    expect((await awardPop(sale("tap-2", 1))).status).toBe("duplicate");
    expect((await awardPop(sale("tap-1", 1))).status).toBe("duplicate");
    expect(mint).toHaveBeenCalledTimes(1);
    expect(hashes().sort()).toEqual([T1, T2]);
  });

  it("awards with different transactions are unaffected", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mint.mockResolvedValueOnce({ txHash: T1, minterAddress: "issuer" }).mockResolvedValueOnce({ txHash: T2, minterAddress: "issuer" });
    expect((await awardPop(sale("tap-1", 1))).status).toBe("sent");
    expect((await awardPop(sale("tap-2", 1))).status).toBe("sent");
    expect(hashes()).toEqual([T1, T2]);
  });

  it("the grant went out but the ledger could not be written: never sent again, and the id is kept in the note", async () => {
    const { awardPop, retryFailedAwards, neverLeftServer } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    failNextSentWrite = { code: "08006", message: "connection failure" };
    expect((await awardPop(sale("tap-1", 1))).status).toBe("failed");
    const row = byId("tap-1");
    expect(row.status).toBe("failed");
    expect(String(row.error)).toMatch(/^broadcast failed: sent as c{64} but the ledger could not be updated/);
    expect(neverLeftServer(row.error as string)).toBe(false);
    await retryFailedAwards(10);
    await awardPop(sale("tap-1", 1));
    expect(mint).toHaveBeenCalledTimes(1);
    expect(byId("tap-1").status).toBe("failed");
  });
});
