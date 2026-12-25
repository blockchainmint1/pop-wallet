import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { secp256k1 } from "@noble/curves/secp256k1";
import { pubkeyToTxcAddress, signTxcMessage } from "@/lib/wallet/txc-message";
import {
  OWN_LIMIT_REFUSAL,
  RECEIVING_PARTNER,
  feeLabel,
  interpretNonceReply,
  interpretReceivingReply,
  receivingMessage,
} from "./tsd-receiving";
import {
  ISSUED_AT_MARGIN_MS,
  getReceivingNonce,
  receivingHeaders,
  registerReceiving,
} from "./tsd-receiving.server";
import { checkReceivingRequest, receivingRequest } from "./tsd-receiving.functions";

const KEY = "ab".repeat(32);
const priv = new Uint8Array(32).fill(7);
const ADDRESS = pubkeyToTxcAddress(secp256k1.getPublicKey(priv, true));
const otherPriv = new Uint8Array(32).fill(9);
const OTHER = pubkeyToTxcAddress(secp256k1.getPublicKey(otherPriv, true));
const NONCE = "3f0c1f5e-6f0b-4a53-9d7e-0f6f0f3b2a11";
const DEPOSIT = "0x00000000000000000000000000000000000000aA";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const USDC_ETH = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";

const ready = (over: Record<string, unknown> = {}) => ({
  status: "ready",
  destination: ADDRESS,
  depositAddress: DEPOSIT,
  networks: [
    { chain: "base", label: "Base", tokens: [{ symbol: "USDC", contract: USDC_BASE }] },
    { chain: "ethereum", label: "Ethereum", tokens: [{ symbol: "USDC", contract: USDC_ETH }] },
  ],
  minUsd: 10,
  maxUsd: 100000,
  feeBps: 50,
  ...over,
});

function reply(status: number, body: unknown) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

/** A stand-in for the bridge that records each request it is sent. */
function bridge(answers: Array<() => Response | Promise<Response>>) {
  const calls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
    body: string;
  }> = [];
  const fetchFn = (async (url: unknown, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? "GET",
      headers: { ...(init?.headers as Record<string, string>) },
      body: typeof init?.body === "string" ? init.body : "",
    });
    const next = answers.shift();
    if (!next) throw new Error("unexpected request");
    return next();
  }) as typeof fetch;
  return { calls, fetchFn };
}

beforeEach(() => {
  vi.stubEnv("TSD_PARTNER_SECRET", KEY);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the message a wallet signs", () => {
  it("is the bridge's receiving-only registration text, line for line", () => {
    expect(
      receivingMessage({
        destination: ADDRESS,
        nonce: NONCE,
        issuedAt: "2026-12-25T12:00:00.000Z",
      }),
    ).toBe(
      "Texas Stable Dollar — permanent receiving-only registration\n" +
        "Protocol: tsd-partner-deposit-v1\n" +
        "Bridge: https://tsd.honest.money\n" +
        "Partner: cryptopop-wallet\n" +
        `Destination: ${ADDRESS}\n` +
        `Nonce: ${NONCE}\n` +
        "Issued: 2026-12-25T12:00:00.000Z",
    );
  });

  it("is not sent under the name the bridge keeps for its sign-in setup", () => {
    expect(RECEIVING_PARTNER).toBe("cryptopop-wallet");
    expect(RECEIVING_PARTNER).not.toBe("pop-wallet");
  });
});

describe("what the wallet's server sends the bridge", () => {
  it("signs the timestamp and the exact body with the connection key", async () => {
    const now = Date.parse("2026-12-25T12:00:00.000Z");
    const h = await receivingHeaders(KEY, '{"a":1}', now);
    const ts = String(Math.floor(now / 1000));
    expect(h).toEqual({
      "X-Partner": "cryptopop-wallet",
      "X-Timestamp": ts,
      "X-Signature": createHmac("sha256", KEY).update(`${ts}.{"a":1}`).digest("hex"),
    });
  });

  it("asks for a nonce with an empty body and returns it with an issue time just behind its own clock", async () => {
    const now = Date.parse("2026-12-25T12:00:00.000Z");
    const b = bridge([
      () => reply(200, { nonce: NONCE, expiresAt: new Date(Date.now() + 600_000).toISOString() }),
    ]);
    const out = await getReceivingNonce(b.fetchFn, now);
    expect(out).toEqual({
      nonce: NONCE,
      issuedAt: new Date(now - ISSUED_AT_MARGIN_MS).toISOString(),
    });
    expect(b.calls).toHaveLength(1);
    const c = b.calls[0];
    expect(c.url).toBe("https://tsd.honest.money/api/public/partner/v1/nonce");
    expect(c.method).toBe("GET");
    expect(c.body).toBe("");
    expect(c.headers["X-Signature"]).toBe(
      createHmac("sha256", KEY).update(`${c.headers["X-Timestamp"]}.`).digest("hex"),
    );
  });

  it("forwards exactly the five fields the bridge accepts, signed over the same bytes it sends", async () => {
    const b = bridge([() => reply(200, ready())]);
    const issuedAt = new Date().toISOString();
    const message = receivingMessage({ destination: ADDRESS, nonce: NONCE, issuedAt });
    const signature = signTxcMessage(priv, message);
    const out = await registerReceiving(
      { destination: ADDRESS, nonce: NONCE, issuedAt, message, signature },
      b.fetchFn,
    );
    expect(out.status).toBe("ready");
    const c = b.calls[0];
    expect(c.url).toBe("https://tsd.honest.money/api/public/partner/v1/deposit-address");
    expect(c.method).toBe("POST");
    expect(c.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(c.body)).toEqual({
      destination: ADDRESS,
      nonce: NONCE,
      issuedAt,
      message,
      signature,
    });
    expect(Object.keys(JSON.parse(c.body))).toEqual([
      "destination",
      "nonce",
      "issuedAt",
      "message",
      "signature",
    ]);
    expect(c.headers["X-Signature"]).toBe(
      createHmac("sha256", KEY).update(`${c.headers["X-Timestamp"]}.${c.body}`).digest("hex"),
    );
  });

  it.each([
    ["missing", ""],
    ["too short", "abc123"],
    ["not hex", "z".repeat(64)],
  ])("sends nothing when the connection key is %s", async (_n, value) => {
    vi.stubEnv("TSD_PARTNER_SECRET", value);
    const b = bridge([]);
    expect(await getReceivingNonce(b.fetchFn)).toMatchObject({
      status: "not_ready",
      code: "not_configured",
    });
    expect(
      await registerReceiving(
        { destination: ADDRESS, nonce: NONCE, issuedAt: "x", message: "m", signature: "s" },
        b.fetchFn,
      ),
    ).toMatchObject({ status: "not_ready", code: "not_configured" });
    expect(b.calls).toHaveLength(0);
  });

  it("accepts a key saved with a stray line break", async () => {
    vi.stubEnv("TSD_PARTNER_SECRET", `${KEY}\n`);
    const b = bridge([
      () => reply(200, { nonce: NONCE, expiresAt: new Date(Date.now() + 600_000).toISOString() }),
    ]);
    expect(await getReceivingNonce(b.fetchFn)).toHaveProperty("nonce", NONCE);
    expect(b.calls[0].headers["X-Signature"]).toBe(
      createHmac("sha256", KEY).update(`${b.calls[0].headers["X-Timestamp"]}.`).digest("hex"),
    );
  });

  it("tells the member not to send funds when the bridge does not answer", async () => {
    const down = bridge([
      () => {
        throw new Error("connect ECONNREFUSED");
      },
      () => {
        throw new Error("timeout");
      },
    ]);
    expect(await getReceivingNonce(down.fetchFn)).toMatchObject({
      status: "not_ready",
      code: "no_answer",
    });
    const out = await registerReceiving(
      { destination: ADDRESS, nonce: NONCE, issuedAt: "x", message: "m", signature: "s" },
      down.fetchFn,
    );
    expect(out).toMatchObject({ status: "not_ready", code: "no_answer" });
    expect((out as { reason: string }).reason).toMatch(/Don't send funds/);
  });

  it("never logs the key, the signature or the wallet address", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const b = bridge([() => reply(401, { error: "partner_auth", message: "x" })]);
    const issuedAt = new Date().toISOString();
    const message = receivingMessage({ destination: ADDRESS, nonce: NONCE, issuedAt });
    const signature = signTxcMessage(priv, message);
    await registerReceiving(
      { destination: ADDRESS, nonce: NONCE, issuedAt, message, signature },
      b.fetchFn,
    );
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("partner_auth");
    for (const secret of [KEY, signature, ADDRESS, NONCE]) expect(logged).not.toContain(secret);
  });
});

describe("what a nonce reply may look like", () => {
  const later = () => new Date(Date.now() + 60_000).toISOString();
  it("passes on a well-formed, unexpired nonce", () => {
    expect(interpretNonceReply(200, { nonce: NONCE, expiresAt: later() })).toEqual({
      nonce: NONCE,
    });
  });
  it.each([
    ["an expired nonce", { nonce: NONCE, expiresAt: "2020-01-01T00:00:00.000Z" }],
    ["a nonce that is not a uuid", { nonce: "abc", expiresAt: "2999-01-01T00:00:00.000Z" }],
    ["an extra field", { nonce: NONCE, expiresAt: "2999-01-01T00:00:00.000Z", extra: 1 }],
    ["nothing", null],
    ["a web page", "<html>"],
  ])("refuses %s", (_n, raw) => {
    expect(interpretNonceReply(200, raw)).toMatchObject({
      status: "not_ready",
      code: "unexpected",
    });
  });
  it.each([
    [401, "partner_auth"],
    [503, "partner_disabled"],
    [503, "unavailable"],
    [429, "rate_limited"],
  ])("turns a %i %s refusal into its own wording", (status, code) => {
    const out = interpretNonceReply(status, { error: code, message: "the bridge's own words" });
    expect(out).toMatchObject({ status: "not_ready", code });
    expect((out as { reason: string }).reason).not.toContain("the bridge's own words");
  });
});

describe("when a deposit address may be shown", () => {
  it("shows it for an exact, well-formed reply naming this wallet", () => {
    const out = interpretReceivingReply(200, ready(), ADDRESS);
    expect(out).toMatchObject({
      status: "ready",
      destination: ADDRESS,
      depositAddress: DEPOSIT,
      minUsd: 10,
      maxUsd: 100000,
      feeBps: 50,
    });
    expect((out as { networks: unknown }).networks).toEqual([
      { chain: "base", name: "Base", tokens: [{ symbol: "USDC", contract: USDC_BASE }] },
      { chain: "ethereum", name: "Ethereum", tokens: [{ symbol: "USDC", contract: USDC_ETH }] },
    ]);
  });

  it("refuses a reply that names a different wallet", () => {
    expect(interpretReceivingReply(200, ready({ destination: OTHER }), ADDRESS)).toMatchObject({
      status: "not_ready",
      code: "unexpected",
    });
  });

  it.each([
    ["a deposit address that is not an address", { depositAddress: "0x1234" }],
    ["a missing deposit address", { depositAddress: undefined }],
    [
      "a coin other than USDC",
      {
        networks: [
          { chain: "base", label: "Base", tokens: [{ symbol: "PYUSD", contract: USDC_BASE }] },
        ],
      },
    ],
    [
      "a network it does not know",
      {
        networks: [
          { chain: "bsc", label: "BNB", tokens: [{ symbol: "USDC", contract: USDC_BASE }] },
        ],
      },
    ],
    ["the same network twice", { networks: [ready().networks[0], ready().networks[0]] }],
    ["no networks", { networks: [] }],
    ["a maximum below the minimum", { minUsd: 100, maxUsd: 10 }],
    ["a limit that is not a number", { minUsd: "10" }],
    ["a fee above 100%", { feeBps: 10_001 }],
    ["an extra field", { note: "send to 0xdead instead" }],
    ["a status other than ready", { status: "pending" }],
  ])("refuses %s", (_n, over) => {
    expect(interpretReceivingReply(200, ready(over), ADDRESS)).toMatchObject({
      status: "not_ready",
      code: "unexpected",
    });
  });

  it("refuses a success code with no usable body", () => {
    for (const raw of [null, "ok", [], {}])
      expect(interpretReceivingReply(200, raw, ADDRESS).status).toBe("not_ready");
  });

  it("never shows an address from a refusal, even one that carries a well-formed body", () => {
    for (const status of [201, 202, 400, 401, 409, 429, 500, 503]) {
      expect(interpretReceivingReply(status, ready(), ADDRESS).status).toBe("not_ready");
    }
  });

  it.each([
    "partner_auth",
    "partner_disabled",
    "unavailable",
    "rate_limited",
    "bad_signature",
    "replay",
    "binding_conflict",
    "invalid_body",
  ])("gives the %s refusal its own wording and never the bridge's text", (code) => {
    const out = interpretReceivingReply(
      400,
      { error: code, message: "<b>click here</b>" },
      ADDRESS,
    );
    expect(out).toMatchObject({ status: "not_ready", code });
    expect((out as { reason: string }).reason).not.toContain("click here");
  });

  it("treats a refusal it does not know as unexpected", () => {
    expect(interpretReceivingReply(418, { error: "constructor" }, ADDRESS)).toMatchObject({
      code: "unexpected",
    });
    expect(interpretReceivingReply(500, "<html>", ADDRESS)).toMatchObject({ code: "unexpected" });
  });

  it.each(["unavailable", "binding_conflict", "unexpected-code"])(
    "warns against sending funds on %s",
    (code) => {
      expect(
        (interpretReceivingReply(503, { error: code }, ADDRESS) as { reason: string }).reason,
      ).toMatch(/Don't send funds/);
    },
  );
});

describe("the check made before anything is forwarded to the bridge", () => {
  const now = Date.parse("2026-12-25T12:00:00.000Z");
  const issuedAt = new Date(now - 5_000).toISOString();
  const signed = (
    key: Uint8Array,
    over: Partial<{ destination: string; nonce: string; issuedAt: string }> = {},
  ) =>
    signTxcMessage(
      key,
      receivingMessage({ destination: ADDRESS, nonce: NONCE, issuedAt, ...over }),
    );

  it("accepts the wallet's own signature and rebuilds the message itself", async () => {
    const out = await checkReceivingRequest(
      { address: ADDRESS, nonce: NONCE, issuedAt, signature: signed(priv) },
      now,
    );
    expect(out).toEqual({
      ok: true,
      message: receivingMessage({ destination: ADDRESS, nonce: NONCE, issuedAt }),
    });
  });

  it.each([
    ["a signature from a different wallet", () => signed(otherPriv)],
    [
      "a signature over a different nonce",
      () => signed(priv, { nonce: "11111111-1111-4111-8111-111111111111" }),
    ],
    [
      "a signature over a different time",
      () => signed(priv, { issuedAt: new Date(now - 9_000).toISOString() }),
    ],
    ["a signature over another address", () => signed(priv, { destination: OTHER })],
    [
      "a signature over some other text",
      () => signTxcMessage(priv, "Send all my TSD to someone else"),
    ],
  ])("refuses %s", async (_n, make) => {
    const out = await checkReceivingRequest(
      { address: ADDRESS, nonce: NONCE, issuedAt, signature: make() },
      now,
    );
    expect(out).toMatchObject({ ok: false, refusal: { code: "bad_signature" } });
  });

  it("refuses an approval from the future or older than the bridge's window", async () => {
    for (const at of [now + 1, now - 300_001]) {
      const stamp = new Date(at).toISOString();
      const out = await checkReceivingRequest(
        {
          address: ADDRESS,
          nonce: NONCE,
          issuedAt: stamp,
          signature: signed(priv, { issuedAt: stamp }),
        },
        now,
      );
      expect(out).toMatchObject({ ok: false, refusal: { code: "expired" } });
    }
  });

  it("only accepts a request of the expected shape", () => {
    const good = { address: ADDRESS, nonce: NONCE, issuedAt, signature: signed(priv) };
    expect(receivingRequest.safeParse(good).success).toBe(true);
    expect(receivingRequest.safeParse({ ...good, message: "anything" }).success).toBe(false);
    expect(
      receivingRequest.safeParse({ ...good, address: "0x00000000000000000000000000000000000000aa" })
        .success,
    ).toBe(false);
    expect(receivingRequest.safeParse({ ...good, nonce: "not-a-uuid" }).success).toBe(false);
    expect(receivingRequest.safeParse({ ...good, signature: "short" }).success).toBe(false);
  });
});

describe("audit TSD-002: limit wording", () => {
  // The bridge answers 429 rate_limited both for its per-minute allowance and for its daily
  // ceiling on new wallets, with the same body and the same fixed Retry-After.
  it.each([
    [
      "the per-minute allowance",
      { error: "rate_limited", message: "Too many receiving requests. Try again later." },
    ],
    [
      "the daily ceiling on new wallets",
      { error: "rate_limited", message: "Too many receiving requests. Try again later." },
    ],
  ])("promises no wait time for %s, on either bridge call", (_n, body) => {
    for (const out of [
      interpretNonceReply(429, body),
      interpretReceivingReply(429, body, ADDRESS),
    ]) {
      expect(out).toMatchObject({ status: "not_ready", code: "rate_limited" });
      const reason = (out as { reason: string }).reason;
      expect(reason).toBe(
        "TSD Bridge isn't taking more requests from this wallet app right now. Try again later.",
      );
      expect(reason).not.toMatch(/minute|second|hour|tomorrow|\d/i);
    }
  });

  it("keeps the one-minute advice for the wallet's own limit, which does reset in a minute", () => {
    expect(OWN_LIMIT_REFUSAL).toEqual({
      status: "not_ready",
      code: "too_fast",
      reason: "Too many requests. Wait a minute and try again.",
    });
    expect(OWN_LIMIT_REFUSAL.code).not.toBe("rate_limited");
  });
});

describe("the fee wording", () => {
  it("reads naturally", () => {
    expect(feeLabel(0)).toBe("No fee");
    expect(feeLabel(50)).toBe("0.5% fee");
    expect(feeLabel(100)).toBe("1% fee");
    expect(feeLabel(125)).toBe("1.25% fee");
  });
});
