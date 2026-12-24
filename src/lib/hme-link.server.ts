/**
 * Joining an earlier CryptoPOP account to an Honest Money membership.
 *
 * Honest Money tells us a member's email, but an email match alone is not
 * proof that the member owns the CryptoPOP account already under that email
 * (honest.money/api: "an email lookup is a matching aid, not proof of login
 * or ownership"). So the account's email is sent a one-time code, and the two
 * are joined only when the same browser that signed in enters it.
 */
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

export const CODE_MINUTES = 10;
export const MAX_TRIES = 5; // also fixed in the database function hme_link_attempt
export const MAX_CODES_PER_HOUR = 3;

export type PendingLink = {
  id: string;
  member_id: string;
  user_id: string;
  email: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
};

export interface LinkStore {
  /** How many codes this account has been sent since `sinceIso`. */
  sentSince(userId: string, sinceIso: string): Promise<number>;
  /** Earlier unused codes for this member stop working. */
  retireMember(memberId: string): Promise<void>;
  add(row: Omit<PendingLink, "attempts" | "used_at">): Promise<void>;
  /** Counts one try and returns the row; nothing once used, expired or out of tries. One step. */
  attempt(id: string): Promise<PendingLink | null>;
  /** Marks it used. True for exactly one caller. */
  use(id: string): Promise<boolean>;
  forget(beforeIso: string): Promise<void>;
}

export type LinkDeps = {
  store: LinkStore;
  /** The site key; the stored value cannot be turned back into a code without it. */
  key: string;
  send: (email: string, code: string) => Promise<void>;
  now?: () => number;
};

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function codeHash(key: string, id: string, code: string): string {
  return createHmac("sha256", key).update(`hme-link-code:${id}:${code}`).digest("hex");
}

/** "j•••@example.org": enough to recognise the inbox, not the whole address. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "your email";
  return `${email[0]}•••${email.slice(at)}`;
}

/** Sends a code to the account's email and returns what the browser needs to answer it. */
export async function startLinkConfirmation(
  deps: LinkDeps,
  who: { memberId: string; userId: string; email: string },
): Promise<{ id: string; sentTo: string; minutes: number }> {
  if (!deps.key) throw new Error("sign_in_failed");
  const now = deps.now?.() ?? Date.now();
  await deps.store.forget(new Date(now - 86400_000).toISOString());
  if ((await deps.store.sentSince(who.userId, new Date(now - 3600_000).toISOString())) >= MAX_CODES_PER_HOUR)
    throw new Error("too_many_codes");
  await deps.store.retireMember(who.memberId);
  const id = randomUUID();
  const code = newCode();
  await deps.store.add({
    id,
    member_id: who.memberId,
    user_id: who.userId,
    email: who.email,
    code_hash: codeHash(deps.key, id, code),
    expires_at: new Date(now + CODE_MINUTES * 60_000).toISOString(),
  });
  try {
    await deps.send(who.email, code);
  } catch {
    // The row stays, so a mail fault still counts toward the hourly limit, but its code can never be used.
    await deps.store.use(id).catch(() => false);
    throw new Error("code_not_sent");
  }
  return { id, sentTo: maskEmail(who.email), minutes: CODE_MINUTES };
}

/**
 * Checks a code. Returns the pending link exactly once, for the right code,
 * within its ten minutes and five tries; every other outcome is a refusal.
 */
export async function checkLinkCode(deps: Pick<LinkDeps, "store" | "key">, id: string, code: string): Promise<PendingLink> {
  if (!deps.key) throw new Error("sign_in_failed");
  const row = await deps.store.attempt(id);
  if (!row) throw new Error("code_expired");
  const want = Buffer.from(row.code_hash, "hex");
  const got = Buffer.from(codeHash(deps.key, row.id, code), "hex");
  if (want.length !== got.length || !timingSafeEqual(want, got))
    throw new Error(row.attempts >= MAX_TRIES ? "code_locked" : "code_wrong");
  if (!(await deps.store.use(row.id))) throw new Error("code_expired");
  return row;
}

type Admin = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

export function databaseLinkStore(admin: Admin): LinkStore {
  const t = () => admin.from("hme_link_confirmations");
  const must = <T extends { error: unknown }>(r: T): T => {
    if (r.error) throw new Error("sign_in_failed");
    return r;
  };
  return {
    async sentSince(userId, sinceIso) {
      const r = must(await t().select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", sinceIso));
      return r.count ?? 0;
    },
    async retireMember(memberId) {
      must(await t().update({ used_at: new Date().toISOString() }).eq("member_id", memberId).is("used_at", null));
    },
    async add(row) {
      must(await t().insert(row));
    },
    async attempt(id) {
      const r = must(await admin.rpc("hme_link_attempt", { p_id: id }));
      return (r.data?.[0] as PendingLink | undefined) ?? null;
    },
    async use(id) {
      const r = must(await t().update({ used_at: new Date().toISOString() }).eq("id", id).is("used_at", null).select("id"));
      return (r.data?.length ?? 0) === 1;
    },
    async forget(beforeIso) {
      await t().delete().lt("created_at", beforeIso);
    },
  };
}
