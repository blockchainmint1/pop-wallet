import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Audit finding GIVE-002, at the level the wallet actually calls: the real
 * setGiveRecipient / getGiveRecipient handlers, with the owner-signature check
 * stubbed and a database stand-in that reports an error the way the client does.
 */
const OWNER = "TpSaAdcdekunSpEFbXkx6NTr4RGvqioYxR";
const DB_ERROR = { code: "57014", message: "canceling statement due to statement timeout" };
let deleteResult: { data: null; error: typeof DB_ERROR | null };
let readResult: { data: { charity_code: string } | null; error: typeof DB_ERROR | null };

// Outside the server runtime a server function cannot be called as-is, so this
// keeps its input check and its handler and drops only the transport.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: ((d: unknown) => unknown) | null = null;
    const builder = {
      inputValidator(fn: (d: unknown) => unknown) { validate = fn; return builder; },
      middleware() { return builder; },
      handler(run: (ctx: { data: unknown }) => unknown) {
        return async (arg: { data: unknown }) => run({ data: validate ? validate(arg.data) : arg.data });
      },
    };
    return builder;
  },
}));

vi.mock("@/lib/nfc-card.server", () => ({
  verifyOwner: () => {},
  admin: async () => ({
    from: () => ({
      delete: () => ({ eq: async () => deleteResult }),
      select: () => ({ eq: () => ({ maybeSingle: async () => readResult }) }),
    }),
  }),
}));

const envelope = (action: "give-set" | "give-get", body: unknown) => ({
  data: { owner: OWNER, ts: Math.floor(Date.now() / 1000), action, body: JSON.stringify(body), sig: "s".repeat(88) },
});

beforeEach(() => {
  deleteResult = { data: null, error: null };
  readResult = { data: null, error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GIVE-002: the Give handlers report database failures", () => {
  it("stop giving: a failed delete is an error, not { code: null }", async () => {
    const { setGiveRecipient } = await import("./recipient.functions");
    deleteResult = { data: null, error: DB_ERROR };
    await expect(setGiveRecipient(envelope("give-set", { code: null }))).rejects.toThrow(/still saved/);
  });

  it("stop giving: a delete that succeeds, with or without a row to remove, answers { code: null }", async () => {
    const { setGiveRecipient } = await import("./recipient.functions");
    await expect(setGiveRecipient(envelope("give-set", { code: null }))).resolves.toEqual({ code: null });
  });

  it("reading: a failed lookup is an error, not { code: null }", async () => {
    const { getGiveRecipient } = await import("./recipient.functions");
    readResult = { data: null, error: DB_ERROR };
    await expect(getGiveRecipient(envelope("give-get", {}))).rejects.toThrow(/Couldn't check/);
  });

  it("reading: a lookup that finds no row answers { code: null }, and one that finds a row answers its cause", async () => {
    const { getGiveRecipient } = await import("./recipient.functions");
    await expect(getGiveRecipient(envelope("give-get", {}))).resolves.toEqual({ code: null });
    readResult = { data: { charity_code: "MON" }, error: null };
    await expect(getGiveRecipient(envelope("give-get", {}))).resolves.toEqual({ code: "MON" });
  });
});
