/**
 * Sign in with Honest Money, server side: turns a verified ticket into a
 * one-time sign-in token for the member's CryptoPOP account.
 *
 * Every refusal is a short code; `ssoProblem` in hme-sso.ts turns it into
 * words for the member.
 */
import type { HmeTicket } from "./hme.server";
import { checkLinkCode, startLinkConfirmation, type LinkDeps } from "./hme-link.server";

type Admin = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

export type ExchangeDeps = {
  admin: Admin;
  verifyTicket: (token: string) => Promise<HmeTicket>;
  /** This browser's own CryptoPOP session token, when it is signed in. */
  bearer: string | null;
  link: LinkDeps;
  /** Tells Honest Money the member used this service. Must not throw. */
  report: (memberId: string) => void;
};

export type SignedIn = { tokenHash: string; email: string; redirect: string | null };
export type AwaitingCode = { confirm: { id: string; sentTo: string; minutes: number } };

export async function exchangeTicket(deps: ExchangeDeps, token: string): Promise<SignedIn | AwaitingCode> {
  const { admin } = deps;
  const ticket = await deps.verifyTicket(token);

  await admin.from("hme_sso_nonces").delete().lt("created_at", new Date(Date.now() - 86400_000).toISOString());
  const { error: nonceErr } = await admin.from("hme_sso_nonces").insert({ nonce: ticket.nonce, miner_id: ticket.minerId });
  if (nonceErr) throw new Error("ticket_already_used");

  const { data: identity, error: identityError } = await admin.from("hme_member_identities")
    .select("user_id").eq("member_id", ticket.minerId).maybeSingle();
  if (identityError) throw new Error("sign_in_failed");
  let email = ticket.email.trim().toLowerCase();
  if (identity) {
    const { data: account, error: accountError } = await admin.auth.admin.getUserById(identity.user_id);
    if (accountError || !account.user?.email) throw new Error("sign_in_failed");
    // Identity is the stable HME member id, not a recycled/changed email.
    email = account.user.email;
  } else {
    // A verified HME email does not prove ownership of an existing local
    // account. New accounts may be created; an existing one is joined only
    // from a browser already signed in to it, or after its email confirms.
    const { error: createError } = await admin.auth.admin.createUser({ email, email_confirm: true,
      app_metadata: { hme_member_id: ticket.minerId } });
    if (createError) {
      const signedIn = deps.bearer ? await admin.auth.getUser(deps.bearer) : null;
      if (!signedIn || signedIn.error || signedIn.data.user?.email?.toLowerCase() !== email.toLowerCase())
        return { confirm: await askAccountEmail(deps, ticket.minerId, email) };
    }
  }
  return finish(deps, { memberId: ticket.minerId, email, boundUser: identity?.user_id ?? null, redirect: ticket.redirect ?? null });
}

/** Emails a one-time code to the account that already uses this email. Nothing is joined yet. */
async function askAccountEmail(deps: ExchangeDeps, memberId: string, email: string) {
  const { admin } = deps;
  // Looks the account up. The sign-in token this also creates is discarded unseen.
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.user?.id) throw new Error("sign_in_failed");
  // An account that already belongs to another membership is never offered a code.
  const previousMember = link.user.app_metadata?.["hme_member_id"];
  if (previousMember && previousMember !== memberId) throw new Error("identity_conflict");
  const { data: bound, error: boundError } = await admin.from("hme_member_identities")
    .select("member_id").eq("user_id", link.user.id).maybeSingle();
  if (boundError) throw new Error("sign_in_failed");
  if (bound && bound.member_id !== memberId) throw new Error("identity_conflict");

  const pending = await startLinkConfirmation(deps.link, { memberId, userId: link.user.id, email });
  console.info("[hme sso] confirmation code sent for an existing account");
  return pending;
}

/** The emailed code: joins the account it was sent to, and only that one, then signs in. */
export async function confirmLink(deps: Pick<ExchangeDeps, "admin" | "link" | "report">, id: string, code: string): Promise<SignedIn> {
  const pending = await checkLinkCode(deps.link, id, code);
  const { data: identity, error: identityError } = await deps.admin.from("hme_member_identities")
    .select("user_id").eq("member_id", pending.member_id).maybeSingle();
  if (identityError) throw new Error("sign_in_failed");
  return finish(deps, {
    memberId: pending.member_id, email: pending.email, boundUser: identity?.user_id ?? null, mustBeUser: pending.user_id, redirect: null,
  });
}

/**
 * Joins the member to the account (first time only) and issues the one-time
 * sign-in token. `boundUser` is the account this member is already joined to,
 * if any; `mustBeUser` is the account a confirmation code was sent to.
 */
async function finish(
  deps: Pick<ExchangeDeps, "admin" | "report">,
  who: { memberId: string; email: string; boundUser: string | null; mustBeUser?: string; redirect: string | null },
): Promise<SignedIn> {
  const { admin } = deps;
  const { data: link, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: who.email,
  });
  if (error || !link?.properties?.hashed_token) throw new Error("sign_in_failed");
  if (who.boundUser && link.user.id !== who.boundUser) throw new Error("identity_conflict");
  if (who.mustBeUser && link.user.id !== who.mustBeUser) throw new Error("identity_conflict");
  const previousMember = link.user.app_metadata?.["hme_member_id"];
  if (previousMember && previousMember !== who.memberId) throw new Error("identity_conflict");
  if (!who.boundUser) {
    const { error: bindError } = await admin.from("hme_member_identities")
      .insert({ member_id: who.memberId, user_id: link.user.id });
    if (bindError) {
      const { data: existing } = await admin.from("hme_member_identities")
        .select("user_id").eq("member_id", who.memberId).maybeSingle();
      if (existing?.user_id !== link.user.id) throw new Error("identity_conflict");
    }
  }
  const { error: metadataError } = await admin.auth.admin.updateUserById(link.user.id,
    { app_metadata: { ...link.user.app_metadata, hme_member_id: who.memberId } });
  if (metadataError) throw new Error("sign_in_failed");

  deps.report(who.memberId);

  return { tokenHash: link.properties.hashed_token, email: who.email, redirect: who.redirect };
}
