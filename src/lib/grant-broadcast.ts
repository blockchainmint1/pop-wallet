// How a signed POP grant leaves the server.
//
// One route only: our own node. The same node is asked which issuer coins are
// free before each grant is built (gettxout and the waiting list in
// txc.server.ts), so it has to be the one that hears about every grant.
//
// Until December 2026 grants went to the public explorer first and to the node
// only when the explorer answered with an error. Two grants in a row then went
// wrong: the explorer took the first, the node had not heard of it and offered
// the same coin again, the explorer refused the second as a conflict, and the
// second was pushed through the node, which accepted it. The node's copy was
// mined and the first grant was dropped while its award stayed marked as sent.
//
// Rules kept here:
//  - a refusal is final for that transaction; it is never tried elsewhere
//  - no answer is not a refusal: the node is asked once whether it has the
//    transaction before the grant is reported as failed
//  - the id recorded for a grant is the one computed from the signed
//    transaction; a reply naming any other id is treated as no answer
//  - every failure starts with "broadcast failed", which the award code reads
//    as "may have gone out, never send again automatically"

export type NodeSendResult =
  | { kind: "accepted"; txid: string }
  /** The node looked at the transaction and said no. */
  | { kind: "refused"; reason: string }
  /** No usable answer: unreachable, timed out, or a reply that was not the node's. */
  | { kind: "no-answer"; reason: string };

export type GrantNode = {
  send: (rawHex: string) => Promise<NodeSendResult>;
  has: (txid: string) => Promise<boolean>;
};

/**
 * Read the node's reply to sendrawtransaction. A refusal comes back as an
 * error object, usually on an HTTP 500, so the body decides, not the status.
 * Anything that is not clearly the node's own yes or no counts as no answer.
 */
export function readNodeAnswer(httpOk: boolean, status: number, body: unknown): NodeSendResult {
  const b = body && typeof body === "object" ? (body as { result?: unknown; error?: unknown }) : null;
  if (b?.error && typeof b.error === "object") {
    const e = b.error as { code?: unknown; message?: unknown };
    return { kind: "refused", reason: String(e.message ?? e.code ?? "rejected").slice(0, 200) };
  }
  if (httpOk && typeof b?.result === "string" && /^[0-9a-f]{64}$/.test(b.result)) return { kind: "accepted", txid: b.result };
  return { kind: "no-answer", reason: `http ${status}` };
}

/** The node already holds this exact transaction, so sending it again changed nothing. */
const ALREADY_HELD = /already in block chain|already in mempool|txn-already-in-mempool|txn-already-known|already known/i;

export async function broadcastGrant(
  rawHex: string,
  txid: string,
  node: GrantNode,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<string> {
  const r = await node.send(rawHex);
  // Only the id worked out from the signed transaction itself is ever
  // returned and recorded. Whatever id the reply carries is compared, not kept.
  if (r.kind === "accepted" && r.txid === txid) return txid;
  if (r.kind === "refused") {
    if (ALREADY_HELD.test(r.reason)) return txid;
    throw new Error(`broadcast failed: node refused: ${r.reason}`);
  }
  // No answer, or an acceptance naming some other transaction. Either way it
  // is not known whether ours went out, so ask the same node for ours by id.
  await wait(2000);
  if (await node.has(txid)) return txid;
  if (r.kind === "accepted") throw new Error("broadcast failed: the node answered with a different transaction id; the grant may have gone out");
  throw new Error(`broadcast failed: no answer from the node (${r.reason}); the grant may have gone out`);
}
