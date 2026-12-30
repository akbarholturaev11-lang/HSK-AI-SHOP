import { useState, type ReactNode } from "react";
import { z } from "zod";
import type { AccessClient } from "./access/api";
import type { Lang } from "./access/copy";
import { ownerCommerceRecordPath } from "./queue-record";
import { OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";
import { PurchaseRecordingControl } from "./PurchaseRecordingControl";
import { QuoteOwnerActions } from "./QuoteOwnerActions";

const text = z.string().nullable();
const number = z.number().int().nonnegative().nullable();
const currency = z.enum(["CNY", "TJS", "USD"]).nullable();
const quote = z.object({
  order_ref: z.string(), label: z.string(), quantity: z.number().int().positive(), quote_revision: z.number().int(),
  quote_status: text, currency, total_minor: number, expires_at: text, draft_status: text, cost_verified: number,
  source_unit_cost_minor: number.optional(), source_currency: text.optional(), shipping_estimate_tjs_minor: number.optional(), service_fee_tjs_minor: number.optional(),
}).strict();
const signedInt = z.number().int().nullable();
const purchase = z.object({
  order_ref: z.string(), task_status: z.enum(["prepared_pending_checks", "ready_to_purchase"]), contract_kind: z.enum(["salam", "custom_agency"]),
  supplier_platform: text, source_url: text.optional(), exact_variant_spec: text, quantity: number,
  order_revision: number.optional(), agreed_minor: number.optional(), agreed_currency: currency.optional(),
  can_record: number.optional(), cancel_asked: number.optional(),
  price_discrepancy_minor: signedInt.optional(), unused_principal_owed_minor: number.optional(),
  attempt_status: z.enum(["in_progress", "outcome_unknown", "confirmed_purchased", "failed_not_purchased", "cancelled_before_purchase"]).nullable(),
  approved_ceiling_minor: number, approved_currency: currency, actual_cost_minor: number, actual_currency: currency, purchased_at: text,
}).strict();
const quoteSchema = z.object({ items: z.array(quote).max(50) }).strict();
const purchaseSchema = z.object({ items: z.array(purchase).max(50) }).strict();
const copy = {
  tj: { queue: "Фармоишҳо", quotes: "Дархостҳо", purchase: "Харид аз фурӯшанда", buy: "Харид", offer: "Пешниҳод", revision: "Нусха", browse: "Бозгашт ба рӯйхат", extra: ["Манбаи аслӣ", "Санҷиши шартҳо", "Сабти лоиҳа"], calc: "Ҳисоб", actual: "Сабти харид", blocked: "Танҳо барои дидан", empty: "Ҳоло сабт мавҷуд нест.", current: "Сабтҳои охирин (то 50)", details: "Нарх ва шартҳои дархост", actualDetails: "Хариди воқеӣ", checks: "Далел ва санҷиш", unavailable: "Маълумот дастрас нест", labels: ["Дархости муштарӣ", "Арзиши як воҳид", "Интиқол ба анбор (тахмин)", "Ҳаққи хизмат", "Эътибор то", "Ҷамъи пешниҳод"], buyLabels: ["Манбаъ", "Навъ ва миқдор", "Ҳадди харид", "Маблағи воқеӣ", "Ҳолати харид", "Санаи тасдиқ"], verified: "Арзиши лоиҳа санҷида шудааст", draft: "Лоиҳа нигоҳ дошта шуд", ready: "Санҷишҳои омодагӣ сабт шудаанд", pending: "Ҳанӯз санҷиш лозим", approval: "Тасдиқ ё фармоиши нав аз ин экран иҷро намешавад.", unknown: "Натиҷаи беруна номаълум аст; харидро такрор накунед.", status: { issued: "Пешниҳод фиристода шуд", accepted: "Пешниҳод қабул шуд", expired: "Муҳлат гузашт", superseded: "Иваз шудааст", held_unresolved_funds: "Маблағ ҳанӯз муайян нест", in_progress: "Дар ҷараён", outcome_unknown: "Натиҷа номаълум", confirmed_purchased: "Харид тасдиқ шуд", failed_not_purchased: "Харид анҷом нашуд", cancelled_before_purchase: "Пеш аз харид бекор шуд" } },
  ru: { queue: "Заказы", quotes: "Запросы", purchase: "Закупка у поставщика", buy: "Закупка", offer: "Предложение", revision: "Версия", browse: "Назад к списку", extra: ["Первоисточник", "Проверка условий", "Запись черновика"], calc: "Расчёт", actual: "Запись закупки", blocked: "Только просмотр", empty: "Сохранённых записей пока нет.", current: "Последние записи (до 50)", details: "Цена и условия запроса", actualDetails: "Фактическая закупка", checks: "Данные и проверки", unavailable: "Данные недоступны", labels: ["Запрос клиента", "Цена за единицу", "Доставка на склад (оценка)", "Плата за услугу", "Действует до", "Итого по предложению"], buyLabels: ["Источник", "Вариант и количество", "Лимит закупки", "Фактическая сумма", "Статус закупки", "Дата подтверждения"], verified: "Стоимость в черновике проверена", draft: "Черновик сохранён", ready: "Проверки готовности записаны", pending: "Нужна проверка", approval: "Этот экран не подтверждает предложение и не создаёт закупку.", unknown: "Внешний результат неизвестен. Не повторяйте закупку.", status: { issued: "Предложение выдано", accepted: "Предложение принято", expired: "Срок истёк", superseded: "Заменено", held_unresolved_funds: "Средства не сверены", in_progress: "В процессе", outcome_unknown: "Результат неизвестен", confirmed_purchased: "Закупка подтверждена", failed_not_purchased: "Закупка не состоялась", cancelled_before_purchase: "Отменена до закупки" } },
} as const;

const UZ = {
  queue: "Буюртмалар", quotes: "Нарх таклифлари", purchase: "Товар хариди", buy: "Харид", offer: "Нарх таклифи",
  revision: "Версия", browse: "Рўйхатга қайтиш", extra: ["Манба", "Шартлар", "Қоралама"], calc: "Ҳисоб",
  actual: "Харид ёзуви", blocked: "Фақат кўриш", empty: "Ҳозирча ёзув йўқ.", current: "Охирги ёзувлар (кўпи билан 50 та)",
  details: "Нарх ва шартлар", actualDetails: "Ҳақиқий харид", checks: "Далиллар ва текширув", unavailable: "Маълумот йўқ",
  labels: ["Мижоз сўрови", "Дона нархи", "Омборга етказиш тахмини", "Хизмат ҳақи", "Амал қилиш муддати", "Жами сумма"],
  buyLabels: ["Манба", "Тури ва сони", "Харид лимити", "Ҳақиқий сумма", "Харид ҳолати", "Тасдиқланган сана"],
  verified: "Қоралама қиймати текширилган", draft: "Қоралама сақланган", ready: "Тайёрлик текшируви сақланган",
  pending: "Текшириш керак", approval: "Бу экран таклифни тасдиқламайди ва янги харид қилмайди.",
  unknown: "Ташқи натижа номаълум; харидни такрорламанг.",
  status: {
    issued: "Таклиф юборилган", accepted: "Таклиф қабул қилинган", expired: "Муддати ўтган",
    superseded: "Алмаштирилган", held_unresolved_funds: "Маблағ ҳали аниқ эмас", in_progress: "Жараёнда",
    outcome_unknown: "Натижа номаълум", confirmed_purchased: "Харид тасдиқланган",
    failed_not_purchased: "Харид амалга ошмаган", cancelled_before_purchase: "Хариддан олдин бекор қилинган",
  },
} as const;

const money = (n: number | null | undefined, unit: string | null | undefined) => n == null || !unit || !/^(CNY|TJS|USD)$/.test(unit) ? "—" : `${(n / 100).toFixed(2)} ${unit}`;
function quoteStatus(row: z.infer<typeof quote>): string | null {
  return row.quote_status === "issued" && row.expires_at !== null && Date.parse(row.expires_at) <= Date.now() ? "expired" : row.quote_status;
}
function statusLabel(lang: Lang, key: string | null, uzbek = false) {
  const t = uzbek ? UZ : copy[lang];
  return key ? (t.status as Record<string, string>)[key] ?? t.unavailable : t.pending;
}

type Area = "quotes" | "purchase";
type EvidenceProps = { lang: Lang; client?: AccessClient | undefined; navigate?: ((path: string) => void) | undefined; recordRef?: string | undefined; uzbek?: boolean; hasContextBack?: boolean };
export function OrderEvidence({ area, ...props }: EvidenceProps & { area: Area }) {
  return area === "quotes" ? <QuoteEvidence {...props} /> : <PurchaseEvidence {...props} />;
}
function openRecord(area: Area, ref: string, navigate: EvidenceProps["navigate"], local: (ref: string) => void) {
  const path = ownerCommerceRecordPath(area, ref);
  if (path && navigate) navigate(path);
  else if (path) local(ref);
}
function QuoteEvidence({ lang, navigate, recordRef, uzbek = false, hasContextBack = false }: EvidenceProps) {
  const t = uzbek ? UZ : copy[lang];
  const endpoint = "/api/v1/owner/custom-commerce/quotes";
  const api = useOwnerRead(recordRef ? `${endpoint}?record=${encodeURIComponent(recordRef)}` : endpoint, quoteSchema, 12_000);
  const [ref, select] = useState<string>();
  const rows = api.status === "ready" ? api.data.items : [];
  const row = rows.find((item) => item.order_ref === (recordRef ?? ref));
  return <Workspace lang={lang} area="quotes" navigate={navigate} uzbek={uzbek} hasContextBack={hasContextBack} refValue={row?.order_ref} revision={row?.quote_revision} summary={row?.label}
    back={() => recordRef && navigate ? navigate("/admin/quotes") : select(undefined)} list={api.status === "ready" ? (recordRef && !row ? [] : rows).map((item) => <button key={item.order_ref} type="button" onClick={() => openRecord("quotes", item.order_ref, navigate, select)} className="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-3 text-left">
      <strong className="break-words">{item.label}</strong><span>{item.order_ref} · {statusLabel(lang, quoteStatus(item), uzbek)}</span>
    </button>) : <OwnerReadMessage lang={lang} state={api} rows={4} uzbek={uzbek} />} empty={api.status === "ready" && (!rows.length || Boolean(recordRef && !row))}
    detail={row ? <Fields labels={t.labels} values={[`${row.label} · ${row.quantity}`, money(row.source_unit_cost_minor, row.source_currency),
      money(row.shipping_estimate_tjs_minor, row.currency), money(row.service_fee_tjs_minor, row.currency),
      row.expires_at, money(row.total_minor, row.currency)]} /> : null}
    aside={row ? <><p>{statusLabel(lang, quoteStatus(row), uzbek)}</p>
      {uzbek && recordRef && <QuoteOwnerActions key={recordRef} reference={recordRef} lang={lang} onChanged={api.retry} />}
      {row.draft_status && <p>{row.cost_verified === 1 ? t.verified : t.draft}</p>}</> : null} />;
}
function PurchaseEvidence({ lang, client, navigate, recordRef, uzbek = false, hasContextBack = false }: EvidenceProps) {
  const t = uzbek ? UZ : copy[lang];
  const api = useOwnerRead(recordRef ? `/api/v1/owner/custom-commerce/purchases?record=${encodeURIComponent(recordRef)}`
    : "/api/v1/owner/custom-commerce/purchases", purchaseSchema, 12_000);
  const [ref, select] = useState<string>();
  const rows = api.status === "ready" ? api.data.items : [];
  const row = rows.find((item) => item.order_ref === (recordRef ?? ref));
  const outcome = (item: z.infer<typeof purchase>) => item.attempt_status === "confirmed_purchased" && item.purchased_at === null
    ? t.unavailable : item.attempt_status ? statusLabel(lang, item.attempt_status, uzbek) : t.pending;
  return <Workspace lang={lang} area="purchase" navigate={navigate} uzbek={uzbek} hasContextBack={hasContextBack} refValue={row?.order_ref} summary={row?.exact_variant_spec ?? undefined} back={() => recordRef && navigate ? navigate("/admin/purchase") : select(undefined)}
    list={api.status === "ready" ? (recordRef && !row ? [] : rows).map((item) => <button key={item.order_ref} type="button" onClick={() => openRecord("purchase", item.order_ref, navigate, select)} className="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-3 text-left">
      <strong>{item.order_ref}</strong><span>{outcome(item)}</span>
    </button>) : <OwnerReadMessage lang={lang} state={api} rows={4} uzbek={uzbek} />} empty={api.status === "ready" && (!rows.length || Boolean(recordRef && !row))}
    detail={row ? <Fields labels={t.buyLabels} values={[row.supplier_platform, [row.exact_variant_spec, row.quantity].filter((value) => value != null).join(" · "),
      money(row.approved_ceiling_minor, row.approved_currency), money(row.actual_cost_minor, row.actual_currency), outcome(row), row.purchased_at]} /> : null}
    aside={row ? <><p>{row.attempt_status === "outcome_unknown" ? t.unknown : row.task_status === "ready_to_purchase" ? t.ready : t.pending}</p>
      {uzbek && client && <PurchaseRecordingControl key={`${row.order_ref}:${row.order_revision ?? 0}:${row.attempt_status ?? "none"}`} item={row} client={client} onChanged={api.retry} />}</> : null} />;
}
function Fields({ labels, values }: { labels: readonly string[]; values: (string | null | undefined)[] }) {
  return <dl className="mt-[18px] divide-y divide-divider">{labels.map((label, index) => <div className="grid min-h-[77px] items-center gap-1 py-3 sm:grid-cols-[220px_1fr] sm:gap-2" key={label}>
    <dt className="text-sm text-ink-secondary">{label}</dt><dd className="flex min-h-12 min-w-0 items-center break-words rounded-[10px] bg-paper px-3.5 font-semibold">{values[index] || "—"}</dd>
  </div>)}</dl>;
}
function Workspace({ lang, area, navigate, refValue, revision, summary, back, list, empty, detail, aside, uzbek = false, hasContextBack = false }: {
  lang: Lang; area: Area; uzbek?: boolean; hasContextBack?: boolean; navigate?: ((path: string) => void) | undefined; refValue?: string | undefined; revision?: number | undefined; summary?: string | undefined;
  back: () => void; list: ReactNode; empty: boolean; detail: ReactNode; aside: ReactNode;
}) {
  const t = uzbek ? UZ : copy[lang];
  const isQuote = area === "quotes";
  const title = refValue ? `${isQuote ? t.offer : t.buy} ${refValue}` : t[area];
  const payment = refValue ? ownerCommerceRecordPath("payments", refValue) : undefined;
  return <section data-testid={`custom-commerce-${area}`}>
    {!uzbek && <p className="min-h-5 text-sm leading-5 text-ink-secondary"><a href="/admin/queue" onClick={(e) => {
      if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
      e.preventDefault(); navigate("/admin/queue");
    }}>{t.queue}</a>{` / ${t[area]}`}{revision && revision > 0 ? ` / ${t.revision} ${revision}` : ""}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="min-w-0 break-words text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{title}</h1>
      {payment && uzbek ? <a href={payment} className="inline-flex min-h-11 items-center rounded-xl bg-cinnabar-dark px-4 font-semibold" onClick={(event) => {
        if (!navigate || event.button || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault(); navigate(payment);
      }}>Тўловни текшириш</a> : <span className="inline-flex min-h-11 items-center rounded-xl bg-card-surface px-4 text-sm text-ink-secondary">{t.blocked}</span>}
    </header>
    <div className="mt-[32px] flex flex-wrap items-center gap-2.5">
      <span className="inline-flex min-h-10 items-center rounded-[10px] bg-ink px-4 text-sm font-medium text-paper-raised">{isQuote ? t.calc : t.actual}</span>
      {isQuote && refValue && (uzbek && revision === 0 ? t.extra.slice(0, 2) : t.extra).map((label) => <span key={label} title={t.unavailable} aria-disabled="true" className="inline-flex min-h-10 items-center rounded-[10px] bg-paper-raised px-3 text-sm text-ink-secondary">{label}</span>)}
      {refValue && !hasContextBack && <button type="button" onClick={back} className="min-h-10 rounded-[10px] bg-paper-raised px-3 text-sm font-medium">{t.browse}</button>}
    </div>
    <div className={`mt-[26px] grid gap-5 ${refValue ? "lg:grid-cols-2" : ""}`}>
      <section data-testid="order-evidence-main" className="min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 lg:min-h-[664px]">
        <h2 className="text-[19px] font-bold leading-[27px]">{refValue ? isQuote ? t.details : t.actualDetails : t.current}</h2>
        <div className="mt-[19px]">{refValue ? <><div className="flex min-h-[94px] items-center rounded-xl bg-card-surface px-4 text-xl font-bold break-words">{summary || refValue}</div>{detail}</> : empty ? <p className="text-sm text-ink-secondary">{t.empty}</p> : list}</div>
      </section>
      {refValue && <aside className="min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 lg:min-h-[664px]">
        <h2 className="mb-4 text-[19px] font-bold leading-[27px]">{t.checks}</h2><div className="space-y-3 text-sm">{aside}<p className="text-ink-secondary">{t.approval}</p></div>
      </aside>}
    </div>
  </section>;
}
