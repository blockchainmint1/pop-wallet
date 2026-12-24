import { beforeEach, describe, expect, it, vi } from "vitest";

const A = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

const state = {
  session: null as null | { mnemonic: string; origin: "generated"; createdAt: number; approval?: "passkey" },
  password: null as string | null,
};
const passkeyApprove = vi.fn(async () => true);
const askForPassword = vi.fn(async () => state.password);

vi.mock("./password-prompt", () => ({ askForPassword: () => askForPassword() }));
vi.mock("./passkey-unlock", async (orig) => {
  const real = await orig<typeof import("./passkey-unlock")>();
  return { ...real, passkeyApprove: () => passkeyApprove() };
});
vi.mock("./vault", async (orig) => {
  const real = await orig<typeof import("./vault")>();
  return {
    ...real,
    loadSession: () => state.session,
    checkVaultPassword: async (pw: string) => (pw === "right-password" ? state.session : null),
  };
});

const { approvePayment, notApprovedMessage, LOCKED_NOT_APPROVED, PAYMENT_NOT_APPROVED } = await import("./payment-approval");

describe("payment gate", () => {
  let events: string[];
  beforeEach(() => {
    state.session = { mnemonic: A, origin: "generated", createdAt: 1 };
    state.password = null;
    vi.clearAllMocks();
    events = [];
    vi.stubGlobal("window", { dispatchEvent: (e: Event) => events.push(e.type) });
  });

  it("every payment goes through the passkey gate, with the unlocked wallet", async () => {
    expect(await approvePayment(A, "pay")).toBe(true);
    expect(passkeyApprove).toHaveBeenCalledTimes(1);
  });

  it("wallet already auto-locked: refused, sends to unlock, and says 'locked' not 'Face ID failed'", async () => {
    state.session = null;
    expect(await approvePayment(A, "pay")).toBe(false);
    expect(events).toContain("cryptopop:wallet-locked");
    expect(passkeyApprove).not.toHaveBeenCalled();
    expect(notApprovedMessage("payment")).toBe(LOCKED_NOT_APPROVED);
  });

  it("Face ID declined while unlocked keeps the Face ID message", async () => {
    passkeyApprove.mockResolvedValueOnce(false);
    expect(await approvePayment(A, "pay")).toBe(false);
    expect(notApprovedMessage("payment")).toBe(PAYMENT_NOT_APPROVED);
  });

  it("a different wallet than the unlocked one is refused", async () => {
    expect(await approvePayment("legal winner thank year wave sausage worth useful legal winner thank yellow", "pay")).toBe(false);
  });
});
