import { ProvidePrivateRefundDestination, RequestOrderCancellation } from "./PrivateReturnActions";
import { withCustomerReadDeadline } from "../customerRead";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { customerReturnsSchema, type CustomerReturn, type CustomerReturns } from "@hsk-ai-shop/shared";
import { formatTjs, type Lang } from "../../locales";
import { Button } from "../../ui";
import { ReturnHeading, ReturnSkeleton } from "./ReturnHistoryFrame";

const COPY = {
  tj: {
    title: "Баргардонӣ", active: "Фаъол", history: "Таърих", empty: "Дар ин бахш ҳоло муроҷиат нест.",
    error: "Муроҷиатҳо бор нашуданд.", offline: "Ба интернет пайваст нестед.", loading: "Муроҷиатҳо бор мешаванд",
    retry: "Аз нав кӯшиш кардан", open: "Дидани дархост", details: "Тафсилоти баргардонӣ", request: "Дархости",
    support: "Тамос бо дастгирӣ", needHelp: "Барои муроҷиати нав ба дастгирӣ нависед.",
    reason: "Сабаб", amount: "Маблағи воқеан баргардонидашуда", order: "Фармоиш", more: "50 муроҷиати охирин нишон дода мешаванд.",
    updates: "Раванди дархост", updated: "Навсозии охирин", pending: "Баргардонии маблағ ҳанӯз тасдиқ нашудааст.",
    amountUnknown: "Маблағи баргардонидашуда нишон дода нашудааст.", registered: "Баргардонӣ сабт шудааст",
    state: { active: "Дар ҳоли санҷиш", refunded: "Баргардонида шуд", closed: "Пӯшида шуд", verification_pending: "Баргардонии маблағ дар санҷиш" },
    reasons: { cancel_before_purchase: "Бекоркунӣ пеш аз харид", delay_or_non_delivery: "Таъхир ё нарасидан", defect_or_damaged: "Мол осеб дидааст", wrong_or_missing_item: "Моли нодуруст ё нопурра", other_lawful_remedy: "Сабаби дигар" },
  },
  ru: {
    title: "Возвраты", active: "Активные", history: "История", empty: "В этом разделе пока нет обращений.",
    error: "Не удалось загрузить обращения.", offline: "Нет подключения к интернету.", loading: "Загрузка обращений",
    retry: "Повторить", open: "Посмотреть запрос", details: "Детали возврата", request: "Запрос",
    support: "Связаться с поддержкой", needHelp: "Чтобы создать новое обращение, напишите в поддержку.",
    reason: "Причина", amount: "Фактически возвращено", order: "Заказ", more: "Показаны последние 50 обращений.",
    updates: "Ход обращения", updated: "Последнее обновление", pending: "Возврат денег пока не подтверждён.",
    amountUnknown: "Сумма возврата не указана.", registered: "Возврат зарегистрирован",
    state: { active: "На проверке", refunded: "Возвращено", closed: "Закрыто", verification_pending: "Возврат проверяется" },
    reasons: { cancel_before_purchase: "Отмена до закупки", delay_or_non_delivery: "Задержка или недоставка", defect_or_damaged: "Товар повреждён", wrong_or_missing_item: "Не тот товар или неполный заказ", other_lawful_remedy: "Другая причина" },
  },
} as const;
type Tab = "active" | "history";
type Failure = { kind: "error"; offline: boolean };
type Ready = { kind: "ready"; data: CustomerReturns };
type Copy = typeof COPY[Lang];

export function ReturnHistory({ lang, onSupport, recommendations, onBack, orderRef }: {
  lang: Lang; onSupport: () => void; recommendations?: ReactNode; onBack?: (() => void) | undefined; orderRef?: string | null;
}) {
  const t = COPY[lang];
  const [tab, selectTab] = useState<Tab>("active");
  const [opened, selectCase] = useState<string | null>(null);
  const [cache, setCache] = useState<Partial<Record<Tab, Failure | Ready>>>({});
  const saved = cache[tab];
  const tableLabels = lang === "ru" ? [t.request, "Товар и заказ", "Статус", "Подтверждённая сумма"] : [t.request, "Мол ва фармоиш", "Ҳолат", "Маблағи тасдиқшуда"];
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<Partial<Record<Tab, number>>>({});
  const focusBack = useRef<string | null>(null);

  function switchTab(next: Tab) {
    if (next === tab) return;
    scroll.current[tab] = window.scrollY;
    selectTab(next);
    window.requestAnimationFrame(() => window.scrollTo({ top: scroll.current[next] ?? 0, behavior: "instant" }));
  }
  function openCase(ref: string) {
    scroll.current[tab] = window.scrollY;
    selectCase(ref);
  }
  function backToList() {
    focusBack.current = opened;
    selectCase(null);
  }

  useEffect(() => {
    if (opened !== null) {
      window.scrollTo({ top: 0, behavior: "instant" });
      heading.current?.focus({ preventScroll: true });
    } else if (focusBack.current) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: scroll.current[tab] ?? 0, behavior: "instant" });
      focusBack.current = null;
    }
  }, [opened, tab]);

  useEffect(() => {
    if (saved) return;
    const controller = new AbortController();
    const start = setTimeout(() => {
      void withCustomerReadDeadline(controller.signal, async (signal) => {
          if (!navigator.onLine) throw new Error("offline");
          const query = new URLSearchParams({ tab });
          if (orderRef) query.set("order_ref", orderRef);
          const r = await fetch(`/api/v1/customer/returns?${query}`, { credentials: "same-origin", cache: "no-store", signal });
          if (!r.ok) throw new Error("returns_unavailable");
          return customerReturnsSchema.parse(await r.json());
        }).then((data) => {
          if (!controller.signal.aborted) setCache((prev) => ({ ...prev, [tab]: { kind: "ready", data } }));
        }).catch(() => {
          if (!controller.signal.aborted) setCache((prev) => ({ ...prev, [tab]: { kind: "error", offline: !navigator.onLine } }));
        });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [saved, tab, orderRef]);

  const activeCase = saved?.kind === "ready" ? saved.data.cases.find((item) => item.case_ref === opened) : undefined;
  if (activeCase) return <section data-testid="shop-return-detail" className="flex min-h-[calc(100dvh-6rem)] flex-col">
    <ReturnHeading lang={lang} title={`${t.request} ${activeCase.case_ref}`} heading={heading} onBack={backToList} />
    <ReturnDetail item={activeCase} lang={lang} t={t} onSupport={onSupport} />
  </section>;
  return <section data-testid="shop-return-history">
    {onBack && <ReturnHeading lang={lang} title={t.title} heading={heading} onBack={onBack} />}
    {orderRef && <p className="mb-3 text-sm text-ink-secondary">{t.order}: {orderRef}</p>}
    <nav aria-label={t.title} className="shop-desktop-return-tabs mt-1 grid grid-cols-2 gap-2">
      {(["active", "history"] as const).map((key) => <button type="button" key={key} aria-pressed={tab === key}
        onClick={() => switchTab(key)} className="min-h-11 rounded-full text-[14px] font-semibold">
        <span className={`flex min-h-9 items-center justify-center rounded-full ${tab === key ? "bg-cinnabar-dark text-paper-raised" : "bg-card-surface text-ink"}`}>{t[key]}</span>
      </button>)}
    </nav>
    <div className="mt-[35px]">
      {!saved ? <ReturnSkeleton label={t.loading} /> : saved.kind === "error" ? <div className="min-h-[246px] rounded-2xl bg-card-surface p-4">
        <p role="alert">{saved.offline ? t.offline : t.error}</p>
        <Button className="mt-3" onClick={() => setCache((prev) => { return Object.fromEntries(Object.entries(prev).filter(([key]) => key !== tab)); })}>{t.retry}</Button>
      </div> : saved.data.cases.length > 0 ? <div className="space-y-5">
        <div role="table" aria-label={t.title} className="shop-desktop-returns-table space-y-5">
          <div role="row" className="shop-return-columns sr-only lg:not-sr-only">
            {tableLabels.map((label) => <div role="columnheader" key={label}>{label}</div>)}
          </div>
          {saved.data.cases.map((item) => <ReturnCard key={item.case_ref} lang={lang} item={item} t={t} tab={tab} open={() => openCase(item.case_ref)} />)}
        </div>
        {saved.data.has_more && <p className="text-sm text-ink-secondary">{t.more}</p>}
      </div> : <p className="rounded-2xl bg-card-surface p-4 text-sm text-ink-secondary" role="status">{t.empty}</p>}
    </div>
    {orderRef&&tab==="active"&&<RequestOrderCancellation key={orderRef} ref={orderRef} lang={lang} onSaved={()=>setCache({})}/>}
    {recommendations}
    <p className="mt-8 text-sm text-ink-secondary">{t.needHelp}</p>
    <Button className="mt-2" onClick={onSupport}>{t.support}</Button>
  </section>;
}

function amountShown(item: CustomerReturn) {
  // An unfinished verification cannot be presented as paid even if an older
  // response gave an amount. Other states can include a confirmed partial transfer.
  return item.status === "verification_pending" ? null : item.verified_refund_tjs_minor;
}

function caseState(item: CustomerReturn, t: Copy) {
  return item.status === "refunded" && amountShown(item) === null ? t.registered : t.state[item.status];
}

function ProductSummary({ item, lang, caption }: { item: CustomerReturn; lang: Lang; caption: string }) {
  return <div className="flex min-h-20 items-center gap-4">
    <span aria-hidden="true" className="grid size-20 shrink-0 place-items-center rounded-xl bg-card-surface text-ink-secondary">
      <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth={1.5}><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10M7 5l9 4"/></svg>
    </span>
    <div className="min-w-0"><p className="break-words font-semibold">{lang === "ru" ? item.title_ru : item.title_tj}</p>
      <p className="mt-1 break-words text-sm text-ink-secondary">{caption}</p></div>
  </div>;
}

function ReturnCard({ lang, item, t, tab, open }: { lang: Lang; item: CustomerReturn; t: Copy; tab: Tab; open: () => void }) {
  const amount = amountShown(item);
  return <article role="row" className="shop-return-row min-w-0 border-b border-divider pb-4 last:border-0">
    <div className="shop-return-row-identities flex flex-wrap justify-between gap-2 text-[15px] font-semibold leading-[22px]">
      <span role="cell" className="shop-return-row-ref min-w-0 break-all">{item.case_ref}<span className="lg:hidden"> · {item.order_ref}</span></span>
      <span aria-hidden="true" className={`lg:hidden ${item.status === "refunded" && amount !== null ? "text-jade-ink" : "text-ink-secondary"}`}>{caseState(item, t)}</span>
    </div>
    <div role="cell" className="shop-return-row-item mt-4">
      <ProductSummary item={item} lang={lang} caption={`${lang === "ru" ? "Количество" : "Миқдор"}: ${item.quantity}`} />
      <span className="hidden break-all text-sm text-ink-secondary lg:inline">{t.order} {item.order_ref}</span>
      {tab === "active" ? <p className="shop-return-row-reason mt-3 min-h-[34px] rounded-lg bg-card-surface px-3 py-2 text-sm text-ink-secondary">{t.reason} · {t.reasons[item.reason]}</p> : null}
    </div>
    <span role="cell" className={`shop-return-row-state sr-only lg:not-sr-only ${item.status === "refunded" && amount !== null ? "text-jade-ink" : "text-ink-secondary"}`}>{caseState(item, t)}</span>
    <div role="cell" className="shop-return-row-amount">
      {amount !== null ? <p className="mt-5 flex flex-wrap justify-between gap-2 border-t border-divider pt-3 text-[15px]">
        <span className="lg:sr-only">{t.amount}</span><strong className="text-jade-ink">+{formatTjs(amount)}</strong>
      </p> : <span className="hidden lg:inline"><span aria-hidden="true">—</span><span className="sr-only">{t.amountUnknown}</span></span>}
      <Button className="shop-return-open mt-6 min-h-12 w-full rounded-xl" variant={tab === "active" ? "primary" : "secondary"} onClick={open}>
        {tab === "active" ? t.open : t.details}
      </Button>
    </div>
  </article>;
}

function ReturnDetail({ item, lang, t, onSupport }: { item: CustomerReturn; lang: Lang; t: Copy; onSupport: () => void }) {
  const confirmed = item.status === "refunded" && amountShown(item) !== null;
  const amount = amountShown(item);
  const when = displayDate(item.updated_at, lang);
  return <div className="shop-desktop-return-detail contents lg:grid">
    <div className={`mt-[18px] min-h-[108px] rounded-2xl p-4 ${confirmed ? "bg-jade-soft" : "bg-card-surface"}`}>
      <p className={`text-[17px] font-semibold ${confirmed ? "text-jade-ink" : "text-ink"}`}>{caseState(item, t)}</p>
      {amount !== null ? <p className="mt-1 text-sm">{t.amount}: <strong>{formatTjs(amount)}</strong></p>
        : item.status !== "closed" && <p className="mt-1 text-sm text-ink-secondary">{item.status === "refunded" ? t.amountUnknown : t.pending}</p>}
    </div>
    <div className="mt-[18px]"><ProductSummary item={item} lang={lang} caption={`${t.order} ${item.order_ref} · ${item.quantity}`} /></div>
    <dl className="mt-6 border-y border-divider py-3 text-[15px]">
      <div className="flex flex-wrap justify-between gap-2"><dt className="text-ink-secondary">{t.reason}</dt><dd className="font-semibold">{t.reasons[item.reason]}</dd></div>
    </dl>
    <section className="shop-return-detail-updates mt-12">
      <h2 className="text-xl font-bold">{t.updates}</h2>
      <div className="mt-5 border-l-2 border-divider pl-4">
        <p className="font-semibold">{caseState(item, t)}</p>
        {when && <p className="mt-1 text-sm text-ink-secondary">{t.updated}: {when}</p>}
      </div>
    </section>
    {item.status==="active"&&item.reason==="cancel_before_purchase"&&<ProvidePrivateRefundDestination caseRef={item.case_ref} lang={lang}/>}
    <div className="mt-auto pt-10"><Button className="w-full min-h-12 rounded-xl" variant="primary" onClick={onSupport}>{t.support}</Button></div>
  </div>;
}

function displayDate(value: string, lang: Lang) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat(lang === "ru" ? "ru-RU" : "tg-TJ", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dushanbe" }).format(timestamp)
    : null;
}
