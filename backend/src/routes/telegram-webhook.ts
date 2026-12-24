// POST /api/v1/webhooks/telegram: one authenticated, dedicated Shop bot endpoint.
import { Hono } from "hono";
import { z } from "zod";
import {
  buildB011StartMenu, handleBotCallbackUpdate, recordWebhookUpdateOnce, resolveVerifiedTelegramCallerCustomerId, type BotLocale,
} from "../bot/menu";
import { handleBotPairUpdate } from "../bot/pair";
import { createTelegramClient } from "../bot/telegram";
import { fail, jsonBody, type AppEnv } from "../http";
import { createPairedChatCase } from "../support/cases";

export const TELEGRAM_SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token";
const privateId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const telegramUser = z.object({ id: privateId, language_code: z.string().max(32).optional() });
const telegramChat = z.object({ id: z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  type: z.enum(["private", "group", "supergroup", "channel"]) });
const telegramUpdate = z.object({
  update_id: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  message: z.object({ from: telegramUser.optional(), chat: telegramChat, text: z.string().max(4096).optional() }).optional(),
  callback_query: z.object({ id: z.string().min(1).max(128), from: telegramUser,
    message: z.object({ chat: telegramChat }).optional(), data: z.string().max(64).optional() }).optional(),
});

const PAIR_PAYLOAD = /^pair_[0-9a-f]{36}$/;
const PAIR_CONFIRM = "pair:yes:";
const START = /^\/start(?:@([A-Za-z0-9_]+))?(?:\s+([A-Za-z0-9_-]{1,64}))?$/i;
const COPY = {
  tj: {
    consent: "Оё хабарҳои фармоишро дар ҳамин чати шахсӣ гирифтан мехоҳед?",
    confirm: "Бале, хабарҳоро пайваст кунед",
    paired: "Telegram барои хабарҳои фармоиш пайваст шуд. Усули воридшавӣ тағйир наёфт.",
    code: "Ин рамзи якдафъаинаро дар ҳамон саҳифаи танзимоти SHOP ворид кунед:",
    recovery: "Пайваст нашуд. Лутфан аз танзимоти SHOP боз кӯшиш кунед.",
    open: "Дар мағоза кушодан",
    openPrivate: "Тафсилотро дар ҳисоби худ кушоед.",
    saved: "Паёми шумо сабт шуд. Ҷавоб дар бахши «Кумак»-и мағоза пайдо мешавад.",
    writeOnSite: "Барои он ки паём ба мо расад, ба мағоза ворид шавед ва онро дар бахши «Кумак» нависед.",
    support: "Кумакро кушодан",
  },
  ru: {
    consent: "Получать уведомления о заказах в этом личном чате?",
    confirm: "Да, подключить уведомления",
    paired: "Telegram подключён к уведомлениям о заказах. Способ входа не изменился.",
    code: "Введите этот одноразовый код на исходной странице настроек SHOP:",
    recovery: "Подключение не выполнено. Начните заново из настроек SHOP.",
    open: "Открыть в магазине",
    openPrivate: "Откройте подробности в своём аккаунте.",
    saved: "Ваше сообщение сохранено. Ответ появится в разделе «Поддержка» магазина.",
    writeOnSite: "Чтобы сообщение дошло до нас, войдите в магазин и напишите его в разделе «Поддержка».",
    support: "Открыть поддержку",
  },
} as const;

function locale(languageCode: string | undefined): BotLocale {
  return languageCode?.toLowerCase().split("-")[0] === "ru" ? "ru" : "tj";
}

// No visible difference for content mismatches; length is bounded by the Telegram contract.
function matchesSecret(supplied: string, expected: string): boolean {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(supplied)) return false;
  let diff = supplied.length ^ expected.length;
  for (let i = 0; i < 256; i++) diff |= (supplied.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return diff === 0;
}

export const telegramWebhooks = new Hono<AppEnv>();

telegramWebhooks.post("/telegram", async (c) => {
  const { telegram, origin } = c.get("config");
  if (telegram === null) return fail(c, "forbidden");
  if (!matchesSecret(c.req.header(TELEGRAM_SECRET_HEADER) ?? "", telegram.webhookSecret)) return fail(c, "unauthorized");
  const size = c.req.header("Content-Length");
  if (size && Number(size) > 65_536) return fail(c, "payload_too_large");
  const parsed = telegramUpdate.safeParse(await jsonBody(c, 65_536));
  if (!parsed.success) return fail(c, "invalid_request");

  const { update_id, message, callback_query: callback } = parsed.data;
  const updateId = String(update_id);
  const db = c.env.SHOP_DB;
  const sender = createTelegramClient(telegram.token);
  // Acknowledge accepted updates without echoing pairing codes, customer IDs,
  // callback tokens, provider payloads or internal routing decisions to the caller.
  const done = () => c.json({ ok: true }, 200);

  if (callback) {
    const chat = callback.message?.chat;
    if (chat?.type !== "private" || chat.id !== callback.from.id) return done();

    const lang = locale(callback.from.language_code);
    const t = COPY[lang];
    const data = callback.data ?? "";
    if (data.startsWith(PAIR_CONFIRM)) {
      const payload = data.slice(PAIR_CONFIRM.length);
      if (!PAIR_PAYLOAD.test(payload)) return done();
      if ((await recordWebhookUpdateOnce(db, { updateId, kind: "callback" })).duplicate) return done();
      const result = await handleBotPairUpdate(db, { chatType: "private", telegramUserId: String(callback.from.id),
        telegramChatId: String(chat.id), startPayload: payload, explicitConsent: true });
      await sender.answerCallback(callback.id);
      const text = !result.ok ? t.recovery : result.status === "confirmed" ? t.paired : `${t.code}\n${result.returnCode}`;
      await sender.sendMessage(String(chat.id), text);
      return done();
    }
    const result = await handleBotCallbackUpdate(db, {
      updateId, telegramChatId: String(chat.id), telegramUserSub: `tg_verified_${callback.from.id}`, callbackToken: data,
    });
    if (result.duplicate) return done();
    await sender.answerCallback(callback.id, result.ok ? undefined : t.recovery);
    if (result.ok) {
      // An authenticated web session rechecks ownership. Telegram never receives
      // a private resource ID or a credential; use generic Inbox/Orders landing.
      const target = result.destinationRoute;
      const landing = target.startsWith("/orders") || target.startsWith("/checkout") ? "/orders" :
        target.startsWith("/support") ? "/support" : target === "/settings" ? "/settings" : "/notifications";
      await sender.sendMessage(String(chat.id), t.openPrivate, [[{ text: t.open,
        url: `${origin}${lang === "ru" ? "/ru" : ""}${landing}`,
      }]]);
    }
    return done();
  }
  if (message?.chat.type !== "private" || message.from?.id !== message.chat.id) return done();
  const text = message.text?.trim() ?? "";
  const start = START.exec(text);
  if (start?.[1] && start[1].toLowerCase() !== telegram.username.toLowerCase()) return done();
  if (!start && !text.startsWith("/")) {
    // S04.01k: a question must never vanish. From a paired chat it becomes a
    // support case; from any other chat the bot says where to write.
    const chatId = String(message.chat.id);
    const t = COPY[locale(message.from.language_code)];
    const customerId = await resolveVerifiedTelegramCallerCustomerId(db, chatId);
    const saved = customerId !== null && text.length >= 2 && text.length <= 2000
      ? await createPairedChatCase(db, { customerId, updateId, message: text }) : null;
    // The case is saved first and keyed by this update, so a retry after a
    // failure still stores it; only the reply is sent once.
    if ((await recordWebhookUpdateOnce(db, { updateId, kind: "message" })).duplicate) return done();
    const kept = saved !== null && (saved.outcome === "applied" || saved.outcome === "replayed");
    await sender.sendMessage(chatId, kept ? t.saved : t.writeOnSite, [[{ text: t.support,
      url: `${origin}${locale(message.from.language_code) === "ru" ? "/ru" : ""}/support` }]]);
    return done();
  }
  if ((await recordWebhookUpdateOnce(db, { updateId, kind: "start" })).duplicate) return done();
  const lang = locale(message.from.language_code);
  const payload = start?.[2] ?? "";
  if (PAIR_PAYLOAD.test(payload)) {
    await sender.sendMessage(String(message.chat.id), COPY[lang].consent, [[{ text: COPY[lang].confirm,
      callback_data: PAIR_CONFIRM + payload,
    }]]);
    return done();
  }
  const menu = buildB011StartMenu(lang, origin);
  await sender.sendMessage(String(message.chat.id), menu.greeting, menu.buttons.map(({ label, url }) => [{ text: label, url }]));
  return done();
});

telegramWebhooks.all("/telegram", (c) => fail(c, "method_not_allowed", { Allow: "POST" }));
