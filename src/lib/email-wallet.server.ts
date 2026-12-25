// POP award ledger. Only explicitly supplied non-custodial addresses receive awards.

import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha256";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { mintGrant } from "./txc.server";
const TXC_P2PKH = 0x42;
const base58check = createBase58check(sha256);
const normalizeEmail = (email: string) => email.trim().toLowerCase();

/**
 * Validate a user-supplied TXC address. Checks base58check integrity and
 * the TXC P2PKH version byte (0x42). Returns the trimmed address or throws.
 */
export function validateTxcAddress(raw: string): string {
  const addr = raw.trim();
  if (addr.length < 26 || addr.length > 48) {
    throw new Error("invalid_wallet_address");
  }
  let decoded: Uint8Array;
  try {
    decoded = base58check.decode(addr);
  } catch {
    throw new Error("invalid_wallet_address");
  }
  if (decoded.length !== 21 || decoded[0] !== TXC_P2PKH) {
    throw new Error("invalid_wallet_address");
  }
  return addr;
}

/**
 * Award POP to an explicit device-wallet address, records the ledger entry,
 * and broadcasts an on-chain TXC grant immediately.
 * Idempotent on (source, source_id) — re-calls with the same key are no-ops.
 *
 * Errors are caught and recorded as 'failed' status; the function never throws
 * for on-chain failures so callers (signup, etc.) don't break user flow.
 */
export async function awardPop(opts: {
  email: string;
  amount: number;
  source: string;
  sourceId?: string | null;
  memo?: string;
  /** What the shopper reads in their point history, e.g. "Purchase @ honest.money". */
  label?: string | null;
  /**
   * Required for all awards; email-derived custodial wallets are retired.
   */
  walletOverride?: string | null;
}): Promise<{ awardId: string | null; status: "sent" | "failed" | "duplicate" }> {
  const email = normalizeEmail(opts.email);

  // 1. Resolve the explicitly provided non-custodial target.
  if (!opts.walletOverride) throw new Error("Open your on-device wallet to receive POP; email wallets are retired.");
  const walletAddress = validateTxcAddress(opts.walletOverride);

  // 2. Insert ledger row (pending). Unique (source, source_id) makes it idempotent.
  const { data: award, error: insertError } = await supabaseAdmin
    .from("pop_awards")
    .insert({
      email,
      wallet_address: walletAddress,
      amount: opts.amount,
      source: opts.source,
      source_id: opts.sourceId ?? null,
      label: opts.label?.trim() ? opts.label.trim().slice(0, 80) : null,
      status: "pending",
    })
    .select("id")
    .single();

  if (insertError) {
    // duplicate key → award already exists for this source/source_id
    if (insertError.code === "23505") {
      // An earlier try that provably never left this server is sent now; anything else stays as it is.
      const resent = opts.sourceId ? await resendFailedAward({ source: opts.source, sourceId: opts.sourceId }, opts.memo) : null;
      return resent ?? { awardId: null, status: "duplicate" };
    }
    console.error("[awardPop] insert failed", insertError);
    throw new Error(`awardPop insert: ${insertError.message}`);
  }

  // 3. Broadcast on-chain
  return sendAward(award.id, walletAddress, opts.amount, opts.memo ?? opts.source);
}

/**
 * Broadcast one recorded award and write down how it went. Never throws for a failed send.
 *
 * One transaction is one grant, so a transaction id may stand on one award only;
 * the database refuses a second (unique index on tx_hash). Two awards of the same
 * amount to the same wallet with the same memo, built on the same issuer coin, are
 * byte-for-byte the same transaction: the node holds it once and only one grant
 * exists. The award that reaches the ledger second is therefore recorded as not
 * sent, and is sent again later on a fresh coin.
 */
async function sendAward(awardId: string, walletAddress: string, amount: number, memo: string): Promise<{ awardId: string; status: "sent" | "failed" }> {
  try {
    const result = await mintGrant({ amount, toAddress: walletAddress, memo: memo.slice(0, 60) });
    const { error } = await supabaseAdmin
      .from("pop_awards")
      .update({ status: "sent", tx_hash: result.txHash, sent_at: new Date().toISOString(), error: null })
      .eq("id", awardId);
    if (!error) return { awardId, status: "sent" };
    if (error.code === UNIQUE_VIOLATION) {
      console.error(`[awardPop] ${awardId}: transaction ${result.txHash} is already recorded for another award`);
      await supabaseAdmin
        .from("pop_awards")
        .update({ status: "failed", error: `${SAME_TRANSACTION} (${result.txHash})` })
        .eq("id", awardId);
      return { awardId, status: "failed" };
    }
    // The grant went out but the ledger could not be written. Never sent again; the id is kept in the note.
    console.error(`[awardPop] ${awardId}: sent as ${result.txHash} but not recorded`, error);
    await supabaseAdmin
      .from("pop_awards")
      .update({ status: "failed", error: `${BROADCAST_STEP}: sent as ${result.txHash} but the ledger could not be updated (${String(error.message ?? "").slice(0, 200)})` })
      .eq("id", awardId);
    return { awardId, status: "failed" };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[awardPop] mint failed", msg);
    await supabaseAdmin
      .from("pop_awards")
      .update({ status: "failed", error: msg.slice(0, 500) })
      .eq("id", awardId);
    return { awardId, status: "failed" };
  }
}

/**
 * True when a recorded failure proves no grant of its own exists: the issuer key
 * or node login was missing, the issuer had no coins to pay the fee, or the
 * transaction turned out to be another award's (see sendAward). Only these
 * are ever sent again. A failure at or after the broadcast step is left alone,
 * because the network may have accepted it and a second send would pay twice.
 */
export function neverLeftServer(error: string | null | undefined): boolean {
  const e = (error ?? "").toLowerCase();
  if (e.startsWith(BROADCAST_STEP.toLowerCase())) return false;
  return NOT_SENT_FAILURES.some((p) => e.includes(p.toLowerCase()));
}

/** The only recorded failures that are ever sent again. The database query below is built from the same list. */
const SAME_TRANSACTION = "grant not sent: same transaction as another award";
const NOT_SENT_FAILURES = ["not configured", "issuer has no UTXOs", "insufficient TXC funds", SAME_TRANSACTION] as const;
const BROADCAST_STEP = "broadcast failed";
/** Postgres: a unique index refused the write. The only unique column an award's result touches is tx_hash. */
const UNIQUE_VIOLATION = "23505";

const RESEND_WINDOW_MS = 31 * 24 * 3600 * 1000;

type FailedAward = { id: string; wallet_address: string; amount: number; source: string; label: string | null; status: string; error: string | null; created_at: string };

/**
 * Take one failed award for sending. Only one caller wins, so it cannot be sent twice.
 *
 * `row` is a copy read earlier and may be out of date: another run can have
 * taken the award, tried it, and failed at the broadcast step in the meantime.
 * So the update succeeds only if the award is still failed for the very reason
 * that made it safe to send. If the recorded failure has changed, nobody takes it.
 */
async function takeFailedAward(row: FailedAward): Promise<boolean> {
  if (row.status !== "failed" || !row.error || !neverLeftServer(row.error)) return false;
  if (Date.now() - new Date(row.created_at).getTime() > RESEND_WINDOW_MS) return false;
  const { data } = await supabaseAdmin
    .from("pop_awards")
    .update({ status: "pending", error: null })
    .eq("id", row.id)
    .eq("status", "failed")
    .eq("error", row.error)
    .select("id");
  return (data?.length ?? 0) === 1;
}

async function resendFailedAward(key: { source: string; sourceId: string }, memo?: string) {
  const { data } = await supabaseAdmin
    .from("pop_awards")
    .select("id, wallet_address, amount, source, label, status, error, created_at")
    .eq("source", key.source)
    .eq("source_id", key.sourceId)
    .maybeSingle();
  const row = data as FailedAward | null;
  if (!row || !(await takeFailedAward(row))) return null;
  // The recorded wallet and amount are used, not the caller's, so a repeat call cannot change them.
  return sendAward(row.id, validateTxcAddress(row.wallet_address), Number(row.amount), memo ?? row.label ?? row.source);
}

/**
 * Send awards whose first try never left this server (see neverLeftServer),
 * oldest first. Stops at the first new failure: the cause is shared, so the
 * rest would fail the same way and are tried again on the next run.
 */
export async function retryFailedAwards(limit = 5): Promise<{ sent: number; failed: number }> {
  const since = new Date(Date.now() - RESEND_WINDOW_MS).toISOString();
  const { data } = await supabaseAdmin
    .from("pop_awards")
    .select("id, wallet_address, amount, source, label, status, error, created_at")
    .eq("status", "failed")
    .gte("created_at", since)
    // Chosen in the database, so failures that are never resent cannot crowd out the ones that are.
    .or(NOT_SENT_FAILURES.map((p) => `error.ilike.*${p}*`).join(","))
    .not("error", "ilike", `${BROADCAST_STEP}*`)
    .order("created_at")
    .limit(50);
  let sent = 0;
  // neverLeftServer stays the final word on each row; the query only narrows what is looked at.
  for (const row of ((data ?? []) as FailedAward[]).filter((r) => neverLeftServer(r.error))) {
    if (sent >= limit) break;
    if (!(await takeFailedAward(row))) continue;
    let address: string;
    try {
      address = validateTxcAddress(row.wallet_address);
    } catch {
      await supabaseAdmin.from("pop_awards").update({ status: "failed", error: "invalid_wallet_address" }).eq("id", row.id);
      continue;
    }
    const r = await sendAward(row.id, address, Number(row.amount), row.label ?? row.source);
    if (r.status === "failed") return { sent, failed: 1 };
    sent++;
  }
  return { sent, failed: 0 };
}
