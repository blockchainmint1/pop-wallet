// Telegram bot updates: card approval buttons and linking a chat to a wallet by code.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const s = await import("@/lib/nfc-card.server");
        const got = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
        if (!s.safeEqual(got, await s.telegramSecret())) return new Response("Unauthorized", { status: 401 });
        const u = (await request.json().catch(() => ({}))) as any;
        const sb = await s.admin();

        const cb = u.callback_query;
        if (cb && typeof cb.data === "string") {
          const m = /^nfc:(a|d):([0-9a-f-]{36})$/.exec(cb.data);
          const chat = String(cb.message?.chat?.id ?? "");
          if (m && chat) {
            const { data } = await sb.rpc("nfc_claim_approval", { p_payment: m[2], p_chat: chat, p_approve: m[1] === "a" });
            const row = data?.[0];
            let note = "This request expired or was already handled.";
            if (row && m[1] === "d") note = "Declined.";
            if (row && m[1] === "a") {
              const r = await s.executePayment(row.id);
              note = r.status === "sent" ? "Approved and paid ✅" : `Approved, but payment failed: ${r.reason ?? ""}`;
            }
            await s.tg("answerCallbackQuery", { callback_query_id: cb.id, text: note.slice(0, 190) });
            await s.tg("editMessageReplyMarkup", { chat_id: chat, message_id: cb.message?.message_id, reply_markup: { inline_keyboard: [] } });
          }
          return Response.json({ ok: true });
        }

        const msg = u.message;
        const text: string = msg?.text ?? "";
        const chatId = msg?.chat?.id;
        if (chatId && text) {
          const { readLinkMessage, linkReply } = await import("@/lib/telegram-link");
          const m = readLinkMessage(text);
          if (m.kind === "code") {
            const { data, error } = await sb.from("nfc_wallet_telegram")
              .update({ tg_chat_id: String(chatId), tg_code: null } as never)
              .eq("tg_code", m.code).select("owner_address");
            const outcome = error ? "error" : data?.length ? "linked" : "no-match";
            // The code is single-use and already spent or wrong by now; log only the outcome.
            console.log(`[telegram link] ${outcome}${error ? ` (${error.code ?? "database error"})` : ""}`);
            await s.tg("sendMessage", { chat_id: chatId, text: linkReply(outcome) });
          } else if (m.kind === "start") {
            await s.tg("sendMessage", { chat_id: chatId, text: linkReply("need-code") });
          }
        }
        return Response.json({ ok: true });
      },
    },
  },
});
