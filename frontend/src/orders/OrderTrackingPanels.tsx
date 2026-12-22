import { customerOrderRecordsSchema, customerOrderTrackingSchema, type CustomerOrderRecord } from "@hsk-ai-shop/shared";
import { lazy, useEffect, useRef, useState, type ReactNode } from "react";
import type { Lang } from "../locales";
import { Button, IconButton, ListRowSkeleton } from "../ui";
import { withCustomerReadDeadline } from "../account/customerRead";
import { ReturnHeading, ReturnSkeleton } from "../account/return-history/ReturnHistoryFrame";
import { RouteLoadBoundary } from "../ui/RouteLoadBoundary";
import { emptyRemedyDraft, type RemedyDraft, type RemedySupportDraft } from "../account/return-history/remedyDraft";
import { OrderHandoverPanel } from "./OrderHandoverPanel";
import { PaymentResultPanel } from "./PaymentResultPanel";
import type { ShopOrdersTab } from "./ShopOrdersRoute";

const ReturnRemedyDraft = lazy(() => import("../account/return-history/ReturnRemedyDraft")
  .then(({ ReturnRemedyDraft }) => ({ default: ReturnRemedyDraft })));

function loadJson(url: string, signal: AbortSignal): Promise<unknown> {
  return withCustomerReadDeadline(signal, async (requestSignal) => {
    if (!navigator.onLine) throw new Error("orders_offline");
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
    paid: "Пардохт", checkpoint: "Марҳилаҳои тасдиқшуда", noCheckpoint: "Марҳилаи карго ҳанӯз тасдиқ нашудааст.",
    noGps: "Ҷойгиршавии зинда нишон дода намешавад.", copy: "Нусха", copied: "Рамз нусха шуд.", manual: "Рамзро дастӣ интихоб карда нусха гиред.",
    support: "Кумак", missingCode: "Рамзи карго ҳанӯз дода нашудааст.", moreParcels: "8 бори охир нишон дода мешавад.",
    offline: "Ба интернет пайваст нестед.", loading: "Маълумоти фармоиш бор мешавад", caseOpen: "Муроҷиат дар баррасӣ", viewCases: "Дидани муроҷиатҳои баргардонӣ", refreshed: "Навсозии охирин",
    status: { active: "Дар ҷараён", exception: "Дар баррасӣ", completed: "Анҷом ёфт", cancelled: "Бекор шуд", awaiting_payment: "Интизори пардохт" },
    logistics: { not_started: "Интиқол ҳанӯз оғоз нашудааст", cargo_accepted: "Ба карго супорида шуд", in_transit: "Дар роҳ", arrived_tj: "Ба Тоҷикистон расид", ready_for_collection: "Омодаи қабул", delivery_requested: "Расонидан дархост шуд", out_for_delivery: "Расонида мешавад", received: "Қабул шуд", exception: "Мушкили расонидан дар баррасӣ" },
    payment: { not_started: "Оғоз нашудааст", awaiting_payment: "Интизори пардохт", pending_verification: "Дар санҷиш", partially_paid: "Қисман тасдиқ шуд", verified_paid: "Тасдиқ шуд", refund_pending: "Баргардонӣ дар баррасӣ", refunded: "Баргардонида шуд", exception: "Дар баррасӣ" },
  },
  ru: {
    source: "Из Китая", custom: "Заказ по запросу", inspect: "Отследить", unavailable: "Не удалось загрузить данные заказа.",
    retry: "Повторить", empty: "В этом разделе пока нет заказов.",
    more: "Показаны последние заказы.", back: "Назад", title: "Заказ",
    route: "Ход доставки", eta: "Ориентировочный срок", unknown: "Пока не подтверждён", cargo: "Номер отправления",
    accepted: "Передано перевозчику", dispatched: "Отправлено", arrived: "Прибыло",
    paid: "Оплата", checkpoint: "Подтверждённые этапы", noCheckpoint: "От перевозчика пока нет подтверждённых этапов.",
    noGps: "Местоположение в реальном времени не отображается.", copy: "Копировать", copied: "Номер скопирован.", manual: "Выделите и скопируйте номер вручную.",
    support: "Поддержка", missingCode: "Перевозчик ещё не присвоил номер.", moreParcels: "Показаны последние 8 отправлений.",
    offline: "Нет подключения к интернету.", loading: "Загрузка данных заказа", caseOpen: "Обращение на рассмотрении", viewCases: "Посмотреть обращения о возврате", refreshed: "Последнее обновление",
    status: { active: "В работе", exception: "На рассмотрении", completed: "Завершён", cancelled: "Отменён", awaiting_payment: "Ожидает оплаты" },
    logistics: { not_started: "Доставка ещё не началась", cargo_accepted: "Передано перевозчику", in_transit: "В пути", arrived_tj: "Прибыло в Таджикистан", ready_for_collection: "Готово к выдаче", delivery_requested: "Доставка запрошена", out_for_delivery: "Передано в доставку", received: "Получено", exception: "Проблема с доставкой на рассмотрении" },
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

  return <div className="shop-desktop-orders-list space-y-3" data-testid="customer-order-records">
    {state.value.orders.map((order) => <article key={order.ref} className="shop-desktop-order-row rounded-[16px] bg-card-surface p-4">
      <div className="shop-order-row-identities flex flex-wrap items-center justify-between gap-2">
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

export function OrderTrackingView({ lang, reference, ownerKey, sessionState, onBack, onRetrySession, onSignIn, onOpenReturns, onRemedySupport, resumeRemedy, recommendations }: {
  lang: Lang; reference: string; ownerKey: string | null; sessionState: "loading" | "guest" | "error" | "signed-in";
  onBack: () => void; onRetrySession: () => void; onSignIn: () => void; onOpenReturns?: (ref: string) => void;
  onRemedySupport: (snapshot: RemedySupportDraft) => void; resumeRemedy?: RemedySupportDraft | undefined; recommendations?: ReactNode;
}) {
  const t = labels[lang];
  const [read, setRead] = useState<{ key: string; tracking: ReturnType<typeof customerOrderTrackingSchema.parse> | null; offline?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const orderScope = `${ownerKey}:${reference}`;
  const key = `${orderScope}:${attempt}`;
  const [handoverKey, setHandoverKey] = useState<string | null>(null);
  const [paymentKey, setPaymentKey] = useState<string | null>(null);
  // A read retry invalidates the previous response, not the private draft.
  // Restore only once the renewed read confirms this order and lifecycle.
  const initialRemedyScope = resumeRemedy ? `${orderScope}:${resumeRemedy.logistics}:${resumeRemedy.status}` : null;
  const [remedyPanel, setRemedyPanel] = useState(initialRemedyScope);
  const [remedyDraft, setRemedyDraft] = useState<{ scope: string; draft: RemedyDraft } | undefined>(() =>
    initialRemedyScope && resumeRemedy ? { scope: initialRemedyScope, draft: resumeRemedy.draft } : undefined);
  const remedyTrigger = useRef<HTMLDivElement>(null);
  const remedyScroll = useRef(0);
  useEffect(() => {
    if (!ownerKey) return;
    const controller = new AbortController();
    const start = setTimeout(() => {
      void loadJson(`/api/v1/customer/orders/records/${encodeURIComponent(reference)}`, controller.signal)
        .then((payload) => {
          const tracking = customerOrderTrackingSchema.parse(payload);
          if (tracking.ref !== reference) throw new Error("order_record_mismatch");
          if (!controller.signal.aborted) setRead({ key, tracking });
        }).catch(() => {
          if (!controller.signal.aborted) setRead({ key, tracking: null, offline: !navigator.onLine });
        });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [key, ownerKey, reference]);
  const record = sessionState === "signed-in" && read?.key === key ? read.tracking : undefined;
  const remedyScope = record ? `${orderScope}:${record.logistics}:${record.status}` : null;
  if (record && remedyScope && remedyPanel === remedyScope) {
    const closeRemedy = () => {
      setRemedyPanel(null);
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: remedyScroll.current, behavior: "instant" });
        remedyTrigger.current?.querySelector("button")?.focus({ preventScroll: true });
      });
    };
    const fallback = (failed: boolean) => <main className="mx-auto min-h-dvh max-w-[560px] bg-paper-raised px-4">
      <ReturnHeading lang={lang} title={lang === "ru" ? "Запрос на возврат" : "Дархости баргардонӣ"} onBack={closeRemedy} />
      {failed ? <p role="alert" className="rounded-xl bg-card-surface p-4">{
        lang === "ru" ? "Черновик не удалось открыть." : "Пешнавис бор нашуд."
      }</p> : <ReturnSkeleton label={lang === "ru" ? "Загружаем черновик" : "Пешнавис бор мешавад"} />}
    </main>;
    const draft = remedyDraft?.scope === remedyScope ? remedyDraft.draft : emptyRemedyDraft;
    return <RouteLoadBoundary loading={fallback(false)} failed={fallback(true)}>
      <ReturnRemedyDraft order={record} lang={lang} draft={draft}
        update={(next) => setRemedyDraft({ scope: remedyScope, draft: next })} onBack={closeRemedy}
        onSupport={() => onRemedySupport({ draft, status: record.status, logistics: record.logistics })} />
    </RouteLoadBoundary>;
  }
  if (record?.payment_result && paymentKey === key) return (
    <PaymentResultPanel lang={lang} refNumber={record.ref} result={record.payment_result} onBack={() => setPaymentKey(null)} />
  );
  if (record && handoverKey === key) return <OrderHandoverPanel key={key} lang={lang} order={record} onBack={() => setHandoverKey(null)} />;
  return <main className="shop-buyer-frame shop-tracking-frame mx-auto min-h-dvh max-w-[600px] bg-paper-raised px-4 pb-20">
    <header className="shop-buyer-detail-heading sticky top-0 z-20 -mx-4 flex min-h-[72px] items-center gap-1 bg-paper-raised px-2 pt-[env(safe-area-inset-top)]">
      <IconButton label={t.back} onClick={onBack} className="shop-buyer-back">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
        <span className="hidden lg:inline" aria-hidden="true">{t.back}</span>
      </IconButton>
      <h1 className="min-w-0 break-words text-[22px] font-bold leading-8">{t.title} {record ? record.ref : ""}</h1>
      {sessionState === "signed-in" && <a className="ml-auto grid min-h-11 min-w-11 shrink-0 place-items-center font-semibold text-cinnabar-dark" href={`${lang === "ru" ? "/ru" : ""}/support`} aria-label={t.support} title={t.support}><svg aria-hidden="true" className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}><circle cx="12" cy="12" r="9"/><path strokeLinecap="round" d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3h.01"/></svg></a>}
    </header>
    {sessionState === "guest" ? <Button onClick={onSignIn}>{lang === "ru" ? "Войти" : "Ворид шудан"}</Button>
      : sessionState === "error" ? <Button onClick={onRetrySession}>{t.retry}</Button>
      : record === undefined ? <TrackingSkeleton label={t.loading} />
      : record === null ? <section className="mt-2 min-h-[142px] rounded-2xl bg-card-surface p-4"><p role="alert">{read?.offline ? t.offline : t.unavailable}</p><Button className="mt-3" onClick={() => setAttempt((n) => n + 1)}>{t.retry}</Button></section>
      : <div className="shop-desktop-tracking contents lg:grid">
        <TrackingEvidence key={key} record={record} lang={lang} />
        <TrackingSummary order={record} lang={lang} />
        {record.case_open && onOpenReturns && <Button variant="secondary" className="shop-tracking-action mt-3 w-full"
          onClick={() => onOpenReturns(record.ref)}>{t.viewCases}</Button>}
        {record.payment_result && <Button data-testid="shop-open-payment-result" variant="secondary" className="shop-tracking-action mt-3 min-h-12 w-full"
          onClick={() => setPaymentKey(key)}>{lang === "ru" ? "Результат оплаты" : "Натиҷаи пардохт"}</Button>}
        <TrackingHistory record={record} lang={lang} />
        {["arrived_tj", "ready_for_collection", "delivery_requested", "out_for_delivery", "received"].includes(record.logistics)
          && <Button className="shop-tracking-action mt-4 min-h-12 w-full" onClick={() => setHandoverKey(key)}>{lang === "ru" ? "Информация о получении" : "Тафсилоти қабул"}</Button>}
        {remedyScope && <div ref={remedyTrigger} className="shop-tracking-action mt-3">
          <Button data-testid="shop-open-remedy-draft" variant="secondary" className="min-h-12 w-full"
            onClick={() => { remedyScroll.current = window.scrollY; setRemedyPanel(remedyScope); }}>
            {lang === "ru" ? "Подготовить запрос на возврат" : "Омода кардани дархости баргардонӣ"}
          </Button>
        </div>}
        {recommendations && <div className="contents lg:block lg:col-span-2">{recommendations}</div>}
      </div>}
  </main>;
}

function TrackingSkeleton({ label }: { label: string }) {
  return <section role="status" aria-label={label} className="mt-2 space-y-6 motion-safe:animate-pulse">
    <div aria-hidden="true" className="h-[142px] rounded-2xl bg-card-surface" />
    <div aria-hidden="true" className="h-6 w-2/3 rounded bg-card-surface" />
    <div aria-hidden="true" className="h-12 rounded bg-card-surface" />
    <div aria-hidden="true" className="flex min-h-20 items-center gap-4"><span className="size-20 rounded-xl bg-card-surface" /><span className="h-6 w-1/2 rounded bg-card-surface" /></div>
  </section>;
}

type Tracking = ReturnType<typeof customerOrderTrackingSchema.parse>;
function currentEta(record: Tracking, parcel: Tracking["parcels"][number] | undefined, lang: Lang) {
  return record.logistics === "exception" ? null : localizedDate(parcel?.eta_at ?? null, lang);
}

function TrackingEvidence({ record, lang }: { record: Tracking; lang: Lang }) {
  const t = labels[lang];
  const stages = [t.accepted, t.dispatched, t.arrived] as const;
  const [copy, setCopy] = useState<"none" | "copied" | "manual">("none");
  const checkpoints = record.parcels.flatMap((item) => events(item, t));
  const latest = [...checkpoints].sort((a, b) => b.time - a.time)[0];
  const primary = record.parcels.find((parcel) => Boolean(parcel.tracking_code)) ?? record.parcels[0];
  const trackingCode = primary?.tracking_code;
  const shipmentException = record.logistics === "exception";

  async function copyCode(code: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
      await navigator.clipboard.writeText(code);
      setCopy("copied");
    } catch {
      setCopy("manual");
    }
  }

  return <>
    <section className="mt-2 flex min-h-[142px] flex-col gap-4 rounded-2xl bg-card-surface p-4" aria-label={t.checkpoint}>
      <p className="text-sm font-medium text-ink-secondary">{t.checkpoint}</p>
      {latest ? <ol className="flex flex-wrap gap-2">
        {stages.map((label, index) => checkpoints.some((event) => event.index === index) &&
          <li className="flex min-w-0 items-center gap-1.5 rounded-full bg-paper-raised px-2.5 py-1.5 text-xs font-medium" key={label}><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-jade-ink" />{label}</li>)}
      </ol> : <p className="text-sm">{t.noCheckpoint}</p>}
      <p className="mt-auto text-xs text-ink-secondary">{t.noGps}</p>
    </section>
    <section className="mt-[19px]" aria-label={t.route}>
      <h2 className="text-xl font-bold">{record.case_open && !shipmentException ? t.caseOpen : t.logistics[record.logistics]}</h2>
      {shipmentException && record.case_open && <p className="mt-1 text-sm text-ink-secondary">{t.caseOpen}</p>}
      {latest && <p className="mt-1 text-sm text-ink-secondary">{latest.label} · {localizedDate(latest.value, lang)}</p>}
      <dl className="mt-3 divide-y divide-divider">
        <div className="flex min-h-9 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1 text-sm">
          <dt className="text-ink-secondary">{t.eta}</dt><dd className="font-semibold">{currentEta(record, primary, lang) ?? t.unknown}</dd>
        </div>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 text-sm">
          <dt className="text-ink-secondary">{t.cargo}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-1 font-semibold">
            {trackingCode ? <><code className="select-all break-all font-sans">{trackingCode}</code>
              <button type="button" className="min-h-11 rounded-lg px-2 text-cinnabar-dark" onClick={() => { void copyCode(trackingCode); }}>{t.copy}</button></>
              : <span>{t.missingCode}</span>}
          </dd>
        </div>
      </dl>
      {copy !== "none" && <p role="status" className="text-xs text-ink-secondary">{t[copy]}</p>}

    </section>
  </>;
}

function events(parcel: Tracking["parcels"][number], t: typeof labels[Lang]) {
  const stages = [t.accepted, t.dispatched, t.arrived] as const;
  return [parcel.accepted_at, parcel.dispatched_at, parcel.arrived_at].flatMap((value, index) => {
    const time = value ? Date.parse(value) : NaN;
    if (!Number.isFinite(time) || !value) return [];
    return [{ time, value, label: stages[index] ?? t.accepted, index }];
  });
}
function TrackingHistory({ record, lang }: { record: Tracking; lang: Lang }) {
  const t = labels[lang];
  return record.parcels.length > 0 ? <details className="mt-5 rounded-xl border border-divider px-3">
        <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">{t.route}</summary>
        {record.parcels.map((parcel, i) => (
          <div key={`${parcel.tracking_code ?? ""}:${i}`} className="space-y-1 border-t border-divider py-3 text-sm">
            {parcel.tracking_code && <p className="break-all"><strong>{t.cargo}:</strong> {parcel.tracking_code}</p>}
            {record.parcels.length > 1 && <p>{t.eta}: {currentEta(record, parcel, lang) ?? t.unknown}</p>}
            {events(parcel, t).map((event) => <p key={event.index}>{event.label} · {localizedDate(event.value, lang)}</p>)}
          </div>
        ))}
        {record.has_more_parcels && <p className="pb-3 text-xs text-ink-secondary">{t.moreParcels}</p>}
      </details> : null;
}

function TrackingSummary({ order, lang }: { order: CustomerOrderRecord; lang: Lang }) {
  const t = labels[lang];
  return <section data-testid="order-tracking-facts" className="mt-6 flex min-h-20 min-w-0 items-center gap-4">
    <span aria-hidden="true" className="grid size-20 shrink-0 place-items-center rounded-xl bg-card-surface text-ink-secondary">
      <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10M7 5l9 4"/></svg>
    </span>
    <div className="min-w-0">
      <p className="break-words font-semibold">{lang === "ru" ? order.title_ru : order.title_tj}</p>
      <p className="mt-1 text-sm text-ink-secondary">{order.source === "custom_inquiry" ? t.custom : t.source} · {order.quantity}</p>
      <p className="mt-1 text-sm">{t.paid}: {t.payment[order.payment]}</p>
    </div>
  </section>;
}
