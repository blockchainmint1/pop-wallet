import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { telegramBotToken, telegramCall, telegramConfigured, telegramSecretSource } from "./telegram.server";

const TOKEN = "123456789:AAExampleExampleExampleExampleExample";
const KEYS = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_API_KEY", "TELEGRAM_API_KEY_1", "LOVABLE_API_KEY"] as const;
let saved: Record<string, string | undefined>;
let calls: { url: string; init: RequestInit }[];

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ ok: true, result: { username: "PopBot" } }), { status: 200 });
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  for (const k of KEYS) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("how the wallet reaches Telegram", () => {
  it("does nothing when no credential is set", async () => {
    expect(telegramConfigured()).toBe(false);
    expect(await telegramCall("getMe", {})).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("calls Telegram directly with the bot's own token, sending nothing to the gateway", async () => {
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    process.env.LOVABLE_API_KEY = "gateway-key";
    process.env.TELEGRAM_API_KEY = "connection-key";
    const r = await telegramCall("getMe", {});
    expect(r.result.username).toBe("PopBot");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/getMe`);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(Object.keys(headers)).toEqual(["Content-Type"]);
  });

  it("falls back to the gateway when there is no bot token", async () => {
    process.env.LOVABLE_API_KEY = "gateway-key";
    process.env.TELEGRAM_API_KEY = "connection-key";
    expect(telegramConfigured()).toBe(true);
    await telegramCall("sendMessage", { chat_id: 1, text: "hi" });
    expect(calls[0].url).toBe("https://connector-gateway.lovable.dev/telegram/sendMessage");
    expect((calls[0].init.headers as Record<string, string>)["X-Connection-Api-Key"]).toBe("connection-key");
  });

  it("ignores a token that is not shaped like one, so it can never be pasted into an address", () => {
    process.env.TELEGRAM_BOT_TOKEN = "not a token/../x";
    expect(telegramBotToken()).toBeUndefined();
    expect(telegramConfigured()).toBe(false);
  });

  it("refuses a method name that is not a plain word", async () => {
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    expect(await telegramCall("getMe/../x", {})).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("returns null and never logs the address when Telegram cannot be reached or refuses", async () => {
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error(`connect failed https://api.telegram.org/bot${TOKEN}/getMe`); }));
    expect(await telegramCall("getMe", {})).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"ok":false,"description":"Unauthorized"}', { status: 401 })));
    expect((await telegramCall("getMe", {})).ok).toBe(false);
    const logged = (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls.flat().map(String).join(" ");
    expect(logged).not.toContain(TOKEN);
    expect(logged).toContain("401");
  });

  it("derives the webhook secret from whichever credential is in use", () => {
    process.env.TELEGRAM_API_KEY = "connection-key";
    expect(telegramSecretSource()).toBe("connection-key");
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    expect(telegramSecretSource()).toBe(TOKEN);
  });
});
