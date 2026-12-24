// The Give program's 2% wallet: where it may come from, and what happens without it.
import { afterEach, describe, expect, it, vi } from "vitest";

const verify = vi.hoisted(() => ({ real: true, answer: true, calls: 0 }));
vi.mock("@/lib/wallet/txc-message", async (original) => {
  const actual = await original<typeof import("@/lib/wallet/txc-message")>();
  return {
    ...actual,
    verifyTxcMessage: (address: string, message: string, signature: string) => {
      verify.calls++;
      return verify.real ? actual.verifyTxcMessage(address, message, signature) : verify.answer;
    },
  };
});

import { NECTARPAY_CAUSES_SIGNER, parseSignedCauses, parseSignedProgramAddress } from "./charities";
import { fetchVerifiedGive } from "./causes.server";
import { giveSplitFor } from "./split-rule";

const PROGRAM = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const OLD = "ToaRhmGqAW7PyvPJvbLJo69mnZwhaaA1vu";
const CAUSE = "TrWxgEwo2HuhCSEJXfhD2fJnJbUzpTnU9t";
const payload = (program: unknown) =>
  JSON.stringify({
    issued_at: "2026-12-24T16:06:33.297Z",
    program_address: program,
    causes: [{ code: "CCV", name: "CCV Vault", address: CAUSE }],
  });
const signed = (program: unknown, signer = NECTARPAY_CAUSES_SIGNER) => ({
  signed_payload: payload(program),
  signer,
  signature: "sig",
});

// Genuine list NectarPay signed on 2026-12-24 with its current signing address.
const genuine = {
  signed_payload:
    '{"issued_at":"2026-12-24T16:27:46.338Z","program_address":"TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg","causes":[{"code":null,"name":"Canyon Church of Christ","city":null,"blurb":null,"address":"Ttc7sFybgHmuzqg3hFQDZJE9HGawnwQ3gj","featured":false},{"code":null,"name":"Monson Church","city":null,"blurb":null,"address":"Tni4twubgTnpAWSTuKGgNqMj83dEF1yh6L","featured":false},{"code":null,"name":"SDOHS Track & Field Booster","city":null,"blurb":null,"address":"TpSaAdcdekunSpEFbXkx6NTr4RGvqioYxR","featured":false}]}',
  signer: "Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5",
  signature:
    "IHvmNabqQJ3glh2a0DL0ETiAZUOC9MpfkbD5vwMXxyBzMw97NshejQkhAK3IsLhqeH0WiV6St88E3R0qSa61KLE=",
};

afterEach(() => {
  verify.real = true;
  verify.answer = true;
  verify.calls = 0;
  vi.unstubAllGlobals();
});

describe("the program wallet inside NectarPay's signed list", () => {
  it("is read when the signature is good", () => {
    verify.real = false;
    expect(parseSignedProgramAddress(signed(PROGRAM))).toBe(PROGRAM);
  });
  it("is refused when the signature is bad", () => {
    verify.real = false;
    verify.answer = false;
    expect(parseSignedProgramAddress(signed(PROGRAM))).toBeNull();
  });
  it("is refused from any other signer, without even checking the signature", () => {
    verify.real = false;
    expect(
      parseSignedProgramAddress(signed(PROGRAM, "Tst3dVnJbFrnx5ChmK6qj9F3M8YNsHWR44")),
    ).toBeNull();
    expect(verify.calls).toBe(0);
  });
  it("is refused when it is missing or is not a TXC address", () => {
    verify.real = false;
    for (const bad of [
      undefined,
      null,
      "",
      42,
      "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh",
      "T",
      `${PROGRAM} `,
      { address: PROGRAM },
    ])
      expect(parseSignedProgramAddress(signed(bad))).toBeNull();
  });
  it("a genuine list gives its program wallet (real signature check)", () => {
    expect(genuine.signer).toBe(NECTARPAY_CAUSES_SIGNER);
    expect(parseSignedProgramAddress(genuine)).toBe(PROGRAM);
    expect(parseSignedCauses(genuine)).toHaveLength(3);
  });
  it("a genuine list altered to name another program wallet is refused (real signature check)", () => {
    const altered = { ...genuine, signed_payload: genuine.signed_payload.replace(PROGRAM, OLD) };
    expect(altered.signed_payload).toContain(OLD);
    expect(parseSignedProgramAddress(altered)).toBeNull();
    expect(parseSignedCauses(altered)).toBeNull();
  });
  it("a list with no program wallet gives causes but no program wallet", () => {
    verify.real = false;
    const without = {
      signed_payload: JSON.stringify({
        causes: [{ code: "CCV", name: "CCV Vault", address: CAUSE }],
      }),
      signer: NECTARPAY_CAUSES_SIGNER,
      signature: "sig",
    };
    expect(parseSignedCauses(without)?.[0]?.address).toBe(CAUSE);
    expect(parseSignedProgramAddress(without)).toBeNull();
    // ...and one stated outside the signed message is ignored.
    expect(
      parseSignedProgramAddress({ ...without, program_address: PROGRAM } as typeof without),
    ).toBeNull();
  });
});

describe("fetching the signed list on the server", () => {
  const reply = (body: unknown, status = 200) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );
  it("returns causes and program wallet together from one verified message (real signature check)", async () => {
    reply({ ...genuine, program_address: OLD }); // the unsigned top-level copy is not used
    const give = await fetchVerifiedGive();
    expect(give.programAddress).toBe(PROGRAM);
    expect(give.causes).toHaveLength(3);
  });
  it("returns nothing when NectarPay is down, unreachable, or the list is not trusted", async () => {
    reply({ error: "Signing not configured" }, 503);
    expect(await fetchVerifiedGive()).toEqual({ causes: null, programAddress: null });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(await fetchVerifiedGive()).toEqual({ causes: null, programAddress: null });
    reply(signed(PROGRAM, "Tst3dVnJbFrnx5ChmK6qj9F3M8YNsHWR44"));
    expect(await fetchVerifiedGive()).toEqual({ causes: null, programAddress: null });
  });
});

describe("what a payment does with it", () => {
  const causes = [
    { code: "CCV", name: "CCV Vault", city: "", blurb: "", address: CAUSE, featured: false },
  ];
  const store = "TmerchantXXXXXXXXXXXXXXXXXXXXXXXXX";
  const base = { recipientCode: "CCV", causes, total: 100, merchant: store };
  it("the 2% goes to the signed list's program wallet", () => {
    const split = giveSplitFor({
      ...base,
      egiving: { accepted: true, discountPct: 10 },
      programAddress: PROGRAM,
    });
    expect(split?.recipients).toEqual([
      { to: store, amount: 90 },
      { to: CAUSE, amount: 8 },
      { to: PROGRAM, amount: 2 },
    ]);
  });
  it("an invoice that names the same wallet splits; one that names another does not", () => {
    expect(
      giveSplitFor({
        ...base,
        egiving: { accepted: true, discountPct: 10, programAddress: PROGRAM },
        programAddress: PROGRAM,
      })?.platform,
    ).toBe(2);
    expect(
      giveSplitFor({
        ...base,
        egiving: { accepted: true, discountPct: 10, programAddress: OLD },
        programAddress: PROGRAM,
      }),
    ).toBeNull();
  });
  it("an invoice cannot supply the wallet on its own", () =>
    expect(
      giveSplitFor({
        ...base,
        egiving: { accepted: true, discountPct: 10, programAddress: PROGRAM },
        programAddress: null,
      }),
    ).toBeNull());
});

describe("the invoice reader used by link checkout and card taps", () => {
  it("keeps the program wallet the invoice names, and drops a malformed one", async () => {
    const { normalize } = await import("@/lib/nectarpay.functions");
    const invoice = (program: unknown) =>
      normalize({
        id: "inv_1",
        status: "pending",
        chain: "txc",
        token_symbol: "TSD",
        egiving: { accepted: true, discountPct: 10, program_address: program },
      });
    expect(invoice(PROGRAM).egiving).toMatchObject({
      accepted: true,
      discountPct: 10,
      programAddress: PROGRAM,
    });
    expect(invoice("not-an-address").egiving.programAddress).toBeNull();
    expect(invoice(undefined).egiving.programAddress).toBeNull();
  });
});
