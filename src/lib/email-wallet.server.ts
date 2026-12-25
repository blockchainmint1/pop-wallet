// POP award ledger. Only explicitly supplied non-custodial addresses receive awards.

import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha256";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { grantIsKnown, mintGrant } from "./txc.server";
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

/** The id is already on another award: the database's unique index on tx_hash refused it. */
class SameTransaction extends Error {
  constructor(readonly txid: string) {
    super(`${SAME_TRANSACTION} (${txid})`);
  }
}

type AwardPatch = { status?: "sent" | "failed"; tx_hash?: string | null; error?: string | null; sent_at?: string; tx_checked_at?: string };
type AwardState = { id: string; status: string; tx_hash: string | null; error: string | null; source: string; source_id: string | null };

/** The award as the ledger has it now, or null when it cannot be read. */
async function readAward(awardId: string): Promise<AwardState | null> {
  const { data, error } = await supabaseAdmin
    .from("pop_awards")
    .select("id, status, tx_hash, error, source, source_id")
    .eq("id", awardId)
    .maybeSingle();
  return error ? null : ((data as AwardState | null) ?? null);
}

/**
 * Make one change to an award that is waiting to be sent, and make sure it took.
 *
 * The change applies only while the award is still pending with the transaction
 * id we last saved, so it can never overwrite a result someone else recorded.
 * A write is believed only when the database names the one row it changed. If
 * the answer is an error or no row, the award is read back: `landed` says
 * whether the change is in after all (the reply was lost, or the settling run
 * got there first). One more try, then the caller is told it is unconfirmed.
 */
async function changePendingAward(
  awardId: string,
  savedTx: string | null,
  patch: AwardPatch,
  landed: (row: AwardState) => boolean,
): Promise<{ ok: true } | { ok: false; uniqueViolation: boolean; reason: string }> {
  let reason = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const q = supabaseAdmin.from("pop_awards").update(patch).eq("id", awardId).eq("status", "pending");
    const { data, error } = await (savedTx ? q.eq("tx_hash", savedTx) : q.is("tx_hash", null)).select("id");
    if (!error && data?.length === 1) return { ok: true };
    if (error?.code === UNIQUE_VIOLATION) return { ok: false, uniqueViolation: true, reason: error.message ?? "" };
    const row = await readAward(awardId);
    if (row && landed(row)) return { ok: true };
    reason = error ? String(error.message ?? "write failed") : "the award was not in the expected state";
    // Readable and not an error: the award has moved on under someone else. Trying again cannot help.
    if (!error && row) break;
  }
  return { ok: false, uniqueViolation: false, reason: reason.slice(0, 200) };
}

/**
 * Broadcast one recorded award and write down how it went. Never throws for a failed send.
 *
 * The order is what makes it recoverable:
 *
 * 1. The signed grant's id is saved on the award (still pending) before anything
 *    is sent. If it cannot be saved, nothing is sent.
 * 2. The grant is sent.
 * 3. The award is marked sent.
 *
 * If step 3 cannot be confirmed, or the server stops between 2 and 3, the award
 * stays pending with its id, and settleReservedAwards finishes it once the node
 * shows that transaction. Nothing ever sends a pending award again, so one award
 * is one grant.
 *
 * One transaction is one grant, so an id may stand on one award only; the
 * database refuses a second. Two awards of the same amount to the same wallet
 * with the same memo, built on the same issuer coin, are byte-for-byte the same
 * transaction. The second is caught at step 1, before it is sent.
 */
async function sendAward(awardId: string, walletAddress: string, amount: number, memo: string): Promise<{ awardId: string; status: "sent" | "failed" }> {
  // The id last saved on the award. Held in an object because it is set from inside the sender's callback.
  const reservation: { tx: string | null } = { tx: null };
  let txHash: string;
  try {
    const result = await mintGrant({
      amount,
      toAddress: walletAddress,
      memo: memo.slice(0, 60),
      beforeBroadcast: async (txid) => {
        const r = await changePendingAward(awardId, reservation.tx, { tx_hash: txid }, (row) => row.status === "pending" && row.tx_hash === txid);
        if (!r.ok) throw r.uniqueViolation ? new SameTransaction(txid) : new Error(`${NOT_SAVED_FIRST} (${r.reason})`);
        reservation.tx = txid;
      },
    });
    txHash = result.txHash;
  } catch (e) {
    if (e instanceof SameTransaction) return recordSameTransaction(awardId, e.txid, reservation.tx);
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[awardPop] mint failed", msg);
    return recordFailure(awardId, msg, reservation.tx);
  }

  if (reservation.tx !== txHash) {
    // Cannot happen with the real sender, which always saves the id first. Never guess: hold it.
    return recordFailure(awardId, `${BROADCAST_STEP}: sent as ${txHash}, which was not the id saved beforehand`, reservation.tx);
  }
  const r = await changePendingAward(awardId, txHash, { status: "sent", sent_at: new Date().toISOString(), error: null }, (row) => row.status === "sent" && row.tx_hash === txHash);
  if (!r.ok) {
    // The grant is out and its id is on the award. The settling run marks it sent; nothing sends it again.
    console.error(`[awardPop] UNRESOLVED ${awardId}: grant ${txHash} went out but the ledger could not be marked sent (${r.reason})`);
  }
  return { awardId, status: "sent" };
}

/**
 * Write a failed send on the award. A failure at or after the broadcast step keeps
 * the id the grant was sent under; a failure that proves nothing went out clears it.
 */
async function recordFailure(awardId: string, msg: string, saved: string | null): Promise<{ awardId: string; status: "failed" }> {
  const error = msg.slice(0, 500);
  const patch: AwardPatch = neverLeftServer(error) ? { status: "failed", error, tx_hash: null } : { status: "failed", error };
  const r = await changePendingAward(awardId, saved, patch, (row) => row.status === "failed" && row.error === error);
  if (!r.ok) {
    console.error(`[awardPop] UNRESOLVED ${awardId}: could not record the failed send (${r.reason}); saved id ${saved ?? "none"}; failure: ${error}`);
  }
  return { awardId, status: "failed" };
}

/**
 * The grant built for this award is the very transaction another award already
 * carries, so it was not sent and this award has no grant of its own.
 *
 * It is sent again automatically only when both awards carry their own sale
 * reference and the references differ: two sales, two grants owed. If that
 * cannot be shown, it is held for a person to look at and never sent on its own.
 */
async function recordSameTransaction(awardId: string, txid: string, saved: string | null): Promise<{ awardId: string; status: "failed" }> {
  const mine = await readAward(awardId);
  const { data, error } = await supabaseAdmin.from("pop_awards").select("id, source, source_id").eq("tx_hash", txid).maybeSingle();
  const other = error ? null : (data as { id: string; source: string; source_id: string | null } | null);
  const separateSales =
    !!mine && !!other && other.id !== mine.id && !!mine.source_id && !!other.source_id &&
    (mine.source !== other.source || mine.source_id !== other.source_id);
  console.error(`[awardPop] ${awardId}: transaction ${txid} is already recorded for award ${other?.id ?? "unknown"}; ${separateSales ? "will be sent again" : "held for review"}`);
  const note = separateSales
    ? `${SAME_TRANSACTION} (${txid})`
    : `${HELD_FOR_REVIEW}: same transaction as another award (${txid}); two separate sales could not be confirmed`;
  const r = await changePendingAward(awardId, saved, { status: "failed", error: note, tx_hash: null }, (row) => row.status === "failed" && row.error === note);
  if (!r.ok) console.error(`[awardPop] UNRESOLVED ${awardId}: could not record the held award (${r.reason})`);
  return { awardId, status: "failed" };
}

/**
 * Finish awards whose grant was sent but whose ledger entry still says pending:
 * the award carries the id saved before sending, and the node is asked whether
 * it holds that transaction. If it does, the award is marked sent. If it does
 * not, nothing about the award's outcome is changed and nothing is sent; it stays
 * pending with its id, and is logged for a person to look at each time it is checked.
 *
 * Each run looks at no more than `limit` awards, least recently checked first
 * (never-checked ones before all others). Every award looked at and left
 * unresolved has the time written to `tx_checked_at`, which moves it behind all
 * the others. So awards that stay unknown cannot hold the front of the line: with
 * N waiting, each is looked at again within ceil(N / limit) runs (audit POP-006).
 * The order is kept in the database, so it survives a restart, and two runs at
 * once at worst look at the same awards twice.
 *
 * Marking is conditional on the award still being pending with that same id, so
 * a result recorded in the meantime is never overwritten. This function never
 * builds or sends a grant.
 */
export async function settleReservedAwards(limit = 20): Promise<{ settled: number; unresolved: number; waiting: number }> {
  const { data, error } = await supabaseAdmin
    .from("pop_awards")
    .select("id, tx_hash")
    .eq("status", "pending")
    .not("tx_hash", "is", null)
    .order("tx_checked_at", { ascending: true, nullsFirst: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(limit);
  if (error) {
    console.error("[awardPop] could not read reserved awards", error);
    return { settled: 0, unresolved: 0, waiting: 0 };
  }
  let settled = 0, unresolved = 0;
  // One time for the whole run: everything this run looks at takes the same place in line, behind
  // everything looked at by an earlier run. (Two runs in the same millisecond share a place.)
  const checkedAt = new Date().toISOString();
  for (const row of (data ?? []) as { id: string; tx_hash: string }[]) {
    const tx = row.tx_hash;
    if (await grantIsKnown(tx)) {
      const r = await changePendingAward(row.id, tx, { status: "sent", sent_at: new Date().toISOString(), error: null, tx_checked_at: checkedAt }, (now) => now.status === "sent" && now.tx_hash === tx);
      if (r.ok) { settled++; continue; }
    }
    unresolved++;
    // Still pending with the same id: note when it was looked at, which is what moves it to the back.
    const stamp = await supabaseAdmin.from("pop_awards").update({ tx_checked_at: checkedAt })
      .eq("id", row.id).eq("status", "pending").eq("tx_hash", tx).select("id");
    const stamped = !stamp.error && (stamp.data?.length ?? 0) === 1;
    console.error(`[awardPop] UNRESOLVED ${row.id}: pending with saved id ${tx}, which the node does not show (or the ledger could not be updated). Not sent again automatically.${stamped ? "" : " Its check time could not be saved, so it keeps its place in line."}`);
  }
  // How many are still waiting in all, so a backlog longer than one run is visible in the log.
  const left = await supabaseAdmin.from("pop_awards").select("id", { count: "exact", head: true })
    .eq("status", "pending").not("tx_hash", "is", null);
  const waiting = left.error ? unresolved : (left.count ?? unresolved);
  if (waiting > 0) console.error(`[awardPop] ${waiting} award(s) are pending with a saved transaction id the node has not shown. This run looked at ${settled + unresolved} (limit ${limit}); the rest are next in line.`);
  return { settled, unresolved, waiting };
}

/**
 * True when a recorded failure proves no grant of its own exists: the issuer key
 * or node login was missing, the issuer had no coins to pay the fee, the grant's
 * id could not be saved so it was not sent, or the grant was another sale's
 * transaction (see recordSameTransaction). Only these are ever sent again. A failure at or after the broadcast step is left alone,
 * because the network may have accepted it and a second send would pay twice.
 */
export function neverLeftServer(error: string | null | undefined): boolean {
  const e = (error ?? "").toLowerCase();
  if (e.startsWith(BROADCAST_STEP.toLowerCase())) return false;
  return NOT_SENT_FAILURES.some((p) => e.includes(p.toLowerCase()));
}

/** The only recorded failures that are ever sent again. The database query below is built from the same list. */
const SAME_TRANSACTION = "grant not sent: same transaction as another award";
const NOT_SAVED_FIRST = "grant not sent: its transaction id could not be saved first";
const NOT_SENT_FAILURES = ["not configured", "issuer has no UTXOs", "insufficient TXC funds", SAME_TRANSACTION, NOT_SAVED_FIRST] as const;
const BROADCAST_STEP = "broadcast failed";
/** Never sent on its own: a person has to look. */
const HELD_FOR_REVIEW = "held for review";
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
    // tx_hash is cleared with it: these failures prove no grant of its own exists.
    .update({ status: "pending", error: null, tx_hash: null })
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
