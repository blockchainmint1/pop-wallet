import { verifyTxcMessage } from "@/lib/wallet/txc-message";

/** NectarPay's church-list signing address, pinned in the app.
 *  Replaced 2026-12-24: NectarPay lost its earlier signing key in a server
 *  move and the owner issued a new one. Lists signed by the earlier address
 *  (TmFtZmNYbLmK9uiS3zcXdWUrShB9WqxVdQ) are refused. */
export const NECTARPAY_CAUSES_SIGNER = "Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5";

/** Verify NectarPay's signed list; returns null if unsigned, wrong signer, or altered. */
export function parseSignedCauses(r: { signed_payload: string; signer: string; signature: string }): Charity[] | null {
  if (r.signer !== NECTARPAY_CAUSES_SIGNER) return null;
  try {
    if (!verifyTxcMessage(NECTARPAY_CAUSES_SIGNER, r.signed_payload, r.signature)) return null;
    const p = JSON.parse(r.signed_payload) as { causes?: Array<Record<string, unknown>> };
    return (p.causes ?? [])
      .filter((c) => typeof c.address === "string" && typeof c.name === "string")
      .map((c) => ({
        code: typeof c.code === "string" && c.code ? c.code : String(c.address),
        name: String(c.name),
        city: typeof c.city === "string" ? c.city : "",
        blurb: typeof c.blurb === "string" ? c.blurb : "",
        address: String(c.address),
        featured: c.featured === true,
      }));
  } catch {
    return null;
  }
}

/** The Give program's 2% wallet, read only from inside NectarPay's verified signed message (null if absent/untrusted). */
export function parseSignedProgramAddress(r: { signed_payload: string; signer: string; signature: string }): string | null {
  if (r.signer !== NECTARPAY_CAUSES_SIGNER) return null;
  try {
    if (!verifyTxcMessage(NECTARPAY_CAUSES_SIGNER, r.signed_payload, r.signature)) return null;
    const v = (JSON.parse(r.signed_payload) as { program_address?: unknown }).program_address;
    return typeof v === "string" && /^T[1-9A-HJ-NP-Za-km-z]{25,40}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Charities a member can choose to support. NectarPay owns the real list
 * (its approved giving recipients); until it publishes a signed feed, only the
 * pinned demo church is offered so the choice can never point at an address
 * the payment safety lock would refuse.
 */
export type Charity = {
  code: string;
  name: string;
  city: string;
  blurb: string;
  address: string;
  featured: boolean;
};

export const CHARITIES: Charity[] = [];

export const CHOSEN_CHARITY_KEY = "cryptopop.give.charity";

export function searchCharities(q: string, list: Charity[] = CHARITIES): Charity[] {
  const t = q.trim().toLowerCase();
  if (!t) return list;
  return list.filter((c) => `${c.name} ${c.city} ${c.code}`.toLowerCase().includes(t));
}

/**
 * The cause a saved or typed code names. An exact match wins; then the cause's
 * address (a choice saved before NectarPay gave the cause a short code keeps
 * working); typed short codes may differ in letter case. Addresses are never
 * matched loosely.
 */
export function matchCause(code: string, list: Charity[]): Charity | null {
  const t = code.trim();
  if (!t) return null;
  return (
    list.find((c) => c.code === t) ??
    list.find((c) => c.address === t) ??
    list.find((c) => c.code !== c.address && c.code.toUpperCase() === t.toUpperCase()) ??
    null
  );
}

export function findByCode(code: string, list: Charity[] = CHARITIES): Charity | null {
  return matchCause(code, list);
}

/** Second line of a cause row: city, then its short code or a shortened address. */
export function causeCaption(c: Charity): string {
  const id = c.code !== c.address ? `code ${c.code}` : `${c.address.slice(0, 6)}…${c.address.slice(-4)}`;
  return [c.city, id].filter(Boolean).join(" · ");
}
