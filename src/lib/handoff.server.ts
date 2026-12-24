/**
 * VectorPay status updates — server-only helpers.
 *
 * Bank top-ups through VectorPay are no longer offered and this app can no
 * longer create orders. What remains verifies VectorPay's signed status
 * updates for orders placed earlier (src/routes/api/public/vectorpay-status.ts).
 */

function env(name: string): string | undefined {
  const g = globalThis as unknown as { process?: { env?: Record<string, string | undefined> } };
  return g.process?.env?.[name];
}

/** The shared key VectorPay signs its status updates with (either historical name). */
function webhookSecret(): string | null {
  return env("VECTORPAY_WEBHOOK_SECRET") || env("VECTORPAY_WEBHOOK") || null;
}

async function signBody(body: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  const hex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256=${hex}`;
}

export async function verifySignature(body: string, header: string | null): Promise<boolean> {
  const secret = webhookSecret();
  if (!secret || !header) return false;
  const expected = await signBody(body, secret);
  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1)
    diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
}
