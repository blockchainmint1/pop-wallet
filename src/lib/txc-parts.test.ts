import { describe, expect, it } from "vitest";
import { MAX_TXC_PARTS, MIN_PART_SATS, splitSats, txcPartsFor } from "./txc-parts";

describe("how many coins fee TXC is delivered as", () => {
  it("one coin per 0.001 TXC, at most eight", () => {
    expect(txcPartsFor(50_000)).toBe(1);
    expect(txcPartsFor(100_000)).toBe(1);
    expect(txcPartsFor(199_999)).toBe(1);
    expect(txcPartsFor(200_000)).toBe(2);
    expect(txcPartsFor(500_000)).toBe(5);
    expect(txcPartsFor(1_000_000)).toBe(8);
    expect(txcPartsFor(500_000_000)).toBe(8);
  });
  it("never splits nonsense", () => {
    for (const bad of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(txcPartsFor(bad)).toBe(1);
  });
  it("every coin it asks for is at least the minimum size", () => {
    for (let sats = 1; sats < 3_000_000; sats += 7_919) {
      const parts = txcPartsFor(sats);
      if (parts > 1)
        expect(splitSats(BigInt(sats), parts).every((p) => p >= BigInt(MIN_PART_SATS))).toBe(true);
    }
  });
});

describe("the exact coins", () => {
  it("equal shares, remainder on the first, nothing lost", () => {
    expect(splitSats(810_000n, 8)).toEqual(Array(8).fill(101_250n));
    expect(splitSats(810_003n, 8)).toEqual([101_253n, ...Array(7).fill(101_250n)]);
    expect(splitSats(10n, 3)).toEqual([4n, 3n, 3n]);
    expect(splitSats(123_456_789n, 1)).toEqual([123_456_789n]);
  });
  it("always adds up, for any amount and count", () => {
    for (let n = 0; n < 5_000; n++) {
      const total = BigInt(1 + Math.floor(Math.random() * 1e12));
      const parts = 1 + Math.floor(Math.random() * MAX_TXC_PARTS);
      const coins = splitSats(total, parts);
      expect(coins).toHaveLength(parts);
      expect(coins.reduce((a, b) => a + b, 0n)).toBe(total);
      expect(coins[0]! - coins[parts - 1]!).toBeLessThan(BigInt(parts));
    }
  });
  it("refuses a count outside 1 to 8, and an empty total", () => {
    for (const bad of [0, 9, -1, 2.5, Number.NaN])
      expect(() => splitSats(1_000_000n, bad)).toThrow("Invalid number of coins");
    expect(() => splitSats(0n, 2)).toThrow("Nothing to split");
  });
});
