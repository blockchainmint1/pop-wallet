/** Browser helpers for Sign in with Honest Money + referral tracking. */

const RETURN_KEY = "hme.sso.return";
const PROMPT_KEY = "hme.sso.prompt";
const HUB_LOGIN = "https://honest.money/sso-login";

/**
 * A place inside this app that sign-in may send the member back to: a path on
 * this site, never another site, and never one of the sign-in pages themselves.
 */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  // No backslashes (some browsers read them as slashes) and no control characters.
  for (let i = 0; i < value.length; i++) if (value[i] === "\\" || value.charCodeAt(i) < 0x20) return null;
  const path = value.split(/[?#]/)[0]!;
  if (path === "/sso" || path === "/login" || path === "/logout" || path.startsWith("/auth/callback")) return null;
  return value;
}

/** The Honest Money sign-in address for this site. `prompt` always shows their sign-in box. */
export function hmeLoginUrl(origin: string, opts: { prompt?: boolean } = {}) {
  return `${HUB_LOGIN}?popup=1${opts.prompt ? "&prompt=login" : ""}&return_to=${encodeURIComponent(`${origin}/sso`)}`;
}

/**
 * A separate sign-in window only suits a desktop browser tab. In the installed
 * app and on phones a second window opens as a browser tab the member is left
 * in, so there the app itself goes to Honest Money and comes back.
 */
export function signInOpensWindow(env: { finePointer: boolean; installed: boolean; native: boolean }): boolean {
  return env.finePointer && !env.installed && !env.native;
}

function environment() {
  const media = (q: string) => {
    try {
      return window.matchMedia(q).matches;
    } catch {
      return false;
    }
  };
  const nav = navigator as Navigator & { standalone?: boolean };
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return {
    finePointer: media("(pointer: fine)") && !media("(pointer: coarse)"),
    installed: media("(display-mode: standalone)") || media("(display-mode: fullscreen)") || nav.standalone === true,
    native: !!cap?.isNativePlatform?.(),
  };
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const session = (): Store | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
const local = (): Store | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** Remember where the member was, so sign-in can bring them back there. */
export function rememberReturnPath(path: unknown, store: Store | null = session()): void {
  const safe = safeReturnPath(path);
  try {
    if (safe) store?.setItem(RETURN_KEY, safe);
    else store?.removeItem(RETURN_KEY);
  } catch {
    /* storage is optional: without it sign-in returns to the wallet's first screen */
  }
}

/** Where to go after sign-in. Read once, then forgotten. */
export function takeReturnPath(store: Store | null = session()): string {
  try {
    const saved = safeReturnPath(store?.getItem(RETURN_KEY));
    store?.removeItem(RETURN_KEY);
    return saved ?? "/";
  } catch {
    return "/";
  }
}

/**
 * After a sign-out the next sign-in must show Honest Money's sign-in box, or
 * the member is signed straight back in (honest.money/api, "Signing out").
 */
export function noteSignedOut(store: Store | null = local()): void {
  try {
    store?.setItem(PROMPT_KEY, "1");
  } catch {
    /* optional */
  }
}
export function noteSignedIn(store: Store | null = local()): void {
  try {
    store?.removeItem(PROMPT_KEY);
  } catch {
    /* optional */
  }
}
function mustPrompt(store: Store | null = local()): boolean {
  try {
    return store?.getItem(PROMPT_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Start Sign in with Honest Money and come back to `returnTo` (default: the
 * page the member is on). Safe to use directly as a click handler.
 */
export function openHmeLogin(returnTo?: unknown, opts: { sameWindow?: boolean; prompt?: boolean } = {}) {
  const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const back = safeReturnPath(typeof returnTo === "string" ? returnTo : here);
  const url = hmeLoginUrl(window.location.origin, { prompt: opts.prompt || mustPrompt() });
  if (!opts.sameWindow && signInOpensWindow(environment())) {
    // The page that asked stays open and picks the session up; nothing to return to.
    const w = window.open(url, "hme-sso", "width=460,height=680");
    if (w) return;
  }
  rememberReturnPath(back);
  window.location.assign(url);
}

/** The ?ref affiliate code saved by honest.money/hm.js (30-day cookie). */
export function hmeRef(): string | null {
  try {
    const incoming = new URL(window.location.href).searchParams.get("ref");
    if (incoming && /^[A-Za-z0-9_-]{1,64}$/.test(incoming)) {
      document.cookie = `hm_ref=${encodeURIComponent(incoming)}; Max-Age=2592000; Path=/; Secure; SameSite=Lax`;
      return incoming;
    }
    const m = document.cookie.match(/(?:^|;\s*)hm_ref=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}
