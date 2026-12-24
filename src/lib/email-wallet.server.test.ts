import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string; status: string };
const table: Row[] = [];
const mint = vi.fn();

/** Just enough of the database client for the award code: filter, insert once per sale, update, select. */
function query() {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Record<string, unknown> | null = null;
  let inserted: { data: unknown; error: unknown } | null = null;
  let max = Infinity;
  const run = () => {
    const rows = table.filter((r) => filters.every((f) => f(r))).slice(0, max);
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
    order() { return q; },
    limit(n: number) { max = n; return q; },
    single: async () => inserted ?? { data: run()[0] ?? null, error: null },
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then(resolve: (v: { data: Row[]; error: null }) => void) { resolve({ data: run(), error: null }); },
  };
  return q;
}

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => query() } }));
vi.mock("./txc.server", () => ({ mintGrant: (...a: unknown[]) => mint(...a) }));

const WALLET = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const NO_KEY = "MINTER_WIF (or TXC_WIF) not configured";
const sale = (sourceId: string, amount = 5) => ({
  email: "x@wallet.cryptopop.org", amount, source: "nectarpay", sourceId, memo: "Shopping at Test Store", label: "Purchase @ Test Store", walletOverride: WALLET,
});

beforeEach(() => {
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
    mint.mockResolvedValue({ txHash: "34".repeat(32), minterAddress: "issuer" });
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
    mint.mockResolvedValue({ txHash: "56".repeat(32), minterAddress: "issuer" });
    expect(await retryFailedAwards()).toEqual({ sent: 0, failed: 0 });
    expect(mint).not.toHaveBeenCalled();
  });

  it("two runs at once send each award only once", async () => {
    const { retryFailedAwards } = await import("./email-wallet.server");
    table.push(failed("a", NO_KEY), failed("b", NO_KEY));
    mint.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 5)); return { txHash: "78".repeat(32), minterAddress: "issuer" }; });
    const [x, y] = await Promise.all([retryFailedAwards(), retryFailedAwards()]);
    expect(x.sent + y.sent).toBe(2);
    expect(mint).toHaveBeenCalledTimes(2);
  });
});
