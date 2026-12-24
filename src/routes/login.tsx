import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { openHmeLogin, safeReturnPath } from "@/lib/hme";

/**
 * There is no CryptoPOP sign-in screen: accounts sign in with Honest Money.
 * This address is kept only so older links and the pages that need an account
 * still lead somewhere. It sends a signed-in visitor on their way and takes
 * everyone else straight to Honest Money, which brings them back afterwards.
 */
export const Route = createFileRoute("/login")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeReturnPath(search.redirect) ?? undefined,
  }),
  head: () => ({ meta: [
    { title: "Signing in — CryptoPOP" },
    { name: "description", content: "CryptoPOP accounts sign in with Honest Money." },
    { name: "robots", content: "noindex" },
  ] }),
  component: SignInHandOff,
});

function SignInHandOff() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const { redirect } = Route.useSearch();

  const handedOff = useRef(false);

  useEffect(() => {
    // Once only: a second run while the browser is already leaving would ask Honest Money twice.
    if (loading || handedOff.current) return;
    handedOff.current = true;
    const to = redirect ?? "/";
    if (session) navigate({ href: to, replace: true });
    else openHmeLogin(to, { sameWindow: true });
  }, [loading, session, navigate, redirect]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center text-foreground">
      <div className="flex items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="font-mono text-xs uppercase tracking-[0.22em]">Opening Honest Money sign-in…</span>
      </div>
    </div>
  );
}
