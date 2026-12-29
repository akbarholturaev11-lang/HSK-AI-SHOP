// C14.5: the Telegram part of the notification settings.
import { useEffect, useRef, useState } from "react";
import type { Lang } from "../../locales";
import { readTelegramBinding, TelegramButton, telegramRequest, useTelegramLink } from "./TelegramLink";

const COPY = {
  tj: { connect: "Пайваст кардани Telegram", revoke: "Қатъ кардани Telegram", changed: "Танзимот нав шуд. Аз нав кӯшиш кунед.", failed: "Ҳоло пайваст намешавад. Баъдтар кӯшиш кунед." },
  ru: { connect: "Подключить Telegram", revoke: "Отключить Telegram", changed: "Настройки изменились. Повторите.", failed: "Сейчас не подключается. Попробуйте позже." },
} as const;

function Connect({ lang, onChanged }: { lang: Lang; onChanged: () => void }) {
  const link = useTelegramLink(onChanged);
  return link.state === "failed" ? <p role="status" className="text-sm text-ink-secondary">{COPY[lang].failed}</p>
    : <TelegramButton link={link} label={COPY[lang].connect} lang={lang} />;
}

export function ShopTelegramBinding({ lang, active, onChanged }: { lang: Lang; active: boolean; onChanged: () => void }) {
  const t = COPY[lang];
  const [busy, setBusy] = useState(false), [changed, setChanged] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const revoke = async () => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true); setChanged(false);
    try {
      const binding_revision = await readTelegramBinding(controller.signal);
      if (binding_revision === null) throw new Error("already_changed");
      await telegramRequest(controller.signal, "/binding/revoke", { binding_revision });
      onChanged();
    } catch { if (!controller.signal.aborted) setChanged(true); }
    finally { running.current = null; if (!controller.signal.aborted) setBusy(false); }
  };
  return <div className="mt-4" aria-busy={busy}>
    {active ? <button type="button" disabled={busy} className="min-h-11 text-cinnabar-dark" onClick={() => { void revoke(); }}>{t.revoke}</button>
      : <Connect lang={lang} onChanged={onChanged} />}
    {changed && <p role="status" className="mt-2 text-sm text-ink-secondary">{t.changed}</p>}
  </div>;
}
