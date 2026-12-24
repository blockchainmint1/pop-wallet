import { describe, it, expect } from "vitest";
import { fundLabel } from "./card-funding-text";

describe("card funding button text", () => {
  it("names both amounts", () => expect(fundLabel("100", "1")).toBe("100 TSD and 1 TXC"));
  it("names one amount when the other is zero or empty", () => {
    expect(fundLabel("25.5", "")).toBe("25.5 TSD");
    expect(fundLabel("0", "0.002")).toBe("0.002 TXC");
  });
  it("is empty when there is nothing to send or the entry is not a number", () => {
    expect(fundLabel("", "")).toBe("");
    expect(fundLabel("0", "0")).toBe("");
    expect(fundLabel("abc", "1")).toBe("");
    expect(fundLabel("-5", "1")).toBe("");
  });
});
