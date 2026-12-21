import { ReviewedComplementary } from "./ReviewedComplementary";
import { useState, type ReactNode } from "react";
import type { Lang } from "../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { DEMAND_COPY } from "./i18n";
import { demandReadPath, demandReadSchema, demandWindow, periods, type DemandPeriod } from "./demandRead";

const strings = {
  tj: {
    nav: "Таҳлил", title: "Талабот ва тавсияҳо", rules: "Қоидаҳои тавсия", results: "Натиҷаҳои таҳлил",
    periods: ["Имрӯз", "Ҳафта", "Моҳ"], sources: ["Ҳамаи манбаъҳо", "Ҷустуҷӯ", "LakLak"],
    metrics: ["Меҳмонони нодир", "Фурӯши тасдиқшуда", "Фармоиш / меҳмон", "Дархостҳои нарх"],
    daily: "Меҳмонон аз рӯи рӯз", next: "Амали навбатӣ", trend: "Маълумоти меҳмонони нодир ва тақсимоти рӯзона дастрас нест.",
    empty: "Дар ин давра ягон рӯйдоди сабтшуда нест.", unknown: "Маълумоти тасдиқшуда дастрас нест.",
    rows: "Талабот аз рӯи маҳсулот", columns: ["Мол", "Боздид", "Гузариш", "Дархост", "Фурӯш", "Сигнал"],
    cards: ["Тавсияҳо", "Гузариш ба LakLak", "Манбаи воридшавӣ"], details: "Тафсилот", external: "Гузаришҳои берунӣ",
    footer: "Равзанаи UTC. Фурӯш аз рӯи шартномаи боэътибор ҳисоб мешавад; гузариш ба бозори берунӣ фурӯш нест.",
    tabs: ["Шартҳо", "Манбаъ", "Далел", "Намоиш дода нашуд"], fit: "Ҷойгиршавӣ ва мувофиқат", reason: "Сабаби интихоб",
    local: "Танҳо маҳсулоти марбут, мувофиқ ва дар захира", source: "Маълумоти каталоги SHOP", evidence: "Далели кофӣ лозим аст",
    held: "Бе далели кофӣ маҳсулот нишон дода намешавад.", parent: "Пайвастшавӣ ба HSK AI", phase: "P7 — ҳанӯз дастрас нест",
    privacy: "Таърихи шахсии дарсҳо ба SHOP намегузарад.", live: "Натиҷаи санҷиши намоиш ва тозагии манбаъ тасдиқ нашудаанд.",
    stock: "Хавфи камбуди захира",
  },
  ru: {
    nav: "Аналитика", title: "Спрос и рекомендации", rules: "Правила рекомендаций", results: "Результаты аналитики",
    periods: ["Сегодня", "Неделя", "Месяц"], sources: ["Все источники", "Поиск", "LakLak"],
    metrics: ["Уникальные посетители", "Подтверждённые продажи", "Заказы / посетители", "Запросы цены"],
    daily: "Посетители по дням", next: "Следующее действие", trend: "Данные об уникальных посетителях и разбивка по дням недоступны.",
    empty: "За этот период нет зарегистрированных событий.", unknown: "Подтверждённых данных нет.",
    rows: "Спрос по товарам", columns: ["Товар", "Просмотры", "Переходы", "Запросы", "Продажи", "Сигнал"],
    cards: ["Рекомендации", "Переходы в LakLak", "Источник посещения"], details: "Подробнее", external: "Внешние переходы",
    footer: "Период в UTC. Продажа учитывается по действующему договору; переход на внешний маркетплейс не является продажей.",
    tabs: ["Условия", "Источник", "Доказательства", "Не показано"], fit: "Размещение и соответствие", reason: "Причина выбора",
    local: "Только подходящие связанные товары в наличии", source: "Данные каталога SHOP", evidence: "Нужны достаточные подтверждения",
    held: "Без достаточных подтверждений товар не показывается.", parent: "Связь с HSK AI", phase: "P7 — пока недоступно",
    privacy: "Личная история уроков не передаётся в SHOP.", live: "Результат показа и свежесть источника не подтверждены.",
    stock: "Риск нехватки запасов",
  },
} as const;

const UZ = {
  title: "Таҳлил", rules: "Тавсия қоидалари", results: "Таҳлил", nav: "Таҳлил",
  periods: ["Бугун", "7 кун", "Шу ой"], metrics: ["Ташрифлар", "Товар кўрилишлари", "Нарх сўровлари", "Тасдиқланган савдо"],
  rows: "Товар бўйича талаб", columns: ["Товар", "Кўриш", "Ўтиш", "Сўров", "Савдо", "Белги"],
  empty: "Бу даврда қайд этилган ҳодиса йўқ.", unknown: "Бу давр маълумоти тасдиқланмади.",
  external: "Ташқи ҳаволага ўтиш", qr: "QR сканлари", coverage: "Маълумот чегараси",
  footer: "Давр UTC бўйича. Ташқи ҳаволага ўтиш савдо ҳисобланмайди. Ташрифлар ноёб одамлар сони эмас.",
  search: "Қидирув манбаси ёки товар қолдиғи бу маълумотдан аниқланмайди.",
  tabs: ["Шартлар", "Манба", "Далил", "Кўрсатилмайди"], fit: "Мослик", reason: "Ҳолат",
  local: "Мавжуд, мос ва қолдиғи бор товарлар кўрсатилади.", source: "Shop каталоги", evidence: "Тасдиқланган далил керак.",
  held: "Далил бўлмаса, тавсия кўрсатилмайди.", parent: "HSK AI билан уланиш",
  phase: "P7 ўчирилган", privacy: "Дарсларнинг шахсий тарихи Shop’га узатилмайди.",
  live: "Кўрсатиш натижаси ва манбанинг янгилиги тасдиқланмаган.",
  signals: { weak_single_view: "Бир марта кўрилган", intermediate_repeated_interest: "Қайта қизиқиш", strong_intent: "Кучли қизиқиш", observed_demand: "Қайд этилган талаб" },
} as const;

type Navigate = ((path: string) => void) | undefined;
const card = "min-w-0 rounded-2xl bg-paper-raised px-6 py-5";
const chip = "min-h-10 min-w-[99px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-sm font-medium";
const title = "text-[19px] font-bold leading-[27px]";
function Link({ path, navigate, children, className }: { path: string; navigate?: Navigate; children: ReactNode; className: string }) {
  return <a href={path} className={className} onClick={(e) => {
    if (!navigate || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); navigate(path);
  }}>{children}</a>;
}
function Heading({ lang, rules, navigate, uzbek = false, hasContextBack = false }: { lang: Lang; rules?: boolean; navigate?: Navigate; uzbek?: boolean; hasContextBack?: boolean }) {
  const t = uzbek ? UZ : strings[lang];
  return <>
    {!uzbek && <p className="min-h-5 text-sm leading-5 text-ink-secondary">{rules ? `${t.nav} / ${t.rules}` : t.nav}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{rules ? t.rules : t.title}</h1>
      {!(rules && hasContextBack) && <Link path={rules ? "/admin/demand" : "/admin/demand/rules"} navigate={navigate} className={uzbek ? "inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-cinnabar-dark hover:bg-cinnabar-soft" : "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]"}>{rules ? t.results : t.rules}</Link>}
    </header>
  </>;
}

export function DemandOverview({ lang, navigate, uzbek = false, period: fromOwner, onPeriod }: {
  lang: Lang; navigate?: Navigate; uzbek?: boolean; period?: DemandPeriod | undefined; onPeriod?: ((period: DemandPeriod) => void) | undefined;
}) {
  const t = strings[lang], labels = DEMAND_COPY[lang === "tj" ? "tg" : "ru"];
  const [localPeriod, setLocalPeriod] = useState<DemandPeriod>("week");
  const period = fromOwner ?? localPeriod;
  const setPeriod = onPeriod ?? setLocalPeriod;
  const [now] = useState(() => new Date());
  const window = demandWindow(period, now);
  const state = useOwnerRead(demandReadPath(window), demandReadSchema, 8_000);
  const data = state.status === "ready" && state.data.periodStart === window.periodStart && state.data.periodEnd === window.periodEnd ? state.data : null;
  const measured = data && (data.products.length > 0 || Object.values(data.funnel).some(Boolean));
  const num = new Intl.NumberFormat(uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : "tg-TJ");
  const metricValues = [undefined, measured ? data.funnel.verifiedSales : undefined, undefined, measured ? data.funnel.requestsCreated : undefined];
  if (uzbek) {
    const metrics = measured ? [data.funnel.visits, data.funnel.productViews, data.funnel.requestsCreated, data.funnel.verifiedSales] : [];
    return <section data-testid="demand-overview">
      <Heading lang={lang} navigate={navigate} uzbek />
      <div role="group" aria-label="Давр (UTC)" className="mt-4 flex gap-2 overflow-x-auto" data-admin-no-swipe>
        {periods.map((item, i) => <button type="button" key={item} aria-pressed={period === item}
          className={`${chip} ${period === item ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`} onClick={() => setPeriod(item)}>{UZ.periods[i]}</button>)}
      </div>
      {state.status !== "ready" ? <div className={`mt-4 ${card}`}><OwnerReadMessage lang={lang} state={state} rows={3} uzbek /></div>
        : !data || !measured ? <p role="status" className={`mt-4 ${card}`}>{data ? UZ.empty : UZ.unknown}</p>
          : <div data-testid="demand-metrics" className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {metrics.map((value, i) => <section key={i} className={card}>
              <h2 className="text-sm text-ink-secondary">{UZ.metrics[i]}</h2>
              <p className="mt-2 text-2xl font-bold tabular-nums">{num.format(value)}</p>
            </section>)}
          </div>}
      {measured && <section className={`mt-4 ${card}`} data-testid="demand-products">
        <h2 className={title}>{UZ.rows}</h2>
        {data.products.length === 0 ? <p className="mt-3 text-sm text-ink-secondary">{UZ.empty}</p> : <div tabIndex={0} role="region" aria-label={UZ.rows} className="mt-3 max-w-full overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm"><thead className="bg-card-surface"><tr>{UZ.columns.map(c => <th key={c} scope="col" className="p-3">{c}</th>)}</tr></thead>
            <tbody className="divide-y divide-divider">{data.products.map(p => <tr key={p.productId}>
              <th scope="row" className="max-w-[160px] break-all p-3 font-semibold">{p.productId}</th>
              {[p.views, p.externalClicks, p.requestsCreated, p.verifiedSales].map((v, i) => <td className="p-3 tabular-nums" key={i}>{num.format(v)}</td>)}
              <td className="p-3">{UZ.signals[p.signalTier]}</td>
            </tr>)}</tbody></table>
        </div>}
      </section>}
      <section className={`mt-4 ${card}`}>
        <h2 className={title}>{UZ.coverage}</h2>
        {measured && <dl className="mt-2 divide-y divide-divider">{[[UZ.external, data.funnel.externalClicks], [UZ.qr, data.funnel.qrScans]].map(([label, value]) =>
          <div key={label} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><dt>{label}</dt><dd className="font-semibold">{num.format(Number(value))}</dd></div>)}</dl>}
        <p className="mt-2 text-sm text-ink-secondary">{UZ.footer}</p>
        <p className="mt-1 text-sm text-ink-secondary">{UZ.search}</p>
      </section>
    </section>;
  }
  return <section data-testid="demand-overview">
    <Heading lang={lang} navigate={navigate} />
    <div className="mt-8 flex min-w-0 items-center gap-2.5 overflow-x-auto">
      {periods.map((item, i) => <button type="button" key={item} aria-pressed={period === item} className={`${chip} ${period === item ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`} onClick={() => setPeriod(item)}>{t.periods[i]}</button>)}
      {t.sources.map((label, i) => <button key={label} type="button" disabled aria-pressed={i === 0} title={i === 0 ? undefined : t.unknown} className={`${chip} ${i === 0 ? "bg-cinnabar-soft text-cinnabar-dark" : "bg-paper-raised text-ink-secondary opacity-60"}`}>{label}</button>)}
    </div>
    <div className="mt-[26px] grid grid-cols-2 gap-3.5 lg:grid-cols-4" data-testid="demand-metrics" aria-busy={state.status === "loading" || undefined}>
      {t.metrics.map((label, i) => <section key={label} className="min-h-[114px] min-w-0 rounded-2xl bg-paper-raised p-[18px]">
        <h2 className="text-sm font-medium leading-5 text-ink-secondary">{label}</h2>
        <p className="mt-3.5 text-[25px] font-bold leading-9 tabular-nums" title={metricValues[i] == null ? t.unknown : undefined}>{metricValues[i] == null ? "—" : num.format(metricValues[i])}</p>
      </section>)}
    </div>
    <div className="mt-6 grid gap-5 lg:grid-cols-[650fr_404fr]">
      <section className={`${card} lg:min-h-[330px]`} aria-busy={state.status === "loading" || undefined}>
        <h2 className={title}>{t.daily}</h2>
        <p className="mt-3 text-sm text-ink-secondary">{t.trend}</p>
        <div className="mt-4">
          {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={4} /> : !data ? <p role="status">{t.unknown}</p> : !measured ? <p role="status">{t.empty}</p> : <dl className="divide-y divide-divider">
            {([[labels.visitsLabel, data.funnel.visits], [labels.viewsLabel, data.funnel.productViews], [labels.qrScansLabel, data.funnel.qrScans], [t.external, data.funnel.externalClicks]] as const).map(([label, value]) => <div className="flex justify-between gap-2 py-2 text-sm" key={label}><dt>{label}</dt><dd className="font-semibold tabular-nums">{num.format(value)}</dd></div>)}
          </dl>}
        </div>
        <p className="mt-2 text-xs text-ink-secondary">{t.footer}</p>
      </section>
      <section className={`${card} lg:min-h-[330px]`}>
        <h2 className={title}>{t.next}</h2>
        <p className="mt-4 border-b border-divider py-3 text-sm">{labels.unknownSearchNotStockout}</p>
        <p className="border-b border-divider py-3 text-sm">{t.stock}: <span className="text-ink-secondary">{t.unknown}</span></p>
        <Link navigate={navigate} path="/admin/demand/rules" className="flex min-h-11 items-center font-semibold text-cinnabar-dark">{t.rules} →</Link>
      </section>
    </div>
    <div className="mt-[22px] grid gap-[18px] sm:grid-cols-3">
      {t.cards.map((label, i) => <section key={label} className={`${card} lg:min-h-[174px]`}><h2 className="text-sm text-ink-secondary">{label}</h2>
        <p className="mt-4 text-[22px] font-bold">{i === 0 ? t.rules : "—"}</p>
        {i === 0 ? <Link navigate={navigate} path="/admin/demand/rules" className="mt-4 flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark">{t.details} →</Link> : <p className="mt-4 text-sm text-ink-secondary">{t.unknown}</p>}
      </section>)}
    </div>
    {data && <section className={`${card} mt-6`} data-testid="demand-products"><h2 className={title}>{t.rows}</h2>
      {data.products.length === 0 ? <p className="mt-3 text-sm text-ink-secondary">{t.empty}</p> : <div tabIndex={0} role="region" aria-label={t.rows} className="mt-4 max-w-full overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-sm"><thead className="bg-card-surface"><tr>{t.columns.map(c => <th key={c} scope="col" className="p-3">{c}</th>)}</tr></thead>
          <tbody className="divide-y divide-divider">{data.products.map(p => <tr key={p.productId}>
            <th scope="row" className="max-w-[160px] break-all p-3 font-semibold">{p.productId}</th>
            {[p.views, p.externalClicks, p.requestsCreated, p.verifiedSales].map((v, i) => <td className="p-3 tabular-nums" key={i}>{num.format(v)}</td>)}
            <td className="p-3">{labels.signalTierLabel[p.signalTier]}</td>
          </tr>)}</tbody></table>
      </div>}
    </section>}
  </section>;
}

export function RecommendationRules({ lang, navigate, uzbek = false, hasContextBack = false }: { lang: Lang; navigate?: Navigate; uzbek?: boolean; hasContextBack?: boolean }) {
  const t = uzbek ? UZ : strings[lang];
  const [tab, setTab] = useState(0);
  return <section data-testid="recommendation-rules">
    <Heading lang={lang} rules navigate={navigate} uzbek={uzbek} hasContextBack={hasContextBack} />
    <div className="mt-8 flex min-w-0 gap-2.5 overflow-x-auto">
      {t.tabs.map((label, i) => <button type="button" key={label} aria-pressed={tab === i} className={`${chip} ${tab === i ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`} onClick={() => setTab(i)}>{label}</button>)}
    </div>
    <div className={uzbek ? "mt-4 grid gap-4 lg:grid-cols-2" : "mt-[26px] grid gap-5 lg:grid-cols-[674fr_380fr]"}>
      <section className={`${card} ${uzbek ? "" : "lg:min-h-[664px]"}`}>
        <h2 className={title}>{tab === 0 ? t.fit : t.tabs[tab]}</h2>
        <dl className="mt-5 divide-y divide-divider">
          {([[t.tabs[0], t.local], [t.tabs[1], t.source], [t.tabs[2], t.evidence], [t.tabs[3], t.held]] as const).filter((_, i) => tab === 0 || tab === i).map(([label, value]) => <div key={label} className="grid min-h-20 items-center gap-2 py-3 sm:grid-cols-[220fr_398fr]"><dt className="text-sm text-ink-secondary">{label}</dt><dd className="flex min-h-12 items-center rounded-[10px] bg-paper px-3 text-sm font-medium">{value}</dd></div>)}
          <div className="grid min-h-20 items-center gap-2 py-3 sm:grid-cols-[220fr_398fr]"><dt className="text-sm text-ink-secondary">{t.parent}</dt><dd className="flex min-h-12 items-center rounded-[10px] bg-paper px-3 text-sm font-medium">{t.phase}</dd></div>
        </dl>
      </section>
      <section className={`${card} lg:flex lg:flex-col ${uzbek ? "" : "lg:min-h-[664px]"}`}>
        <h2 className={title}>{t.reason}</h2><p className="mt-5 text-sm">{t.live}</p>
        <p className="mt-5 rounded-xl bg-card-surface p-4 text-sm text-ink-secondary lg:mt-auto">{t.privacy} {t.held}</p>
      </section>
    </div>
    {uzbek && tab===0 && <ReviewedComplementary/>}
  </section>;
}
