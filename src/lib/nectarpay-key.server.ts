/**
 * The shared key CryptoPOP uses to sign every call to (and verify every call
 * from) NectarPay: card taps, QR lookups, stickers, POP claims and progress
 * notices all use this one value, which NectarPay stores on CryptoPOP's
 * card_partners row.
 *
 * NECTARPAY_KEY is the current name. NECTARPAY_PARTNER_KEY and NFC_PAY_SECRET
 * are older names kept only as fallbacks while deployments migrate; remove
 * them once every server is on NECTARPAY_KEY.
 */
const KEY_NAMES = ["NECTARPAY_KEY", "NECTARPAY_PARTNER_KEY", "NFC_PAY_SECRET"] as const;

export type NectarPayKeySource = (typeof KEY_NAMES)[number];

function resolve(): { key: string; source: NectarPayKeySource } | undefined {
  for (const name of KEY_NAMES) {
    const value = process.env[name]?.trim();
    if (value) return { key: value, source: name };
  }
  return undefined;
}

export function nectarPayPartnerKey(): string | undefined {
  return resolve()?.key;
}

/** Which variable supplied the key (for diagnostics only; never the value). */
export function nectarPayPartnerKeySource(): NectarPayKeySource | undefined {
  return resolve()?.source;
}
