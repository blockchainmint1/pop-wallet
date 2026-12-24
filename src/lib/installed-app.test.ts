import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runsInstalled } from "./installed-app";

/**
 * The home-screen app is installed from Chrome, so the manifest decides what
 * the owner sees: Chrome reads `display_override` first and picks the first
 * mode it supports. Leading with "fullscreen" is what hides Android's on-screen
 * Back / Home / Recents buttons; "standalone" stays in the list as the fallback
 * for browsers that have no immersive mode.
 */
function manifest() {
  const raw = readFileSync(new URL("../../public/manifest.json", import.meta.url), "utf8");
  return JSON.parse(raw) as {
    display: string;
    display_override?: string[];
    theme_color: string;
    background_color: string;
  };
}

describe("installed app manifest", () => {
  it("asks for immersive fullscreen first, then falls back to standalone", () => {
    const m = manifest();
    expect(m.display_override?.[0]).toBe("fullscreen");
    expect(m.display_override).toContain("standalone");
    expect(m.display).toBe("standalone");
  });

  it("keeps the dark ink colours used by the install splash and status bar", () => {
    const m = manifest();
    expect(m.theme_color).toBe("#0B0710");
    expect(m.background_color).toBe("#0B0710");
  });
});

const only = (mode: string) => (q: string) => q === `(display-mode: ${mode})`;

describe("is the wallet running as the installed app", () => {
  it("yes in every mode the manifest can install into, fullscreen included", () => {
    const m = manifest();
    for (const mode of [...(m.display_override ?? []), m.display]) expect(runsInstalled(only(mode)), mode).toBe(true);
  });
  it("yes on an iPhone home-screen app", () => expect(runsInstalled(() => false, true)).toBe(true));
  it("no in an ordinary browser tab", () => {
    expect(runsInstalled(only("browser"))).toBe(false);
    expect(runsInstalled(() => false, false)).toBe(false);
  });
});
