// The only network adapter for the distinct Shop bot. No message text, URLs
// containing credentials, or provider error bodies are logged or persisted.
export type TelegramOutcome =
  | { status: "sent"; messageId: number | null }
  | { status: "retryable"; code: "telegram_rate_limited"; retryAfterSeconds: number | null }
  | { status: "failed"; code: "telegram_blocked" | "telegram_rejected" }
  | { status: "unknown" };

type Method = "sendMessage" | "answerCallbackQuery";
type Button = { text: string; url: string } | { text: string; web_app: { url: string } } | { text: string; callback_data: string };

// Telegram opens a page inside itself, already signed in, only for a buyer whom
// HSK AI knows by this Telegram; anyone else goes to the browser they ordered in.
export const pageButton = (text: string, url: string, insideTelegram: boolean): Button =>
  insideTelegram ? { text, web_app: { url } } : { text, url };

export function createTelegramClient(token: string, request: typeof fetch = (...args) => fetch(...args)) {
  async function call(method: Method, body: object, signal = AbortSignal.timeout(6_000)): Promise<TelegramOutcome> {
    try {
      const response = await request(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        // The Workers runtime throws on "error", so nothing would ever be sent.
        // An unfollowed redirect is not a Telegram answer and stays "unknown".
        redirect: "manual",
        signal,
      });
      const data = await response.json() as {
        ok?: unknown; error_code?: unknown; result?: { message_id?: unknown } | boolean;
        parameters?: { retry_after?: unknown };
      } | null;
      if (response.ok && data?.ok === true) {
        if (method === "answerCallbackQuery" && data.result === true) return { status: "sent", messageId: null };
        const id = (typeof data.result === "object" && data.result !== null) ? data.result.message_id : null;
        if (typeof id === "number" && Number.isSafeInteger(id) && id > 0) return { status: "sent", messageId: id };
        return { status: "unknown" };
      }
      if (data?.ok === false && data.error_code === response.status) {
        if (response.status === 429) {
          const delay = data.parameters?.retry_after;
          return { status: "retryable", code: "telegram_rate_limited",
            retryAfterSeconds: typeof delay === "number" && Number.isSafeInteger(delay) && delay > 0 ? delay : null };
        }
        if (response.status === 403) return { status: "failed", code: "telegram_blocked" };
        if ([400, 401, 404].includes(response.status)) return { status: "failed", code: "telegram_rejected" };
      }
      return { status: "unknown" };
    } catch {
      return { status: "unknown" };
    }
  }
  return {
    sendMessage(chatId: string, text: string, buttons: Button[][] = [], signal?: AbortSignal) {
      return call("sendMessage", { chat_id: chatId, text,
        ...(buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
      }, signal);
    },
    answerCallback(id: string, text?: string) {
      return call("answerCallbackQuery", { callback_query_id: id, ...(text ? { text } : {}) });
    },
  };
}
