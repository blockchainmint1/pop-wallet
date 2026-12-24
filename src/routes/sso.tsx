import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { exchangeHmeTicket } from "@/lib/hme.functions";
import { noteSignedIn, openHmeLogin, takeReturnPath } from "@/lib/hme";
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
const attempts = new Map<string, Promise<{ tokenHash: string }>>();

function SsoPage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  const exchange = useServerFn(exchangeHmeTicket);
  const [problem, setProblem] = useState<SsoProblem | null>(null);
  const inWindow = typeof window !== "undefined" && !!window.opener && window.opener !== window;

  useEffect(() => {
    if (!token) {
      setProblem(ssoProblem("missing_ticket"));
      return;
    }
    let left = false;
    (async () => {
      try {
        let attempt = attempts.get(token);
        if (!attempt) {
          attempt = exchange({ data: { token } });
          attempts.set(token, attempt);
        }
        const res = await attempt;
        const { error: e } = await supabase.auth.verifyOtp({ token_hash: res.tokenHash, type: "magiclink" });
        if (e) throw new Error("sign_in_failed");
        noteSignedIn();
        if (left) return;
        if (window.opener && window.opener !== window) {
          // Opened as a separate window from a desktop page: tell it, then get out of the way.
          try { window.opener.postMessage({ type: "hme-sso-done" }, window.location.origin); } catch { /* ignore */ }
          window.close();
        }
        // Back to where the member was when they asked to sign in.
        navigate({ href: takeReturnPath(), replace: true });
      } catch (e) {
        console.error("[hme sso]", e instanceof Error ? e.message : e);
        if (!left) setProblem(ssoProblem(e));
      }
    })();
    return () => { left = true; };
  }, [token, exchange, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center text-foreground">
      {problem ? (
        <div className="max-w-sm">
          <p className="font-display text-lg font-semibold">Sign-in didn't finish</p>
          <p className="mt-2 text-sm text-muted-foreground">{problem.message}</p>
          <div className="mt-5 flex flex-col gap-2">
            {problem.retry && (
              <button
                type="button"
                className="h-11 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground"
                onClick={() => openHmeLogin(inWindow ? "/" : takeReturnPath(), { sameWindow: true, prompt: true })}
              >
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
