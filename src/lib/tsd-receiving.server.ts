// Server side of TSD Bridge permanent receiving: the only place the connection key is read.
//
//   GET  {bridge}/api/public/partner/v1/nonce            -> { nonce, expiresAt }
//   POST {bridge}/api/public/partner/v1/deposit-address  -> { status: "ready", ... }
//   Headers on both: X-Partner, X-Timestamp (unix seconds), X-Signature = hex HMAC-SHA256(key, `${timestamp}.${rawBody}`)
//
// The key authenticates this wallet app to the bridge. The member's own approval is the
// message their wallet signed, which the bridge checks itself.

import {
  RECEIVING_PARTNER,
  TSD_BRIDGE_ORIGIN,
  interpretNonceReply,
  interpretReceivingReply,
  type ReceivingNotReady,
  type ReceivingResult,
} from "./tsd-receiving";

const NOT_SWITCHED_ON: ReceivingNotReady = {
  status: "not_ready",
  code: "not_configured",
  reason: "Deposit addresses aren't switched on yet.",
};
const NO_ANSWER: ReceivingNotReady = {
  status: "not_ready",
  code: "no_answer",
  reason: "TSD Bridge didn't answer. Don't send funds. Try again in a minute.",
};
const TIMEOUT_MS = 20_000;

/** The connection key, or undefined when it is missing or not the shape the bridge issues (64 hex characters). */
function connectionKey(): string | undefined {
  const k = (process.env["TSD_PARTNER_SECRET"] ?? "").trim();
  return /^[0-9a-f]{64}$/i.test(k) ? k : undefined;
}

async function hmacHex(key: string, text: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function receivingHeaders(
  key: string,
  body: string,
  now = Date.now(),
): Promise<Record<string, string>> {
  const ts = String(Math.floor(now / 1000));
  return {
    "X-Partner": RECEIVING_PARTNER,
    "X-Timestamp": ts,
    "X-Signature": await hmacHex(key, `${ts}.${body}`),
  };
}

type Fetch = typeof fetch;

/** How far behind this server's clock the issue time is set, so a small clock difference with the bridge never puts it in the bridge's future. */
export const ISSUED_AT_MARGIN_MS = 5_000;

/**
 * A one-use nonce from the bridge for the wallet to fold into what it signs, with the
 * issue time to sign alongside it. The time comes from this server, not the phone, so
 * a phone with a wrong clock can still register.
 */
export async function getReceivingNonce(
  fetchFn: Fetch = fetch,
  now = Date.now(),
): Promise<{ nonce: string; issuedAt: string } | ReceivingNotReady> {
  const key = connectionKey();
  if (!key) return NOT_SWITCHED_ON;
  try {
    const res = await fetchFn(`${TSD_BRIDGE_ORIGIN}/api/public/partner/v1/nonce`, {
      headers: await receivingHeaders(key, ""),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const out = interpretNonceReply(res.status, await res.json().catch(() => null));
    if ("status" in out) {
      console.warn("[tsd receiving] nonce refused", res.status, out.code);
      return out;
    }
    return { nonce: out.nonce, issuedAt: new Date(now - ISSUED_AT_MARGIN_MS).toISOString() };
  } catch {
    return NO_ANSWER;
  }
}

/** Forward a wallet's signed approval and return the deposit address the bridge assigns to that wallet. */
export async function registerReceiving(
  input: {
    destination: string;
    nonce: string;
    issuedAt: string;
    message: string;
    signature: string;
  },
  fetchFn: Fetch = fetch,
): Promise<ReceivingResult> {
  const key = connectionKey();
  if (!key) return NOT_SWITCHED_ON;
  // Exactly these five fields, in the bridge's order; it refuses anything extra.
  const body = JSON.stringify({
    destination: input.destination,
    nonce: input.nonce,
    issuedAt: input.issuedAt,
    message: input.message,
    signature: input.signature,
  });
  try {
    const res = await fetchFn(`${TSD_BRIDGE_ORIGIN}/api/public/partner/v1/deposit-address`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await receivingHeaders(key, body)) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const out = interpretReceivingReply(
      res.status,
      await res.json().catch(() => null),
      input.destination,
    );
    if (out.status !== "ready")
      console.warn("[tsd receiving] registration refused", res.status, out.code);
    return out;
  } catch {
    return NO_ANSWER;
  }
}
