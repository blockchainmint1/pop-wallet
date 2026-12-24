// Reading and clearing the saved Give choice. Server-only.
//
// A database error is reported as an error. It is never turned into "no
// cause saved": the member would be told giving is off while the saved cause
// could still receive a share of their next payment.

/** The little of the database client these functions use. */
type Result<T> = PromiseLike<{ data: T; error: { code?: string; message?: string } | null }>;
export type GiveDb = {
  from: (table: "give_recipients") => {
    delete: () => { eq: (column: "owner_address", value: string) => Result<unknown> };
    select: (columns: "charity_code") => {
      eq: (column: "owner_address", value: string) => { maybeSingle: () => Result<{ charity_code?: string | null } | null> };
    };
  };
};

export const GIVE_OFF_FAILED = "Couldn't turn Give off just now. Your cause is still saved, so please try again.";
export const GIVE_READ_FAILED = "Couldn't check your Give choice just now";

/** Removes the saved choice. Succeeds when there was nothing saved; throws if the database reports a failure. */
export async function clearGiveChoice(sb: GiveDb, owner: string): Promise<{ code: null }> {
  const { error } = await sb.from("give_recipients").delete().eq("owner_address", owner);
  if (error) {
    console.error("[give] clearing the saved choice failed:", error.code ?? "database error");
    throw new Error(GIVE_OFF_FAILED);
  }
  return { code: null };
}

/** The saved choice, or null when none is saved. Throws if the database reports a failure. */
export async function readGiveChoice(sb: GiveDb, owner: string): Promise<{ code: string | null }> {
  const { data, error } = await sb.from("give_recipients").select("charity_code").eq("owner_address", owner).maybeSingle();
  if (error) {
    console.error("[give] reading the saved choice failed:", error.code ?? "database error");
    throw new Error(GIVE_READ_FAILED);
  }
  return { code: data?.charity_code || null };
}
