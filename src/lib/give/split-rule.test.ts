import { describe, expect, it } from "vitest";
import { giveSplitFor } from "./split-rule";

const M = "TmerchantAddrxxxxxxxxxxxxxxxxxxxxx";
const inGive = { accepted: true, discountPct: 10 };
const P = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const causes = [{ code: "CCV", name: "Christ Church of the Valley", city: "", blurb: "", address: "TrWxgEwo2HuhCSEJXfhD2fJnJbUzpTnU9t", featured: false }];

describe("Give split happens only when store is in Give AND payer picked a recipient", () => {
  it("the screenshot's $0.22 purchase cannot split because its 2% share rounds to zero", () => {
    expect(giveSplitFor({ egiving: inGive, recipientCode: "CCV", causes, programAddress: P, total: 0.22, merchant: M })).toBeNull();
  });
  it("the latest $0.33 purchase cannot split because its 2% share rounds to zero", () => {
    expect(giveSplitFor({ egiving: { ...inGive, merchantMinimumUsd: 0.3 }, recipientCode: "CCV", causes, programAddress: P, total: 0.33, merchant: M })).toBeNull();
  });
  it("a $0.50 purchase meets the 10% discount minimum with both giving shares funded", () => {
    const split = giveSplitFor({ egiving: { ...inGive, merchantMinimumUsd: 0.3 }, recipientCode: "CCV", causes, programAddress: P, total: 0.5, merchant: M });
    expect(split?.recipients).toEqual([{ to: M, amount: 0.45 }, { to: causes[0]?.address, amount: 0.04 }, { to: P, amount: 0.01 }]);
  });
  it("the previous $1.11 purchase splits into $1.01 / $0.08 / $0.02", () => {
    const split = giveSplitFor({ egiving: inGive, recipientCode: "CCV", causes, programAddress: P, total: 1.11, merchant: M });
    expect(split?.recipients).toEqual([{ to: M, amount: 1.01 }, { to: causes[0]?.address, amount: 0.08 }, { to: P, amount: 0.02 }]);
  });
  it("a higher merchant minimum still prevents a smaller purchase from splitting", () => {
    expect(giveSplitFor({ egiving: { ...inGive, merchantMinimumUsd: 1.62 }, recipientCode: "CCV", causes, programAddress: P, total: 1.11, merchant: M })).toBeNull();
  });
  it("store in Give + recipient CCV splits $100 into 90 / 8 / 2", () => {
    const s = giveSplitFor({ egiving: inGive, recipientCode: "CCV", causes, programAddress: P, total: 100, merchant: M })!;
    expect(s.recipients).toEqual([
      { to: M, amount: 90 },
      { to: "TrWxgEwo2HuhCSEJXfhD2fJnJbUzpTnU9t", amount: 8 },
      { to: P, amount: 2 },
    ]);
  });
  it("no recipient set means no split", () =>
    expect(giveSplitFor({ egiving: inGive, recipientCode: null, causes, programAddress: P, total: 100, merchant: M })).toBeNull());
  it("store not in Give means no split", () =>
    expect(giveSplitFor({ egiving: { accepted: false, discountPct: 10 }, recipientCode: "CCV", causes, programAddress: P, total: 100, merchant: M })).toBeNull());
  it("no NectarPay list means no split (nothing built in)", () =>
    expect(giveSplitFor({ egiving: inGive, recipientCode: "CCV", causes: null, programAddress: P, total: 100, merchant: M })).toBeNull());
  it("retired church address is never used once NectarPay's list changes", () => {
    const s = giveSplitFor({ egiving: inGive, recipientCode: "CCV", causes, programAddress: P, total: 100, merchant: M })!;
    expect(s.recipients.map((r) => r.to)).not.toContain("Tst3dVnJbFrnx5ChmK6qj9F3M8YNsHWR44");
  });
  it("uses the program wallet NectarPay states", () => {
    const s = giveSplitFor({ egiving: { ...inGive, programAddress: P }, recipientCode: "CCV", causes, programAddress: P, total: 100, merchant: M })!;
    expect(s.recipients[2]).toEqual({ to: P, amount: 2 });
  });
  it("no signed program wallet means no split (old ToaRhm wallet is never used)", () =>
    expect(giveSplitFor({ egiving: inGive, recipientCode: "CCV", causes, programAddress: null, total: 100, merchant: M })).toBeNull());
  it("invoice and signed list disagreeing on the program wallet means no split", () =>
    expect(giveSplitFor({ egiving: { ...inGive, programAddress: "ToaRhmGqAW7PyvPJvbLJo69mnZwhaaA1vu" }, recipientCode: "CCV", causes, programAddress: P, total: 100, merchant: M })).toBeNull());
  it("cause not on NectarPay list means no split", () =>
    expect(giveSplitFor({ egiving: inGive, recipientCode: "OTHER", causes, programAddress: P, total: 100, merchant: M })).toBeNull());
});
