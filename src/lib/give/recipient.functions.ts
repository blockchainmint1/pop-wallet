// The wallet's Give recipient, saved server-side so card taps know whether to
// split. Signed by the card owner key (same as card settings); no login.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { GIVE_CODE_MAX } from "./constants";
import type { GiveDb } from "./recipient.server";

const Addr = z.string().regex(/^T[1-9A-HJ-NP-Za-km-z]{25,40}$/);
const Envelope = z.object({
  owner: Addr,
  ts: z.number().int(),
  action: z.enum(["give-set", "give-get"]),
  body: z.string().max(200),
  sig: z.string().min(40).max(200),
});

export const setGiveRecipient = createServerFn({ method: "POST" })
  .inputValidator((d) => Envelope.parse(d))
  .handler(async ({ data }) => {
    const s = await import("@/lib/nfc-card.server");
    s.verifyOwner(data, "give-set");
    const { code } = z.object({ code: z.string().max(GIVE_CODE_MAX).nullable() }).parse(JSON.parse(data.body));
    const { resolveRecipient } = await import("./split-rule");
    const { fetchVerifiedCauses } = await import("./causes.server");
    const sb = await s.admin();
    if (code === null) {
      const { clearGiveChoice } = await import("./recipient.server");
      return clearGiveChoice(sb as unknown as GiveDb, data.owner);
    }
    const causes = await fetchVerifiedCauses();
    if (!causes) throw new Error("Couldn't reach NectarPay's Give list — try again");
    const r = resolveRecipient(code, causes);
    if (!r) throw new Error("That cause isn't on NectarPay's approved Give list");
    const { error } = await sb.from("give_recipients")
      .upsert({ owner_address: data.owner, charity_code: r.code, updated_at: new Date().toISOString() });
    if (error) throw new Error("Couldn't save your Give choice");
    return { code: r.code };
  });

export const getGiveRecipient = createServerFn({ method: "POST" })
  .inputValidator((d) => Envelope.parse(d))
  .handler(async ({ data }) => {
    const s = await import("@/lib/nfc-card.server");
    s.verifyOwner(data, "give-get");
    const sb = await s.admin();
    const { readGiveChoice } = await import("./recipient.server");
    return readGiveChoice(sb as unknown as GiveDb, data.owner);
  });
