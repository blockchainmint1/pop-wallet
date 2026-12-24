import { parseSignedCauses, parseSignedProgramAddress, type Charity } from "./charities";

export const CAUSES_URL = "https://app.nectar-pay.com/api/public/v1/egiving/causes";

/** Fetch NectarPay's signed Give list fresh: causes plus the program's 2% wallet. Null fields = unavailable or not trusted. */
export async function fetchVerifiedGive(): Promise<{ causes: Charity[] | null; programAddress: string | null }> {
  try {
    const res = await fetch(CAUSES_URL, { headers: { accept: "application/json" } });
    if (!res.ok) return { causes: null, programAddress: null };
    const j = (await res.json()) as { signed_payload?: string; signer?: string; signature?: string };
    const r = { signed_payload: String(j.signed_payload ?? ""), signer: String(j.signer ?? ""), signature: String(j.signature ?? "") };
    return { causes: parseSignedCauses(r), programAddress: parseSignedProgramAddress(r) };
  } catch {
    return { causes: null, programAddress: null };
  }
}

/** Fetch NectarPay's signed causes list fresh and verify its signature. Null = unavailable or not trusted. */
export async function fetchVerifiedCauses(): Promise<Charity[] | null> {
  return (await fetchVerifiedGive()).causes;
}
