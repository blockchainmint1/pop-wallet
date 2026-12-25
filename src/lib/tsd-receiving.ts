// TSD Bridge "permanent receiving" (protocol tsd-partner-deposit-v1), as the bridge defines it.
//
// A wallet proves it holds a TEXITcoin address by signing a fixed message with that
// address's key, and the bridge answers with a permanent deposit address: USDC sent
// there arrives in the wallet as TSD. No account, no sign-in. The signed message
// registers an address for receiving only; it moves nothing and grants no right to
// spend, cash out or change anything later.
//
// This file is pure: the message, and what a bridge reply is allowed to look like.

import { z } from "zod";

export const TSD_BRIDGE_ORIGIN = "https://tsd.honest.money";
export const RECEIVING_PROTOCOL = "tsd-partner-deposit-v1";
/**
 * The name this wallet is authorized under on the bridge's "Authorized wallets" list.
 * Not "pop-wallet": the bridge reserves that name for its older sign-in setup, and a
 * request under it is checked against a different key.
 */
export const RECEIVING_PARTNER = "cryptopop-wallet";
/** How long the bridge accepts a signed approval, and so how old one may be when we forward it. */
export const RECEIVING_APPROVAL_WINDOW_MS = 300_000;

const TXC_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{25,34}$/;
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export const receivingAddress = z.string().regex(TXC_ADDRESS);
export const receivingNonce = z.string().uuid();
/** A compact recoverable signature in base64: 65 bytes, so 87 characters and one "=". */
export const receivingSignature = z.string().regex(/^[A-Za-z0-9+/]{87}=$/);

/** The exact text the wallet signs. UTF-8, line feeds, no trailing newline. The bridge rebuilds it and compares. */
export function receivingMessage(input: {
  destination: string;
  nonce: string;
  issuedAt: string;
}): string {
  return [
    "Texas Stable Dollar — permanent receiving-only registration",
    `Protocol: ${RECEIVING_PROTOCOL}`,
    `Bridge: ${TSD_BRIDGE_ORIGIN}`,
    `Partner: ${RECEIVING_PARTNER}`,
    `Destination: ${input.destination}`,
    `Nonce: ${input.nonce}`,
    `Issued: ${input.issuedAt}`,
  ].join("\n");
}

export type ReceivingNetwork = {
  chain: "base" | "ethereum";
  label: string;
  tokens: { symbol: "USDC"; contract: string }[];
};
export type ReceivingReady = {
  status: "ready";
  /** The wallet's own address, where TSD lands. */
  destination: string;
  /** Where the member sends USDC. */
  depositAddress: string;
  networks: ReceivingNetwork[];
  minUsd: number;
  maxUsd: number;
  feeBps: number;
};
export type ReceivingNotReady = { status: "not_ready"; code: string; reason: string };
export type ReceivingResult = ReceivingReady | ReceivingNotReady;

const readySchema = z
  .object({
    status: z.literal("ready"),
    destination: receivingAddress,
    depositAddress: z.string().regex(EVM_ADDRESS),
    networks: z
      .array(
        z
          .object({
            chain: z.enum(["base", "ethereum"]),
            label: z.string().min(1).max(64),
            tokens: z
              .array(
                z
                  .object({ symbol: z.literal("USDC"), contract: z.string().regex(EVM_ADDRESS) })
                  .strict(),
              )
              .length(1),
          })
          .strict(),
      )
      .min(1)
      .max(2),
    minUsd: z.number().finite().positive(),
    maxUsd: z.number().finite().positive(),
    feeBps: z.number().int().min(0).max(10_000),
  })
  .strict();

const nonceSchema = z.object({ nonce: receivingNonce, expiresAt: z.string().datetime() }).strict();

const notReady = (code: string, reason: string): ReceivingNotReady => ({
  status: "not_ready",
  code,
  reason,
});

/** What the member reads for each refusal the bridge can give. Never the bridge's own text. */
const REFUSALS: Record<string, string> = {
  partner_auth: "TSD Bridge didn't recognise this wallet app. We're on it.",
  partner_disabled: "TSD Bridge has deposit addresses switched off for this wallet app right now.",
  unavailable:
    "TSD Bridge isn't giving out deposit addresses right now. Don't send funds. Try again later.",
  rate_limited: "Too many requests. Wait a minute and try again.",
  bad_signature: "Your wallet's approval didn't check out. Try again.",
  replay: "That approval expired or was already used. Try again.",
  binding_conflict:
    "TSD Bridge needs to review the address saved for this wallet. Don't send funds.",
  invalid_body: "TSD Bridge didn't accept the request. Try again.",
};
const UNEXPECTED = "TSD Bridge sent something unexpected. Don't send funds. Try again later.";

function refusal(raw: unknown): ReceivingNotReady {
  const code =
    typeof (raw as { error?: unknown } | null)?.error === "string"
      ? (raw as { error: string }).error
      : "";
  return Object.hasOwn(REFUSALS, code)
    ? notReady(code, REFUSALS[code])
    : notReady("unexpected", UNEXPECTED);
}

/** The bridge's answer to a nonce request. Only a well-formed, unexpired nonce is passed on. */
export function interpretNonceReply(
  status: number,
  raw: unknown,
  now = Date.now(),
): { nonce: string } | ReceivingNotReady {
  if (status !== 200) return refusal(raw);
  const parsed = nonceSchema.safeParse(raw);
  if (!parsed.success || Date.parse(parsed.data.expiresAt) <= now)
    return notReady("unexpected", UNEXPECTED);
  return { nonce: parsed.data.nonce };
}

/**
 * The bridge's answer to a registration. A deposit address is shown only when the
 * reply is exactly the agreed shape and names the very address we asked for; anything
 * else is a refusal, so a malformed or misdirected reply can never put an address on screen.
 */
export function interpretReceivingReply(
  status: number,
  raw: unknown,
  destination: string,
): ReceivingResult {
  if (status !== 200) return refusal(raw);
  const parsed = readySchema.safeParse(raw);
  if (!parsed.success) return notReady("unexpected", UNEXPECTED);
  const r = parsed.data;
  if (r.destination !== destination) return notReady("unexpected", UNEXPECTED);
  if (r.maxUsd < r.minUsd || new Set(r.networks.map((n) => n.chain)).size !== r.networks.length)
    return notReady("unexpected", UNEXPECTED);
  return r;
}

/** "0.5%" from 50 basis points; "No fee" for zero. */
export function feeLabel(feeBps: number): string {
  if (feeBps === 0) return "No fee";
  return `${(feeBps / 100).toFixed(2).replace(/\.?0+$/, "")}% fee`;
}
