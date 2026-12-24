import { ownerQueueRecordPath } from "./queue-record";
import { useState, type ReactNode } from "react";
import { adminOverviewSchema, type AdminQueueItem, type AdminSection } from "@hsk-ai-shop/shared";
import type { Lang } from "./access/copy";
import { LiveCustomRequestQueue, OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";
import { OrderList } from "./orders/OrderList";

const COPY = {
  tj: {
    title: "Фармоишҳо ва борҳо", carriers: "Феҳристи карго",
    tabs: ["Навбат", "Фаъол", "Дархостҳо", "Таърих"], search: "Рақами вазифа ё дархост",
    searchScope: "Ҷустуҷӯ дар сабтҳои боршуда",
    metrics: ["Санҷиши пардохт", "Харид", "Дар роҳ", "Дар анбор"],
    urgent: "Аввал вазифаҳои таъҷилӣ", columns: ["Рақам / Сабт", "Бахш", "Марҳила", "Қадами баъдӣ"],
    sections: { orders: "Фармоишҳо", products: "Маҳсулот", finance: "Молия", demand: "Таҳлил" },
    reasons: { blocked: "Боздошта шуд", effect_unknown: "Натиҷа номаълум", owner_holding: "Дар дасти соҳиб",
      receipt_pending: "Расид дар баррасӣ", refund_pending: "Баргардонӣ тасдиқ шуд; интиқол сабт нашудааст" },
    receiptMissing: "Далели расид дастрас нест", paymentAction: "Санҷидани пардохт", refundAction: "Кушодани баргардонӣ",
    unavailable: "Маълумот дастрас нест", empty: "Ҳоло вазифаи навбатӣ нест.",
    noMatch: "Дар вазифаҳои боршуда натиҷа нест.", details: "Кушодани бахш", announced: "Боргирӣ…",
    showing: "Вазифаҳои боршуда", noSource: "Барои ин бахш манбаи тасдиқшуда ҳоло пайваст нест.",
  },
  ru: {
    title: "Заказы и грузы", carriers: "Справочник карго",
    tabs: ["Очередь", "Активные", "Запросы", "История"], search: "Номер задачи или запроса",
    searchScope: "Поиск по загруженным записям",
    metrics: ["Проверка оплаты", "Закупка", "В пути", "На складе"],
    urgent: "Сначала срочные задачи", columns: ["Номер / запись", "Раздел", "Этап", "Следующий шаг"],
    sections: { orders: "Заказы", products: "Товары", finance: "Финансы", demand: "Аналитика" },
    reasons: { blocked: "Приостановлена", effect_unknown: "Результат неизвестен", owner_holding: "У владельца",
      receipt_pending: "Квитанция на проверке", refund_pending: "Возврат одобрен; перевод не зарегистрирован" },
    receiptMissing: "Подтверждающий документ недоступен", paymentAction: "Проверить оплату", refundAction: "Открыть возврат",
    unavailable: "Данные недоступны", empty: "Открытых задач сейчас нет.",
    noMatch: "Среди загруженных задач совпадений нет.", details: "Открыть раздел", announced: "Загрузка…",
    showing: "Загруженные задачи", noSource: "Подтверждённый источник для этого раздела ещё не подключён.",
  },
} as const;
const UZ = {
  title: "Буюртмалар", carriers: "Карго маълумотномаси",
  tabs: ["Навбат", "Фаол", "Сўровлар", "Тарих"], search: "Буюртма ёки вазифа рақами",
  searchScope: "Юкланган ёзувлардан қидириш",
  metrics: ["Тўловни текшириш", "Харид", "Йўлда", "Омборда"],
  urgent: "Шошилинч ишлар", columns: ["Рақам / Ёзув", "Бўлим", "Ҳолат", "Кейинги амал"],
  sections: { orders: "Буюртмалар", products: "Товарлар", finance: "Молия", demand: "Таҳлил" },
  reasons: { blocked: "Тўхтатилган", effect_unknown: "Натижа номаълум", owner_holding: "Эгасида",
    receipt_pending: "Квитанция текширувда", refund_pending: "Қайтариш тасдиқланган; ўтказма қайд этилмаган" },
  receiptMissing: "Квитанция далили йўқ", paymentAction: "Тўловни текшириш", refundAction: "Қайтаришни очиш",
  unavailable: "Маълумот йўқ", empty: "Ҳозир навбатда вазифа йўқ.",
  noMatch: "Юкланган вазифалардан топилмади.", details: "Бўлимни очиш", announced: "Юкланяпти…",
  showing: "Юкланган вазифалар", noSource: "Бу бўлим учун тасдиқланган манба ҳали уланмаган.",
} as const;

const sectionPaths: Record<AdminSection, string> = {
  orders: "/admin/quotes", products: "/admin/products", finance: "/admin/finance", demand: "/admin/demand",
};
const metricPaths = ["/admin/payments", "/admin/purchase", "/admin/batches", "/admin/batches"] as const;
const tabs = ["queue", "active", "requests", "history"] as const;
type View = (typeof tabs)[number];
export type AdminOrderView = { tab: View; query: string };

function Jump({ path, navigate, className, children }: { path: string; navigate?: ((path: string) => void) | undefined; className: string; children: ReactNode }) {
  return <a href={path} className={className} onClick={(event) => {
    if (!navigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    navigate(path);
  }}>{children}</a>;
}

function displayDate(createdAt: string, lang: Lang, uzbek = false): string {
  const date = new Date(createdAt);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(uzbek ? "uz-Cyrl-UZ" : lang === "tj" ? "tg-TJ" : "ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date)
    : createdAt;
}

export function matchesOwnerJob(job: AdminQueueItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  const related = [job.order_ref, job.job_id, "case_ref" in job ? job.case_ref : undefined];
  return !needle || [job.target_ref, job.action_id, ...related].some((value) => value?.toLowerCase().includes(needle));
}

export function UnavailableAdminOperations({ lang, label }: { lang: Lang; label: string }) {
  return <section className="rounded-2xl bg-paper-raised px-6 py-5" data-testid="admin-operations-unavailable">
    <h1 className="text-[29px] font-bold leading-[42px]">{label}</h1>
    <p className="mt-4 text-sm text-ink-secondary">{COPY[lang].noSource}</p>
  </section>;
}

export function AdminOrdersWorkspace({ lang, navigate, uzbek = false, view, onView }: {
  lang: Lang;
  navigate?: (path: string) => void;
  uzbek?: boolean;
  view?: AdminOrderView;
  onView?: (view: AdminOrderView) => void;
}) {
  const t = uzbek ? UZ : COPY[lang];
  const state = useOwnerRead("/api/v1/owner/overview", adminOverviewSchema);
  const [local, setLocal] = useState<AdminOrderView>({ tab: "queue", query: "" });
  const selection = view ?? local;
  const { tab, query } = selection;
  const update = onView ?? setLocal;
  const data = state.status === "ready" ? state.data : undefined;
  const finance = data?.sections.find((s) => s.section === "finance");
  const orders = data?.sections.find((s) => s.section === "orders");
  const counts = [finance?.available ? finance.counts.payments_to_confirm ?? null : null,
    ...(["to_purchase", "in_transit", "at_warehouse"] as const).map((key) => orders?.available ? orders.counts[key] ?? null : null)];
  const jobs = data?.queue.items.filter((item) => matchesOwnerJob(item, query)) ?? [];
  const operable = uzbek || tab === "queue" || tab === "requests";
  return <div data-testid="admin-orders-workspace" className="text-ink">
    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-[29px] font-bold leading-[42px]">{t.title}</h1>
      {uzbek ? <Jump path="/admin/quotes" navigate={navigate} className="inline-flex min-h-11 items-center rounded-xl bg-cinnabar-dark px-4 font-semibold">Нарх таклифлари</Jump> :
        <Jump path="/admin/carriers" navigate={navigate} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-5 font-semibold text-paper-raised sm:w-[272px]">{t.carriers}</Jump>}
    </div>
    <div className="mt-7 flex flex-wrap items-center gap-2.5">
      {tabs.map((view, i) => <button key={view} type="button" aria-pressed={tab === view} onClick={() => update({ ...selection, tab: view })} className={`min-h-11 rounded-[10px] px-4 text-sm ${tab === view ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink"}`}>{t.tabs[i]}</button>)}
      <input type="search" aria-label={t.search} title={t.searchScope} disabled={!operable} value={query} onChange={(event) => update({ ...selection, query: event.target.value })} placeholder={t.search} className="min-h-11 w-full rounded-[10px] bg-paper-raised px-3 text-base sm:w-60" />
    </div>
    <div className="mt-6 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
      {t.metrics.map((label, index) => <Jump key={label} path={metricPaths[index] ?? "/admin/queue"} navigate={navigate} className="min-h-[114px] rounded-2xl bg-paper-raised p-[18px] text-sm text-ink-secondary">
        {label}
        {state.status === "loading" ? <span aria-hidden className="mt-3.5 block h-8 w-20 max-w-full animate-pulse rounded-lg bg-card-surface motion-reduce:animate-none" /> : <span className="mt-3.5 block text-[25px] font-bold leading-9 text-ink" title={counts[index] == null ? t.unavailable : undefined}>{counts[index] ?? <><span aria-hidden>—</span><span className="sr-only">{t.unavailable}</span></>}</span>}
      </Jump>)}
    </div>
    <section className="mt-6 min-h-[340px] rounded-2xl bg-paper-raised px-4 pb-4 pt-5" aria-busy={tab === "queue" && state.status === "loading" || undefined}>
      {tab === "queue" ? <>
        <h2 className="px-2 text-[19px] font-bold leading-[27px]">{t.urgent}</h2>
        <div className="mt-[15px]">
          {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={4} uzbek={uzbek} /> : <>
            {jobs.length ? <table className="w-full table-fixed border-separate border-spacing-0 text-left">
              <thead><tr>{t.columns.map((column, index) => <th key={column} scope="col" className={`h-[42px] bg-card-surface px-2 text-xs font-semibold ${index === 1 ? "hidden sm:table-cell" : ""}`}>{column}</th>)}</tr></thead>
              <tbody>{jobs.map((job) => {
                const financeRecord = job.job_id === null;
                const displayRef = job.target_kind === "order" ? job.order_ref ?? job.target_ref : job.target_ref;
                const actionLabel = financeRecord ? job.target_kind === "payment" ? t.paymentAction : t.refundAction : t.details;
                const reasonText = job.blocker_code === "receipt_evidence_unavailable" && financeRecord ? t.receiptMissing : t.reasons[job.reason];
                return <tr key={job.action_id} data-action-id={job.action_id} className="text-sm">
                  <td className="h-20 border-b border-divider px-2 py-2 break-words"><strong>{displayRef}</strong>
                    {financeRecord && job.order_ref !== job.target_ref && <span className="mt-1 block text-xs text-ink-secondary">{job.order_ref}</span>}
                    <time className="mt-1 block text-xs text-ink-secondary" dateTime={job.created_at}>{displayDate(job.created_at, lang, uzbek)}</time></td>
                  <td className="hidden border-b border-divider px-2 sm:table-cell">{t.sections[job.section]}</td>
                  <td className="border-b border-divider px-2 py-2"><span className={`inline-block break-words rounded-full px-2 py-1 text-xs font-semibold ${job.reason === "effect_unknown" ? "bg-cinnabar-soft text-cinnabar-dark" : "bg-gold-soft text-gold-ink"}`}>{reasonText}</span></td>
                  <td className="border-b border-divider px-2"><Jump path={ownerQueueRecordPath(job) ?? sectionPaths[job.section]} navigate={navigate} className="inline-flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark">{actionLabel}</Jump></td>
                </tr>;
              })}</tbody>
            </table> : <p className="px-2 py-5 text-sm text-ink-secondary">{query.trim() ? t.noMatch : t.empty}</p>}
            {state.data.queue.total > state.data.queue.items.length && <p className="mt-3 text-sm text-ink-secondary">{t.showing}: {state.data.queue.items.length} / {state.data.queue.total}</p>}
          </>}
        </div>
      </> : tab === "requests" ? <LiveCustomRequestQueue lang={lang} query={query} uzbek={uzbek} /> : uzbek ? <OrderList view={tab} query={query} lang={lang} navigate={navigate} />
        : <p className="px-2 py-4 text-sm text-ink-secondary">{t.noSource}</p>}
    </section>
  </div>;
}
