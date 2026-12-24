import { CHOSEN_CHARITY_KEY, type Charity } from "./charities";

/** Where this phone keeps its own copy of the choice. */
export type ChoiceStore = { get: () => string | null; set: (code: string | null) => void };

/** This phone's own copy of the choice. */
export const phoneChoiceStore: ChoiceStore = {
  get: () => localStorage.getItem(CHOSEN_CHARITY_KEY),
  set: (code) => (code ? localStorage.setItem(CHOSEN_CHARITY_KEY, code) : localStorage.removeItem(CHOSEN_CHARITY_KEY)),
};

/**
 * How sure the page is about the saved choice:
 * - checking: asking the server now
 * - confirmed: the server answered
 * - unconfirmed: the server could not be asked or could not answer; what is shown is this phone's copy
 * - locked: the wallet is locked, so the server has not been asked
 */
export type ServerCheck = "checking" | "confirmed" | "unconfirmed" | "locked";

/**
 * Ask the server for the saved choice. Only a real answer changes this
 * phone's copy. When the server cannot answer, the copy is kept and the
 * result is marked unconfirmed, so the page never presents a failed check as
 * "no cause picked".
 */
export async function loadChoice(read: () => Promise<{ code: string | null }>, store: ChoiceStore): Promise<{ saved: string | null; check: "confirmed" | "unconfirmed" }> {
  try {
    const r = await read();
    store.set(r.code);
    return { saved: r.code, check: "confirmed" };
  } catch {
    return { saved: store.get(), check: "unconfirmed" };
  }
}

export const STOP_FAILED = "Couldn't turn Give off. Your cause is still saved, so please try again.";

/**
 * Save a new choice, or clear it (next = null). The phone's copy and the
 * success message change only after the server confirms. On failure nothing
 * changes here, and the message says so.
 */
export async function changeChoice(
  write: (code: string | null) => Promise<{ code: string | null }>,
  store: ChoiceStore,
  next: Charity | null,
): Promise<{ ok: true; saved: string | null; message: string } | { ok: false; message: string }> {
  try {
    const r = await write(next?.code ?? null);
    // Clearing must come back empty, and choosing must come back with a choice; anything else is not a success.
    if (next === null ? r.code !== null : !r.code) throw new Error("unexpected_answer");
    store.set(r.code);
    return { ok: true, saved: r.code, message: next ? `You're supporting ${next.name}` : "Give is off. Store payments go fully to the store." };
  } catch (e) {
    if (next === null) return { ok: false, message: STOP_FAILED };
    const detail = e instanceof Error && e.message && e.message !== "unexpected_answer" ? e.message : "Couldn't save your Give choice. Please try again.";
    return { ok: false, message: detail };
  }
}
