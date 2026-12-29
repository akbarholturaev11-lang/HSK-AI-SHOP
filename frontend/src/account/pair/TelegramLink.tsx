// One tap from the site to the Shop's Telegram bot (B01.3, owner decision
// 2026-12-29). The link names the signed-in buyer, so the bot connects the chat
// and answers about the order without a code or a settings page.
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { Lang } from "../../locales";
import { withCustomerReadDeadline } from "../customerRead";

const startResponse = z.object({
  bot_username: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{1,28}bot$/i),
  start_payload: z.string().regex(/^pair_[a-f0-9]{36}$/),
  expires_at: z.iso.datetime(),
});
const bindingResponse = z.object({ binding_revision: z.number().int().positive().nullable() });
const POLL_MS = 3000, POLL_FOR_MS = 3 * 60_000;

export async function telegramRequest(signal: AbortSignal, path: string, body?: object): Promise<unknown> {
  return withCustomerReadDeadline(signal, async (inner) => {
    const response = await fetch(`/api/v1/customer/bot${path}`, {
      cache: "no-store", credentials: "same-origin", signal: inner,
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error("telegram_unavailable");
    return response.json();
  });
}
export const readTelegramBinding = async (signal: AbortSignal) => bindingResponse.parse(await telegramRequest(signal, "/binding")).binding_revision;

export interface TelegramLink {
  state: "loading" | "ready" | "failed";
  href: string | null;
  connected: boolean;
  // The buyer has followed the link from this screen.
  opened: boolean;
  onOpen: () => void;
}

export function useTelegramLink(onConnected?: () => void): TelegramLink {
  const [link, setLink] = useState<{ href: string; expires: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [connected, setConnected] = useState(false);
  const [openedAt, setOpenedAt] = useState(0);
  const told = useRef(onConnected);
  useEffect(() => { told.current = onConnected; }, [onConnected]);

  const prepare = useCallback(async (signal: AbortSignal) => {
    try {
      const made = startResponse.parse(await telegramRequest(signal, "/pair/start", {}));
      if (!signal.aborted) { setLink({ href: `https://t.me/${made.bot_username}?start=${made.start_payload}`, expires: Date.parse(made.expires_at) }); setFailed(false); }
    } catch { if (!signal.aborted) setFailed(true); }
  }, []);
  const check = useCallback(async (signal: AbortSignal) => {
    try {
      if (await readTelegramBinding(signal) === null || signal.aborted) return false;
      setConnected(true);
      return true;
    } catch { return false; /* the link stays usable */ }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // StrictMode's first cleanup comes before the request.
    const timer = setTimeout(() => { void prepare(controller.signal); void check(controller.signal); }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [prepare, check]);

  // The chat connects in another app: look when the buyer is back, and for a
  // while beside a desktop Telegram, where this page never leaves the screen.
  useEffect(() => {
    if (openedAt === 0 || connected) return;
    const controller = new AbortController();
    const look = () => {
      if (document.visibilityState !== "visible") return;
      void check(controller.signal).then((yes) => { if (yes) told.current?.(); });
      if (link !== null && link.expires - Date.now() < 60_000) void prepare(controller.signal);
    };
    const timer = setInterval(() => { if (Date.now() - openedAt < POLL_FOR_MS) look(); }, POLL_MS);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); controller.abort(); };
  }, [openedAt, connected, link, check, prepare]);

  return { state: link !== null ? "ready" : failed ? "failed" : "loading", href: link?.href ?? null, connected, opened: openedAt !== 0, onOpen: () => setOpenedAt(Date.now()) };
}

export function TelegramButton({ link, label, lang }: { link: TelegramLink; label: string; lang: Lang }) {
  const look = "flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-cinnabar-dark px-5 text-center text-base font-semibold text-paper-raised active:opacity-90";
  const face = <><svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="currentColor"><path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.1 1.4 11.6c-1-.3-1-1 .2-1.5L20.5 2.8c.9-.3 1.7.2 1.4 1.5Z" /></svg><span>{label}</span></>;
  return link.href === null
    ? <span lang={lang === "tj" ? "tg" : "ru"} aria-busy={link.state === "loading"} data-testid="telegram-link-waits" className={`${look} opacity-60`}>{face}</span>
    : <a lang={lang === "tj" ? "tg" : "ru"} href={link.href} target="_blank" rel="noopener noreferrer" data-testid="telegram-link" onClick={link.onOpen} className={look}>{face}</a>;
}
