// Server-only Telegram sender. With the bot's own token (TELEGRAM_BOT_TOKEN, from
// BotFather) Telegram is called directly. Without it, the Lovable connector
// gateway is used, so the same build still works where that gateway is set up.
const GATEWAY_URL = "https://connector-gateway.lovable.dev/telegram";
const TELEGRAM_URL = "https://api.telegram.org";

/** The bot's own token, or nothing when it is unset or not shaped like one. */
export function telegramBotToken(): string | undefined {
  const t = (process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim();
  return /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(t) ? t : undefined;
}

/** Linked bot key: the CryptoPOP Notifications connection (suffixed when another bot was linked first). */
export function telegramConnectionKey(): string | undefined {
  return process.env.TELEGRAM_API_KEY_1 || process.env.TELEGRAM_API_KEY || undefined;
}

/** What the webhook's shared secret is derived from: whichever credential is in use. */
export function telegramSecretSource(): string {
  return telegramBotToken() ?? telegramConnectionKey() ?? "";
}

/** True when some way to reach Telegram is set up. */
export function telegramConfigured(): boolean {
  return Boolean(telegramBotToken() || (process.env.LOVABLE_API_KEY && telegramConnectionKey()));
}

/**
 * Calls one Telegram bot method. Returns Telegram's parsed answer, or null when
 * Telegram is not set up or the call could not be made. Never throws, and never
 * logs the request address: in direct mode it contains the bot token.
 */
export async function telegramCall(method: string, body: Record<string, unknown>, label = "telegram"): Promise<any> {
  if (!/^[A-Za-z]{3,40}$/.test(method)) return null;
  const token = telegramBotToken();
  const gatewayKey = process.env.LOVABLE_API_KEY;
  const connection = telegramConnectionKey();
  if (!token && !(gatewayKey && connection)) return null;
  try {
    const res = token
      ? await fetch(`${TELEGRAM_URL}/bot${token}/${method}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
        })
      : await fetch(`${GATEWAY_URL}/${method}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${gatewayKey}`, "X-Connection-Api-Key": connection!, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
        });
    const text = await res.text();
    if (!res.ok) console.error(`[${label}] ${method} ${res.status}: ${text.slice(0, 300)}`);
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  } catch (e) {
    console.error(`[${label}] ${method} failed:`, e instanceof Error ? e.name : "error");
    return null;
  }
}

export async function sendTelegramMessage(opts: {
  chatId: string | number;
  text: string;
  parseMode?: "HTML" | "MarkdownV2";
}) {
  if (!telegramConfigured()) {
    console.warn("[telegram] missing keys, skipping send");
    return;
  }
  await telegramCall("sendMessage", {
    chat_id: opts.chatId,
    text: opts.text,
    parse_mode: opts.parseMode ?? "HTML",
    disable_web_page_preview: true,
  });
}

export const SIGNUPS_CHAT_ID = "-1003747539274";

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function notifyEventSignup(data: {
  fullName: string;
  email: string;
  mobile: string;
  instagram?: string | null;
  telegram?: string | null;
  isFriend: boolean;
  guestCount?: number;
  signupId: string;
}) {
  const lines = [
    `🎉 <b>New CryptoPOP signup</b>`,
    ``,
    `<b>${escapeHtml(data.fullName)}</b>`,
    `📧 ${escapeHtml(data.email)}`,
    `📱 ${escapeHtml(data.mobile)}`,
  ];
  if (data.instagram) lines.push(`📸 IG: @${escapeHtml(data.instagram)}`);
  if (data.telegram) lines.push(`💬 TG: @${escapeHtml(data.telegram)}`);
  const guests = data.guestCount ?? 0;
  lines.push(
    `👥 Bringing a friend: ${data.isFriend ? `Yes${guests > 0 ? ` (+${guests} guest${guests === 1 ? "" : "s"})` : ""}` : "No"}`,
  );
  lines.push(``);
  lines.push(`<code>${data.signupId}</code>`);
  await sendTelegramMessage({ chatId: SIGNUPS_CHAT_ID, text: lines.join("\n") });
}
