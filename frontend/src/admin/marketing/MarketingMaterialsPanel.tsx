import { PrivateMarketingDrafts } from "./PrivateMarketingDrafts";
import { PublicationActions } from "./PublicationActions";
import { SocialChannelManager } from "./SocialChannelManager";
import { MarketingExperimentsPanel } from "./MarketingExperimentsPanel";
import { useCallback, useState } from "react";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { AdminBackButton } from "../navigation/BackButton";
import { useNestedAdminReadBack } from "../navigation/nested";
import { getMarketingCopy } from "./i18n";
import { destinationsSchema, materialsSchema, materialViewGroup, publicationsSchema, type Material, type Publication } from "./read";
import type { MarketingLocale } from "./types";

const tcopy = {
  tg: {
    title: "Маркетинг ва нашр", nav: "Таҳлил / Нашри ройгон", panel: "Мавод ва қадами навбатӣ",
    campaigns: "Маъракаҳо", tabs: ["Лоиҳаҳо", "Баррасӣ", "Сабти нашр", "Монеаҳо", "Бойгонӣ"],
    columns: ["Мавод", "Манбаъ", "Далел", "Ҳолат", "Амал"], open: "Дидан", close: "Бозгашт ба рӯйхат",
    channel: "Каналҳо", status: "Сабтҳои нашр", none: "Сабти нашр нест.", dated: "Вақти дар сабт нишон додашуда",
    states: { QUEUED: "Дар навбат", DISPATCHING: "Фиристодан оғоз шуд", PUBLISHED: "Сабти нашр, далел нокифоя", UNKNOWN: "Натиҷа номаълум", BLOCKED: "Монеа", HELD: "Таваққуф", CANCELLED: "Бекор шуд" },
    confirmed: "Нашри тасдиқшуда", read: "Намоиш барои санҷиш. Иҷозати нашр ё қабули навбат дода намешавад.",
    materialRecord: "Барои тасдиқи нашр сабти каналро бинед.", channelNote: "Иҷозати сабтшуда маънои фиристодани нашрро надорад.",
    archived: "Дар бойгонӣ", unknown: "Номаълум", emptyGroup: "Дар ин гурӯҳ мавод нест.",
    schedule: "Вақти ба нақша гирифташуда", receipt: "Далели беруна сабт шудааст", reconciled: "Санҷиши сабт",
    priceChanged: "Нархи дар матн зикршуда кӯҳна шудааст.", priceUnverified: "Нархи дар матн зикршуда тасдиқ нашуд.",
    outOfStock: "Мол дар анбор тамом шудааст — нашр муваққатан боздошта шуд.",
    paused: "Автоматика боздошта шудааст.", openPost: "Кушодани нашр",
  },
  ru: {
    title: "Маркетинг и публикации", nav: "Аналитика / Органические публикации", panel: "Материалы и следующий шаг",
    campaigns: "Кампании", tabs: ["Черновики", "Проверка", "Запись о публикации", "Препятствия", "Архив"],
    columns: ["Материал", "Источник", "Доказательство", "Статус", "Действие"], open: "Открыть", close: "Назад к списку",
    channel: "Каналы", status: "Записи о публикациях", none: "Записей о публикациях нет.", dated: "Время в записи",
    states: { QUEUED: "В очереди", DISPATCHING: "Отправка начата", PUBLISHED: "Запись о публикации, доказательств недостаточно", UNKNOWN: "Результат неизвестен", BLOCKED: "Заблокировано", HELD: "Приостановлено", CANCELLED: "Отменено" },
    confirmed: "Публикация подтверждена", read: "Только просмотр. Здесь нельзя одобрить или поставить публикацию в очередь.",
    materialRecord: "Подтверждение смотрите в записи канала.", channelNote: "Разрешение для канала не означает, что пост был отправлен.",
    archived: "В архиве", unknown: "Неизвестно", emptyGroup: "В этой группе нет материалов.",
    schedule: "Запланировано на", receipt: "Внешнее подтверждение сохранено", reconciled: "Сверка записи",
    priceChanged: "Цена в тексте устарела.", priceUnverified: "Цена в тексте не подтверждена.",
    outOfStock: "Товар закончился — публикация приостановлена.",
    paused: "Автоматика приостановлена.", openPost: "Открыть пост",
  },
} as const;
const UZ = {
  title: "Маркетинг", panel: "Материаллар", tabs: ["Қораламалар", "Текширув", "Нашр ёзувлари", "Тўсиқлар", "Архив"],
  channel: "Каналлар", status: "Нашр ҳолати", none: "Нашр ёзуви йўқ.", dated: "Ёзувдаги нашр вақти",
  states: { QUEUED: "Навбатда", DISPATCHING: "Юбориш бошланган", PUBLISHED: "Нашр ёзуви бор, далил етарли эмас", UNKNOWN: "Натижа номаълум", BLOCKED: "Тўсиқ бор", HELD: "Тўхтатилган", CANCELLED: "Бекор қилинган" },
  confirmed: "Нашр тасдиқланган", read: "Фақат кўриш. Бу ердан нашр юборилмайди.",
  materialRecord: "Нашр юборилганини канал ёзувидан текширинг.", channelNote: "Канал тасдиғи пост юборилганини билдирмайди.",
  unknown: "Номаълум", emptyGroup: "Бу бўлимда материал йўқ.", emptyChannels: "Ҳали канал ёзуви йўқ.",
  schedule: "Режадаги вақт", receipt: "Ташқи тасдиқ сақланган", reconciled: "Текширилган вақт",
  priceChanged: "Матндаги нарх эскирган.", priceUnverified: "Матндаги нарх тасдиқланмаган.",
  outOfStock: "Товар қолдиғи тугаган — пост тўхтатиб турилган.",
  paused: "Автоматика паузада.", openPost: "Постни очиш",
  voluntaryShare: "Ихтиёрий улашиш", verified: "Канал тасдиқланган", unverified: "Тасдиқланмаган",
  review: "Материал тафсилоти", blocker: "Материалда ҳали тўсиқ бор.",
} as const;

const platform = { instagram: "Instagram", telegram: "Telegram" };
const provider = { zernio: "Zernio", telegram_channel: "Telegram" };
const card = "min-w-0 rounded-2xl bg-paper-raised px-4 py-5 sm:px-6";
const chip = "min-h-10 min-w-[99px] shrink-0 rounded-[10px] px-3 text-sm font-medium whitespace-nowrap";
const label = "text-sm font-semibold text-cinnabar-dark";
const time = (date: string, locale: MarketingLocale, uzbek = false) => new Date(date).toLocaleString(uzbek ? "uz-Cyrl-UZ" : locale === "ru" ? "ru-RU" : "tg-TJ", { timeZone: "UTC" }) + " UTC";

export function PublicationCard({ publication: p, locale, uzbek = false, onUpdated }: { publication: Publication; locale: MarketingLocale; uzbek?: boolean; onUpdated?: () => void }) {
  const t = uzbek ? UZ : tcopy[locale];
  const blockerText =
    p.blockerCode === "offer_price_changed"
      ? t.priceChanged
      : p.blockerCode === "offer_price_unverified"
        ? t.priceUnverified
        : p.blockerCode === "offer_out_of_stock"
          ? t.outOfStock
          : p.blockerCode === "automation_paused"
            ? t.paused
            : null;
  return <li className="space-y-1 py-3">
    <p className="font-semibold">{platform[p.channel]}{p.provider === "zernio" ? ` · ${provider[p.provider]}` : ""}</p>
    <p className={p.confirmed ? "font-semibold text-jade-ink" : "text-ink-secondary"}>{p.confirmed ? t.confirmed : t.states[p.state]}</p>
    {!p.confirmed && blockerText &&
      <p className="text-sm text-cinnabar-dark" data-testid={p.blockerCode === "offer_price_changed" || p.blockerCode === "offer_price_unverified" ? "marketing-price-blocker" : "marketing-post-blocker"}>
        {blockerText}
      </p>}
    {p.confirmed && <p className="text-sm">{t.receipt}</p>}
    {p.confirmed && p.externalPostUrl && (
      <p className="text-sm">
        <a href={p.externalPostUrl} target="_blank" rel="noreferrer" className="text-cinnabar-dark underline">
          {t.openPost}
        </a>
      </p>
    )}
    {p.publishedAt && <p className="text-sm">{t.dated}: <time dateTime={p.publishedAt}>{time(p.publishedAt, locale, uzbek)}</time></p>}
    {p.scheduledFor && !p.confirmed && <p className="text-sm">{t.schedule}: <time dateTime={p.scheduledFor}>{time(p.scheduledFor, locale, uzbek)}</time></p>}
    {p.reconciledAt && <p className="text-sm">{t.reconciled}: <time dateTime={p.reconciledAt}>{time(p.reconciledAt, locale, uzbek)}</time></p>}
    {uzbek && onUpdated && <PublicationActions publication={p} onUpdated={onUpdated} />}
  </li>;
}
function MaterialDetail({ item, locale, uzbek = false }: { item: Material; locale: MarketingLocale; uzbek?: boolean }) {
  const t = uzbek ? UZ : tcopy[locale];
  const copy = getMarketingCopy(locale);
  const state = useOwnerRead(`/api/v1/owner/marketing/materials/${encodeURIComponent(item.id)}/publications`, publicationsSchema, 8_000);
  return <section className={`${card} mt-[26px]`} data-testid="marketing-material-detail">
    <h2 className="break-words text-xl font-bold">{item.headline}</h2>
    {!uzbek && <p className="mt-1 text-sm text-ink-secondary">{item.locale === "tg" ? "TJ" : "RU"} · v{item.version}</p>}
    <p className="mt-4 whitespace-pre-wrap break-words text-sm" data-private-evidence>{item.bodyCopy}</p>
    {item.isVoluntaryShare && <p className="mt-2 text-sm">{uzbek ? UZ.voluntaryShare : copy.voluntaryShareTag}</p>}
    {item.blockerCode && <p className="mt-2 text-sm">{uzbek ? UZ.blocker : copy.blockerLabels[item.blockerCode] ?? t.unknown}</p>}
    <h3 className="mt-6 text-lg font-bold">{t.status}</h3>
    <div aria-busy={state.status === "loading" || undefined}>
      {state.status !== "ready" ? <OwnerReadMessage lang={locale === "tg" ? "tj" : "ru"} state={state} rows={3} uzbek={uzbek} /> :
        state.data.publications.length === 0 ? <p className="mt-2 text-sm text-ink-secondary">{t.none}</p> :
        <ul className="mt-2 divide-y divide-divider">{state.data.publications.map(p => <PublicationCard key={p.id} publication={p} locale={locale} uzbek={uzbek} onUpdated={state.retry} />)}</ul>}
    </div>
  </section>;
}
function Channels({ locale, uzbek = false }: { locale: MarketingLocale; uzbek?: boolean }) {
  const t = uzbek ? UZ : tcopy[locale];
  const c = getMarketingCopy(locale);
  const state = useOwnerRead("/api/v1/owner/marketing/destinations", destinationsSchema, 8_000);
  return <section className={`${card} mt-[26px]`} data-testid="marketing-channels">
    <h2 className="text-[19px] font-bold">{uzbek ? "Канал рухсатлари" : c.channelsTitle}</h2><p className="mt-2 text-sm text-ink-secondary">{t.channelNote}</p>
    {state.status !== "ready" ? <OwnerReadMessage lang={locale === "tg" ? "tj" : "ru"} state={state} rows={3} uzbek={uzbek} /> :
      uzbek ? (
        <SocialChannelManager
          destinations={state.data.destinations}
          postingEnabled={state.data.posting_enabled}
          onChanged={state.retry}
        />
      ) :
      state.data.destinations.length === 0 ? <p className="mt-4 text-sm">{c.emptyChannels}</p> :
      <ul className="mt-3 divide-y divide-divider">{state.data.destinations.map(d => <li key={d.id} className="flex flex-wrap justify-between gap-3 py-3 text-sm">
        <span className="break-all font-semibold">{d.handle} · {d.platform === "future_approved" ? t.unknown : platform[d.platform]}</span><span className="text-ink-secondary">{!d.enabled ? t.states.HELD : d.capabilityState === "PAUSED" ? t.states.HELD : d.capabilityState === "REVOKED" ? t.states.CANCELLED : d.capabilityState === "VERIFIED" ? c.verifiedBadge : c.unverifiedBadge}</span>
      </li>)}</ul>}
  </section>;
}

function Materials({ locale }: { locale: MarketingLocale }) {
  const t = tcopy[locale];
  const copy = getMarketingCopy(locale);
  const [tab, setTab] = useState(0);
  const [selected, setSelected] = useState<Material | null>(null);
  const state = useOwnerRead("/api/v1/owner/marketing/materials", materialsSchema, 8_000);
  const rows = state.status === "ready" ? state.data.materials.filter(m => materialViewGroup(m) === tab) : [];
  const statuses = [copy.draftState, copy.readyState, t.tabs[2], copy.blockedState, t.archived];
  if (selected) return <>
    <button className={`mt-8 min-h-10 ${label}`} type="button" onClick={() => setSelected(null)}>← {t.close}</button>
    <MaterialDetail key={selected.id} item={selected} locale={locale} />
  </>;
  return <>
    <div className="mt-8 flex gap-2.5 overflow-x-auto">
      {t.tabs.map((tabLabel, i) => <button type="button" key={tabLabel} aria-pressed={tab === i} className={`${chip} ${tab === i ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`} onClick={() => setTab(i)}>{tabLabel}</button>)}
    </div>
    <section className={`${card} mt-[26px] lg:min-h-[664px]`} aria-busy={state.status === "loading" || undefined}>
      <h2 className="text-[19px] font-bold leading-[27px]">{t.panel}</h2>
      {state.status !== "ready" ? <div className="mt-4"><OwnerReadMessage lang={locale === "tg" ? "tj" : "ru"} state={state} rows={5}/></div> :
        rows.length === 0 ? <p className="mt-4 text-sm text-ink-secondary">{state.data.materials.length === 0 ? copy.emptyMaterials : t.emptyGroup}</p> :
        <div className="mt-[15px] max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={t.panel}>
          <table className="w-full min-w-[660px] table-fixed text-left text-sm">
            <colgroup>{[28, 20, 17, 17, 18].map((width, index) => <col key={index} style={{ width: `${width}%` }}/>)}</colgroup>
            <thead className="bg-card-surface"><tr>{t.columns.map(h => <th scope="col" className="h-[42px] px-3 text-[13px]" key={h}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-divider">{rows.map(item => <tr key={item.id}>
              <th scope="row" className="h-[86px] break-words px-3 py-2 text-[15px]">{item.headline}<span className="mt-1 block text-xs font-normal text-ink-secondary">{item.locale === "tg" ? "TJ" : "RU"} · v{item.version}</span></th>
              <td className="px-3 text-ink-secondary">—</td>
              <td className="px-3">{item.blockerCode ? copy.blockerLabels[item.blockerCode] ?? t.unknown : tab === 2 ? t.materialRecord : "—"}</td>
              <td className="px-3"><span className={`inline-block rounded-xl px-2 py-1 text-xs font-semibold ${tab === 3 ? "bg-gold-soft text-gold-ink" : "bg-card-surface text-ink-secondary"}`}>{statuses[tab]}</span></td>
              <td className="px-3"><button type="button" className={`min-h-11 ${label}`} aria-label={`${t.open}: ${item.headline}`} onClick={() => setSelected(item)}>{t.open} →</button></td>
            </tr>)}</tbody>
          </table>
        </div>}
      <p className="mt-4 text-xs text-ink-secondary">{t.read}</p>
    </section>
  </>;
}

function ShopMarketing({ locale }: { locale: MarketingLocale }) {
  const [tab, setTab] = useState(0);
  const [view, setView] = useState<"list" | "channels" | Material>("list");
  const close = useCallback(() => setView("list"), []);
  const frames = useNestedAdminReadBack(true, typeof view === "object" ? "material" : view, view === "list" ? 0 : 1, close);
  const data = useOwnerRead("/api/v1/owner/marketing/materials", materialsSchema, 8_000);
  const rows = data.status === "ready" ? data.data.materials.filter((item) => materialViewGroup(item) === tab) : [];
  const lang = locale === "ru" ? "ru" : "tj";
  return <div data-testid="shop-marketing" ref={frames.bodyRef}>
    {view !== "list" && <AdminBackButton onBack={frames.back} />}
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px]">{view === "list" ? UZ.title : view === "channels" ? UZ.channel : UZ.review}</h1>
      {view === "list" && <button type="button" onClick={() => { frames.forward(); setView("channels"); }} className={`min-h-11 rounded-lg px-3 ${label}`}>{UZ.channel}</button>}
    </header>
    {view === "channels" ? <Channels locale={locale} uzbek /> : typeof view === "object" ? <MaterialDetail key={view.id} item={view} locale={locale} uzbek /> : (
      <>
        <div role="group" aria-label="Материал ҳолати" className="flex gap-2 overflow-x-auto" data-admin-no-swipe>
          {UZ.tabs.map((status, i) => <button type="button" key={status} aria-pressed={tab === i} onClick={() => setTab(i)}
            className={`${chip} ${tab === i ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`}>{status}</button>)}
        </div>
        <section className={`${card} mt-4`} aria-busy={data.status === "loading" || undefined}>
          <h2 className="text-xl font-bold">{UZ.panel}</h2>
          {data.status !== "ready" ? <OwnerReadMessage lang={lang} state={data} rows={4} uzbek />
            : rows.length === 0 ? <p role="status" className="mt-3 text-sm text-ink-secondary">{UZ.emptyGroup}</p>
              : <ul className="mt-2 divide-y divide-divider">{rows.map((item) => <li key={item.id}>
                <button type="button" onClick={() => { frames.forward(); setView(item); }} className="flex min-h-14 w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 text-left hover:bg-card-surface">
                  <span className="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]">{item.headline}</span>
                  <span className="text-xs text-ink-secondary">{UZ.tabs[tab]}</span>
                </button>
              </li>)}</ul>}
          <p className="mt-3 text-sm text-ink-secondary">{UZ.read}</p>
        </section>
        {tab===0&&<PrivateMarketingDrafts/>}
        <MarketingExperimentsPanel />
      </>
    )}
  </div>;
}

export interface MarketingMaterialsPanelProps { readonly locale: MarketingLocale; readonly uzbek?: boolean }

export function MarketingMaterialsPanel({ locale, uzbek = false }: MarketingMaterialsPanelProps) {
  return uzbek ? <ShopMarketing locale={locale} /> : <LegacyMarketing locale={locale} />;
}

function LegacyMarketing({ locale }: MarketingMaterialsPanelProps) {
  const t = tcopy[locale];
  const [channels, setChannels] = useState(false);
  return <section data-testid="shop-marketing">
    <p className="min-h-5 text-sm leading-5 text-ink-secondary">{t.nav}</p>
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      <div className="flex min-h-12 flex-wrap items-center gap-3">
        <button type="button" className={`min-h-11 ${label}`} aria-pressed={channels} onClick={() => setChannels(value => !value)}>{t.channel}</button>
        <button type="button" disabled aria-describedby="marketing-approval-note" className="min-h-12 rounded-xl bg-cinnabar-soft px-4 font-semibold text-cinnabar-dark sm:w-[272px]">{t.campaigns}</button>
        <span id="marketing-approval-note" className="sr-only">{t.read}</span>
      </div>
    </header>
    {channels ? <Channels locale={locale} /> : <Materials locale={locale} />}
  </section>;
}
