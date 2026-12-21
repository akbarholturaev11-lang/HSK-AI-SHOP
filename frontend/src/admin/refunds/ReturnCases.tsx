import { useCallback, useState } from "react";
import { z } from "zod";
import type { AccessClient } from "../access/api";
import { RefundProofControls } from "./RefundProofControls";
import type { Lang } from "../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { AdminBackButton } from "../navigation/BackButton";
import { useNestedAdminReadBack } from "../navigation/nested";

const reasons = ["cancel_before_purchase", "delay_or_non_delivery", "defect_or_damaged", "wrong_or_missing_item", "other_lawful_remedy"] as const;
const routes = ["pre_purchase_cancellation", "pre_receipt_remedy_review", "in_flight_remedy_review", "post_receipt_return_review"] as const;
const custody = ["pre_purchase", "in_transit", "at_warehouse", "received"] as const;
const statuses = ["active", "unknown_reconciling", "closed", "refunded"] as const;
const pageSchema = z.object({ items: z.array(z.object({
  case_ref: z.string(), order_ref: z.string(), quantity: z.number().int().positive(),
  reason_code: z.enum(reasons), route: z.enum(routes), custody_state: z.enum(custody),
  status: z.enum(statuses), evidence_status: z.enum(["provided", "unavailable_support_fallback"]),
  support_assisted: z.union([z.literal(0), z.literal(1)]), contract_kind: z.enum(["salam", "custom_agency"]),
  title_tj: z.string().nullable(), title_ru: z.string().nullable(), line_no: z.number().int().positive().nullable(),
  verified_refunded_minor: z.number().int().nonnegative().nullable(), finance_link: z.union([z.literal(0), z.literal(1)]),
}).strict()).max(20), next_offset: z.number().int().nonnegative().nullable() }).strict();

const copy = {
  tj: { title: "Парвандаҳои баргардонӣ", orders: "Фармоишҳо", case: "Парванда", active: "Дар баррасӣ", history: "Таърих", review: "Баррасӣ", back: "Ба рӯйхат", prev: "Пеш", next: "Баъд", empty: "Дар ин бахш ҳоло парванда нест.", external: "Баргардонии хариди LakLak аз ҷониби LakLak баррасӣ мешавад.", detail: "Сабаб ва роҳи ҳал", decision: "Ҳолат ва ҳисоб", finance: "Кушодани далелҳои молиявӣ", known: "Интиқол тасдиқ шуд", provided: "Далел сабт шудааст", waiting: "Далел дастрас нест; ба дастгирӣ муроҷиат кунед.", readOnly: "Танҳо барои дидан", unknown: "Маълумот дастрас нест", held: "Қарор ё интиқоли маблағ аз ин экран иҷро намешавад.", listed: "Сабтҳои парванда", item: "Мавқеи", count: "Миқдор", labels: ["Навъи дархост", "Марҳила", "Далел", "Нигоҳдорӣ", "Бозгашт ба манбаъ", "Хариди алоҳида"], reasons: ["Бекоркунӣ пеш аз харид", "Таъхир ё нарасидани мол", "Нуқсон ё осеб", "Моли нодуруст ё намерасида", "Сабаби дигари қонунӣ"], routes: ["Бекоркунӣ пеш аз харид", "Баррасӣ пеш аз қабул", "Баррасӣ дар роҳ", "Баррасӣ пас аз қабул"], custody: ["Пеш аз харид", "Дар роҳ", "Дар анбор", "Қабул шудааст"], states: ["Дар баррасӣ", "Интиқол санҷида мешавад", "Пӯшида", "Баргардонида шуд"] },
  ru: { title: "Дела по возвратам", orders: "Заказы", case: "Дело", active: "На рассмотрении", history: "История", review: "Рассмотрение", back: "К списку", prev: "Назад", next: "Далее", empty: "В этом разделе пока нет дел.", external: "Возвраты покупок в LakLak ведёт сам LakLak.", detail: "Причина и решение", decision: "Статус и расчёт", finance: "Открыть сведения о выплатах", known: "Перевод подтверждён", provided: "Доказательство сохранено", waiting: "Доказательство недоступно; нужна поддержка.", readOnly: "Только просмотр", unknown: "Данные недоступны", held: "Здесь нельзя принять решение или перевести деньги.", listed: "Сохранённые дела", item: "Позиция", count: "Количество", labels: ["Причина обращения", "Этап", "Доказательство", "Хранение", "Возврат поставщику", "Отдельный выкуп"], reasons: ["Отмена до покупки", "Задержка или непоставка", "Дефект или повреждение", "Не тот товар или недостача", "Другое законное основание"], routes: ["Отмена до покупки", "Рассмотрение до получения", "Рассмотрение в пути", "Рассмотрение после получения"], custody: ["До закупки", "В пути", "На складе", "Получен"], states: ["На рассмотрении", "Перевод на сверке", "Закрыто", "Возвращено"] },
  uz: {
    title: "Қайтаришлар", orders: "Буюртмалар", case: "Қайтариш", active: "Кўриб чиқилмоқда", history: "Тарих",
    review: "Кўриб чиқиш", back: "Рўйхатга қайтиш", prev: "Олдинги", next: "Кейинги", empty: "Бу бўлимда ҳали қайтариш йўқ.",
    external: "LakLak харидлари бўйича қайтаришни LakLak кўриб чиқади.", detail: "Сабаб ва текширув",
    decision: "Ҳолат ва ҳисоб", finance: "Пул қайтариш рўйхати", known: "Ўтказма тасдиқланган",
    provided: "Далил сақланган", waiting: "Далил йўқ. Керак бўлса, ёрдам хизматига мурожаат қилинг.",
    readOnly: "Фақат кўриш", unknown: "Маълумот йўқ", held: "Қарор қабул қилиш ва пул ўтказиш бу ерда бажарилмайди.",
    listed: "Қайтариш рўйхати", item: "Маҳсулот", count: "Миқдор",
    labels: ["Сабаб", "Босқич", "Далил", "Товар қаерда", "Етказиб берувчига қайтариш", "Алоҳида сотиб олиш"],
    reasons: ["Хариддан олдин бекор қилиш", "Кечиккан ёки етмаган", "Нуқсон ёки шикаст", "Нотўғри ёки етишмаган товар", "Бошқа қонуний асос"],
    routes: ["Хариддан олдин бекор қилиш", "Олишдан олдин кўриб чиқиш", "Йўлда кўриб чиқиш", "Олгандан кейин кўриб чиқиш"],
    custody: ["Хариддан олдин", "Йўлда", "Омборда", "Олинган"],
    states: ["Кўриб чиқилмоқда", "Ўтказма текшириляпти", "Ёпилган", "Қайтарилган"],
  },
} as const;

export function ReturnCases({ lang, navigate, uzbek = false, client }: { lang: Lang; navigate?: ((path: string) => void) | undefined; uzbek?: boolean; client?:AccessClient|undefined }) {
  const t = copy[uzbek ? "uz" : lang];
  const [view, setView] = useState<"active" | "history">("active");
  const [offset, setOffset] = useState(0);
  const [selected, select] = useState<string>();
  const state = useOwnerRead(`/api/v1/owner/return-cases?view=${view}&offset=${offset}`, pageSchema, 12_000);
  const data = state.status === "ready" ? state.data : null;
  const row = data?.items.find((item) => item.case_ref === selected);
  const close = useCallback(() => select(undefined), []);
  const frames = useNestedAdminReadBack(uzbek, selected ? "case" : "list", selected ? 1 : 0, close);
  const target = row ? (lang === "ru" ? row.title_ru : row.title_tj) || (row.line_no ? `${t.item} ${row.line_no}` : t.unknown) : "";
  const panel = "min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 lg:min-h-[664px]";
  const link = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    e.preventDefault(); navigate(path);
  };
  return <div ref={frames.bodyRef} data-testid="return-cases">
    {uzbek ? (selected && <AdminBackButton onBack={frames.back} />)
      : <p className="min-h-5 text-sm leading-5 text-ink-secondary"><a href="/admin/queue" onClick={(e) => link(e, "/admin/queue")}>{t.orders}</a>{` / ${t.title}`}{row ? ` / ${row.order_ref}` : ""}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="min-w-0 break-words text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{row ? `${t.case} ${row.case_ref}` : t.title}</h1>
      {!uzbek && <span className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-card-surface px-4 text-sm font-semibold text-ink-secondary sm:w-[272px]">{t.readOnly}</span>}
    </header>
    <div className="mt-[32px] flex flex-wrap items-center gap-2.5">
      {row ? (uzbek ? null : <><span className="inline-flex min-h-10 items-center rounded-[10px] bg-ink px-4 text-sm font-medium text-paper-raised">{t.review}</span>
        <button type="button" className="min-h-10 rounded-[10px] bg-paper-raised px-3 text-sm" onClick={frames.back}>{t.back}</button></>)
        : (["active", "history"] as const).map((kind) => <button type="button" aria-pressed={kind === view} key={kind}
          className={`min-h-10 rounded-[10px] px-4 text-sm ${kind === view ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink"}`}
          onClick={() => { setView(kind); setOffset(0); }}>{t[kind]}</button>)}
    </div>
    <div className={`mt-5 grid gap-4 ${row ? uzbek ? "lg:grid-cols-2" : "lg:grid-cols-[674fr_380fr]" : ""}`}>
      <section data-testid="return-cases-panel" className={panel} aria-busy={state.status === "loading" || undefined}>
        <h2 className="text-[19px] font-bold leading-[27px]">{row ? t.detail : t.listed}</h2>
        {row ? <>
          <div className="mt-[19px] flex min-h-[94px] flex-col justify-center gap-1 rounded-xl bg-card-surface px-4">
            <strong className="break-words text-xl">{target}</strong><span className="text-sm text-ink-secondary">{row.order_ref} · {t.count}: {row.quantity}</span>
          </div>
          <dl className="mt-[18px] divide-y divide-divider">{[
            t.reasons[reasons.indexOf(row.reason_code)], t.routes[routes.indexOf(row.route)], row.evidence_status === "provided" ? t.provided : t.waiting,
            t.custody[custody.indexOf(row.custody_state)], t.unknown, t.unknown,
          ].map((value, index) => <div className="grid min-h-[77px] items-center gap-2 py-3 sm:grid-cols-[220px_1fr]" key={t.labels[index]}>
            <dt className="text-sm text-ink-secondary">{t.labels[index]}</dt><dd className="flex min-h-12 items-center rounded-[10px] bg-paper px-3.5 font-semibold">{value}</dd>
          </div>)}</dl>
        </> : <div className="mt-4">
          <p className="mb-2 text-sm text-ink-secondary">{t.external}</p>
          {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={4} uzbek={uzbek} />
            : !data?.items.length ? <p className="py-5 text-sm">{t.empty}</p>
              : data.items.map((item) => <button key={item.case_ref} type="button" onClick={() => { frames.forward(); select(item.case_ref); }} className="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-3 text-left">
                <strong>{item.order_ref}</strong><span className="break-all text-sm">{item.case_ref}</span><span>{t.states[statuses.indexOf(item.status)]}</span>
              </button>)}
          {(offset > 0 || data?.next_offset != null) && <div className="mt-4 flex justify-between">
            <button type="button" className="min-h-11 px-3 disabled:opacity-50" disabled={offset === 0 || state.status === "loading"} onClick={() => setOffset(offset - 20)}>{t.prev}</button>
            <button type="button" className="min-h-11 px-3 disabled:opacity-50" disabled={data?.next_offset == null} onClick={() => { if (data?.next_offset != null) setOffset(data.next_offset); }}>{t.next}</button>
          </div>}
        </div>}
      </section>
      {row && <aside className={panel}>
        <h2 className="text-[19px] font-bold leading-[27px]">{t.decision}</h2>
        <p className="mt-4 font-semibold">{t.states[statuses.indexOf(row.status)]}</p>
        {row.verified_refunded_minor !== null && <p className="mt-3 text-sm">{t.known}: {(row.verified_refunded_minor / 100).toFixed(2)} TJS</p>}
        {row.finance_link === 1 && <a href="/admin/refunds" onClick={(e) => link(e, "/admin/refunds")} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark">{t.finance}</a>}
        {uzbek&&client?<RefundProofControls key={row.case_ref} caseRef={row.case_ref} client={client} refreshList={()=>{
          select(undefined);setView("history");setOffset(0);state.retry();
        }}/> : <p className="mt-4 text-sm text-ink-secondary">{t.held}</p>}
        <p className="mt-2 text-sm text-ink-secondary">{t.external}</p>
      </aside>}
    </div>
  </div>;
}
