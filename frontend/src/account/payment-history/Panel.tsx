import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Lang } from "../../locales";
import { DUSHANBE_TZ, formatDushanbeTime } from "../../locales/dushanbe-time";
import { statusVectors } from "./vectors";
import { defaultPaymentFetch, readPaymentHistory, type HistoryPage, type HistoryTransaction, type PaymentHistoryFilter } from "./api";

const COPY = {
  tj: {
    all: "Ҳама", payments: "Пардохт", refunds: "Бозпас", payment: "Пардохт", refund: "Баргардонӣ",
    verified_refund: "Анҷом ёфт", exact: "Тасдиқ шуд", partial_shortfall: "Қисман расид",
    excess_overpaid: "Маблағи зиёдатӣ тасдиқ шуд", late_preserved: "Маблағ дер расид",
    paymentTitle: "Маълумоти пардохт", refundTitle: "Баргардонии маблағ",
    paid: "Пардохт тасдиқ шуд", refunded: "Маблағ баргашт",
    order: "Фармоиш", reference: "Амалиёт", withheld: "Намоиш дода намешавад",
    privateDetail: "Маълумоти бонкӣ ва расидҳои хусусӣ дар ин саҳифа нишон дода намешаванд.",
    ledgerScope: "Танҳо амалиёти тасдиқшудаи SHOP. Хариди LakLak дар LakLak нишон дода мешавад.",
    loading: "Боргирии пардохтҳо…", error: "Таърихи пардохтҳо бор нашуд.", retry: "Боз кӯшиш кунед",
    empty: "Дар ин бахш амалиёти тасдиқшуда нест.", back: "Бозгашт", help: "Кумак",
    openOrder: "Дидани фармоиш", openReturns: "Таърихи баргардонӣ", more: "Бештар нишон диҳед",
  },
  ru: {
    all: "Все", payments: "Платежи", refunds: "Возвраты", payment: "Платёж", refund: "Возврат",
    verified_refund: "Завершён", exact: "Подтверждён", partial_shortfall: "Получен частично",
    excess_overpaid: "Переплата подтверждена", late_preserved: "Получен с опозданием",
    paymentTitle: "Сведения о платеже", refundTitle: "Возврат средств",
    paid: "Платёж подтверждён", refunded: "Средства возвращены",
    order: "Заказ", reference: "Операция", withheld: "Не показывается",
    privateDetail: "Банковские данные и закрытые подтверждения не показываются на этой странице.",
    ledgerScope: "Только подтверждённые операции SHOP. Покупки LakLak отображаются в LakLak.",
    loading: "Загрузка платежей…", error: "Не удалось загрузить историю платежей.", retry: "Повторить",
    empty: "Подтверждённых операций в этом разделе нет.", back: "Назад", help: "Поддержка",
    openOrder: "Открыть заказ", openReturns: "История возвратов", more: "Показать ещё",
  },
} as const;
const FILTERS = ["all", "payments", "refunds"] as const;

type HistoryState =
  | { kind: "loading" | "error" }
  | { kind: "ready"; page: HistoryPage; loadingMore: boolean; moreFailed: boolean };

export function displayedAmount(transaction: HistoryTransaction, lang: Lang): string {
  const minor = BigInt(transaction.amount_minor);
  const nf = new Intl.NumberFormat(lang === "ru" ? "ru" : "tg");
  const whole = nf.format(minor / 100n);
  const remainder = minor % 100n;
  const separator = nf.formatToParts(1.1).find((part) => part.type === "decimal")?.value ?? ".";
  const amount = remainder === 0n ? whole : whole + separator + remainder.toString().padStart(2, "0");
  return (transaction.kind === "payment" ? "−" : "+") + amount + " " + transaction.currency;
}

function kindColour(transaction: HistoryTransaction): string {
  return transaction.kind === "refund" ? "text-jade-ink" : "text-ink";
}

export function PaymentHistoryPanel({ lang, onHelp, onOpenOrder, onOpenReturns, recommendations, fetcher = defaultPaymentFetch }: {
  lang: Lang;
  onHelp: () => void;
  onOpenOrder: (ref: string) => void;
  onOpenReturns: () => void;
  fetcher?: typeof fetch;
  recommendations?: ReactNode;
}) {
  const [filter, setFilter] = useState<PaymentHistoryFilter>("all");
  const [revision, bump] = useState(0);
  const [detail, setDetail] = useState<HistoryTransaction>();
  const [result, setResult] = useState<{ filter: PaymentHistoryFilter; revision: number; state: HistoryState }>();
  const pageCache = useRef(new Map<PaymentHistoryFilter, HistoryPage>());
  const peek = pageCache.current;
  const loadMoreAbort = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    const cache = peek.get(filter);
    if (cache) return () => { loadMoreAbort.current?.abort(); loadMoreAbort.current = null; };
    const timer = setTimeout(() => {
      if (live) setResult({ filter, revision, state: { kind: "error" } });
      controller.abort();
    }, 5000);
    const start = setTimeout(() => { void readPaymentHistory(filter, null, controller.signal, fetcher).then((page) => {
      if (!live || controller.signal.aborted) return;
      peek.set(filter, page);
      setResult({ filter, revision, state: { kind: "ready", page, loadingMore: false, moreFailed: false } });
    }).catch(() => { if (live) setResult({ filter, revision, state: { kind: "error" } }); }).finally(() => clearTimeout(timer)); }, 0);
    return () => { live = false; clearTimeout(start); clearTimeout(timer); controller.abort(); loadMoreAbort.current?.abort(); loadMoreAbort.current = null; };
  }, [filter, revision, fetcher, peek]);
  const current = result?.filter === filter && result.revision === revision ? result.state : null;
  const cached = peek.get(filter);
  const state: HistoryState = current ?? (cached ?
    { kind: "ready", page: cached, moreFailed: false, loadingMore: false } : { kind: "loading" });

  function more() {
    if (state.kind !== "ready" || state.page.next === null || loadMoreAbort.current) return;
    const controller = new AbortController();
    loadMoreAbort.current = controller;
    const timer = setTimeout(() => {
      if (loadMoreAbort.current === controller) {
        loadMoreAbort.current = null;
        setResult({ filter, revision, state: { ...state, loadingMore: false, moreFailed: true } });
      }
      controller.abort();
    }, 5000);
    setResult({ filter, revision, state: { ...state, loadingMore: true, moreFailed: false } });
    void readPaymentHistory(filter, state.page.next, controller.signal, fetcher).then((fetched) => {
      if (loadMoreAbort.current !== controller || controller.signal.aborted) return;
      const known = new Set(state.page.items.map((row) => row.id));
      const page = { ...fetched, items: [...state.page.items, ...fetched.items.filter((row) => !known.has(row.id))] };
      peek.set(filter, page);
      setResult({ filter, revision, state: { kind: "ready", page, loadingMore: false, moreFailed: false } });
    }).catch(() => {
      if (loadMoreAbort.current === controller) setResult({ filter, revision, state: { ...state, loadingMore: false, moreFailed: true } });
    }).finally(() => {
      clearTimeout(timer);
      if (loadMoreAbort.current === controller) loadMoreAbort.current = null;
    });
  }

  return detail ? <PaymentHistoryDetail lang={lang} transaction={detail} onBack={() => setDetail(undefined)}
    onHelp={onHelp} onOpenOrder={onOpenOrder} onOpenReturns={onOpenReturns} /> :
    <><PaymentHistoryContent lang={lang} filter={filter} state={state} onFilter={(next) => {
      loadMoreAbort.current?.abort(); loadMoreAbort.current = null; setFilter(next);
    }} onOpen={setDetail} onMore={more} onRetry={() => { peek.delete(filter); bump((x) => x + 1); }} />{recommendations}</>;
}

export function PaymentHistoryContent({ lang, filter, state, onFilter, onOpen, onMore, onRetry }: {
  lang: Lang; filter: PaymentHistoryFilter; state: HistoryState; onFilter: (filter: PaymentHistoryFilter) => void;
  onOpen: (movement: HistoryTransaction) => void; onMore: () => void; onRetry: () => void;
}) {
  const t = COPY[lang];
  const locale = lang === "ru" ? "ru-RU" : ["tg-TJ", "en-GB"];
  const month = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: DUSHANBE_TZ });
  const day = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: DUSHANBE_TZ });
  const groups = new Map<string, HistoryTransaction[]>();
  if (state.kind === "ready") for (const row of state.page.items) {
    const key = month.format(new Date(row.occurred_at));
    const group = groups.get(key);
    if (group) group.push(row); else groups.set(key, [row]);
  }
  return <section data-payment-history={state.kind} className="pt-2" aria-busy={state.kind === "loading"}>
    <div className="grid grid-cols-3 gap-2" role="group">
      {FILTERS.map((name) => <button key={name} type="button" aria-pressed={filter === name} onClick={() => onFilter(name)}
        className="grid min-h-11 place-items-center">
        <span className={filter === name ? "grid min-h-9 w-full place-items-center rounded-full bg-cinnabar-dark px-1 text-sm font-medium text-paper-raised" :
          "grid min-h-9 w-full place-items-center rounded-full bg-card-surface px-1 text-sm font-medium text-ink"}>{t[name]}</span>
      </button>)}
    </div>
    {state.kind === "loading" && <div role="status" className="mt-9 space-y-4"><span className="sr-only">{t.loading}</span>
      {[1, 2].map((key) => <div key={key} aria-hidden="true" className="h-[78px] rounded-md bg-card-surface" />)}</div>}
    {state.kind === "error" && <div role="status" className="mt-9 rounded-md bg-card-surface p-4 text-sm">{t.error}
      <button type="button" onClick={onRetry} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></div>}
    {state.kind === "ready" && <div className="mt-9">
      {groups.size === 0 && <p role="status" className="rounded-md bg-card-surface p-4 text-sm text-ink-secondary">{t.empty}</p>}
      {[...groups].map(([key, items]) => <section key={key} className="mb-5">
        <h2 className="mb-3 text-[17px] font-semibold capitalize">{key}</h2>
        <ul className="grid gap-3">
          {items.map((row) => <li key={row.id}>
            <button type="button" onClick={() => onOpen(row)} className="flex min-h-[78px] w-full items-center justify-between gap-2 rounded-md border border-divider p-3 text-left hover:bg-card-surface">
              <span className="min-w-0 break-words">
                <strong className="block text-[15px] font-semibold">{t[row.kind]} · №{row.order_ref}</strong>
                <span className="block text-xs text-ink-secondary"><time dateTime={row.occurred_at}>{day.format(new Date(row.occurred_at))}</time> · {t[row.status]}</span>
              </span>
              <strong className={`shrink-0 whitespace-nowrap text-[16px] font-semibold tabular-nums ${kindColour(row)}`}>{displayedAmount(row, lang)}</strong>
            </button>
          </li>)}
        </ul>
      </section>)}
      {state.page.next && <button type="button" onClick={onMore} disabled={state.loadingMore} className="min-h-11 w-full rounded-md border border-divider text-sm">
        {state.loadingMore ? t.loading : state.moreFailed ? t.retry : t.more}</button>}
      <p className="mt-3 text-xs text-ink-secondary">{t.ledgerScope}</p>
    </div>}
  </section>;
}

export function PaymentHistoryDetail({ lang, transaction, onBack, onHelp, onOpenOrder, onOpenReturns }: {
  lang: Lang; transaction: HistoryTransaction; onBack: () => void; onHelp: () => void;
  onOpenOrder: (ref: string) => void; onOpenReturns: () => void;
}) {
  const t = COPY[lang];
  const outgoing = transaction.kind === "refund";
  const vector = outgoing ? statusVectors.undo : statusVectors.check;
  const date = formatDushanbeTime(transaction.occurred_at, lang);
  return <section data-payment-history-detail={transaction.kind} className="pt-2">
    <header className="shop-buyer-detail-heading flex items-center gap-2">
      <button type="button" className="shop-buyer-back grid size-11 place-items-center rounded-md border border-divider" aria-label={t.back} onClick={onBack}><span aria-hidden="true">‹</span><span aria-hidden="true" className="hidden lg:inline">{t.back}</span></button>
      <h1 className="hidden text-lg font-semibold lg:block">{outgoing ? t.refundTitle : t.paymentTitle}</h1>
      <h2 className="text-lg font-semibold lg:hidden">{outgoing ? t.refundTitle : t.paymentTitle}</h2>
    </header>
    <div className="mt-6 text-center">
      <span className={outgoing ? "mx-auto grid size-[72px] place-items-center rounded-full bg-jade-soft text-jade-ink" :
        "mx-auto grid size-[72px] place-items-center rounded-full bg-cinnabar-soft text-cinnabar-dark"}>
        <svg viewBox={vector.viewBox} className="size-9" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          {vector.paths.map((path) => <path key={path.d} d={path.d} strokeWidth={path.width} />)}
        </svg>
      </span>
      <h3 className="mt-5 text-[24px] font-semibold">{outgoing ? t.refunded : transaction.status === "exact" ? t.paid : t[transaction.status]}</h3>
      <time className="mt-2 block text-sm text-ink-secondary" dateTime={transaction.occurred_at}>{`${date} (Душанбе)`}</time>
      <p className={`mt-5 text-[34px] font-semibold tabular-nums ${kindColour(transaction)}`}>{displayedAmount(transaction, lang)}</p>
    </div>
    <dl className="mt-8 space-y-5 border-t border-divider pt-6 text-sm">
      <div className="flex justify-between gap-4"><dt>{t.order}</dt><dd className="font-medium">№{transaction.order_ref}</dd></div>
      <div className="flex justify-between gap-4"><dt>{t.reference}</dt><dd className="text-ink-secondary">{t.withheld}</dd></div>
    </dl>
    <p className="mt-5 text-sm text-ink-secondary">{t.privateDetail}</p>
    <button type="button" onClick={onHelp} className="mt-8 min-h-11 w-full text-cinnabar-dark">{t.help}</button>
    <button type="button" onClick={outgoing ? onOpenReturns : () => onOpenOrder(transaction.order_ref)}
      className="min-h-12 w-full rounded-md bg-cinnabar-dark px-3 text-paper-raised">{outgoing ? t.openReturns : t.openOrder}</button>
  </section>;
}
