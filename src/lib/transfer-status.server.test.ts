import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookupTransferStatus } from "./transfer-status.server";

const TXID = "ab".repeat(32);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Answer the explorer and the node the way each test needs. */
function network(
  explorer: () => Response | Promise<Response>,
  node?: () => Response | Promise<Response>,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(init?.method === "POST" ? "node" : url);
      if (init?.method === "POST") {
        if (!node) throw new Error("node should not be asked");
        return node();
      }
      return explorer();
    }),
  );
  return calls;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.TXC_RPC_URL = "https://node.invalid";
  process.env.TXC_RPC_USER = "u";
  process.env.TXC_RPC_PASS = "p";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("where a transfer stands", () => {
  it("confirmed", async () => {
    const calls = network(() => json({ txid: TXID, status: { confirmed: true, block_height: 9 } }));
    expect(await lookupTransferStatus(TXID, false)).toEqual({
      state: "confirmed",
      omniValid: null,
    });
    expect(calls).toEqual([`https://mempool.texitcoin.org/api/tx/${TXID}`]); // the lookup that 404s for unknown ids
  });
  it("seen but not yet in a block", async () => {
    network(() => json({ txid: TXID, status: { confirmed: false } }));
    expect(await lookupTransferStatus(TXID, true)).toEqual({ state: "pending", omniValid: null });
  });
  it("unknown to the network", async () => {
    network(() => new Response("Transaction not found", { status: 404 }));
    expect((await lookupTransferStatus(TXID, false)).state).toBe("missing");
  });
  it("an explorer error is 'unknown', never 'missing'", async () => {
    network(() => new Response("bad gateway", { status: 502 }));
    expect((await lookupTransferStatus(TXID, false)).state).toBe("unknown");
    network(() => {
      throw new Error("socket hang up");
    });
    expect((await lookupTransferStatus(TXID, false)).state).toBe("unknown");
    network(() => json({ nonsense: true }));
    expect((await lookupTransferStatus(TXID, false)).state).toBe("unknown");
  });
  it("asks the token layer only for a confirmed token transfer", async () => {
    network(
      () => json({ status: { confirmed: true } }),
      () => json({ result: { valid: true }, error: null }),
    );
    expect(await lookupTransferStatus(TXID, true)).toEqual({ state: "confirmed", omniValid: true });
    network(
      () => json({ status: { confirmed: true } }),
      () =>
        json({
          result: { valid: false, invalidreason: "Sender has insufficient balance" },
          error: null,
        }),
    );
    expect(await lookupTransferStatus(TXID, true)).toEqual({
      state: "confirmed",
      omniValid: false,
    });
  });
  it("a token layer that can't answer leaves the verdict open", async () => {
    network(
      () => json({ status: { confirmed: true } }),
      () =>
        json({ result: null, error: { message: "No information available about transaction" } }),
    );
    expect(await lookupTransferStatus(TXID, true)).toEqual({ state: "confirmed", omniValid: null });
    network(
      () => json({ status: { confirmed: true } }),
      () => {
        throw new Error("timeout");
      },
    );
    expect(await lookupTransferStatus(TXID, true)).toEqual({ state: "confirmed", omniValid: null });
  });
});
