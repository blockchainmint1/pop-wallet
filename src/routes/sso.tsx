import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { confirmHmeLink, exchangeHmeTicket } from "@/lib/hme.functions";
import {
  clearConfirmation, noteSignedIn, openHmeLogin, pendingConfirmation, rememberConfirmation, takeReturnPath, type PendingConfirmation,
} from "@/lib/hme";
import { ssoProblem, type SsoProblem } from "@/lib/hme-sso";

export const Route = createFileRoute("/sso")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>) => ({
    token: typeof s.token === "string" ? s.token : undefined,
    popup: s.popup != null ? String(s.popup) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Signing in with Honest Money — CryptoPOP" },
      { name: "description", content: "Finishing your Honest Money sign-in to the CryptoPOP wallet." },
      { property: "og:title", content: "Sign in with Honest Money — CryptoPOP" },
      { property: "og:description", content: "Finishing your Honest Money sign-in." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SsoPage,
});

// A ticket works once. Remembering the attempt per ticket keeps a re-render
// (or React's development double-run) from spending it twice.
type Exchanged = { tokenHash: string } | { confirm: { id: string; sentTo: string; minutes: number } };
const attempts = new Map<string, Promise<Exchanged>>();

type Stage = { kind: "working" } | { kind: "confirm"; pending: PendingConfirmation } | { kind: "problem"; problem: SsoProblem };

function SsoPage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  const exchange = useServerFn(exchangeHmeTicket);
  const confirm = useServerFn(confirmHmeLink);
  const [stage, setStage] = useState<Stage>({ kind: "working" });
  const [code, setCode] = useState("");
  const [codeNote, setCodeNote] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const inWindow = typeof window !== "undefined" && !!window.opener && window.opener !== window;

  /** Turns the server's one-time token into a session, then goes back to where the member was. */
  const signIn = useCallback(
    async (tokenHash: string) => {
      const { error: e } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
      if (e) throw new Error("sign_in_failed");
      noteSignedIn();
      clearConfirmation();
      if (window.opener && window.opener !== window) {
        // Opened as a separate window from a desktop page: tell it, then get out of the way.
        try { window.opener.postMessage({ type: "hme-sso-done" }, window.location.origin); } catch { /* ignore */ }
        window.close();
      }
      navigate({ href: takeReturnPath(), replace: true });
    },
    [navigate],
  );

  useEffect(() => {
    if (!token) {
      // No ticket: either a code is still awaited in this tab, or this page was opened by mistake.
      const pending = pendingConfirmation();
      setStage(pending ? { kind: "confirm", pending } : { kind: "problem", problem: ssoProblem("missing_ticket") });
      return;
    }
    let left = false;
    (async () => {
      try {
        let attempt = attempts.get(token);
        if (!attempt) {
          clearConfirmation(); // a new sign-in replaces any code still awaited
          attempt = exchange({ data: { token } });
          attempts.set(token, attempt);
        }
        const res = await attempt;
        if (left) return;
        if ("confirm" in res) {
          rememberConfirmation(res.confirm);
          // Take the spent ticket out of the address: reloading this page after
          // reading the email must ask for the code, not replay the ticket.
          navigate({ to: "/sso", search: { token: undefined, popup: undefined }, replace: true });
          return;
        }
        await signIn(res.tokenHash);
      } catch (e) {
        console.error("[hme sso]", e instanceof Error ? e.message : e);
        if (!left) setStage({ kind: "problem", problem: ssoProblem(e) });
      }
    })();
    return () => { left = true; };
  }, [token, exchange, navigate, signIn]);

  const startAgain = () => openHmeLogin(inWindow ? "/" : takeReturnPath(), { sameWindow: true, prompt: true });

  const submitCode = async (ev: FormEvent) => {
    ev.preventDefault();
    if (stage.kind !== "confirm" || checking) return;
    if (!/^\d{6}$/.test(code)) {
      setCodeNote("Enter the 6-digit code from the email.");
      return;
    }
    setChecking(true);
    setCodeNote(null);
    try {
      const res = await confirm({ data: { id: stage.pending.id, code } });
      await signIn(res.tokenHash);
    } catch (e) {
      const reason = e instanceof Error ? e.message : "";
      console.error("[hme sso]", reason);
      if (reason === "code_wrong") {
        setCode("");
        setCodeNote("That code isn't right. Check the email and try again.");
      } else {
        clearConfirmation();
        setStage({ kind: "problem", problem: ssoProblem(e) });
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center text-foreground">
      {stage.kind === "confirm" ? (
        <form className="w-full max-w-sm" onSubmit={submitCode}>
          <p className="font-display text-lg font-semibold">Check your email</p>
          <p className="mt-2 text-sm text-muted-foreground">
            This email already has a CryptoPOP account. To join it to your Honest Money membership, enter the 6-digit code we just sent to{" "}
            <span className="text-foreground">{stage.pending.sentTo}</span>.
          </p>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            autoFocus
            aria-label="6-digit code"
            placeholder="••••••"
            className="mt-5 h-14 w-full rounded-2xl border border-white/15 bg-transparent text-center font-mono text-2xl tracking-[0.5em] outline-none focus:border-primary"
          />
          {codeNote && <p role="alert" className="mt-2 text-sm text-destructive">{codeNote}</p>}
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="submit"
              disabled={checking || code.length !== 6}
              className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {checking && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm
            </button>
            <button type="button" className="h-11 rounded-full border border-white/15 px-6 text-sm" onClick={startAgain}>
              Start again
            </button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">The code works for 10 minutes. It can take a minute to arrive; check your spam folder too.</p>
        </form>
      ) : stage.kind === "problem" ? (
        <div className="max-w-sm">
          <p className="font-display text-lg font-semibold">Sign-in didn't finish</p>
          <p className="mt-2 text-sm text-muted-foreground">{stage.problem.message}</p>
          <div className="mt-5 flex flex-col gap-2">
            {stage.problem.retry && (
              <button type="button" className="h-11 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground" onClick={startAgain}>
                Try again
              </button>
            )}
            {inWindow ? (
              <button type="button" className="h-11 rounded-full border border-white/15 px-6 text-sm" onClick={() => window.close()}>
                Close this window
              </button>
            ) : (
              <button
                type="button"
                className="h-11 rounded-full border border-white/15 px-6 text-sm"
                onClick={() => navigate({ href: takeReturnPath(), replace: true })}
              >
                Back to the wallet
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="font-mono text-xs uppercase tracking-[0.22em]">Signing in with Honest Money…</span>
        </div>
      )}
    </div>
  );
}
