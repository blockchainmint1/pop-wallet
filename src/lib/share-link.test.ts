import { describe, expect, it, vi } from "vitest";
import { shareLink } from "./share-link";

const data = { title: "CryptoPOP Wallet", text: "Join me", url: "https://app.cryptopop.org/?ref=abc" };
const abort = () => Object.assign(new Error("closed"), { name: "AbortError" });

describe("shareLink", () => {
  it("uses the share sheet when the device has one", async () => {
    const share = vi.fn(async () => {}); const writeText = vi.fn(async () => {});
    expect(await shareLink({ share, clipboard: { writeText } }, data)).toBe("shared");
    expect(share).toHaveBeenCalledWith(data);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("closing the share sheet is a cancel and copies nothing", async () => {
    const writeText = vi.fn(async () => {});
    expect(await shareLink({ share: async () => { throw abort(); }, clipboard: { writeText } }, data)).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies the link when there is no share sheet, or it errors", async () => {
    const writeText = vi.fn(async () => {});
    expect(await shareLink({ clipboard: { writeText } }, data)).toBe("copied");
    expect(await shareLink({ share: async () => { throw new Error("not allowed"); }, clipboard: { writeText } }, data)).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(data.url);
  });

  it("reports failure when nothing works or there is no link", async () => {
    expect(await shareLink({}, data)).toBe("failed");
    expect(await shareLink({ clipboard: { writeText: async () => { throw new Error("denied"); } } }, data)).toBe("failed");
    expect(await shareLink({ share: vi.fn() }, { ...data, url: "" })).toBe("failed");
  });
});
