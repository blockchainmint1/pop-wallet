import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  RECEIVING_APPROVAL_WINDOW_MS,
  receivingAddress,
  receivingMessage,
  receivingNonce,
  receivingSignature,
  type ReceivingNotReady,
  type ReceivingResult,
} from "./tsd-receiving";

// No sign-in on either function: holding the wallet's key is the whole proof, and the
// bridge checks it too. What protects the bridge's allowance is the check below (a request
// is forwarded only with a valid signature from the address it names) and the limits.

const SLOW_DOWN: ReceivingNotReady = {
  status: "not_ready",
  code: "rate_limited",
  reason: "Too many requests. Wait a minute and try again.",
};

async function allowed(scope: string, limit: number, windowMs: number): Promise<boolean> {
  const { getRequest } = await import("@tanstack/react-start/server");
  const { checkRateLimit, clientIp } = await import("./rate-limit.server");
  return checkRateLimit(`${scope}:${clientIp(getRequest().headers)}`, { limit, windowMs }).allowed;
}

/** A one-use nonce from TSD Bridge, and the issue time, for the wallet to sign. */
export const getTsdReceivingNonce = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ nonce: string; issuedAt: string } | ReceivingNotReady> => {
    if (!(await allowed("tsd-receiving-nonce", 4, 60_000))) return SLOW_DOWN;
    const { getReceivingNonce } = await import("./tsd-receiving.server");
    return getReceivingNonce();
  },
);

export const receivingRequest = z
  .object({
    address: receivingAddress,
    nonce: receivingNonce,
    issuedAt: z.string().datetime(),
    signature: receivingSignature,
  })
  .strict();

/**
 * The checks made here before anything goes to the bridge. The message is rebuilt
 * from the fields, never taken from the caller, so the only thing a wallet can have
 * signed is the receiving-only registration for its own address.
 */
export async function checkReceivingRequest(
  data: z.infer<typeof receivingRequest>,
  now = Date.now(),
): Promise<{ ok: true; message: string } | { ok: false; refusal: ReceivingNotReady }> {
  const age = now - Date.parse(data.issuedAt);
  if (age < 0 || age > RECEIVING_APPROVAL_WINDOW_MS) {
    return {
      ok: false,
      refusal: {
        status: "not_ready",
        code: "expired",
        reason: "That approval expired. Try again.",
      },
    };
  }
  const message = receivingMessage({
    destination: data.address,
    nonce: data.nonce,
    issuedAt: data.issuedAt,
  });
  const { verifyTxcMessage } = await import("@/lib/wallet/txc-message");
  if (!verifyTxcMessage(data.address, message, data.signature)) {
    return {
      ok: false,
      refusal: {
        status: "not_ready",
        code: "bad_signature",
        reason: "Your wallet's approval didn't check out. Try again.",
      },
    };
  }
  return { ok: true, message };
}

/** Register this wallet's address for receiving and get its permanent deposit address. */
export const getTsdDepositAddress = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => receivingRequest.parse(d))
  .handler(async ({ data }): Promise<ReceivingResult> => {
    if (!(await allowed("tsd-receiving-register", 4, 60_000))) return SLOW_DOWN;
    const checked = await checkReceivingRequest(data);
    if (!checked.ok) return checked.refusal;
    const { registerReceiving } = await import("./tsd-receiving.server");
    return registerReceiving({
      destination: data.address,
      nonce: data.nonce,
      issuedAt: data.issuedAt,
      message: checked.message,
      signature: data.signature,
    });
  });
