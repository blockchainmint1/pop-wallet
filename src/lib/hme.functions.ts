import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Caller identity comes from verified auth claims, never an input ID or email. */
export const getMyHmeAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    const { fetchHmeAffiliate } = await import("./hme-affiliate.server");
    return fetchHmeAffiliate(context.claims?.app_metadata?.["hme_member_id"]);
  });

/**
 * Exchanges an honest.money SSO ticket for a one-time sign-in token for this
 * app. The browser then calls verifyOtp({ token_hash, type: "magiclink" }).
 * When the member's email already has a CryptoPOP account that this browser
 * is not signed in to, the answer is `{ confirm }` instead: a code has been
 * emailed to that account and `confirmHmeLink` finishes the sign-in.
 */
export const exchangeHmeTicket = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ token: z.string().min(10).max(4000) }).parse(d))
  .handler(({ data }) =>
    refusalsLogged(async () => {
      const { exchangeTicket } = await import("./hme-exchange.server");
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      const bearer = getRequestHeader("authorization");
      const result = await exchangeTicket({ ...(await deps()), bearer: bearer?.startsWith("Bearer ") ? bearer.slice(7) : null }, data.token);
      // No ticket, email or member number: only that Honest Money's hand-back reached this server and was accepted.
      console.info("[hme sso] ticket accepted:", "confirm" in result ? "confirmation code needed" : "signed in");
      return result;
    }),
  );

/**
 * Second step for a member whose email already had a CryptoPOP account: the
 * code emailed to that account joins it to the membership and signs them in.
 */
export const confirmHmeLink = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), code: z.string().regex(/^\d{6}$/) }).parse(d))
  .handler(({ data }) =>
    refusalsLogged(async () => {
      const { confirmLink } = await import("./hme-exchange.server");
      return confirmLink(await deps(), data.id, data.code);
    }),
  );

async function refusalsLogged<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    // The reason only: never the ticket, the code, the key or the member's details.
    const said = e instanceof Error ? e.message : "";
    console.warn("[hme sso] sign-in refused:", /^[a-z_]{3,40}$/.test(said) ? said : "unexpected_error");
    throw e;
  }
}

async function deps() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { verifyHmeTicket, sendHubEvent } = await import("./hme.server");
  const { databaseLinkStore, CODE_MINUTES } = await import("./hme-link.server");
  return {
    admin: supabaseAdmin,
    verifyTicket: verifyHmeTicket,
    report: (memberId: string) => void sendHubEvent({ event: "service_used", member_id: memberId, metadata: { action: "sso_login" } }),
    link: {
      store: databaseLinkStore(supabaseAdmin),
      key: process.env["HME_ECOSYSTEM"] ?? "",
      send: async (to: string, code: string) => {
        const React = await import("react");
        const { render } = await import("@react-email/components");
        const { LinkConfirmationEmail } = await import("./email-templates/link-confirmation");
        const { sendSesEmail, FROM_EMAIL, FROM_NAME_DEFAULT } = await import("./ses.server");
        const element = React.createElement(LinkConfirmationEmail, { code, minutes: CODE_MINUTES });
        await sendSesEmail({
          from: `${FROM_NAME_DEFAULT} <${FROM_EMAIL}>`,
          to,
          subject: "Your CryptoPOP confirmation code",
          html: await render(element),
          text: await render(element, { plainText: true }),
        });
      },
    },
  };
}
