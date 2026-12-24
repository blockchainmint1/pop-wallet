import { describe, it, expect } from "vitest";
import { mapsKeyLooksValid } from "./maps-key.functions";

describe("map key handed to the browser", () => {
  it("accepts a key shaped like Google's", () => expect(mapsKeyLooksValid("AIzaSyA-1234567890abcdefghijklmnopqrstu")).toBe(true));
  it("refuses an empty, short or oddly shaped value", () => {
    expect(mapsKeyLooksValid("")).toBe(false);
    expect(mapsKeyLooksValid("short")).toBe(false);
    expect(mapsKeyLooksValid("has spaces in it and is long enough")).toBe(false);
    expect(mapsKeyLooksValid("https://example.com/not-a-key-at-all")).toBe(false);
  });
});
