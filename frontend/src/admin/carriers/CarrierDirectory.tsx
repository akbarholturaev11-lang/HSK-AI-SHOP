import { useState } from "react";
import { carrierDirectoryPageSchema, type CarrierDirectoryPage } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { requestAdminLeave } from "../navigation/leave";
import { CarrierCoverageControls, CarrierStateControls } from "./CarrierReviewControls";
import { CarrierDraftEditor } from "./CarrierDraftEditor";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { CARRIERS_COPY, UZ_CARRIERS_COPY, type CarriersLang } from "./copy";

const COPY = {
  tj: {
    title: "Феҳристи карго", crumbs: "Фармоишҳо / Интиқол / Номзадҳо", back: "Бозгашт ба борҳо",
    tabs: ["Масир", "Тариф", "Нигоҳдорӣ", "Бойгонӣ"], select: "Хизматрасонии карго",
    status: "Фаъолият", warehouse: "Шаҳр ва анбор", service: "Хизматрасонӣ", billing: "Вазн ва тариф",
    eta: "Муҳлат ва ҳадди охир", handoff: "Супоридани бор", evidence: "Санади карго",
    storage: "Шартҳои нигоҳдорӣ", minimum: "Ҳадди ақал", coverage: "Масирҳои сабтшуда",
    fields: ["Шаҳр / ноҳия", "Нуқтаи қабул", "Суроға", "Ҳолат", "Расондан"],
    readOnly: "Танҳо барои дидан.", missing: "Санад пайваст нест.", linked: "Санад пайваст аст.",
    estimated: "Танзимот аст, на нархи ниҳоии фармоиш.", lastMile: "Расондан дастрас аст",
    notSet: "Расондан сабт нашудааст", none: "Масир сабт нашудааст.",
    truncated: "40 масири аввал нишон дода шудаанд.", archiveEmpty: "Хизматрасонии бойгонишуда нест.", prev: "Пеш", next: "Баъд",
    basis: { weight_kg: "барои кг", volume_m3: "барои м³", max_weight_or_volume: "вазн ё ҳаҷм", flat_parcel: "барои бор" },
  },
  ru: {
    title: "Справочник карго", crumbs: "Заказы / Доставка / Кандидаты", back: "Назад к грузам",
    tabs: ["Маршрут", "Тариф", "Хранение", "Архив"], select: "Услуга карго",
    status: "Активность", warehouse: "Город и склад", service: "Услуга", billing: "Вес и тариф",
    eta: "Срок и верхняя граница", handoff: "Выдача груза", evidence: "Документ карго",
    storage: "Условия хранения", minimum: "Минимальная плата", coverage: "Сохранённые маршруты",
    fields: ["Город / район", "Пункт выдачи", "Адрес", "Статус", "Доставка"],
    readOnly: "Только просмотр.", missing: "Нет привязанного документа.", linked: "Документ привязан.",
    estimated: "Это настройка, а не итоговая цена заказа.", lastMile: "Доставка доступна",
    notSet: "Доставка не указана", none: "Маршруты не указаны.",
    truncated: "Показаны первые 40 маршрутов.", archiveEmpty: "Архивных услуг нет.", prev: "Назад", next: "Далее",
    basis: { weight_kg: "за кг", volume_m3: "за м³", max_weight_or_volume: "вес или объём", flat_parcel: "за посылку" },
  },
} as const;
const UZ = {
  title: "Карго маълумотномаси", back: "Жўнатмалар",
  tabs: ["Йўналиш", "Тариф", "Сақлаш", "Архив"], select: "Карго хизмати",
  status: "Ҳолат", warehouse: "Шаҳар ва омбор", service: "Хизмат тури", billing: "Вазн ва тариф",
  eta: "Етказиш муддати", handoff: "Юкни топшириш", evidence: "Карго ҳужжати",
  storage: "Сақлаш шартлари", minimum: "Энг кам тўлов", coverage: "Хизмат ҳудудлари",
  fields: ["Шаҳар ёки туман", "Олиш нуқтаси", "Манзил", "Ҳолат", "Етказиш"],
  readOnly: "Фақат кўриш", missing: "Ҳужжат бириктирилмаган.", linked: "Ҳужжат бириктирилган.",
  estimated: "Бу карго тарифи, буюртманинг якуний нархи эмас.", lastMile: "Етказиб бериш бор",
  notSet: "Етказиб бериш кўрсатилмаган", none: "Йўналиш киритилмаган.",
  truncated: "Биринчи 40 та йўналиш кўрсатилган.", archiveEmpty: "Архивда хизмат йўқ.", prev: "Олдинги", next: "Кейинги",
  basis: { weight_kg: "бир кг учун", volume_m3: "бир м³ учун", max_weight_or_volume: "вазн ёки ҳажм бўйича", flat_parcel: "бир жўнатма учун" },
} as const;
const views = ["route", "tariff", "storage", "archive"] as const;
type View = (typeof views)[number];
type Entry = CarrierDirectoryPage["items"][number];
const surface = "min-w-0 rounded-2xl bg-paper-raised px-6 pb-6 pt-5";

export function CarrierDirectory({ lang, navigate, uzbek = false }: { lang: CarriersLang; navigate?: ((path: string) => void) | undefined; uzbek?: boolean }) {
  const t = uzbek ? UZ : COPY[lang];
  const c = uzbek ? UZ_CARRIERS_COPY : CARRIERS_COPY[lang];
  const relatedPath = uzbek ? "/admin/batches" : "/admin/queue";
  const [view, setView] = useState<View>("route");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState("");
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);
  const archive = view === "archive";
  const state = useOwnerRead(`/api/v1/owner/carrier-directory?offset=${offset}&archive=${archive ? 1 : 0}`, carrierDirectoryPageSchema);
  const page = state.status === "ready" ? state.data : undefined;
  const item = page?.items.find((candidate) => candidate.id === selected) ?? page?.items[0];
  const days = (value: number | null) => value === null ? c.unsetDays : `${value} ${c.daysUnit}`;
  const status = (value: Entry["status"]) => ({
    active: c.statusActive, draft: c.statusDraft, disabled: c.statusDisabled, archived: c.statusArchived,
  })[value];
  const money = (minor: number, cur: Entry["tariff_currency"]) =>
    `${new Intl.NumberFormat(uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : "tg-TJ", { maximumFractionDigits: 2 }).format(minor / 100)} ${cur}`;
  const tariff = item ? `${money(item.tariff_rate_minor, item.tariff_currency)} · ${t.basis[item.billing_basis]}` : "";
  const coverageNames = item?.coverage.filter((coverage) => coverage.active).map((coverage) => lang === "ru" ? coverage.name_ru : coverage.name_tj) ?? [];
  const routeFields = item ? [
    [t.status, status(item.status)],
    [t.warehouse, coverageNames.length ? `${coverageNames.join(", ")} · ${item.pickup_warehouse_address}` : item.pickup_warehouse_address],
    [t.service, item.service_mode === "air" ? c.modeAir : c.modeOrdinary],
    [t.billing, tariff],
    [t.eta, `${item.eta_min_days}–${item.eta_max_days} ${c.daysUnit}`],
    [t.handoff, item.supports_last_mile ? t.lastMile : t.notSet],
    [t.evidence, item.has_evidence ? t.linked : t.missing],
  ] : [];
  const tariffFields = item ? [[t.billing, tariff], [t.minimum, money(item.min_charge_minor, item.tariff_currency)], [c.priorityLabel, String(item.priority)]] : [];
  const storageFields = item ? [[c.freeStorageLabel, days(item.free_storage_days)], [c.paidStorageLabel, days(item.paid_storage_days)]] : [];
  const detail = view === "tariff" ? tariffFields : view === "storage" ? storageFields : routeFields;
  return <div data-testid="carrier-directory" className="text-ink">
    {!uzbek && <p className="min-h-5 text-sm leading-5 text-ink-secondary">{COPY[lang].crumbs}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      <a href={relatedPath} onClick={(event) => {
        if (!navigate || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault(); navigate(relatedPath);
      }} className={uzbek ? "inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-cinnabar-dark hover:bg-cinnabar-soft" : "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]"}>{t.back}</a>
    </header>
    <div className={uzbek ? "mt-4 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" : "mt-[32px] flex flex-wrap items-center gap-2.5"}>
      <div role="group" aria-label={t.select} className={uzbek ? "flex min-w-0 gap-2 overflow-x-auto" : "contents"} data-admin-no-swipe>
      {views.map((mode, index) => <button key={mode} type="button" aria-pressed={view === mode} onClick={() => {
        if (!requestAdminLeave()) return;
        setDraftOpen(false);
        if (archive !== (mode === "archive")) { setOffset(0); setSelected(""); }
        setView(mode);
      }} className={`min-h-10 min-w-[99px] rounded-[10px] px-3 text-sm font-medium ${view === mode ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink"}`}>{t.tabs[index]}</button>)}
      </div>
      {page && page.items.length > 1 && <select value={item?.id ?? ""} onChange={(event) => setSelected(event.target.value)} aria-label={t.select} className="min-h-11 min-w-0 max-w-full rounded-[10px] bg-paper-raised px-3 text-base sm:max-w-72">
        {page.items.map((entry) => <option key={entry.id} value={entry.id}>{entry.provider_name} · {entry.service_mode === "air" ? c.modeAir : c.modeOrdinary} · {entry.provider_code}</option>)}
      </select>}
    </div>
    {uzbek && view === "route" && <div className="mt-3">
      {draftOpen ? <CarrierDraftEditor close={() => setDraftOpen(false)} saved={(id) => {
        setDraftOpen(false); setDraftSaved(true); setOffset(0); setSelected(id); state.retry();
      }} /> : <Button onClick={() => { setDraftSaved(false); setDraftOpen(true); }}>Карго қораламасини қўшиш</Button>}
      {draftSaved && <p role="status" className="mt-3 text-sm">Карго қораламаси сақланди. Хизмат ёқилмади.</p>}
    </div>}
    <div data-testid="carrier-directory-panels" className={uzbek ? "mt-5 grid gap-4 lg:grid-cols-2" : "mt-[26px] grid gap-5 xl:grid-cols-[minmax(0,674fr)_minmax(0,380fr)]"}>
      <section className={uzbek ? surface : `${surface} xl:min-h-[664px]`} aria-busy={state.status === "loading" || undefined}>
        <h2 className="text-[19px] font-bold leading-[27px]">{item ? `${item.provider_name} · ${status(item.status)}` : t.select}</h2>
        {state.status !== "ready" ? <div className="mt-4"><OwnerReadMessage lang={lang} state={state} rows={5} uzbek={uzbek} /></div> : !item ? <p role="status" className="mt-5 text-sm text-ink-secondary">{archive ? t.archiveEmpty : c.emptyState}</p> :
          <dl className="mt-[21px] divide-y divide-divider">
            {detail.map(([label, value]) => <div key={label} className="grid gap-2 py-3 sm:min-h-[81px] sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)] sm:items-center">
              <dt className="text-sm font-medium">{label}</dt>
              <dd className="flex min-h-12 items-center break-words rounded-[10px] bg-paper px-3.5 py-2 text-sm text-ink-secondary [overflow-wrap:anywhere]">{value}</dd>
            </div>)}
          </dl>}
        {uzbek && item && view === "route" && <div className="mt-3"><CarrierStateControls key={`${item.id}-${item.version}`} carrier={item} reload={state.retry}/></div>}
        {item && view === "tariff" && <p className="mt-3 text-sm text-ink-secondary">{t.estimated}</p>}
      </section>
      <section className={uzbek ? surface : `${surface} xl:min-h-[664px]`}>
        <h2 className="text-[19px] font-bold leading-[27px]">{t.storage}</h2>
        {state.status === "loading" ? <div aria-hidden className="mt-6 h-24 animate-pulse rounded-xl bg-card-surface motion-reduce:animate-none" /> :
          item ? <dl className="mt-6 space-y-3">
            {storageFields.map(([label, value]) => <div key={label} className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-4 text-sm"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}
          </dl> : <p className="mt-5 text-sm text-ink-secondary">{c.unsetDays}</p>}
        {(!uzbek || item) && <p className="mt-4 text-sm text-ink-secondary">{c.storageNotice}</p>}
        <p className="mt-2 text-sm text-ink-secondary">{t.readOnly}</p>
      </section>
    </div>
    {item && <section className={`${surface} mt-5`}>
      <h2 className="text-[19px] font-bold">{t.coverage}</h2>
      {item.coverage.length ? <div role="region" aria-label={t.coverage} tabIndex={0} className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[620px] table-fixed text-left text-sm">
          <thead><tr>{t.fields.map((field) => <th key={field} scope="col" className="bg-card-surface px-2 py-3">{field}</th>)}</tr></thead>
          <tbody>{item.coverage.map((record) => <tr key={record.locality_id} className="border-b border-divider">
            <td className="break-words px-2 py-3">{lang === "ru" ? record.name_ru : record.name_tj}</td>
            <td className="break-words px-2 py-3">{record.pickup_point_name}</td>
            <td className="break-words px-2 py-3">{record.pickup_point_address}</td>
            <td className="break-words px-2 py-3">{record.active ? c.statusActive : c.statusDisabled}</td>
            <td className="break-words px-2 py-3">{record.supports_last_mile ? t.lastMile : t.notSet}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="mt-3 text-sm text-ink-secondary">{t.none}</p>}
      {uzbek && view === "route" && <CarrierCoverageControls key={`${item.id}-${item.version}`} carrier={item} reload={state.retry}/>}
      {item.coverage_has_more && <p className="mt-3 text-sm text-ink-secondary">{t.truncated}</p>}
    </section>}
    {(offset > 0 || page?.next_offset != null) && <div className="mt-4 flex justify-between gap-2">
      <button type="button" disabled={offset <= 0 || state.status === "loading"} className="min-h-11 rounded-xl border border-divider bg-paper-raised px-4 disabled:opacity-50" onClick={() => { setSelected(""); setOffset((n) => Math.max(0, n - 20)); }}>{t.prev}</button>
      <button type="button" disabled={page?.next_offset == null} className="min-h-11 rounded-xl border border-divider bg-paper-raised px-4 disabled:opacity-50" onClick={() => { if (page?.next_offset != null) { setSelected(""); setOffset(page.next_offset); } }}>{t.next}</button>
    </div>}
  </div>;
}
