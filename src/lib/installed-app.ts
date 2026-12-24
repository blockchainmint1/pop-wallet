/** Display modes a home-screen install can run in. The manifest asks for
 *  "fullscreen" first, so checking "standalone" alone misses an installed app. */
export const INSTALLED_DISPLAY_MODES = ["fullscreen", "standalone", "minimal-ui", "window-controls-overlay"] as const;

/** True when the page runs as the installed app, not in a browser tab. */
export function runsInstalled(matches: (query: string) => boolean, iosStandalone?: boolean): boolean {
  return iosStandalone === true || INSTALLED_DISPLAY_MODES.some((m) => matches(`(display-mode: ${m})`));
}
