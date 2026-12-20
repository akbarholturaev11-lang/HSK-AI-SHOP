import { useState } from "react";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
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
  },
} as const;
const platform = { instagram: "Instagram", telegram: "Telegram" };
const provider = { zernio: "Zernio", telegram_channel: "Telegram" };
const card = "min-w-0 rounded-2xl bg-paper-raised px-4 py-5 sm:px-6";
const chip = "min-h-10 min-w-[99px] shrink-0 rounded-[10px] px-3 text-sm font-medium whitespace-nowrap";
const label = "text-sm font-semibold text-cinnabar-dark";
const time = (date: string, locale: MarketingLocale) => new Date(date).toLocaleString(locale === "ru" ? "ru-RU" : "tg-TJ", { timeZone: "UTC" }) + " UTC";

function PublicationCard({ publication: p, locale }: { publication: Publication; locale: MarketingLocale }) {
  const t = tcopy[locale];
  return <li className="space-y-1 py-3">
    <p className="font-semibold">{platform[p.channel]}{p.provider === "zernio" ? ` · ${provider[p.provider]}` : ""}</p>
    <p className={p.confirmed ? "font-semibold text-jade-ink" : "text-ink-secondary"}>{p.confirmed ? t.confirmed : t.states[p.state]}</p>
    {p.confirmed && <p className="text-sm">{t.receipt}</p>}
    {p.publishedAt && <p className="text-sm">{t.dated}: <time dateTime={p.publishedAt}>{time(p.publishedAt, locale)}</time></p>}
    {p.scheduledFor && !p.confirmed && <p className="text-sm">{t.schedule}: <time dateTime={p.scheduledFor}>{time(p.scheduledFor, locale)}</time></p>}
    {p.reconciledAt && <p className="text-sm">{t.reconciled}: <time dateTime={p.reconciledAt}>{time(p.reconciledAt, locale)}</time></p>}
  </li>;
}
function MaterialDetail({ item, locale }: { item: Material; locale: MarketingLocale }) {
  const t = tcopy[locale];
  const copy = getMarketingCopy(locale);
  const state = useOwnerRead(`/api/v1/owner/marketing/materials/${encodeURIComponent(item.id)}/publications`, publicationsSchema, 8_000);
  return <section className={`${card} mt-[26px]`} data-testid="marketing-material-detail">
    <h2 className="break-words text-xl font-bold">{item.headline}</h2>
    <p className="mt-1 text-sm text-ink-secondary">{item.locale === "tg" ? "TJ" : "RU"} · v{item.version}</p>
    <p className="mt-4 whitespace-pre-wrap break-words text-sm">{item.bodyCopy}</p>
    {item.isVoluntaryShare && <p className="mt-2 text-sm">{copy.voluntaryShareTag}</p>}
    {item.blockerCode && <p className="mt-2 text-sm">{copy.blockerLabels[item.blockerCode] ?? t.unknown}</p>}
    <h3 className="mt-6 text-lg font-bold">{t.status}</h3>
    <div aria-busy={state.status === "loading" || undefined}>
      {state.status !== "ready" ? <OwnerReadMessage lang={locale === "tg" ? "tj" : "ru"} state={state} rows={3} /> :
        state.data.publications.length === 0 ? <p className="mt-2 text-sm text-ink-secondary">{t.none}</p> :
        <ul className="mt-2 divide-y divide-divider">{state.data.publications.map(p => <PublicationCard key={p.id} publication={p} locale={locale} />)}</ul>}
    </div>
  </section>;
}
function Channels({ locale }: { locale: MarketingLocale }) {
  const t = tcopy[locale];
  const c = getMarketingCopy(locale);
  const state = useOwnerRead("/api/v1/owner/marketing/destinations", destinationsSchema, 8_000);
  return <section className={`${card} mt-[26px]`} data-testid="marketing-channels">
    <h2 className="text-[19px] font-bold">{c.channelsTitle}</h2><p className="mt-2 text-sm text-ink-secondary">{t.channelNote}</p>
    {state.status !== "ready" ? <OwnerReadMessage lang={locale === "tg" ? "tj" : "ru"} state={state} rows={3}/> :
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

export interface MarketingMaterialsPanelProps { readonly locale: MarketingLocale }

export function MarketingMaterialsPanel({ locale }: MarketingMaterialsPanelProps) {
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
