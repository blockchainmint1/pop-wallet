import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { noteSignedOut } from "@/lib/hme";

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  loading: true,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    // Set up listener BEFORE getSession (per Supabase guidance)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!mounted) return;
      setSession(s);
      if (_event !== "INITIAL_SESSION") setLoading(false);
    });

    supabase.auth.getSession().then(({ data: { session: s } }) => {
      if (!mounted) return;
      setSession(s);
      setLoading(false);
    });

    // Sign in with Honest Money, finished in a separate desktop window, says so here.
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || (e.data as { type?: unknown } | null)?.type !== "hme-sso-done") return;
      void supabase.auth.getSession().then(({ data: { session: s } }) => {
        if (mounted) setSession(s);
      });
    };
    window.addEventListener("message", onMessage);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener("message", onMessage);
    };
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    // The next sign-in must ask who it is, not sign the same member straight back in.
    noteSignedOut();
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
