import { BankVerification, type Receipt } from "./BankVerification";
import type { AccessClient } from "./access/api";
import { PaymentReceiptReview } from "./PaymentReceiptReview";
import { useCallback, useState, type ReactNode } from "react";
import { z } from "zod";
import type { Lang } from "./access/copy";
import { ownerCommerceRecordPath } from "./queue-record";
import { OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";
import { AdminBackButton } from "./navigation/BackButton";
import { useNestedAdminReadBack } from "./navigation/nested";
import { MoneyBackPanel } from "./refunds/MoneyBackPanel";

const paymentStates = ["awaiting_transfer", "receipt_submitted_pending_owner", "verified_paid", "expired_unpaid"] as const;
const refundStates = ["approved_pending", "transfer_in_progress", "unknown_reconciling", "verified_refund", "failed"] as const;
const paymentSchema = z.object({ items: z.array(z.object({
  order_ref: z.string(), currency: z.literal("TJS"), due_minor: z.number().int().nonnegative(), payment_state: z.enum(paymentStates),
  verified_minor: z.number().int().nonnegative().nullable(), expires_at: z.string(), received_at: z.string().nullable(),
}).strict()).max(50) }).strict();
const refundSchema = z.object({ items: z.array(z.object({
  order_ref: z.string(), currency: z.string(), amount_minor: z.number().int().positive(), status: z.enum(refundStates),
  verified_at: z.string().nullable(),
}).strict()).max(50) }).strict();

type Area = "payments" | "refunds";
const copy = {
  ru: {
    finance: "Финансы", payments: "Сверка оплаты", refunds: "Возврат средств", custom: "Только индивидуальные заказы",
    list: "Последние записи", empty: "Сохранённых записей пока нет.", back: "К списку", readonly: "Только просмотр",
    payTitle: "Сверка с операциями банка", refundTitle: "Расчёт возврата", payAside: "Проверка оплаты", refundAside: "Фактический перевод",
    payLabels: ["Сумма по инструкции", "Подтверждено банком", "Номер банковской операции", "Последнее поступление", "Доказательство", "Инструкция действует до", "Состояние инструкции"],
    refLabels: ["Основание", "Полученные средства", "Возвращено раньше", "Сумма по заявке", "Реквизиты получателя", "Номер перевода", "Доказательство"],
    payStates: ["Ожидает перевода", "Чек ожидает проверки", "Оплата подтверждена", "Не оплачено в срок"],
    refStates: ["Одобрено, перевод не подтверждён", "Перевод в процессе", "Перевод на сверке", "Перевод подтверждён", "Перевод не выполнен"],
    payLink: "Очередь заказов", returnLink: "Дела по возвратам", history: "История уведомлений",
    unavailable: "Не отображается", unknown: "Не подтверждено", safe: "Нет команд подтверждения, перевода или выгрузки.", agency: "Расчёт по индивидуальному заказу",
    partial: "Частичный возврат", completed: "Завершённые", buyout: "Отдельный выкуп", all: "Все записи",
    verifiedAt: "Дата подтверждения",
  },
  tj: {
    finance: "Молия", payments: "Санҷиши пардохт", refunds: "Баргардонии маблағ", custom: "Танҳо фармоишҳои инфиродӣ",
    list: "Сабтҳои охирин", empty: "Ҳоло сабт мавҷуд нест.", back: "Ба рӯйхат", readonly: "Танҳо барои дидан",
    payTitle: "Муқоиса бо амалиёти бонк", refundTitle: "Ҳисоби маблағи баргардонӣ", payAside: "Санҷиши пардохт", refundAside: "Интиқоли воқеӣ",
    payLabels: ["Маблағ аз рӯи дастур", "Бонк тасдиқ кард", "Рақами амалиёти бонк", "Воридоти охирин", "Далел", "Муҳлати дастур", "Ҳолати дастур"],
    refLabels: ["Асос", "Маблағи гирифташуда", "Қаблан баргашта", "Маблағ аз рӯи дархост", "Реквизитҳои қабулкунанда", "Рақами интиқол", "Далел"],
    payStates: ["Интизори интиқол", "Расид санҷида мешавад", "Пардохт тасдиқ шуд", "Дар муҳлат пардохт нашуд"],
    refStates: ["Қабул шуд, интиқол тасдиқ нашудааст", "Интиқол дар ҷараён", "Интиқол санҷида мешавад", "Интиқол тасдиқ шуд", "Интиқол иҷро нашуд"],
    payLink: "Навбати фармоишҳо", returnLink: "Парвандаҳои баргардонӣ", history: "Таърихи огоҳиҳо",
    unavailable: "Намоиш дода намешавад", unknown: "Тасдиқ нашудааст", safe: "Тасдиқ, интиқол ё зеркашӣ аз ин экран анҷом дода намешавад.", agency: "Ҳисоби фармоиши инфиродӣ",
    partial: "Қисман", completed: "Анҷомёфта", buyout: "Хариди алоҳида", all: "Ҳамаи сабтҳо",
    verifiedAt: "Санаи тасдиқ",
  },
} as const;

const UZ = {
  finance: "Молия", payments: "Тўловни текшириш", refunds: "Пул қайтариш", custom: "Махсус буюртмалар",
  list: "Охирги ёзувлар", empty: "Ҳозирча ёзув йўқ.", back: "Рўйхатга қайтиш", readonly: "Фақат кўриш",
  payTitle: "Банк амали билан солиштириш", refundTitle: "Қайтариш ҳисоби", payAside: "Тўлов ҳолати", refundAside: "Ҳақиқий ўтказма",
  payLabels: ["Кутилаётган сумма", "Тасдиқланган банк тушуми", "Банк амали рақами", "Охирги тушум", "Далил", "Кўрсатма муддати", "Тўлов ҳолати"],
  refLabels: ["Асос", "Тушган маблағ", "Аввал қайтарилган", "Сўралган сумма", "Олувчи реквизити", "Ўтказма рақами", "Далил"],
  payStates: ["Ўтказма кутилмоқда", "Чекни текшириш керак", "Тўлов тасдиқланган", "Муддатида тўланмаган"],
  refStates: ["Маъқулланган, ўтказма тасдиқланмаган", "Ўтказма жараёнда", "Ўтказма текшириляпти", "Ўтказма тасдиқланган", "Ўтказма амалга ошмаган"],
  payLink: "Буюртмалар навбати", returnLink: "Қайтариш ишлари", history: "Хабарлар тарихи",
  unavailable: "Кўрсатилмайди", unknown: "Тасдиқланмаган", safe: "Бу экрандан тўлов тасдиқланмайди ва пул ўтказилмайди.",
  agency: "Махсус буюртма ҳисоби", partial: "Қисман", completed: "Якунланган", buyout: "Алоҳида сотиб олиш", all: "Барча ёзувлар",
  verifiedAt: "Тасдиқланган сана",
  refundEvidenceOnly: "Ёзувни кўриш мумкин. Пул бу ердан ўтказилмайди.",
  refundMissing: "Бу қайтариш ёзуви топилмади ёки рухсат йўқ.",
  verifiedOnly: "Фақат тасдиқланганлар",
  refundValues: ["Асос", "Сўралган сумма", "Ўтказма далили"],
} as const;

const amount = (value: number | null, currency: string) => value == null || !/^(TJS|CNY|USD)$/.test(currency) ? "—" : `${(value / 100).toFixed(2)} ${currency}`;
const displayDate = (stamp: string | null, lang: Lang, uzbek = false) => stamp && Number.isFinite(Date.parse(stamp))
  ? new Intl.DateTimeFormat(uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : ["tg-TJ", "en-GB"], { dateStyle: "short", timeStyle: "short", hourCycle: "h23", timeZone: "Asia/Dushanbe" }).format(new Date(stamp)) + " (UTC+5)" : "—";
type Props = { lang: Lang; client?: AccessClient | undefined; navigate?: ((path: string) => void) | undefined; uzbek?: boolean; hasContextBack?: boolean };

function Payments({ lang, client, navigate, recordRef, uzbek = false, hasContextBack = false }: Props & { recordRef?: string | undefined }) {
  const path = "/api/v1/owner/custom-commerce/payments";
  const state = useOwnerRead(recordRef ? `${path}?record=${encodeURIComponent(recordRef)}` : path, paymentSchema, 12_000);
  const [selected, select] = useState<number>();
  const [currentBankResult, setCurrentBankResult] = useState<Receipt | null>(null);
  const t = uzbek ? UZ : copy[lang];
  const items = state.status === "ready" ? state.data.items : [];
  const visible = items.map((item, index) => ({ item, index })).filter(({ item }) => !recordRef || item.order_ref === recordRef);
  const clicked = selected === undefined ? undefined : visible.find(({ index }) => index === selected)?.item;
  // One canonical instruction per order. Never show an ambiguous exact record.
  const row = recordRef ? (visible.length === 1 ? visible[0]?.item : undefined) : clicked;
  const openList = () => {
    if (clicked) select(undefined);
    else if (recordRef && navigate) navigate("/admin/payments");
    else select(undefined);
  };
  function label(item: z.infer<typeof paymentSchema>["items"][number]) {
    if (uzbek && recordRef === item.order_ref && currentBankResult) {
      if (currentBankResult.paid_amount_verified) return "Тўлов тасдиқланган";
      if (currentBankResult.status === "partial_shortfall") return "Қисман тушган маблағ";
      if (currentBankResult.status === "excess_overpaid") return "Ортиқча тушган маблағ";
      if (currentBankResult.status === "late_preserved") return "Кеч тушган маблағ";
    }
    return item.payment_state === "verified_paid" && item.verified_minor === null ? t.unknown : (t.payStates[paymentStates.indexOf(item.payment_state)] ?? t.unknown);
  }
  return <Workspace area="payments" lang={lang} uzbek={uzbek} hasContextBack={hasContextBack} navigate={navigate} reference={row?.order_ref} back={openList}
    loading={state.status === "loading"}
    body={state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={5} uzbek={uzbek} /> :
      recordRef && visible.length === 0 ? <div role="status">
        <p>{uzbek ? "Бу буюртманинг тўлов ёзуви топилмади ёки кўришга рухсат йўқ." : lang === "ru" ? "Запись оплаты не найдена или недоступна." : "Сабти пардохт ёфт нашуд ё дастрас нест."}</p>
        {!hasContextBack && <button type="button" className="mt-2 min-h-11 font-semibold text-cinnabar-dark" onClick={openList}>{t.back}</button>}
      </div> : recordRef && visible.length > 1 ? <div role="status">
        <p>{uzbek ? "Бу буюртманинг тўлов ёзуви битта деб тасдиқланмади." : t.unknown}</p>
        {!hasContextBack && <button type="button" className="mt-2 min-h-11 font-semibold text-cinnabar-dark" onClick={openList}>{t.back}</button>}
      </div> :
        items.length === 0 ? <p className="mt-4 text-sm text-ink-secondary">{t.empty}</p> :
        visible.map(({ item, index }) => <EvidenceButton key={index} id={item.order_ref} label={`${label(item)} · ${displayDate(item.expires_at, lang, uzbek)}`} open={() => {
          const path = ownerCommerceRecordPath("payments", item.order_ref);
          if (!recordRef && path && navigate) navigate(path);
          else select(index);
        }} />)}
    values={row && [amount(row.due_minor, row.currency), amount(currentBankResult?.total_received_minor ?? row.verified_minor, row.currency), "—", displayDate(row.received_at, lang, uzbek),
      row.verified_minor === null && !currentBankResult ? t.unknown : t.payLabels[1], displayDate(row.expires_at, lang, uzbek), label(row)]}
    status={row && label(row)}
    review={uzbek && recordRef && row ? <div key={recordRef} className="space-y-4"><PaymentReceiptReview lang={lang} reference={recordRef} />
      {client && <BankVerification reference={recordRef} client={client} afterRecorded={setCurrentBankResult} />}</div> : undefined} />;
}
function Refunds({ lang, client, navigate, recordRef, uzbek = false, hasContextBack = false }: Props & { recordRef?: string | undefined }) {
  const path = "/api/v1/owner/custom-commerce/refunds";
  const state = useOwnerRead(recordRef ? `${path}?record=${encodeURIComponent(recordRef)}` : path, refundSchema, 12_000);
  const [selected, select] = useState<number>();
  const [onlyVerified, setVerified] = useState(false);
  const t = uzbek ? UZ : copy[lang];
  const items = state.status === "ready" ? state.data.items : [];
  const row = recordRef ? (items.length === 1 ? items[0] : undefined) : (selected === undefined ? undefined : items[selected]);
  const openList = () => navigate ? navigate("/admin/refunds") : window.location.assign("/admin/refunds");
  const clearSelected = useCallback(() => select(undefined), []);
  const isLocalDetail = !recordRef && selected !== undefined;
  const frames = useNestedAdminReadBack(uzbek && !recordRef, isLocalDetail ? "refund-evidence" : "refund-list", isLocalDetail ? 1 : 0, clearSelected);
  const evidence = (item: z.infer<typeof refundSchema>["items"][number]) => item.status === "verified_refund" &&
    item.verified_at !== null && Number.isFinite(Date.parse(item.verified_at));
  const visible = items.map((item, index) => ({ item, index })).filter(({ item }) => !onlyVerified || evidence(item));
  const label = (item: z.infer<typeof refundSchema>["items"][number]) => item.status === "verified_refund" && !evidence(item)
    ? t.refStates[2] : (t.refStates[refundStates.indexOf(item.status)] ?? t.unknown);
  const haveOwnBack = uzbek && (isLocalDetail || Boolean(recordRef && !hasContextBack));
  const detailBody = row ? uzbek
    ? [t.agency, amount(row.amount_minor, row.currency), evidence(row) ? t.refStates[3] : t.unknown]
    : [t.agency, "—", "—", amount(row.amount_minor, row.currency), "—", "—", evidence(row) ? t.refStates[3] : t.unknown]
    : undefined;
  return <div ref={frames.bodyRef}>
    {haveOwnBack && <AdminBackButton onBack={recordRef ? openList : frames.back} />}
    <Workspace area="refunds" lang={lang} uzbek={uzbek} hasContextBack={hasContextBack || haveOwnBack}
      navigate={navigate} reference={row?.order_ref} back={recordRef ? openList : clearSelected}
      loading={state.status === "loading"}
      tabs={!recordRef && !row && <button type="button" aria-pressed={onlyVerified} onClick={() => setVerified(!onlyVerified)}
        className="min-h-11 shrink-0 rounded-lg bg-paper-raised px-3 text-sm font-medium">{uzbek ? UZ.verifiedOnly : onlyVerified ? t.all : t.completed}</button>}
      body={state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={5} uzbek={uzbek} /> :
        recordRef && !row ? <div role="status">
          <p>{uzbek ? UZ.refundMissing : lang === "ru" ? "Запись возврата не найдена или недоступна." : "Сабти баргардонӣ ёфт нашуд ё дастрас нест."}</p>
          {!uzbek && <button type="button" className="mt-2 min-h-11 font-semibold text-cinnabar-dark" onClick={openList}>{t.back}</button>}
        </div> : visible.length === 0 ? <p className="mt-4 text-sm text-ink-secondary">{t.empty}</p> :
          visible.map(({ item, index }) => <EvidenceButton key={index} id={item.order_ref} label={label(item)} open={() => { frames.forward(); select(index); }} />)}
      values={detailBody} status={row && label(row)} extra={row && evidence(row) ? `${t.verifiedAt}: ${displayDate(row.verified_at, lang, uzbek)}` : undefined} />
    {uzbek && !recordRef && !row && <MoneyBackPanel client={client} navigate={navigate} />}
  </div>;
}
function EvidenceButton({ id, label, open }: { id: string; label: string; open: () => void }) {
  return <button type="button" onClick={open} className="flex min-h-[66px] w-full flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-3 text-left">
    <strong>{id}</strong><span className="text-sm text-ink-secondary">{label}</span>
  </button>;
}
function Workspace({ area, lang, navigate, reference, back, loading, body, values, status, extra, tabs, review, uzbek = false, hasContextBack = false }: Props & {
  area: Area; reference?: string | undefined; back: () => void; loading: boolean; body: ReactNode;
  values?: string[] | undefined; status?: string | undefined; extra?: string | undefined; tabs?: ReactNode; review?: ReactNode;
}) {
  const t = uzbek ? UZ : copy[lang];
  const isPayment = area === "payments";
  const labels = isPayment ? t.payLabels : uzbek ? UZ.refundValues : t.refLabels;
  const panel = `min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 ${uzbek && !isPayment ? "" : "lg:min-h-[664px]"}`;
  const nav = (path: string, label: string, className?: string) => <a className={className} href={path} onClick={(e) => {
    if (!navigate || e.button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); navigate(path);
  }}>{label}</a>;
  return <section data-testid={`custom-commerce-${area}`}>
    {!uzbek && <p className="min-h-5 text-sm leading-5 text-ink-secondary">{nav("/admin/finance", t.finance)}{` / ${t.custom}`}{reference ? ` / ${reference}` : ""}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="min-w-0 break-words text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t[area]}{reference && ` ${reference}`}</h1>
      {nav(isPayment ? "/admin/queue" : "/admin/returns", isPayment ? t.payLink : t.returnLink,
        "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]")}
    </header>
    <div className="mt-[32px] flex min-w-0 items-center gap-2.5 overflow-x-auto">
      <span className="inline-flex min-h-10 shrink-0 items-center rounded-[10px] bg-ink px-4 text-sm font-medium text-paper-raised">{reference ? t[area] : t.list}</span>
      {reference && !hasContextBack && <button type="button" onClick={back} className="min-h-10 shrink-0 rounded-[10px] bg-paper-raised px-3 text-sm">{t.back}</button>}
      {!isPayment && !uzbek && [t.buyout, t.partial].map((label) => <span key={label} title={t.unavailable} aria-disabled="true" className="inline-flex min-h-10 shrink-0 items-center rounded-[10px] bg-paper-raised px-3 text-sm text-ink-secondary">{label} · —</span>)}{tabs}
    </div>
    <div className={`mt-[26px] grid gap-5 ${reference ? "lg:grid-cols-2" : ""}`}>
      <section data-testid="finance-reconciliation-panel" aria-busy={loading || undefined} className={panel}>
        <h2 className="text-[19px] font-bold leading-[27px]">{reference ? isPayment ? t.payTitle : t.refundTitle : t.list}</h2>
        {reference && values ?
          <dl className="mt-[21px] divide-y divide-divider">{labels.map((label, i) => <div key={label} className="grid min-h-[81px] items-center gap-2 py-3 sm:grid-cols-[220px_1fr]">
            <dt className="text-sm text-ink-secondary">{label}</dt><dd className="flex min-h-12 min-w-0 items-center break-words rounded-[10px] bg-paper px-3.5 font-semibold" title={values[i] === "—" ? t.unavailable : undefined}>{values[i]}</dd>
          </div>)}</dl> : <div className="mt-4">{body}</div>}
      </section>
      {reference && <aside className={panel}>
        <h2 className="text-[19px] font-bold leading-[27px]">{isPayment ? t.payAside : t.refundAside}</h2>
        <p className="mt-4 font-semibold">{status}</p>{extra && <p className="mt-3 text-sm">{extra}</p>}
        <p className="mt-5 rounded-xl bg-card-surface p-4 text-sm text-ink-secondary">{uzbek && !isPayment ? UZ.refundEvidenceOnly : uzbek && review ? "Тўлов фақат ҳақиқий банк амали бўйича тасдиқланади." : `${t.readonly}. ${t.safe}`}</p>
        {review}
        {!isPayment && !uzbek && nav("/admin/alerts", t.history, "mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark")}
      </aside>}
    </div>
  </section>;
}

export function CustomCommerceEvidence({ area, recordRef, ...props }: Props & { area: Area; recordRef?: string | undefined }) {
  return area === "payments" ? <Payments {...props} recordRef={recordRef} /> : <Refunds {...props} recordRef={recordRef} />;
}
