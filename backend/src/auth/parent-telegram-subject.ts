// Customer-only, server-to-server alias lookup. The caller must have already
// verified and consumed signed Shop-bot initData. The parent returns only a
// pseudonym; this never issues an account/session or discloses account state.
import type { CustomerSignInSettings } from "../env";

export type TelegramSubjectResolver = (verifiedTelegramId: string) => Promise<string | null>;

export function createParentTelegramSubjectResolver(
  issuerOrigin: string,
  clientId: string,
  clientCredential: string,
  send: (url: URL, init: RequestInit) => Promise<Response>,
): TelegramSubjectResolver {
  const issuer = new URL(issuerOrigin);
  if (issuer.protocol !== "https:" || issuer.origin !== issuerOrigin ||
      !/^[A-Za-z0-9._-]{4,128}$/.test(clientId) ||
      !/^[!-~]{32,256}$/.test(clientCredential)) throw new Error("Invalid Shop customer issuer configuration");
  const endpoint = new URL("/oauth/shop-telegram-subject", issuer);
  const authorization = `Basic ${btoa(`${clientId}:${clientCredential}`)}`;
  return async (telegramId) => {
    if (!/^[1-9][0-9]{0,19}$/.test(telegramId)) return null;
    try {
      const response = await send(new URL(endpoint), {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000),
        headers: { Authorization: authorization, Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "shop_telegram_subject", telegram_id: telegramId }),
      });
      if (!response.ok || response.redirected ||
          !/^application\/json\s*(?:;|$)/i.test(response.headers.get("content-type") ?? "")) return null;
      const reader = response.body?.getReader();
      if (!reader) return null;
      try {
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let body = "", size = 0;
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 256) { await reader.cancel(); return null; }
          body += decoder.decode(part.value, { stream: true });
        }
        const data: unknown = JSON.parse(body + decoder.decode());
        return typeof data === "object" && data !== null && !Array.isArray(data) &&
          Object.keys(data).length === 1 && "subject" in data &&
          typeof data.subject === "string" && /^[0-9a-f]{64}$/.test(data.subject)
          ? data.subject : null;
      } finally {
        reader.releaseLock();
      }
    } catch {
      // A transient outage leaves the visitor a guest, with no fallback to
      // raw Telegram IDs or unverified browser input.
      return null;
    }
  };
}

// HSK AI names a Telegram account to the Shop only by this alias, never by its
// number, so the bot and the Mini App both ask for it before they compare.
export function telegramSubjectResolver(signIn: CustomerSignInSettings | null): TelegramSubjectResolver | undefined {
  return signIn === null ? undefined : createParentTelegramSubjectResolver(signIn.issuer.issuer, signIn.issuer.clientId,
    signIn.clientCredential, (url, init) => fetch(url, init));
}
