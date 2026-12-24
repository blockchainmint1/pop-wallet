import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { runsInstalled } from "@/lib/installed-app";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const DISMISS_KEY = "cp-install-dismissed";
const MODAL_SHOWN_KEY = "cp-install-modal-shown";

let deferred: BIPEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BIPEvent;
    window.dispatchEvent(new Event("cp-install-ready"));
  });
}

function isStandalone(): boolean {
  return runsInstalled(
    (q) => window.matchMedia(q).matches,
    (navigator as Navigator & { standalone?: boolean }).standalone,
  );
}

function platform(): "ios" | "android" | "other" {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

/** Chad-style modal: manual install instructions when the browser won't offer its own prompt. */
function InstallInstructionsDialog({ os, onClose }: { os: "ios" | "android"; onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add POP Wallet to your home screen"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-sm rounded-3xl border border-neon-lime/40 bg-card p-6 shadow-[0_0_60px_-10px_var(--neon-purple)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-1.5 text-muted-foreground hover:text-foreground"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-neon-purple/25">
            <Download className="h-7 w-7 text-neon-lime" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-2xl uppercase leading-tight tracking-wide text-neon-lime">
              Add POP Wallet to your home screen
            </p>
            {os === "android" ? (
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                In Chrome, open the browser menu and choose{" "}
                <span className="font-semibold text-foreground">Install app</span>. Do not choose{" "}
                <span className="font-semibold text-foreground">Create shortcut</span> — that only makes a
                bookmark and may show the wrong icon.
              </p>
            ) : (
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                In Safari, tap <Share className="inline h-3.5 w-3.5" />{" "}
                <span className="font-semibold text-foreground">Share</span>, then{" "}
                <span className="font-semibold text-foreground">Add to Home Screen</span>.
              </p>
            )}
          </div>
        </div>
        <Button className="mt-6 w-full rounded-full font-display text-lg uppercase tracking-wide" onClick={onClose}>
          Got it
        </Button>
      </div>
    </div>
  );
}

/**
 * Auto-showing install how-to popup, mounted once at the app root.
 * Only for Android browsers where Chrome never fired beforeinstallprompt
 * (e.g. no service worker yet); shows once per device.
 */
export function InstallInstructionsAutoPopup() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (isStandalone() || platform() !== "android" || deferred) return;
    const timer = window.setTimeout(() => {
      if (deferred || isStandalone()) return;
      try {
        if (localStorage.getItem(MODAL_SHOWN_KEY)) return;
        localStorage.setItem(MODAL_SHOWN_KEY, "1");
      } catch {
        /* ignore */
      }
      setShow(true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  if (!show) return null;
  return <InstallInstructionsDialog os="android" onClose={() => setShow(false)} />;
}

/** One-line "add to home screen" hint for the welcome screen. */
export function InstallHintLine() {
  const [os, setOs] = useState<"ios" | "android" | null>(null);

  useEffect(() => {
    if (isStandalone()) return;
    const p = platform();
    if (p === "ios") setOs("ios");
    else if (p === "android") setOs("android");
  }, []);

  if (!os) return null;

  return (
    <p className="mt-4 block text-center text-xs text-muted-foreground">
      {os === "ios" ? (
        <>
          In Safari, tap <Share className="inline h-3 w-3" /> Share, then{" "}
          <span className="font-semibold text-foreground">Add to Home Screen</span> to install POP
          Wallet.
        </>
      ) : (
        <>
          In Chrome, tap the ⋮ menu, then{" "}
          <span className="font-semibold text-foreground">Install app</span> to put POP Wallet on
          your home screen.
        </>
      )}
    </p>
  );
}

/** "Add POP Wallet to your home screen" card for iPhone and Android browsers. */
export function InstallAppPrompt({ dismissible = true }: { dismissible?: boolean }) {
  const [mode, setMode] = useState<"hidden" | "ios" | "other">("hidden");
  const [showDialog, setShowDialog] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;
    if (dismissible) {
      try {
        if (localStorage.getItem(DISMISS_KEY)) return;
      } catch {
        /* ignore */
      }
    }
    const os = platform();
    const pick = () => setMode(os === "ios" ? "ios" : os === "android" ? "other" : "hidden");
    pick();
    window.addEventListener("cp-install-ready", pick);
    return () => window.removeEventListener("cp-install-ready", pick);
  }, [dismissible]);

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
    setMode("hidden");
  };

  const dialogOs = platform() === "ios" ? "ios" : "android";

  return (
    <>
      {showDialog && <InstallInstructionsDialog os={dialogOs} onClose={() => setShowDialog(false)} />}
      {mode !== "hidden" && (
        <Card className="relative border-primary/30 bg-primary/10 p-4 text-sm">
          {dismissible && (
            <button
              type="button"
              aria-label="Hide"
              onClick={dismiss}
              className="absolute right-2 top-2 rounded-full p-1.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <p className="flex items-center gap-2 pr-8 font-display text-base uppercase">
            <Download className="h-4 w-4 text-primary" /> Put POP Wallet on your home screen
          </p>
          {mode === "ios" && (
            <>
              <p className="mt-1 text-muted-foreground">
                In Safari, tap <Share className="inline h-3.5 w-3.5" /> Share, then{" "}
                <span className="font-semibold text-foreground">Add to Home Screen</span>.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3 w-full rounded-full"
                onClick={() => setShowDialog(true)}
              >
                Show me how
              </Button>
            </>
          )}
          {mode === "other" && (
            <>
              <p className="mt-1 text-muted-foreground">
                In Chrome, tap the ⋮ menu, then <span className="font-semibold text-foreground">Install app</span>{" "}
                (not “Create shortcut”).
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3 w-full rounded-full"
                onClick={() => setShowDialog(true)}
              >
                Show me how
              </Button>
            </>
          )}
        </Card>
      )}
    </>
  );
}
