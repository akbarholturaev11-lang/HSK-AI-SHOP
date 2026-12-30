import { OwnerWorkTime } from "./OwnerWorkTime";
import { ShopFinanceSummary } from "./ShopFinanceSummary";
import { ShopLedgerEvidence } from "./ShopLedgerEvidence";
import { useCallback, useState, type ReactNode } from "react";
import { ownerLakLakSnapshotSchema, type OwnerLakLakSnapshot } from "@hsk-ai-shop/shared";
import type { Lang } from "../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { AdminBackButton } from "../navigation/BackButton";
import { useNestedAdminReadBack } from "../navigation/nested";

const copy = {
  tj: { title: "Молия", detail: "Хароҷот ва ҳисоббаробаркунӣ", settings: "Танзимоти молия", back: "Молия", periods: ["Ҳафта", "Имрӯз", "Моҳ"], groups: ["Ҳама", "LakLak", "Чин", "Каталоги Чин", "Фармоишӣ"], headline: ["Даромади сабтшуда", "Хароҷот", "Фоидаи соф", "Ҳошияи фоида"], graph: "Сабтҳои бозори LakLak", next: "Амали навбатӣ", evidence: "Далелҳои ҳисоббаробаркунии LakLak", sources: ["Фурӯши умумии сабтшуда", "Баргаштҳои сабтшуда", "Комиссияҳои маълум", "Пардохтҳои сабтшуда"], routes: ["Санҷиши пардохт", "Баргардонидан", "Усулҳои қабули маблағ"], balances: ["Пули дастрас", "Уҳдадориҳои муштариён", "Сармояи захира"], held: "Маълумоти тасдиқшуда дастрас нест.", noSeries: "Маълумоти рӯзона ва даромади эътирофшуда дастрас нест.", scope: "Маблағҳои сабтшудаи як бозор. Ин даромади эътирофшуда, бақияи нақд ё фоидаи мағоза нест.", window: "Ҳафта: 7 рӯзи тақвимӣ; моҳ: аз рӯзи 1. UTC.", noRows: "Дар ин давра ягон сабти молиявии LakLak нест.", missingFees: "Баъзе комиссияҳо ҳанӯз номаълуманд.", sourceAt: "Охирин сабт", metric: "Нишондиҳанда", value: "Маблағ", xl: "Excel" },
  ru: { title: "Финансы", detail: "Расходы и расчёты", settings: "Настройки финансов", back: "Финансы", periods: ["Неделя", "Сегодня", "Месяц"], groups: ["Все", "LakLak", "Китай", "Каталог Китая", "Под заказ"], headline: ["Признанная выручка", "Расходы", "Чистая прибыль", "Маржа"], graph: "Записи маркетплейса LakLak", next: "Следующее действие", evidence: "Записи расчётов LakLak", sources: ["Записанные валовые продажи", "Записанные возвраты", "Известные комиссии", "Записанные выплаты"], routes: ["Сверка оплат", "Возвраты", "Реквизиты приёма"], balances: ["Доступные деньги", "Обязательства перед клиентами", "Вложения в запасы"], held: "Подтверждённых данных нет.", noSeries: "Данные по дням и признанная выручка недоступны.", scope: "Записи одного маркетплейса. Это не признанная выручка, остаток денег или прибыль магазина.", window: "Неделя: 7 календарных дней; месяц: с первого дня. UTC.", noRows: "Нет финансовых записей LakLak за этот период.", missingFees: "Некоторые комиссии ещё неизвестны.", sourceAt: "Последняя запись", metric: "Показатель", value: "Сумма", xl: "Excel" },
} as const;

const UZ = {
  title: "Молия", detail: "LakLak ҳисоб ёзувлари", settings: "Молия созламалари",
  periods: ["7 кун", "Бугун", "Шу ой"], heading: "LakLak", evidence: "Ҳисоб ёзувлари",
  sources: ["Қайд этилган савдо", "Қайд этилган қайтаришлар", "Маълум комиссиялар", "Қайд этилган ҳисоб-китоблар"],
  routes: ["Тўловни текшириш", "Пул қайтариш", "Банк реквизитлари"],
  scope: "Бу LakLak ёзувлари. Улар Shop тушуми, нақд қолдиқ ёки фойда эмас.",
  noRows: "Бу даврда LakLak ёзуви йўқ.", missingFees: "Айрим комиссиялар ҳали маълум эмас.",
  sourceAt: "Охирги ёзув", opened: "Ҳисобни очиш", periodsLabel: "Давр (UTC)",
} as const;

const periods = ["week", "today", "month"] as const;
const paths = ["/admin/payments", "/admin/refunds", "/admin/receiving"];
type Period = typeof periods[number];
function Nav({ path, navigate, children, className }: { path: string; navigate?: ((path: string) => void) | undefined; children: ReactNode; className: string }) {
  return <a href={path} className={className} onClick={(e) => {
    if (!navigate || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); navigate(path);
  }}>{children}</a>;
}
function amounts(data: OwnerLakLakSnapshot) {
  return [data.gross_sales_minor, data.returns_minor, data.known_fees_minor, data.settlements_minor];
}

export function FinanceOverview({ lang, navigate, uzbek = false }: { lang: Lang; navigate?: ((path: string) => void) | undefined; uzbek?: boolean }) {
  const t = copy[lang];
  const [period, setPeriod] = useState<Period>("week");
  const [detail, setDetail] = useState(false);
  const [shopLedger,setShopLedger]=useState(false);
  const close = useCallback(() => {setDetail(false);setShopLedger(false);}, []);
  const frames = useNestedAdminReadBack(uzbek,shopLedger?"shop-ledger":detail?"finance-evidence":"finance-overview",detail||shopLedger?1:0,close);
  const state = useOwnerRead(`/api/v1/owner/marketplace/laklak/summary?period=${period}`, ownerLakLakSnapshotSchema, 12_000);
  const data = state.status === "ready" ? state.data : null;
  const formatted = (n: number | null | undefined) => n == null ? "—" : new Intl.NumberFormat(uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : "tg-TJ", { style: "currency", currency: "TJS", currencyDisplay: "code" }).format(n / 100);
  const panel = "min-w-0 rounded-2xl bg-paper-raised px-6 py-5";
  const value = "mt-3.5 break-words text-[25px] font-bold leading-9";
  const caption = <><p className="mt-3 text-sm text-ink-secondary">{t.scope}</p><p className="mt-1 text-xs text-ink-secondary">{t.window}</p>
    {data?.has_unknown_fee && <p className="mt-2 text-sm font-semibold text-cinnabar-dark">{t.missingFees}</p>}
    {data?.latest_financial_fact_at && <p className="mt-2 text-xs text-ink-secondary">{t.sourceAt}: <time dateTime={data.latest_financial_fact_at}>{new Date(data.latest_financial_fact_at).toLocaleString(lang === "ru" ? "ru-RU" : "tg-TJ", { timeZone: "UTC" })} UTC</time></p>}</>;
  const evidence = state.status !== "ready" ? <div className="mt-4"><OwnerReadMessage lang={lang} state={state} rows={4} /></div>
    : !data?.latest_financial_fact_at ? <p className="mt-4 text-sm text-ink-secondary">{t.noRows}</p>
      : <dl className="mt-4 divide-y divide-divider">{amounts(data).map((n, index) => <div key={t.sources[index]} className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 py-1 text-sm">
        <dt>{t.sources[index]}</dt><dd className="font-semibold tabular-nums">{formatted(n)}</dd>
      </div>)}</dl>;
  if (uzbek) {
    const observed = data?.latest_financial_fact_at;
    const showDate = observed && Number.isFinite(Date.parse(observed));
    const periodControl = <div role="group" aria-label={UZ.periodsLabel} className="flex gap-2 overflow-x-auto" data-admin-no-swipe>
      {periods.map((item, index) => <button type="button" key={item} aria-pressed={item === period} onClick={() => setPeriod(item)}
        className={`min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold ${item === period ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`}>{UZ.periods[index]}</button>)}
    </div>;
    return <div data-testid="finance-overview" ref={frames.bodyRef}>
      {(detail||shopLedger) && <AdminBackButton onBack={frames.back} />}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[29px] font-bold leading-[42px]">{shopLedger?"Ҳисоб дафтари":detail ? UZ.detail : UZ.title}</h1>
        {!detail&&!shopLedger && <Nav navigate={navigate} path="/admin/finance-settings" className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-cinnabar-dark hover:bg-cinnabar-soft">{UZ.settings}</Nav>}
      </header>
      {shopLedger?<ShopLedgerEvidence/>:<>{periodControl}
      <div className={detail ? "mt-4" : "mt-4 grid gap-4 lg:grid-cols-2"}>
        <section data-testid={detail ? "finance-evidence" : "finance-evidence-summary"} className={panel} aria-busy={state.status === "loading" || undefined}>
          <h2 className="text-xl font-bold">{detail ? UZ.evidence : UZ.heading}</h2>
          {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={3} uzbek />
            : !showDate ? <p className="mt-3 text-sm text-ink-secondary" role="status">{UZ.noRows}</p>
              : <dl className="mt-3 divide-y divide-divider">{(data ? amounts(data) : []).map((n, index) => <div key={UZ.sources[index]} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <dt>{UZ.sources[index]}</dt><dd className="font-semibold tabular-nums">{formatted(n)}</dd>
              </div>)}</dl>}
          <p className="mt-3 text-sm text-ink-secondary">{UZ.scope}</p>
          {data?.has_unknown_fee && <p className="mt-2 text-sm text-ink-secondary">{UZ.missingFees}</p>}
          {showDate && <p className="mt-2 text-xs text-ink-secondary">{UZ.sourceAt}: <time dateTime={observed}>{new Date(observed).toLocaleString("uz-Cyrl-UZ", { timeZone: "UTC" })} UTC</time></p>}
          {!detail && showDate && <button type="button" onClick={() => { frames.forward(); setDetail(true); }} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark">{UZ.opened}</button>}
        </section>
        {!detail && <section className={panel}>
          <h2 className="text-xl font-bold">Shop</h2>
          <button type="button" className="mt-2 min-h-11 rounded-lg px-2 font-semibold text-cinnabar-dark" onClick={()=>{frames.forward();setShopLedger(true);}}>Ҳисоб дафтарини очиш</button>
          <div className="mt-2 divide-y divide-divider">{UZ.routes.map((label, index) => <Nav key={label} navigate={navigate} path={paths[index] ?? "/admin/finance"} className="flex min-h-12 items-center justify-between gap-2 py-2 text-sm font-semibold text-cinnabar-dark">{label}<span aria-hidden="true">→</span></Nav>)}</div>
        </section>}
      </div>{!detail && <ShopFinanceSummary period={period} />}{!detail&&<OwnerWorkTime/>}</>}
    </div>;
  }
  return <section data-testid="finance-overview">
    <p className="min-h-5 text-sm leading-5 text-ink-secondary">{detail ? <button onClick={() => setDetail(false)} type="button">{t.back} / LakLak / TJS</button> : `${t.title} / TJS`}</p>
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{detail ? t.detail : t.title}</h1>
      <Nav navigate={navigate} path="/admin/finance-settings" className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]">{t.settings}</Nav>
    </header>
    <div className="mt-[32px] flex min-w-0 items-center gap-2.5 overflow-x-auto">
      {periods.map((item, index) => <button type="button" key={item} aria-pressed={item === period} onClick={() => setPeriod(item)} className={`min-h-10 min-w-[99px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-sm font-medium ${item === period ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`}>{t.periods[index]}</button>)}
      {!detail && [...t.groups, t.xl].map((group) => <button type="button" disabled key={group} title={group === "LakLak" ? t.scope : t.held}
        className={`min-h-10 min-w-[99px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-sm font-medium ${group === "LakLak" ? "bg-cinnabar-soft text-cinnabar-dark" : "bg-paper-raised text-ink-secondary opacity-60"}`}>{group}</button>)}
    </div>
    {detail ? <section data-testid="finance-evidence" className={`${panel} mt-[26px] lg:min-h-[664px]`} aria-busy={state.status === "loading" || undefined}>
      <h2 className="text-[19px] font-bold leading-[27px]">{t.evidence}</h2>
      <div className="mt-[15px] flex h-[42px] items-center justify-between rounded-lg bg-card-surface px-2.5 text-[13px] font-semibold"><span>{t.metric}</span><span>{t.value}</span></div>
      {evidence}{caption}
    </section> : <>
      <div className="mt-[26px] grid grid-cols-2 gap-3.5 lg:grid-cols-4">{t.headline.map((label, i) => <section key={label} className="min-h-[114px] min-w-0 rounded-2xl bg-paper-raised p-[18px]">
        {i === 1 ? <button type="button" className="block min-h-11 w-full text-left" onClick={() => setDetail(true)}><span className="text-sm font-medium text-ink-secondary">{label}</span><span className={`block ${value}`}>—</span></button>
          : <><h2 className="text-sm font-medium leading-5 text-ink-secondary">{label}</h2><p title={t.held} className={value}>—</p></>}
      </section>)}</div>
      <div className="mt-6 grid gap-5 lg:grid-cols-[650fr_404fr]">
        <section data-testid="finance-evidence-summary" className={`${panel} lg:min-h-[330px]`} aria-busy={state.status === "loading" || undefined}>
          <h2 className="text-[19px] font-bold leading-[27px]">{t.graph}</h2>{evidence}{caption}<p className="mt-2 text-xs text-ink-secondary">{t.noSeries}</p>
        </section>
        <section className={`${panel} lg:min-h-[330px]`}><h2 className="text-[19px] font-bold leading-[27px]">{t.next}</h2>
          <div className="mt-4 divide-y divide-divider">{t.routes.map((label, index) => <Nav key={label} navigate={navigate} path={paths[index] ?? "/admin/finance"} className="flex min-h-12 items-center justify-between gap-2 py-2 text-sm font-semibold text-cinnabar-dark">{label}<span aria-hidden="true">→</span></Nav>)}</div>
        </section>
      </div>
      <div className="mt-[22px] grid gap-[18px] sm:grid-cols-3">{t.balances.map((label) => <section className={`${panel} lg:min-h-[174px]`} key={label}><h2 className="font-semibold">{label}</h2><p className={value} title={t.held}>—</p></section>)}</div>
    </>}
  </section>;
}
