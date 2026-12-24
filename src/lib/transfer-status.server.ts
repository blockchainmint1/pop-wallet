// Where a broadcast transfer stands, from public chain data (server only).
// Used by the card page to decide whether a card's funds have really arrived
// before the card is removed.
const MEMPOOL_BASE = "https://mempool.texitcoin.org/api";

export type TransferStatus = {
  /** confirmed: in a block. pending: seen, not yet in a block. missing: the
   *  network has no record of it. unknown: the lookup itself failed. */
  state: "confirmed" | "pending" | "missing" | "unknown";
  /** For a token transfer: did the token layer accept it? null when not asked or not known. */
  omniValid: boolean | null;
};

async function omniTransaction(txid: string): Promise<{ valid?: boolean } | null> {
  const url = process.env.TXC_RPC_URL ?? process.env.TXC_RPC_ADDRESS;
  const user = process.env.TXC_RPC_USER;
  const pass = process.env.TXC_RPC_PASS;
  if (!url || !user || !pass) return null;
  const res = await fetch(url.startsWith("http") ? url : `https://${url}`, {
    method: "POST",
    headers: {
      "content-type": "text/plain",
      authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64"),
    },
    body: JSON.stringify({
      jsonrpc: "1.0",
      id: "cp",
      method: "omni_gettransaction",
      params: [txid],
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { result: { valid?: boolean } | null; error: unknown };
  return json.error ? null : json.result;
}

export async function lookupTransferStatus(txid: string, omni: boolean): Promise<TransferStatus> {
  let state: TransferStatus["state"] = "unknown";
  try {
    // The plain transaction lookup answers 404 for an unknown id; the
    // "/status" variant answers "unconfirmed" for anything, known or not.
    const res = await fetch(`${MEMPOOL_BASE}/tx/${txid}`, { signal: AbortSignal.timeout(6000) });
    if (res.status === 404) state = "missing";
    else if (res.ok) {
      const j = (await res.json()) as { status?: { confirmed?: boolean } };
      if (typeof j.status?.confirmed === "boolean")
        state = j.status.confirmed ? "confirmed" : "pending";
    }
  } catch (e) {
    console.error("[transfer status] lookup", e);
  }
  let omniValid: boolean | null = null;
  if (omni && state === "confirmed") {
    try {
      const t = await omniTransaction(txid);
      omniValid = typeof t?.valid === "boolean" ? t.valid : null;
    } catch (e) {
      console.error("[transfer status] omni", e);
    }
  }
  return { state, omniValid };
}
