import { describe, it, expect } from "vitest";
import { NECTARPAY_CAUSES_SIGNER, causeCaption, matchCause, parseSignedCauses, type Charity } from "./charities";
import { GIVE_CODE_MAX } from "./constants";

// Real list signed by NectarPay on 2026-12-24 with its current signing address.
const real = {
  signed_payload:
    '{"issued_at":"2026-12-24T16:27:46.338Z","program_address":"TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg","causes":[{"code":null,"name":"Canyon Church of Christ","city":null,"blurb":null,"address":"Ttc7sFybgHmuzqg3hFQDZJE9HGawnwQ3gj","featured":false},{"code":null,"name":"Monson Church","city":null,"blurb":null,"address":"Tni4twubgTnpAWSTuKGgNqMj83dEF1yh6L","featured":false},{"code":null,"name":"SDOHS Track & Field Booster","city":null,"blurb":null,"address":"TpSaAdcdekunSpEFbXkx6NTr4RGvqioYxR","featured":false}]}',
  signer: "Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5",
  signature:
    "IHvmNabqQJ3glh2a0DL0ETiAZUOC9MpfkbD5vwMXxyBzMw97NshejQkhAK3IsLhqeH0WiV6St88E3R0qSa61KLE=",
};

// Real list signed on 2026-10-30 with the address NectarPay used before. Its key was lost.
const retired = {
  signed_payload:
    '{"issued_at":"2026-10-30T09:18:21.997Z","causes":[{"code":null,"name":"CCV Vault","city":null,"blurb":null,"address":"TrWxgEwo2HuhCSEJXfhD2fJnJbUzpTnU9t","featured":false}]}',
  signer: "TmFtZmNYbLmK9uiS3zcXdWUrShB9WqxVdQ",
  signature:
    "ICGLt8GE9Ijr8PZSpyj673q2iGRHgiJE9Wddhvc3+GkAWAycbGyQIzeXcAsdwBj9dNs2ZVnbi2uYecF7oo7JNcQ=",
};

describe("NectarPay signed church list", () => {
  it("pins the current signing address", () =>
    expect(NECTARPAY_CAUSES_SIGNER).toBe("Tetg3kWkTKonYZgfSvSmFhdLQstkYJVHF5"));
  it("accepts a genuine list", () => {
    expect(parseSignedCauses(real)?.map((c) => c.address)).toEqual([
      "Ttc7sFybgHmuzqg3hFQDZJE9HGawnwQ3gj",
      "Tni4twubgTnpAWSTuKGgNqMj83dEF1yh6L",
      "TpSaAdcdekunSpEFbXkx6NTr4RGvqioYxR",
    ]);
  });
  it("a cause with no code is known by its address", () =>
    expect(parseSignedCauses(real)?.[0]?.code).toBe("Ttc7sFybgHmuzqg3hFQDZJE9HGawnwQ3gj"));
  it("refuses a list with a swapped church address", () => {
    expect(
      parseSignedCauses({ ...real, signed_payload: real.signed_payload.replace("Ttc7", "Ttc8") }),
    ).toBeNull();
  });
  it("refuses a different signer", () => {
    expect(parseSignedCauses({ ...real, signer: "Tst3dVnJbFrnx5ChmK6qj9F3M8YNsHWR44" })).toBeNull();
  });
  it("refuses a genuine list from the retired signing address", () =>
    expect(parseSignedCauses(retired)).toBeNull());
  it("refuses the current list relabelled as coming from the retired address, and the reverse", () => {
    expect(parseSignedCauses({ ...real, signer: retired.signer })).toBeNull();
    expect(parseSignedCauses({ ...retired, signer: real.signer })).toBeNull();
  });
});

describe("choosing a cause", () => {
  const list = parseSignedCauses(real)!;
  const cause = (over: Partial<Charity>): Charity => ({ code: "CCV", name: "N", city: "", blurb: "", address: "TrWxgEwo2HuhCSEJXfhD2fJnJbUzpTnU9t", featured: false, ...over });

  it("every cause on the real list has a code short enough to save", () => {
    expect(list.length).toBe(3);
    for (const c of list) expect(c.code.length).toBeLessThanOrEqual(GIVE_CODE_MAX);
  });
  it("a cause listed without a short code is found by its address, exactly", () => {
    expect(list[0].code).toBe(list[0].address);
    expect(matchCause(list[1].address, list)?.name).toBe(list[1].name);
    expect(matchCause(list[1].address.toUpperCase(), list)).toBeNull();
    expect(matchCause(list[1].address.toLowerCase(), list)).toBeNull();
  });
  it("a typed short code may differ in letter case", () => {
    const l = [cause({})];
    expect(matchCause(" ccv ", l)?.code).toBe("CCV");
    expect(matchCause("XYZ", l)).toBeNull();
    expect(matchCause("", l)).toBeNull();
  });
  it("a choice saved by address still works after the cause gets a short code", () => {
    const l = [cause({ code: "CANYON", address: list[0].address })];
    expect(matchCause(list[0].address, l)?.code).toBe("CANYON");
  });
  it("captions show the short code, or a shortened address when there is none", () => {
    expect(causeCaption(cause({ city: "Peoria" }))).toBe("Peoria · code CCV");
    expect(causeCaption(list[0])).toBe("Ttc7sF…Q3gj");
  });
});
