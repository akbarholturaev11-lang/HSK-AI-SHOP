import { useEffect, useState } from "react";
import { createCustomerWriter } from "../customerWrite";
import { z } from "zod";
import { ShopTelegramBinding } from "../pair/ShopTelegramBinding";
import { withCustomerReadDeadline } from "../customerRead";
import type { Lang } from "../../locales";
import type { ShopCustomerSession } from "./session";

const schema = z.object({
  preferences: z.object({
    source: z.enum(["defaults", "saved"]),
    revision: z.number().int().min(1),
    locale: z.enum(["tj", "ru"]),
    order_notifications_enabled: z.boolean(),
    promotional_notifications_enabled: z.boolean(),
  }).strict(),
  telegram_pairing_available: z.literal(true).optional(),
  destination: z.discriminatedUnion("status", [
    z.object({ status: z.literal("not_verified") }).strict(),
    z.object({ status: z.literal("verified_destination"), channel: z.enum(["web", "telegram"]), verified_at: z.iso.datetime() }).strict(),
  ]),
}).strict();
export type ShopSettingsPreview = z.infer<typeof schema>;
export type SettingsPreviewState = { kind: "idle" | "loading" | "unavailable" | "error" }
  | { kind: "ready"; data: ShopSettingsPreview };

const fetcher: typeof fetch = (...args) => fetch(...args);
export async function readSettingsPreview(caller: AbortSignal, read: typeof fetch = fetcher): Promise<SettingsPreviewState> {
  return withCustomerReadDeadline(caller, async (signal): Promise<SettingsPreviewState> => {
    const response = await read("/api/v1/customer/settings", { cache: "no-store", credentials: "same-origin", signal });
    if ([401, 403, 404].includes(response.status)) return { kind: "unavailable" };
    if (!response.ok) throw new Error("settings_unavailable");
    return { kind: "ready", data: schema.parse(await response.json()) };
  });
}

export function useSettingsPreview(enabled: boolean, session: ShopCustomerSession, offline: boolean, read = fetcher) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ session: ShopCustomerSession; revision: number; state: SettingsPreviewState }>();
  const ownerAlive = enabled && !offline && session.kind === "customer" && session.status === "active" &&
    !!session.ownerKey && Date.parse(session.expiresAt) > Date.now();

  useEffect(() => {
    if (!ownerAlive) return;
    const controller = new AbortController();
    const start = setTimeout(() => {
      void readSettingsPreview(controller.signal, read).then((state) => {
        if (!controller.signal.aborted) setResult({ session, revision, state });
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ session, revision, state: { kind: "error" } });
      });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [ownerAlive, session, revision, read]);

  const state: SettingsPreviewState = !ownerAlive ? { kind: "idle" } :
    result?.session === session && result.revision === revision ? result.state
      // Keep the last answer on screen while a saved change is read back.
      : result?.session === session && result.state.kind === "ready" ? result.state : { kind: "loading" };
  const [write] = useState(() => createCustomerWriter(read));
  const [saving, setSaving] = useState<"idle" | "busy" | "failed">("idle");
  // The switch moves at once; the server's answer then confirms or returns it.
  const [chosenPromo, choosePromo] = useState<boolean>();
  const save = (change: { locale?: Lang; promotional_notifications_enabled?: boolean }) => {
    if (state.kind !== "ready" || saving === "busy") return;
    setSaving("busy"); choosePromo(change.promotional_notifications_enabled);
    void write("PUT", "settings", { expected_revision: state.data.preferences.revision, ...change }).then((done) => {
      setSaving(done.kind === "done" ? "idle" : "failed");
      // After a conflict the switch must show what is really saved.
      setRevision((next) => next + 1);
    });
  };
  const savedPromo = state.kind === "ready" && state.data.preferences.promotional_notifications_enabled;
  return { state, retry: () => setRevision((next) => next + 1), save, saving, promo: saving === "failed" ? savedPromo : chosenPromo ?? savedPromo };
}

const LABELS = {
  tj: {
    name: "Ном", signIn: "Усулҳои воридшавӣ", loginUnknown: "Маълумоти провайдер нишон дода намешавад.",
    unavailable: "Маълумоти ҳисоб ҳоло дастрас нест.", loading: "Маълумоти ҳисоб бор мешавад…",
    failed: "Танзимот бор нашуд.", retry: "Боз кӯшиш кунед",
    defaults: "Танзимоти пешфарз", saved: "Танзимоти сабтшуда", unknown: "Номаълум",
    on: "Фаъол", off: "Хомӯш", orders: "Огоҳиномаҳои фармоиш", promotions: "Паёмҳои рекламавӣ",
    notVerified: "Канали тасдиқшуда нест", telegramVerified: "Telegram · Қабулкунанда тасдиқ шудааст",
    webVerified: "Браузер · Дастгоҳ тасдиқ шудааст", options: "Хабарҳоро чӣ гуна мегиред?",
    phone: "Дар телефон", push: "Бо огоҳиномаҳои Push", telegram: "Дар Telegram", bot: "Бо боти HSK AI SHOP",
    inbox: "Паёмҳои мағоза дар бахши «Паёмҳо» дастрасанд.",
    boundary: "Тасдиқи канал иҷозати дастгоҳи ҳозира ё расидани хабарҳоро кафолат намедиҳад.",
    logoutTitle: "Баромадан аз ҳисоб", logoutDevice: "Аз SHOP баромадан", logoutAll: "Аз ҳамаи дастгоҳҳо баромадан", logoutAllNote: "Танҳо аз SHOP. Ҳисоби HSK AI кушода мемонад.",
  },
  ru: {
    name: "Имя", signIn: "Способы входа", loginUnknown: "Данные провайдера входа не показываются.",
    unavailable: "Данные аккаунта пока недоступны.", loading: "Загрузка данных аккаунта…",
    failed: "Настройки не загрузились.", retry: "Повторить",
    defaults: "Настройки по умолчанию", saved: "Сохранённые настройки", unknown: "Неизвестно",
    on: "Включено", off: "Выключено", orders: "Уведомления о заказах", promotions: "Рекламные сообщения",
    notVerified: "Нет подтверждённого канала", telegramVerified: "Telegram · Получатель подтверждён",
    webVerified: "Браузер · Устройство подтверждено", options: "Как получать уведомления?",
    phone: "На телефоне", push: "Через Push-уведомления", telegram: "В Telegram", bot: "Через бот HSK AI SHOP",
    inbox: "Сообщения магазина доступны в разделе «Сообщения».",
    boundary: "Проверка канала не подтверждает разрешение на этом устройстве и не гарантирует доставку.",
    logoutTitle: "Выход из аккаунта", logoutDevice: "Выйти из SHOP", logoutAll: "Выйти на всех устройствах", logoutAllNote: "Только из SHOP. Аккаунт HSK AI останется открытым.",
  },
} as const;

export function settingsChannelLabel(lang: Lang, state: SettingsPreviewState): string {
  const t = LABELS[lang];
  if (state.kind !== "ready") return state.kind === "loading" ? t.loading : t.unknown;
  if (state.data.destination.status === "not_verified") return t.notVerified;
  return state.data.destination.channel === "telegram" ? t.telegramVerified : t.webVerified;
}

export function ShopSettingsSnapshot({ lang, state, retry }: { lang: Lang; state: SettingsPreviewState; retry: () => void }) {
  const t = LABELS[lang];
  if (state.kind === "idle") return null;
  if (state.kind === "loading") return <div role="status" data-settings-load="true" className="my-3 h-12 rounded-md bg-card-surface motion-safe:animate-pulse">
    <span className="sr-only">{t.loading}</span>
  </div>;
  if (state.kind === "error") return <p role="alert" className="my-3 rounded-md bg-card-surface p-3 text-sm text-ink-secondary">{t.failed}
    <button type="button" onClick={retry} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></p>;
  if (state.kind === "unavailable") return <p role="status" className="my-3 text-sm text-ink-secondary">{t.unavailable}</p>;
  if (state.kind !== "ready") return null;

  const { preferences } = state.data;
  return <p data-settings-source={preferences.source} className="pb-2 text-xs leading-5 text-ink-secondary">
    {preferences.source === "defaults" ? t.defaults : t.saved} · {t.orders}: {preferences.order_notifications_enabled ? t.on : t.off}
  </p>;
}

export function AccountSettingsDetails({ lang, logout, busy, enabled }: {
  lang: Lang; logout: (everywhere: boolean) => void; busy: boolean; enabled: boolean;
}) {
  const t = LABELS[lang];
  return <section data-shop-account-settings="account" className="pt-4">
    <div className="rounded-md bg-card-surface p-4">
      <h2 className="text-sm font-semibold">{t.name}</h2><p className="mt-1 text-sm text-ink-secondary">{t.unknown}</p>
    </div>
    <h2 className="mb-3 mt-6 text-[20px] font-semibold">{t.signIn}</h2>
    <p className="rounded-md bg-card-surface p-4 text-sm text-ink-secondary">{t.loginUnknown}</p>
    <h2 className="mb-3 mt-8 text-[20px] font-semibold">{t.logoutTitle}</h2>
    <button type="button" disabled={!enabled || busy} onClick={() => logout(false)}
      className="min-h-12 w-full rounded-md bg-cinnabar-dark font-semibold text-paper-raised disabled:bg-cinnabar-soft disabled:text-ink-secondary">{t.logoutDevice}</button>
    <button type="button" disabled={!enabled || busy} onClick={() => logout(true)}
      className="mt-2 min-h-11 w-full font-medium text-cinnabar-dark disabled:text-ink-secondary">{t.logoutAll}</button>
    <p className="mt-1 text-center text-xs leading-5 text-ink-secondary">{t.logoutAllNote}</p>
  </section>;
}

export function AccountChannelDetails({ lang, state, retry, ownerKey }: { lang: Lang; state: SettingsPreviewState; retry: () => void; ownerKey?: string | undefined }) {
  const t = LABELS[lang];
  const kind = state.kind === "ready" && state.data.destination.status === "verified_destination" ? state.data.destination.channel : null;
  return <section data-shop-account-settings="channel" className="pt-4">
    <h2 className="text-[20px] font-semibold">{t.options}</h2>
    <p role="status" className="mb-4 mt-2 text-sm text-ink-secondary">{settingsChannelLabel(lang, state)}</p>
    <div className="grid gap-3">
      {(["web", "telegram"] as const).map((channel) => <div key={channel} className="min-h-[72px] rounded-md border border-divider bg-card-surface p-3">
        <strong className="text-[16px]">{channel === "web" ? t.phone : t.telegram}</strong>
        <p className="text-sm text-ink-secondary">{channel === "web" ? t.push : t.bot}</p>
        {kind === channel && <p className="mt-1 text-xs text-jade-ink">{settingsChannelLabel(lang, state)}</p>}
      </div>)}
    </div>
    {ownerKey && state.kind === "ready" && (kind === "telegram" || state.data.telegram_pairing_available) ?
      <ShopTelegramBinding key={ownerKey} lang={lang} active={kind === "telegram"} onChanged={retry} /> :
      <ShopSettingsSnapshot lang={lang} state={state} retry={retry} />}
    <p className="mt-3 text-xs leading-5 text-ink-secondary">{t.boundary}</p>
    <p className="mt-3 text-sm leading-5">{t.inbox}</p>
  </section>;
}
