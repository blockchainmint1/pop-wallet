import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string; status: string };
const table: Row[] = [];
const mint = vi.fn();
/** Lets a test hold a reader after it has read its rows, the way a slow network would. */
let afterRead: (() => Promise<void>) | null = null;
/**
 * What happens to the next updates, in order (one entry per update; none left means normal):
 * "error" the write is refused and nothing changes; "lost" the write goes in but the reply is an error;
 * "zero" nothing changes and no row is named; "crash" the process dies at that point.
 */
type Fault = "error" | "lost" | "zero" | "crash" | null;
const faults: Fault[] = [];
/** How many of the next single-row reads fail, as during a database outage. */
let unreadable = 0;
const OUTAGE = { code: "08006", message: "connection failure" };
/** Grants that were actually sent, in order, and what the node therefore holds. */
const broadcasts: string[] = [];
const nodeHolds = new Set<string>();
/** Every transaction id the node was asked about, in order. */
const lookups: string[] = [];
/** Runs at the instant a grant is sent (after its id was handed over), so a test can look at or disturb that moment. */
let atSend: ((txid: string) => void) | null = null;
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
  let countOnly = false;
  const orders: { k: string; ascending: boolean; nullsFirst: boolean }[] = [];
  let writeError: { code: string; message: string } | null = null;
  // Ordering as the database does it: ascending puts empty values last unless asked for first.
  const inOrder = (a: Row, b: Row) => {
    for (const o of orders) {
      const x = a[o.k] ?? null, y = b[o.k] ?? null;
      if (x === y) continue;
      if (x === null) return o.nullsFirst ? -1 : 1;
      if (y === null) return o.nullsFirst ? 1 : -1;
      return (String(x) < String(y) ? -1 : 1) * (o.ascending ? 1 : -1);
    }
    return 0;
  };
  const run = () => {
    const matching = table.filter((r) => filters.every((f) => f(r)));
    const rows = (orders.length ? [...matching].sort(inOrder) : matching).slice(0, max);
    if (patch) {
      const fault = faults.shift() ?? null;
      if (fault === "crash") throw new Error("process died");
      if (fault === "zero") return [];
      if (fault === "error") { writeError = OUTAGE; return []; }
      if (fault === "lost") writeError = OUTAGE; // and the write still goes in below
    }
    if (patch && rows.length) {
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
    select(_cols?: string, opts?: { count?: string; head?: boolean }) { if (opts?.head) countOnly = true; return q; },
    eq(k: string, v: unknown) { filters.push((r) => r[k] === v); return q; },
    is(k: string, v: null) { filters.push((r) => (r[k] ?? null) === v); return q; },
    gte(k: string, v: string) { filters.push((r) => String(r[k]) >= v); return q; },
    or(expr: string) {
      const parts = expr.split(",").map((x) => /^(\w+)\.ilike\.(.+)$/.exec(x)!);
      filters.push((r) => parts.some((m) => like(r[m[1]], m[2])));
      return q;
    },
    not(k: string, op: string, pattern: string | null) {
      if (op === "is" && pattern === null) { filters.push((r) => (r[k] ?? null) !== null); return q; }
      if (op !== "ilike") throw new Error("only ilike and is-null are stood in for");
      filters.push((r) => !like(r[k], pattern as string));
      return q;
    },
    order(k: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
      const ascending = opts?.ascending ?? true;
      orders.push({ k, ascending, nullsFirst: opts?.nullsFirst ?? !ascending });
      return q;
    },
    limit(n: number) { max = n; return q; },
    single: async () => inserted ?? { data: copy(run())[0] ?? null, error: null },
    // Rows are handed out as copies, as a real database does: a reader keeps what it read.
    maybeSingle: async () => {
      if (unreadable > 0) { unreadable--; return { data: null, error: OUTAGE }; }
      const data = copy(run())[0] ?? null;
      const hold = afterRead; afterRead = null;
      if (hold) await hold();
      return { data, error: null };
    },
    then(resolve: (v: { data: Row[] | null; count?: number; error: { code: string; message: string } | null }) => void, reject: (e: unknown) => void) {
      let data: Row[];
      try { data = copy(run()); } catch (e) { reject(e); return; }
      if (countOnly) { resolve({ data: null, count: data.length, error: null }); return; }
      const hold = patch ? null : afterRead;
      if (hold) { afterRead = null; void hold().then(() => resolve({ data, error: writeError })); }
      else resolve({ data, error: writeError });
    },
  };
  return q;
}

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => query() } }));
// The sender as the real one behaves: the signed grant's id goes to the caller first; only if that returns is it sent.
// A test's `mint` decides the id (or the failure). An error carrying `plannedTx` failed at the broadcast step, after the id was handed over.
vi.mock("./txc.server", () => ({
  mintGrant: async (opts: { beforeBroadcast?: (txid: string) => Promise<void> }) => {
    let planned: { txHash: string; minterAddress: string };
    try {
      planned = await mint(opts);
    } catch (e) {
      const txid = (e as { plannedTx?: string }).plannedTx;
      if (txid) await opts.beforeBroadcast?.(txid);
      throw e;
    }
    await opts.beforeBroadcast?.(planned.txHash);
    atSend?.(planned.txHash);
    broadcasts.push(planned.txHash);
    nodeHolds.add(planned.txHash);
    return planned;
  },
  grantIsKnown: async (txid: string) => { lookups.push(txid); return nodeHolds.has(txid); },
}));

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
  faults.length = 0;
  unreadable = 0;
  broadcasts.length = 0;
  nodeHolds.clear();
  lookups.length = 0;
  atSend = null;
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

  it("an award with no sale reference that collides is held for a person and never sent on its own", async () => {
    const { awardPop, retryFailedAwards, neverLeftServer } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    await awardPop(sale("tap-1", 1));
    const res = await awardPop({ ...sale("unused", 1), sourceId: null });
    expect(res.status).toBe("failed");
    const held = table.find((r) => r.id === res.awardId)!;
    expect(held.status).toBe("failed");
    expect(held.tx_hash ?? null).toBeNull();
    expect(String(held.error)).toMatch(/^held for review: same transaction as another award/);
    expect(String(held.error)).toContain(T1);
    expect(neverLeftServer(held.error as string)).toBe(false);
    mint.mockClear();
    expect(await retryFailedAwards(10)).toEqual({ sent: 0, failed: 0 });
    expect(mint).not.toHaveBeenCalled();
    expect(broadcasts).toEqual([T1]);
  });

  it("the same transaction is caught before it is sent: one broadcast for two awards", async () => {
    const { awardPop } = await import("./email-wallet.server");
    mint.mockResolvedValue({ txHash: T1, minterAddress: "issuer" });
    await awardPop(sale("tap-1", 1));
    await awardPop(sale("tap-2", 1));
    expect(mint).toHaveBeenCalledTimes(2); // both were built
    expect(broadcasts).toEqual([T1]); // one was sent
  });
});

describe("audit POP-005: every change to an award is confirmed, and the grant's id is saved before it is sent", () => {
  const T = "e".repeat(64);
  const T_NEXT = "f".repeat(64);
  const byId = (sourceId: string) => table.find((r) => r.source_id === sourceId)!;
  const grant = (txHash = T) => mint.mockResolvedValue({ txHash, minterAddress: "issuer" });
  const unresolved = () => (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => String(c[0]).includes("UNRESOLVED"));

  it("the id is on the award, still pending, at the moment the grant is sent", async () => {
    const { awardPop } = await import("./email-wallet.server");
    let seenAtSend: Row | undefined;
    mint.mockImplementation(async () => ({ txHash: T, minterAddress: "issuer" }));
    atSend = () => { seenAtSend = { ...byId("inv-1") }; };
    expect((await awardPop(sale("inv-1"))).status).toBe("sent");
    expect(seenAtSend).toMatchObject({ status: "pending", tx_hash: T });
    expect(byId("inv-1")).toMatchObject({ status: "sent", tx_hash: T, error: null });
  });

  it("the grant goes out and then every write fails: the award stays pending with its id, and is never sent again", async () => {
    const { awardPop, retryFailedAwards } = await import("./email-wallet.server");
    grant();
    faults.push(null, "error", "error"); // the id is saved; marking it sent fails twice
    unreadable = 5; // and the award cannot be read back either
    expect((await awardPop(sale("inv-1"))).status).toBe("sent"); // the grant did go out
    expect(byId("inv-1")).toMatchObject({ status: "pending", tx_hash: T });
    expect(unresolved()).toHaveLength(1);
    expect(String(unresolved()[0][0])).toContain(T);
    unreadable = 0;
    // Still down for writes: neither the catch-up nor a repeated claim sends anything.
    faults.push("error", "error", "error", "error");
    expect(await retryFailedAwards(10)).toEqual({ sent: 0, failed: 0 });
    expect((await awardPop(sale("inv-1"))).status).toBe("duplicate");
    expect(mint).toHaveBeenCalledTimes(1);
    expect(broadcasts).toEqual([T]);
  });

  it("the audit's case: a send that fails at the broadcast step, and the failure cannot be written either", async () => {
    const { awardPop, retryFailedAwards, settleReservedAwards } = await import("./email-wallet.server");
    mint.mockRejectedValue(Object.assign(new Error("broadcast failed: no answer from the node (timeout); the grant may have gone out"), { plannedTx: T }));
    faults.push(null, "error", "error"); // the id is saved; recording the failure fails twice
    unreadable = 5;
    expect((await awardPop(sale("inv-1"))).status).toBe("failed");
    // Not lost: the award carries the id it may have gone out under.
    expect(byId("inv-1")).toMatchObject({ status: "pending", tx_hash: T });
    expect(unresolved()).toHaveLength(1);
    unreadable = 0;
    mint.mockClear();
    // The node does not show it: nothing is changed and nothing is sent, on every run.
    expect(await settleReservedAwards()).toEqual({ settled: 0, unresolved: 1, waiting: 1 });
    expect(await retryFailedAwards(10)).toEqual({ sent: 0, failed: 0 });
    expect(byId("inv-1")).toMatchObject({ status: "pending", tx_hash: T });
    // It turns out the node did take it: the award is marked sent under that id.
    nodeHolds.add(T);
    expect(await settleReservedAwards()).toEqual({ settled: 1, unresolved: 0, waiting: 0 });
    expect(byId("inv-1")).toMatchObject({ status: "sent", tx_hash: T, error: null });
    expect(mint).not.toHaveBeenCalled();
  });

  it("marking sent goes in but the reply is lost: it is read back, not written twice, and not reported unresolved", async () => {
    const { awardPop } = await import("./email-wallet.server");
    grant();
    faults.push(null, "lost");
    expect((await awardPop(sale("inv-1"))).status).toBe("sent");
    const row = byId("inv-1");
    expect(row).toMatchObject({ status: "sent", tx_hash: T });
    const sentAt = row.sent_at;
    expect(faults).toHaveLength(0);
    expect(unresolved()).toHaveLength(0);
    expect(byId("inv-1").sent_at).toBe(sentAt);
    expect(broadcasts).toEqual([T]);
  });

  it("saving the id goes in but the reply is lost: the grant is sent once under that id", async () => {
    const { awardPop } = await import("./email-wallet.server");
    grant();
    faults.push("lost");
    expect((await awardPop(sale("inv-1"))).status).toBe("sent");
    expect(byId("inv-1")).toMatchObject({ status: "sent", tx_hash: T });
    expect(broadcasts).toEqual([T]);
  });

  it("the id cannot be saved: nothing is sent, and the award goes out on a later run", async () => {
    const { awardPop, retryFailedAwards, neverLeftServer } = await import("./email-wallet.server");
    grant();
    faults.push("error", "error"); // saving the id fails twice
    expect((await awardPop(sale("inv-1"))).status).toBe("failed");
    expect(broadcasts).toEqual([]);
    const row = byId("inv-1");
    expect(row.status).toBe("failed");
    expect(row.tx_hash ?? null).toBeNull();
    expect(String(row.error)).toMatch(/^grant not sent: its transaction id could not be saved first/);
    expect(neverLeftServer(row.error as string)).toBe(true);
    expect(await retryFailedAwards(10)).toEqual({ sent: 1, failed: 0 });
    expect(byId("inv-1")).toMatchObject({ status: "sent", tx_hash: T });
    expect(broadcasts).toEqual([T]);
  });

  it("the id cannot be saved and the failure cannot be written either: nothing is sent, the award is pending with no id", async () => {
    const { awardPop, settleReservedAwards } = await import("./email-wallet.server");
    grant();
    faults.push("error", "error", "error", "error");
    unreadable = 10;
    expect((await awardPop(sale("inv-1"))).status).toBe("failed");
    expect(broadcasts).toEqual([]);
    expect(byId("inv-1")).toMatchObject({ status: "pending" });
    expect(byId("inv-1").tx_hash ?? null).toBeNull();
    expect(unresolved()).toHaveLength(1);
    unreadable = 0;
    expect(await settleReservedAwards()).toEqual({ settled: 0, unresolved: 0, waiting: 0 }); // no id, so nothing to settle
  });

  it("a write that names no row is not believed: an award that is no longer pending is not sent and not overwritten", async () => {
    const { awardPop } = await import("./email-wallet.server");
    grant();
    // Someone else settles the award's fate between its creation and the send.
    mint.mockImplementation(async () => {
      Object.assign(byId("inv-1"), { status: "failed", error: "invalid_wallet_address" });
      return { txHash: T, minterAddress: "issuer" };
    });
    expect((await awardPop(sale("inv-1"))).status).toBe("failed");
    expect(broadcasts).toEqual([]);
    expect(byId("inv-1")).toMatchObject({ status: "failed", error: "invalid_wallet_address" });
    expect(byId("inv-1").tx_hash ?? null).toBeNull();
  });

  it("marking sent names no row because the settling run already did it: counted as sent, nothing overwritten", async () => {
    const { awardPop } = await import("./email-wallet.server");
    grant();
    // The settling run marks it sent in the instant the grant goes out.
    atSend = () => { Object.assign(byId("inv-1"), { status: "sent", sent_at: "2026-12-25T00:00:00.000Z" }); };
    expect((await awardPop(sale("inv-1"))).status).toBe("sent");
    expect(byId("inv-1")).toMatchObject({ status: "sent", tx_hash: T, sent_at: "2026-12-25T00:00:00.000Z" });
    expect(unresolved()).toHaveLength(0);
  });

  it("the server stops right after the grant goes out: after a restart the award is settled, with one grant in all", async () => {
    const { awardPop, retryFailedAwards, settleReservedAwards } = await import("./email-wallet.server");
    grant();
    faults.push(null, "crash"); // the id is saved, the grant is sent, the process dies before marking it
    await expect(awardPop(sale("inv-1"))).rejects.toThrow("process died");
    expect(byId("inv-1")).toMatchObject({ status: "pending", tx_hash: T });
    expect(broadcasts).toEqual([T]);
    // Restart. A different id would come out if anything were built again.
    grant(T_NEXT);
    expect((await awardPop(sale("inv-1"))).status).toBe("duplicate"); // the store reports the sale again
    expect(await retryFailedAwards(10)).toEqual({ sent: 0, failed: 0 });
    expect(await settleReservedAwards()).toEqual({ settled: 1, unresolved: 0, waiting: 0 });
    expect(await settleReservedAwards()).toEqual({ settled: 0, unresolved: 0, waiting: 0 });
    expect(byId("inv-1")).toMatchObject({ status: "sent", tx_hash: T, error: null });
    expect(mint).toHaveBeenCalledTimes(1);
    expect(broadcasts).toEqual([T]);
  });

  it("the server stops after saving the id and before sending: the award waits for a person; nothing is sent again", async () => {
    const { awardPop, retryFailedAwards, settleReservedAwards } = await import("./email-wallet.server");
    mint.mockImplementation(async () => ({ txHash: T, minterAddress: "issuer" }));
    atSend = () => { throw new Error("process died"); };
    await awardPop(sale("inv-1")).catch(() => {});
    atSend = null;
    // What a real stop leaves: pending, with the id. (The stand-in's catch may have recorded a failure; put it as a dead process leaves it.)
    Object.assign(byId("inv-1"), { status: "pending", error: null, tx_hash: T });
    grant(T_NEXT);
    expect(await settleReservedAwards()).toEqual({ settled: 0, unresolved: 1, waiting: 1 });
    expect(await retryFailedAwards(10)).toEqual({ sent: 0, failed: 0 });
    expect((await awardPop(sale("inv-1"))).status).toBe("duplicate");
    expect(byId("inv-1")).toMatchObject({ status: "pending", tx_hash: T });
    expect(mint).toHaveBeenCalledTimes(1);
    expect(broadcasts).toEqual([]);
  });

  it("settling never overwrites a result recorded in the meantime", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    table.push({ id: "p1", status: "pending", tx_hash: T, error: null, source: "nectarpay", source_id: "inv-1", wallet_address: WALLET, amount: 1, created_at: new Date().toISOString() });
    nodeHolds.add(T);
    // Between reading the list and writing, someone records a different outcome.
    afterRead = async () => { Object.assign(table[0], { status: "failed", error: "held for review: by hand" }); };
    expect(await settleReservedAwards()).toEqual({ settled: 0, unresolved: 1, waiting: 0 });
    expect(table[0]).toMatchObject({ status: "failed", error: "held for review: by hand", tx_hash: T });
  });

  it("a rebuild after a coin conflict replaces the saved id, and only the id that was sent is recorded", async () => {
    const { awardPop } = await import("./email-wallet.server");
    // The real sender calls back once per build; the first build is refused for a coin conflict, the second is sent.
    mint.mockImplementation(async (opts: { beforeBroadcast: (txid: string) => Promise<void> }) => {
      await opts.beforeBroadcast(T);
      expect(byId("inv-1")).toMatchObject({ status: "pending", tx_hash: T });
      return { txHash: T_NEXT, minterAddress: "issuer" };
    });
    expect((await awardPop(sale("inv-1"))).status).toBe("sent");
    expect(byId("inv-1")).toMatchObject({ status: "sent", tx_hash: T_NEXT });
    expect(table.filter((r) => r.tx_hash === T)).toHaveLength(0);
  });

  it("a failure that proves nothing went out clears a saved id; a failure at the broadcast step keeps it", async () => {
    const { awardPop, neverLeftServer } = await import("./email-wallet.server");
    mint.mockRejectedValueOnce(Object.assign(new Error("issuer has no UTXOs — needs funding"), { plannedTx: T }));
    await awardPop(sale("inv-1"));
    expect(byId("inv-1")).toMatchObject({ status: "failed" });
    expect(byId("inv-1").tx_hash ?? null).toBeNull();
    expect(neverLeftServer(byId("inv-1").error as string)).toBe(true);
    mint.mockRejectedValueOnce(Object.assign(new Error("broadcast failed: node refused: bad-txns"), { plannedTx: T_NEXT }));
    await awardPop(sale("inv-2"));
    expect(byId("inv-2")).toMatchObject({ status: "failed", tx_hash: T_NEXT });
    expect(neverLeftServer(byId("inv-2").error as string)).toBe(false);
  });
});

/**
 * Audit finding POP-006 (report for 169b6b7): the hourly check looked at the oldest 20
 * waiting awards every time, so when those stayed unknown the ones behind them were
 * never looked at. Each run now takes the least recently checked, and the time of
 * every check is kept on the award, in the database.
 */
describe("audit POP-006: awards that stay unknown do not hold up the ones behind them", () => {
  const tx = (n: number) => `${"c".repeat(60)}${n.toString(16).padStart(4, "0")}`;
  /** `count` awards, pending with a saved id; `at(i)` gives each one's created_at. */
  const waiting = (count: number, at: (i: number) => string = (i) => new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString()) => {
    for (let i = 0; i < count; i++) {
      table.push({ id: `w${String(i).padStart(3, "0")}`, status: "pending", tx_hash: tx(i), error: null, source: "nectarpay", source_id: `inv-${i}`, wallet_address: WALLET, amount: 1, created_at: at(i) });
    }
  };
  const statusOf = (i: number) => table.find((r) => r.tx_hash === tx(i) || r.id === `w${String(i).padStart(3, "0")}`)!.status;
  const pendingIds = () => table.filter((r) => r.status === "pending").map((r) => r.id);
  // The job runs hourly. Each call below is one run, an hour after the one before; `together` is two workers in the same instant.
  let clock = Date.UTC(2026, 11, 25, 0, 0, 0);
  type Settle = (limit?: number) => Promise<{ settled: number; unresolved: number; waiting: number }>;
  const hourly = (settle: Settle, limit?: number) => { clock += 3_600_000; vi.setSystemTime(clock); return settle(limit); };
  const together = (settle: Settle) => { clock += 3_600_000; vi.setSystemTime(clock); return Promise.all([settle(), settle()]); };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mint.mockImplementation(async () => { throw new Error("settling must never build or send a grant"); });
  });
  afterEach(() => { vi.useRealTimers(); });

  it("the audit's case: 21 waiting, only the last one known to the node, is settled on the second run", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(21);
    nodeHolds.add(tx(20));
    expect(await hourly(settleReservedAwards)).toEqual({ settled: 0, unresolved: 20, waiting: 21 });
    expect(statusOf(20)).toBe("pending");
    expect(await hourly(settleReservedAwards)).toEqual({ settled: 1, unresolved: 19, waiting: 20 });
    expect(table[20]).toMatchObject({ status: "sent", tx_hash: tx(20) });
    expect(table[20].sent_at).toBeTruthy();
    // The twenty earlier ones are still there to follow up: pending, each with its id, each logged.
    expect(pendingIds()).toHaveLength(20);
    for (let i = 0; i < 20; i++) expect(table[i]).toMatchObject({ status: "pending", tx_hash: tx(i) });
    const logged = vi.mocked(console.error).mock.calls.map((c) => String(c[0]));
    for (let i = 0; i < 20; i++) expect(logged.some((l) => l.includes("UNRESOLVED") && l.includes(tx(i)))).toBe(true);
    expect(logged.some((l) => l.includes("20 award(s) are pending with a saved transaction id"))).toBe(true);
    expect(mint).not.toHaveBeenCalled();
    expect(broadcasts).toEqual([]);
  });

  it("works through several batches: every award is looked at once before any is looked at twice", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(65);
    for (const known of [24, 43, 64]) nodeHolds.add(tx(known));
    const perRun: number[] = [];
    for (let run = 0; run < 4; run++) {
      const before = lookups.length;
      await hourly(settleReservedAwards);
      perRun.push(lookups.length - before);
    }
    expect(perRun).toEqual([20, 20, 20, 20]); // never more than the limit in one run
    // The first 65 looks are 65 different awards; only then does the fourth run start on the earliest again.
    expect(new Set(lookups.slice(0, 65)).size).toBe(65);
    expect(lookups.slice(65)).toEqual(lookups.slice(0, 15));
    for (const known of [24, 43, 64]) expect(statusOf(known)).toBe("sent");
    expect(pendingIds()).toHaveLength(62);
    expect(mint).not.toHaveBeenCalled();
    expect(broadcasts).toEqual([]);
  });

  it("keeps going round: a grant the node shows later is found within ceil(N / limit) runs", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(45);
    for (let run = 0; run < 3; run++) await hourly(settleReservedAwards); // everything looked at once, nothing known
    expect(pendingIds()).toHaveLength(45);
    // Wherever an award sits in the line, it is looked at again within ceil(45 / 20) = 3 runs.
    for (const late of [2, 17, 31, 44]) {
      nodeHolds.add(tx(late));
      let runs = 0;
      while (statusOf(late) !== "sent" && runs < 10) { await hourly(settleReservedAwards); runs++; }
      expect(statusOf(late)).toBe("sent");
      expect(runs).toBeLessThanOrEqual(3);
    }
    expect(pendingIds()).toHaveLength(41);
    expect(broadcasts).toEqual([]);
  });

  it("works when every award has the same timestamp", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(45, () => "2026-12-01T00:00:00.000Z");
    nodeHolds.add(tx(44));
    await hourly(settleReservedAwards); await hourly(settleReservedAwards); await hourly(settleReservedAwards);
    expect(new Set(lookups.slice(0, 45)).size).toBe(45);
    expect(statusOf(44)).toBe("sent");
  });

  it("respects a smaller limit, and reports how many are still waiting", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(7);
    nodeHolds.add(tx(6));
    expect(await hourly(settleReservedAwards, 3)).toEqual({ settled: 0, unresolved: 3, waiting: 7 });
    expect(await hourly(settleReservedAwards, 3)).toEqual({ settled: 0, unresolved: 3, waiting: 7 });
    expect(await hourly(settleReservedAwards, 3)).toEqual({ settled: 1, unresolved: 2, waiting: 6 });
    expect(lookups.slice(0, 7)).toEqual([0, 1, 2, 3, 4, 5, 6].map(tx));
  });

  it("two runs at the same moment: nothing is recorded twice or wrongly, and the backlog still drains", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(50);
    for (const known of [5, 30, 49]) nodeHolds.add(tx(known));
    const [a, b] = await together(settleReservedAwards);
    expect(a.settled + b.settled).toBeGreaterThanOrEqual(1);
    expect(statusOf(5)).toBe("sent");
    for (let run = 0; run < 3; run++) await together(settleReservedAwards);
    for (const known of [5, 30, 49]) expect(table.find((r) => r.tx_hash === tx(known))).toMatchObject({ status: "sent", tx_hash: tx(known) });
    expect(pendingIds()).toHaveLength(47);
    expect(new Set(lookups).size).toBe(50);
    // Only the three the node holds were ever marked; each still carries its own id.
    expect(table.filter((r) => r.status === "sent").map((r) => r.tx_hash).sort()).toEqual([5, 30, 49].map(tx).sort());
    expect(new Set(table.map((r) => r.tx_hash)).size).toBe(50);
    expect(mint).not.toHaveBeenCalled();
    expect(broadcasts).toEqual([]);
  });

  it("carries on where it was after a restart: the order is kept in the database, not in memory", async () => {
    waiting(41);
    nodeHolds.add(tx(40));
    let mod = await import("./email-wallet.server");
    await hourly(mod.settleReservedAwards);
    vi.resetModules(); // the server process starts again; only the table remains
    mod = await import("./email-wallet.server");
    await hourly(mod.settleReservedAwards);
    vi.resetModules();
    mod = await import("./email-wallet.server");
    expect((await hourly(mod.settleReservedAwards)).settled).toBe(1);
    expect(statusOf(40)).toBe("sent");
    // Across the two restarts, the first 41 looks were 41 different awards.
    expect(new Set(lookups.slice(0, 41)).size).toBe(41);
  });

  it("writes the check time only on an award that is still pending with that id", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(2);
    // Between reading the list and writing, a person records an outcome on the first one.
    afterRead = async () => { Object.assign(table[0], { status: "failed", error: "held for review: by hand" }); };
    await hourly(settleReservedAwards);
    expect(table[0]).toMatchObject({ status: "failed", error: "held for review: by hand", tx_hash: tx(0) });
    expect(table[0].tx_checked_at).toBeUndefined();
    expect(table[1]).toMatchObject({ status: "pending", tx_hash: tx(1) });
    expect(typeof table[1].tx_checked_at).toBe("string");
  });

  it("changes nothing but the check time on an award it could not resolve", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(3);
    const before = table.map((r) => ({ ...r }));
    await hourly(settleReservedAwards);
    table.forEach((r, i) => {
      const { tx_checked_at, ...rest } = r;
      expect(rest).toEqual(before[i]);
      expect(typeof tx_checked_at).toBe("string");
    });
  });

  it("when the check time cannot be saved, says so, still settles what the node shows, and sends nothing", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    waiting(3);
    nodeHolds.add(tx(2));
    faults.push("error", "error"); // the two check-time writes are refused
    expect(await hourly(settleReservedAwards)).toEqual({ settled: 1, unresolved: 2, waiting: 2 });
    expect(statusOf(2)).toBe("sent");
    expect(table[0].tx_checked_at).toBeUndefined();
    const logged = vi.mocked(console.error).mock.calls.map((c) => String(c[0]));
    expect(logged.filter((l) => l.includes("Its check time could not be saved")).length).toBe(2);
    expect(broadcasts).toEqual([]);
  });

  it("never looks at awards with no saved id, awards already sent, or the written-off ones", async () => {
    const { settleReservedAwards } = await import("./email-wallet.server");
    table.push(
      { id: "n1", status: "pending", tx_hash: null, error: null, source: "nectarpay", source_id: "a", wallet_address: WALLET, amount: 1, created_at: "2026-12-01T00:00:00.000Z" },
      { id: "s1", status: "sent", tx_hash: tx(900), error: null, source: "nectarpay", source_id: "b", wallet_address: WALLET, amount: 1, created_at: "2026-12-01T00:00:01.000Z" },
      { id: "f1", status: "failed", tx_hash: null, error: "broadcast failed: recorded transaction abc is not on chain; written off by the owner 2026-12-25, not to be resent", source: "event_signup", source_id: "c", wallet_address: WALLET, amount: 10, created_at: "2026-06-01T00:00:00.000Z" },
    );
    const before = table.map((r) => ({ ...r }));
    expect(await hourly(settleReservedAwards)).toEqual({ settled: 0, unresolved: 0, waiting: 0 });
    expect(lookups).toEqual([]);
    expect(table).toEqual(before);
  });

  it("the hourly job runs the check and builds no grant for a waiting award", async () => {
    const { settleReservedAwards, retryFailedAwards } = await import("./email-wallet.server");
    waiting(25);
    nodeHolds.add(tx(24));
    for (let hour = 0; hour < 2; hour++) { await hourly(settleReservedAwards); await retryFailedAwards(5); }
    expect(statusOf(24)).toBe("sent");
    expect(mint).not.toHaveBeenCalled();
    expect(broadcasts).toEqual([]);
  });
});
