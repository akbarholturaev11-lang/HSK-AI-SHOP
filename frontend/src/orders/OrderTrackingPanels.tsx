import { customerOrderRecordsSchema, customerOrderTrackingSchema, type CustomerOrderRecord } from "@hsk-ai-shop/shared";
import { useEffect, useState, type ReactNode } from "react";
import type { Lang } from "../locales";
import { Button, IconButton, ListRowSkeleton } from "../ui";
import { withCustomerReadDeadline } from "../account/customerRead";
import { OrderHandoverPanel } from "./OrderHandoverPanel";
import type { ShopOrdersTab } from "./ShopOrdersRoute";

function loadJson(url: string, signal: AbortSignal): Promise<unknown> {
  return withCustomerReadDeadline(signal, async (requestSignal) => {
    const r = await fetch(url, { cache: "no-store", credentials: "same-origin", signal: requestSignal });
    if (!r.ok) throw new Error("orders_unavailable");
    return r.json() as Promise<unknown>;
  });
}

const labels = {
  tj: {
    source: "Аз Чин", custom: "Фармоиши дархостӣ", inspect: "Пайгирӣ", unavailable: "Маълумоти фармоиш бор нашуд.",
    retry: "Аз нав кӯшиш кардан", empty: "Дар ин бахш ҳоло фармоиш нест.",
    more: "Фармоишҳои охирин нишон дода мешаванд.", back: "Бозгашт", title: "Фармоиш",
    route: "Раванди расонидан", eta: "Муҳлати тахминӣ", unknown: "Ҳоло тасдиқ нашуд", cargo: "Рамзи бор",
    accepted: "Ба карго супорида шуд", dispatched: "Фиристода шуд", arrived: "Расид",
    paid: "Пардохт ва расид", caseOpen: "Муроҷиат дар баррасӣ", refreshed: "Навсозии охирин",
    status: { active: "Дар ҷараён", exception: "Дар баррасӣ", completed: "Анҷом ёфт", cancelled: "Бекор шуд", awaiting_payment: "Интизори пардохт" },
    logistics: { not_started: "Интиқол ҳанӯз оғоз нашудааст", cargo_accepted: "Ба карго супорида шуд", in_transit: "Дар роҳ", arrived_tj: "Ба Тоҷикистон расид", ready_for_collection: "Омодаи қабул", delivery_requested: "Расонидан дархост шуд", out_for_delivery: "Расонида мешавад", received: "Қабул шуд", exception: "Дар баррасӣ" },
    payment: { not_started: "Оғоз нашудааст", awaiting_payment: "Интизори пардохт", pending_verification: "Дар санҷиш", partially_paid: "Қисман тасдиқ шуд", verified_paid: "Тасдиқ шуд", refund_pending: "Баргардонӣ дар баррасӣ", refunded: "Баргардонида шуд", exception: "Дар баррасӣ" },
  },
  ru: {
    source: "Из Китая", custom: "Заказ по запросу", inspect: "Отследить", unavailable: "Не удалось загрузить данные заказа.",
    retry: "Повторить", empty: "В этом разделе пока нет заказов.",
    more: "Показаны последние заказы.", back: "Назад", title: "Заказ",
    route: "Ход доставки", eta: "Ориентировочный срок", unknown: "Пока не подтверждён", cargo: "Номер отправления",
    accepted: "Передано перевозчику", dispatched: "Отправлено", arrived: "Прибыло",
    paid: "Оплата и чек", caseOpen: "Обращение на рассмотрении", refreshed: "Последнее обновление",
    status: { active: "В работе", exception: "На рассмотрении", completed: "Завершён", cancelled: "Отменён", awaiting_payment: "Ожидает оплаты" },
    logistics: { not_started: "Доставка ещё не началась", cargo_accepted: "Передано перевозчику", in_transit: "В пути", arrived_tj: "Прибыло в Таджикистан", ready_for_collection: "Готово к выдаче", delivery_requested: "Доставка запрошена", out_for_delivery: "Передано в доставку", received: "Получено", exception: "На рассмотрении" },
    payment: { not_started: "Не начата", awaiting_payment: "Ожидается оплата", pending_verification: "На проверке", partially_paid: "Подтверждена частично", verified_paid: "Подтверждена", refund_pending: "Возврат на рассмотрении", refunded: "Возвращена", exception: "На рассмотрении" },
  },
} as const;

type ReadState<T> =
  | { kind: "idle" | "loading" | "error" }
  | { kind: "ready"; value: T };

type OrderList = ReturnType<typeof customerOrderRecordsSchema.parse>;

/** Only two lists, held in the current mounted owner's view; never storage/global. */
export function useCustomerOrderRecords(ownerKey: string | null, tab: ShopOrdersTab, enabled: boolean) {
  const [cache, setCache] = useState<{ ownerKey: string; records: Partial<Record<"active" | "history", ReadState<OrderList>>> }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => { setCache((prev) => prev?.ownerKey === ownerKey ? prev : undefined); }, [ownerKey]);
  const matchingCache = cache?.ownerKey === ownerKey ? cache.records : undefined;
  const current = tab === "requests" ? undefined : matchingCache?.[tab];

  useEffect(() => {
    if (!enabled || !ownerKey || tab === "requests" || current?.kind === "ready" || current?.kind === "error") return;
    const controller = new AbortController();
    const write = (state: ReadState<OrderList>) => {
      if (!controller.signal.aborted) setCache((prev) => ({
        ownerKey, records: { ...(prev?.ownerKey === ownerKey ? prev.records : {}), [tab]: state },
      }));
    };
    const start = setTimeout(() => {
      void loadJson(`/api/v1/customer/orders/records?tab=${tab}`, controller.signal)
        .then((reply) => write({ kind: "ready", value: customerOrderRecordsSchema.parse(reply) }))
        .catch(() => write({ kind: "error" }));
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [enabled, ownerKey, tab, retry, current?.kind]);

  return {
    state: current ?? { kind: "loading" as const },
    retry: () => {
      if (!ownerKey || tab === "requests") return;
      setCache((prev) => ({ ownerKey, records: { ...(prev?.ownerKey === ownerKey ? prev.records : {}), [tab]: { kind: "loading" } } }));
      setRetry((n) => n + 1);
    },
  };
}

function localizedDate(iso: string | null, lang: Lang): string | null {
  if (!iso) return null;
  const epoch = Date.parse(iso);
  if (!Number.isFinite(epoch)) return null;
  return new Intl.DateTimeFormat(lang === "ru" ? "ru-RU" : "tg-TJ", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dushanbe" }).format(epoch);
}

export function OrderRecordPanel({ lang, state, onRetry, onOpen }: {
  lang: Lang; state: ReadState<OrderList>; onRetry: () => void; onOpen: (ref: string) => void;
}) {
  const t = labels[lang];
  if (state.kind === "idle" || state.kind === "loading") return <ListRowSkeleton rows={2} lang={lang} />;
  if (state.kind !== "ready") return <div className="rounded-[16px] bg-card-surface p-4">
    <p role="alert">{t.unavailable}</p><Button className="mt-3" onClick={onRetry}>{t.retry}</Button>
  </div>;
  if (state.value.orders.length === 0) return <p role="status" className="rounded-[16px] bg-card-surface p-4">{t.empty}</p>;

  return <div className="space-y-3" data-testid="customer-order-records">
    {state.value.orders.map((order) => <article key={order.ref} className="rounded-[16px] bg-card-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-ink-secondary">{order.ref} · {order.source === "custom_inquiry" ? t.custom : t.source}</span>
        <span className="rounded-full bg-paper-raised px-3 py-1 text-xs font-medium text-jade-ink">{order.case_open ? t.caseOpen : t.status[order.status]}</span>
      </div>
      <h2 className="mt-3 break-words text-base font-semibold">{lang === "ru" ? order.title_ru : order.title_tj}</h2>
      <p className="mt-1 text-sm text-ink-secondary">{order.quantity} · {t.logistics[order.logistics]}</p>
      <Button className="mt-3" onClick={() => onOpen(order.ref)}>{t.inspect}</Button>
    </article>)}
    {state.value.has_more && <p className="text-sm text-ink-secondary">{t.more}</p>}
  </div>;
}

export function OrderTrackingView({ lang, reference, ownerKey, sessionState, onBack, onRetrySession, onSignIn, recommendations }: {
  lang: Lang; reference: string; ownerKey: string | null; sessionState: "loading" | "guest" | "error" | "signed-in";
  onBack: () => void; onRetrySession: () => void; onSignIn: () => void; recommendations?: ReactNode;
}) {
  const t = labels[lang];
  const [read, setRead] = useState<{ key: string; tracking: ReturnType<typeof customerOrderTrackingSchema.parse> | null }>();
  const [attempt, setAttempt] = useState(0);
  const key = `${ownerKey}:${reference}:${attempt}`;
  const [handoverKey, setHandoverKey] = useState<string | null>(null);
  useEffect(() => {
    if (!ownerKey) return;
    const controller = new AbortController();
    const start = setTimeout(() => {
      void loadJson(`/api/v1/customer/orders/records/${encodeURIComponent(reference)}`, controller.signal)
        .then((payload) => {
          if (!controller.signal.aborted) setRead({ key, tracking: customerOrderTrackingSchema.parse(payload) });
        }).catch(() => {
          if (!controller.signal.aborted) setRead({ key, tracking: null });
        });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [key, ownerKey, reference]);
  const record = sessionState === "signed-in" && read?.key === key ? read.tracking : undefined;
  if (record && handoverKey === key) return <OrderHandoverPanel key={key} lang={lang} order={record} onBack={() => setHandoverKey(null)} />;
  return <main className="mx-auto min-h-dvh max-w-[600px] bg-paper-raised px-4 pb-20">
    <header className="sticky top-0 z-20 -mx-4 flex min-h-16 items-center gap-2 bg-paper-raised px-2 pt-[env(safe-area-inset-top)]">
      <IconButton label={t.back} onClick={onBack}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
      </IconButton>
      <h1 className="min-w-0 break-words text-xl font-bold">{t.title} {record ? record.ref : ""}</h1>
    </header>
    {sessionState === "guest" ? <Button onClick={onSignIn}>{lang === "ru" ? "Войти" : "Ворид шудан"}</Button>
      : sessionState === "error" ? <Button onClick={onRetrySession}>{t.retry}</Button>
      : record === undefined ? <ListRowSkeleton rows={3} lang={lang} />
      : record === null ? <section className="rounded-[16px] bg-card-surface p-4"><p role="alert">{t.unavailable}</p><Button className="mt-3" onClick={() => setAttempt((n) => n + 1)}>{t.retry}</Button></section>
      : <>
        <TrackingSummary order={record} lang={lang} />
        <section className="mt-4 rounded-[16px] border border-divider p-4">
          <h2 className="font-semibold">{t.route}</h2>
          {record.parcels.length === 0 && <p className="mt-2 text-sm text-ink-secondary">{t.eta}: {t.unknown}</p>}
          {record.parcels.map((parcel, i) => (
            <div className="mt-3 border-t border-divider pt-3 text-sm" key={`${parcel.tracking_code ?? ""}:${i}`}>
              {parcel.tracking_code && <p className="break-words"><strong>{t.cargo}:</strong> {parcel.tracking_code}</p>}
              <p>{t.eta}: {localizedDate(parcel.eta_at, lang) ?? t.unknown}</p>
              {([[t.accepted, parcel.accepted_at], [t.dispatched, parcel.dispatched_at], [t.arrived, parcel.arrived_at]] as const).map(([label, date]) => {
                const display = localizedDate(date, lang);
                return display ? <p key={label}>{label} · {display}</p> : null;
              })}
            </div>
          ))}
          {record.has_more_parcels && <p className="mt-3 text-xs text-ink-secondary">{t.more}</p>}
        </section>
        {["arrived_tj", "ready_for_collection", "delivery_requested", "out_for_delivery", "received"].includes(record.logistics)
          && <Button className="mt-4 min-h-12 w-full" onClick={() => setHandoverKey(key)}>{lang === "ru" ? "Информация о получении" : "Тафсилоти қабул"}</Button>}
        {recommendations}
      </>}
  </main>;
}

function TrackingSummary({ order, lang }: { order: CustomerOrderRecord; lang: Lang }) {
  const t = labels[lang];
  return <section data-testid="order-tracking-facts" className="rounded-[16px] bg-card-surface p-4">
    <p className="font-semibold text-jade-ink">{order.case_open ? t.caseOpen : t.logistics[order.logistics]}</p>
    <p className="mt-2 break-words text-base font-medium">{lang === "ru" ? order.title_ru : order.title_tj}</p>
    <p className="text-sm text-ink-secondary">{t.source} · {order.quantity}</p>
    <p className="mt-2 text-sm">{t.paid}: {t.payment[order.payment]}</p>
    {localizedDate(order.updated_at, lang) && <p className="mt-1 text-xs text-ink-secondary">{t.refreshed}: {localizedDate(order.updated_at, lang)}</p>}
  </section>;
}
