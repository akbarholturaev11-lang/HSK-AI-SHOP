import { useReviewedDeliveryWrite } from "../../orders/useReviewedDeliveryWrite";
import { ReviewedCarrierDeliveryOwnerControl } from "./ReviewedCarrierDeliveryControl";
import { PickupReadinessControl } from "./PickupReadinessControl";
import { HandoverEvidenceControl } from "./HandoverEvidenceControl";
import { TrackingEditor } from "./TrackingEditor";
import {
  ownerLogisticsBatchDetailSchema, ownerLogisticsBatchesSchema, ownerLogisticsHandoverSchema,
} from "@hsk-ai-shop/shared";
import { useCallback, useState, type ReactNode } from "react";
import type { Lang } from "../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { AdminBackButton } from "../navigation/BackButton";
import { useNestedAdminReadBack } from "../navigation/nested";

const copy = {
  tj: {
    crumbs: "Фармоишҳо / Борҳо", title: "Борҳо", batch: "Бор", handover: "Супоридани бор", back: "Бозгашт",
    carrier: "Карго", locality: "Шаҳр / ноҳия", transport: "Нақлиёт", land: "Роҳӣ", air: "Ҳавоӣ", state: "Вазъият",
    parcels: "Бастаҳо", route: "Масир", evidence: "Санадҳо", history: "Таърихи ислоҳот",
    list: "Борҳои сабтшуда", open: "Тафсилот", warehouse: "Анбор", ops: "Дастрасӣ ва назорат",
    noBatches: "Ҳоло ягон бор сабт нашудааст.", noParcels: "Дар ин саҳифа баста нест.",
    noHistory: "Таърихи ислоҳот дар ин бахш дастрас нест.", unknown: "Тасдиқ нашудааст", recorded: "Сабт шудааст",
    detail: "Қабул дар анбор", parcelHeading: "Бастаи муштарӣ", parcelRef: "Рақами баста", tracking: "Рамзи бор", quantity: "Миқдор",
    cost: "Маблағи сабтшудаи карго", arrival: "Омадани бор", acceptance: "Қабули карго", dispatch: "Ирсол аз Чин",
    released: "Ба анбор супорида шуд", ready: "Омодагии анбор", mode: "Роҳи қабул",
    pickup: "Худгирӣ", delivery: "Расонидан ба хона", delivered: "Супоридани тасдиқшуда",
    freight: "Пардохти карго аз фурӯшанда", consent: "Розигии муштарӣ ба нарх", fee: "Нархи қабулшуда",
    storage: "Истиснои нигоҳдорӣ", receipt: "Миқдори гирифташуда", dispute: "Миқдори дар баррасӣ",
    next: "Баъд", prev: "Пеш", handoverTabs: ["Қабул", "Омода", "Расонидан", "Супоридан"], carrierFee: "Пардохт мустақиман ба карго ҳангоми гирифтани мол.",
    phase: { booked: "Брон шуд", accepted: "Қабул шуд", dispatched: "Дар роҳ", arrived: "Расид", released: "Ба анбор супорида шуд" },
    custody: { booked: "Брон шуд", carrier_accepted: "Қабул шуд", in_transit: "Дар роҳ", arrived_unreleased: "Расид, ҳанӯз супорида нашуд", released_to_warehouse: "Ба анбор супорида шуд", held_disputed: "Дар баррасӣ" },
    release: { pending_readiness: "Интизорӣ", held_missing_carrier_id: "Дастури карго нопурра аст", ready_for_pickup: "Омодаи қабул", delivery_requested: "Расонидан дархост шуд", delivery_outcome_unknown: "Натиҷаи расонидан номаълум аст", handed_over: "Супорида шуд" },
  },
  ru: {
    crumbs: "Заказы / Грузы", title: "Грузы", batch: "Груз", handover: "Передача груза", back: "Назад",
    carrier: "Перевозчик", locality: "Город / район", transport: "Транспорт", land: "Наземный", air: "Авиа", state: "Статус",
    parcels: "Посылки", route: "Маршрут", evidence: "Документы", history: "История изменений",
    list: "Зарегистрированные грузы", open: "Подробнее", warehouse: "Склад", ops: "Доступ и контроль",
    noBatches: "Пока нет зарегистрированных грузов.", noParcels: "На этой странице нет посылок.",
    noHistory: "История изменений здесь недоступна.", unknown: "Не подтверждено", recorded: "Зафиксировано",
    detail: "Выдача со склада", parcelHeading: "Посылка клиента", parcelRef: "Код посылки", tracking: "Номер отправления", quantity: "Количество",
    cost: "Записанная сумма карго", arrival: "Прибытие груза", acceptance: "Приём перевозчиком", dispatch: "Отправка из Китая",
    released: "Передано на склад", ready: "Готовность склада", mode: "Способ получения",
    pickup: "Самовывоз", delivery: "Доставка домой", delivered: "Подтверждённая передача",
    freight: "Перевозка оплачена продавцом", consent: "Согласие клиента со стоимостью", fee: "Согласованная стоимость",
    storage: "Исключение по хранению", receipt: "Количество полученных единиц", dispute: "Количество единиц в споре",
    next: "Далее", prev: "Назад", handoverTabs: ["Приём", "Готовность", "Доставка", "Передача"], carrierFee: "Оплата напрямую перевозчику при получении.",
    phase: { booked: "Забронировано", accepted: "Принято", dispatched: "В пути", arrived: "Прибыло", released: "Передано на склад" },
    custody: { booked: "Забронировано", carrier_accepted: "Принято", in_transit: "В пути", arrived_unreleased: "Прибыло, ещё не передано", released_to_warehouse: "Передано на склад", held_disputed: "На рассмотрении" },
    release: { pending_readiness: "Ожидание", held_missing_carrier_id: "Не хватает инструкции перевозчика", ready_for_pickup: "Готово к выдаче", delivery_requested: "Доставка запрошена", delivery_outcome_unknown: "Результат доставки неизвестен", handed_over: "Передано" },
  },
  uz: {
    crumbs: "Буюртмалар / Жўнатмалар", title: "Жўнатмалар", batch: "Жўнатма", handover: "Юкни топшириш", back: "Орқага",
    carrier: "Карго", locality: "Шаҳар ёки туман", transport: "Транспорт", land: "Ер орқали", air: "Авиа", state: "Ҳолат",
    parcels: "Қутилар", route: "Йўналиш", evidence: "Ҳужжатлар", history: "Ўзгаришлар тарихи",
    list: "Рўйхат", open: "Тафсилот", warehouse: "Омбор", ops: "Далил ва ҳисоб",
    noBatches: "Ҳали жўнатма йўқ.", noParcels: "Бу саҳифада қути йўқ.",
    noHistory: "Бу ерда ўзгаришлар тарихи кўрсатилмайди.", unknown: "Тасдиқланмаган", recorded: "Қайд этилган",
    detail: "Омбордан олиш", parcelHeading: "Харидор жўнатмаси", parcelRef: "Қути рақами", tracking: "Кузатув рақами", quantity: "Миқдор",
    cost: "Қайд этилган карго ҳақи", arrival: "Етиб келган вақт", acceptance: "Карго қабул қилган вақт", dispatch: "Хитойдан жўнатилган вақт",
    released: "Омборга топширилган", ready: "Омбордан олиш ҳолати", mode: "Олиш усули",
    pickup: "Олиб кетиш", delivery: "Манзилга етказиш", delivered: "Топшириш тасдиғи",
    freight: "Сотувчи карго ҳақини тўлагани", consent: "Харидор нархга рози бўлгани", fee: "Келишилган ҳақ",
    storage: "Сақлаш истисноси", receipt: "Олинган дона", dispute: "Кўриб чиқилаётган дона",
    next: "Кейинги", prev: "Олдинги", handoverTabs: ["Қабул", "Олиб кетиш", "Етказиш", "Топшириш"],
    carrierFee: "Маҳсулотни олганда каргога тўланади.",
    phase: { booked: "Банд қилинган", accepted: "Қабул қилинган", dispatched: "Йўлда", arrived: "Етиб келган", released: "Омборга берилган" },
    custody: { booked: "Банд қилинган", carrier_accepted: "Карго қабул қилган", in_transit: "Йўлда", arrived_unreleased: "Етиб келган, ҳали берилмаган", released_to_warehouse: "Омборга берилган", held_disputed: "Кўриб чиқилмоқда" },
    release: { pending_readiness: "Кутилмоқда", held_missing_carrier_id: "Карго маълумоти тўлиқ эмас", ready_for_pickup: "Олиб кетиш мумкин", delivery_requested: "Етказиш сўралган", delivery_outcome_unknown: "Етказиш натижаси номаълум", handed_over: "Топширилган" },
  },
} as const;
type Copy = typeof copy[keyof typeof copy];
const api = "/api/v1/owner/logistics/batches";
const btn = "inline-flex min-h-11 shrink-0 items-center rounded-xl px-3 text-sm font-semibold text-cinnabar-dark hover:bg-cinnabar-soft";
const panel = "min-w-0 rounded-2xl bg-paper-raised px-5 py-5";
type SelectedBatch = { id: string; code: string };
type SelectedParcel = { id: string; code: string };

export function LogisticsEvidence({ lang, uzbek = false, navigate }: { lang: Lang; uzbek?: boolean; navigate?: ((path: string) => void) | undefined }) {
  const t = copy[uzbek ? "uz" : lang];
  const [batch, setBatch] = useState<SelectedBatch | null>(null);
  const [parcel, setParcel] = useState<SelectedParcel | null>(null);
  const [offset, setOffset] = useState(0);
  const [parcelOffset, setParcelOffset] = useState(0);
  const title = parcel ? t.handover : batch ? `${t.batch} ${batch.code}` : t.title;
  const close = useCallback(() => { if (parcel) setParcel(null); else setBatch(null); }, [parcel]);
  const frames = useNestedAdminReadBack(uzbek, parcel ? "parcel" : batch ? "batch" : "list", parcel ? 2 : batch ? 1 : 0, close);
  return <div ref={frames.bodyRef} data-testid="owner-logistics">
    {!uzbek && <div className="min-h-5 text-sm text-ink-secondary">
      {t.crumbs}{batch && <> / <button type="button" className="min-h-11 text-cinnabar-dark" onClick={() => { setParcel(null); setBatch(null); }}>{batch.code}</button></>}
    </div>}
    {uzbek && batch && <AdminBackButton onBack={frames.back} />}
    <header className="mb-6 mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="min-w-0 break-words text-[29px] font-bold leading-[42px]">{title}</h1>
      {!uzbek && batch && <button className={btn} type="button" onClick={frames.back}>{t.back}</button>}
      {uzbek && !batch && <a className={btn} href="/admin/carriers" onClick={(event) => {
        if (!navigate || event.button || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        event.preventDefault(); navigate("/admin/carriers");
      }}>Карго маълумотномаси</a>}
    </header>
    <div hidden={Boolean(batch)}><BatchList lang={lang} uzbek={uzbek} offset={offset} onOffset={setOffset} onOpen={(next) => {
      frames.forward(); setParcelOffset(0); setBatch(next);
    }} /></div>
    {batch && <div hidden={Boolean(parcel)}><BatchView key={batch.id} lang={lang} uzbek={uzbek} selected={batch} offset={parcelOffset} onOffset={setParcelOffset} onOpen={(next) => {
      frames.forward(); setParcel(next);
    }} /></div>}
    {parcel && batch && <HandoverView lang={lang} uzbek={uzbek} batch={batch} parcel={parcel} />}
  </div>;
}

function BatchList({ lang, uzbek, offset, onOffset, onOpen }: { lang: Lang; uzbek: boolean; offset: number; onOffset: (n: number) => void; onOpen: (value: SelectedBatch) => void }) {
  const t = copy[uzbek ? "uz" : lang];
  const state = useOwnerRead(`${api}?offset=${offset}`, ownerLogisticsBatchesSchema, 5_000);
  return <section className={panel}>
    <h2 className="text-[19px] font-bold">{t.list}</h2>
    {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={3} uzbek={uzbek} />
      : <>
        {state.data.items.length ? <ul className="mt-3 divide-y divide-divider">
          {state.data.items.map((batch) => <li key={batch.id}>
            <button type="button" onClick={() => onOpen(batch)} className="grid min-h-20 w-full gap-2 px-2 py-3 text-left hover:bg-card-surface sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center">
              <strong className="break-all">{batch.code}</strong><span className="break-words">{batch.carrier_name}</span>
              <span>{(lang === "ru" ? batch.locality_ru : batch.locality_tj) ?? "—"}</span>
              <span className="font-medium text-jade-ink">{t.phase[batch.state]}</span>
            </button>
          </li>)}
        </ul> : <p className="mt-4 text-sm text-ink-secondary" role="status">{t.noBatches}</p>}
        <Paging t={t} offset={offset} size={20} next={state.data.next_offset} change={onOffset} />
      </>}
  </section>;
}

function BatchView({ lang, uzbek, selected, offset, onOffset, onOpen }: { lang: Lang; uzbek: boolean; selected: SelectedBatch; offset: number; onOffset: (n: number) => void; onOpen: (value: SelectedParcel) => void }) {
  const t = copy[uzbek ? "uz" : lang];
  const [tab, setTab] = useState<"parcels" | "route" | "evidence" | "history">("parcels");
  const state = useOwnerRead(`${api}/${encodeURIComponent(selected.id)}?offset=${offset}`, ownerLogisticsBatchDetailSchema, 5_000);
  return <>
    <div className={uzbek ? "mb-4 flex gap-2 overflow-x-auto" : "mb-6 flex flex-wrap gap-2"} data-admin-no-swipe>
      {(["parcels", "route", "evidence", "history"] as const).map((id) => <button key={id} type="button" aria-pressed={tab === id}
        className={`${btn} ${tab === id ? "bg-cinnabar-soft" : "bg-paper-raised"}`} onClick={() => setTab(id)}>{t[id]}</button>)}
    </div>
    {state.status !== "ready" ? <section className={panel}><OwnerReadMessage lang={lang} state={state} rows={4} uzbek={uzbek} /></section> : (() => {
      const d = state.data;
      const metrics = [[t.carrier, d.batch.carrier_name], [t.transport, t[d.batch.mode]], [t.cost, money(d.cost)], [t.state, t.phase[d.batch.state]]];
      return <>
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {metrics.map(([label, value]) => <div key={label} className="min-w-0 rounded-2xl bg-paper-raised p-4">
            <p className="text-sm text-ink-secondary">{label}</p><p className="mt-2 break-words text-xl font-bold">{value}</p>
          </div>)}
        </div>
        <section className={panel}>
          <h2 className="text-[19px] font-bold">{t[tab]}</h2>
          {tab === "route" ? <Facts values={[
            [t.locality, (lang === "ru" ? d.batch.locality_ru : d.batch.locality_tj) ?? t.unknown],
            [t.tracking, d.tracking_code ?? t.unknown], [t.acceptance, date(d.accepted_at, lang, uzbek) ?? t.unknown],
            [t.dispatch, date(d.dispatched_at, lang, uzbek) ?? t.unknown], [t.arrival, date(d.arrived_at, lang, uzbek) ?? t.unknown],
            [t.released, date(d.released_at, lang, uzbek) ?? t.unknown],
          ]} /> : tab === "evidence" ? <Facts values={[[t.evidence, d.has_carrier_evidence ? t.recorded : t.unknown]]} />
          : tab === "history" ? <p role="status" className="mt-4 text-sm text-ink-secondary">{t.noHistory}</p>
          : <>
            {d.parcels.length === 0 ? <p role="status" className="mt-4 text-sm text-ink-secondary">{t.noParcels}</p> :
              <ul className="mt-3 divide-y divide-divider" aria-label={t.parcels}>
                {d.parcels.map((p) => <li key={p.id}><button type="button" onClick={() => onOpen(p)} className="grid min-h-20 w-full gap-2 px-2 py-3 text-left hover:bg-card-surface sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-center">
                  <strong className="break-all">{p.code} <span className="block text-xs">{p.order_ref}</span></strong>
                  <span>{p.quantity}</span><span>{money(p.cost)}</span><span>{t.custody[p.custody]}</span><span className="font-semibold text-cinnabar-dark">{t.open}</span>
                </button></li>)}
              </ul>}
            <Paging t={t} offset={offset} size={30} next={d.next_offset} change={onOffset} />
          </>}
        </section>
      </>;
    })()}
  </>;
}

function HandoverView({ lang, uzbek, batch, parcel }: { lang: Lang; uzbek: boolean; batch: SelectedBatch; parcel: SelectedParcel }) {
  const t = copy[uzbek ? "uz" : lang];
  const [tab, setTab] = useState(0);
  const [trackingSaved, setTrackingSaved] = useState(false);
  const path = `${api}/${encodeURIComponent(batch.id)}/parcels/${encodeURIComponent(parcel.id)}`;
  const state = useOwnerRead(path, ownerLogisticsHandoverSchema, 5_000);
  const deliveryWrite=useReviewedDeliveryWrite(`${path}/delivery`,state.retry);
  const tabs = <div className={uzbek ? "mb-4 flex gap-2 overflow-x-auto" : "mb-6 flex flex-wrap gap-2"} data-admin-no-swipe>
    {t.handoverTabs.map((label, i) => <button key={label} type="button" aria-pressed={tab === i}
      className={`min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold ${tab === i ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`}
      onClick={() => setTab(i)}>{label}</button>)}
  </div>;
  if (state.status !== "ready") return <>{tabs}<section className={panel}><OwnerReadMessage lang={lang} state={state} rows={4} uzbek={uzbek} /></section></>;
  const d = state.data;
  const parcelRows = [
    [t.parcelRef, d.parcel.code], [t.tracking, d.parcel.tracking_code ?? t.unknown], [t.quantity, d.parcel.quantity],
    [t.arrival, date(d.parcel.arrived_at, lang, uzbek) ?? t.unknown], [t.evidence, d.parcel.has_evidence ? t.recorded : t.unknown],
    [t.ready, d.release ? t.release[d.release.state] : t.unknown],
    [t.warehouse, d.release?.warehouse_name ?? t.unknown],
    [t.mode, d.release ? t[d.release.mode === "self_pickup" ? "pickup" : "delivery"] : t.unknown],
    [t.delivered, d.release?.has_evidence ? (date(d.release.handed_over_at, lang, uzbek) ?? t.recorded) : t.unknown],
  ] as const;
  const shownRows = tab === 1 ? [parcelRows[0], parcelRows[3], parcelRows[5], parcelRows[6]]
    : tab === 2 ? [parcelRows[0], parcelRows[5], parcelRows[7]]
    : tab === 3 ? [parcelRows[0], parcelRows[8]] : parcelRows;
  return <>{tabs}<div className={uzbek ? "grid gap-4 lg:grid-cols-2" : "grid gap-4 lg:grid-cols-[2fr_1fr]"}>
    <section className={panel}>
      <h2 className="text-[19px] font-bold">{t.parcelHeading}</h2>
      <Facts values={shownRows} />
      {uzbek && d.tracking_edit_revision && <div hidden={tab !== 0}><TrackingEditor key={d.tracking_edit_revision}
        path={`${path}/tracking`} initial={d.parcel.tracking_code} revision={d.tracking_edit_revision}
        saved={() => { setTrackingSaved(true); state.retry(); }} /></div>}
      {uzbek && tab === 1 && d.pickup_edits && <PickupReadinessControl path={`${path}/pickup-ready`}
        versions={d.pickup_edits} changed={state.retry}/>}
      {uzbek && tab === 2 && d.reviewed_delivery && <ReviewedCarrierDeliveryOwnerControl key={d.reviewed_delivery.intent_revision}
        data={d.reviewed_delivery} write={deliveryWrite} />}
      {uzbek && tab === 3 && d.handover_edits && <div className="mt-3"><HandoverEvidenceControl
        key={d.handover_edits.release_revision} path={`${path}/handover`} versions={d.handover_edits} reload={state.retry}/></div>}
      {uzbek && trackingSaved && <p role="status" className="mt-2 text-sm">Кузатув рақами сақланди.</p>}
    </section>
    <section className={panel}>
      <h2 className="text-[19px] font-bold">{t.ops}</h2>
      <Facts values={[
        [t.freight, d.release?.seller_freight_paid ? t.recorded : t.unknown],
        [t.consent, d.delivery?.consent_confirmed ? t.recorded : t.unknown],
        [t.fee, d.delivery?.accepted_fee_minor != null ? money({ minor: d.delivery.accepted_fee_minor, currency: "TJS" }) : t.unknown],
        [t.receipt, d.receipt ? `${d.receipt.received}/${d.receipt.total}` : t.unknown],
        ...(d.receipt?.disputed ? [[t.dispute, d.receipt.disputed] as const] : []),
        ...(d.receipt?.storage_exception ? [[t.storage, t.recorded] as const] : []),
      ]} />
      {d.delivery?.accepted_fee_minor != null && <p className="mt-4 text-sm text-ink-secondary">{t.carrierFee}</p>}
    </section>
  </div></>;
}

function Facts({ values }: { values: readonly (readonly [string, ReactNode])[] }) {
  return <dl className="mt-3 divide-y divide-divider">
    {values.map(([label, value]) => <div key={label} className="grid min-h-[68px] items-center gap-2 py-3 sm:grid-cols-[1fr_1.5fr]">
      <dt className="text-sm text-ink-secondary">{label}</dt><dd className="min-w-0 break-words font-medium">{value}</dd>
    </div>)}
  </dl>;
}
function Paging({ t, offset, size, next, change }: { t: Copy; offset: number; size: number; next: number | null; change: (position: number) => void }) {
  return offset > 0 || next !== null ? <div className="mt-4 flex gap-2">
    {offset > 0 && <button className={btn} type="button" onClick={() => change(offset - size)}>{t.prev}</button>}
    {next !== null && <button className={btn} type="button" onClick={() => change(next)}>{t.next}</button>}
  </div> : null;
}
function money(value: { minor: number; currency: string } | null) {
  return value ? `${(value.minor / 100).toFixed(2)} ${value.currency}` : "—";
}
function date(value: string | null, lang: Lang, uzbek: boolean) {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? new Intl.DateTimeFormat(uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : "tg-TJ", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dushanbe",
  }).format(parsed) : null;
}
