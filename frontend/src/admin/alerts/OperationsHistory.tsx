import { BuildOperationsReport } from "./BuildOperationsReport";
import { AlertDecision } from "./AlertDecision";
import { OwnerTelegramChannelPanel, RecordQuotaCheckControl } from "./AlertChannelAndQuotaPanel";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import type { Lang } from "../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const actionPaths = ["/admin/queue", "/admin/payments", "/admin/products", "/admin/catalog-jobs", "/admin/marketplace", "/admin/settings", "/admin/finance", "/admin/marketing", "/admin/demand"] as const;
// One product, opened directly from its notice.
const productRecord = z.string().regex(/^\/admin\/products\?record=prd_[A-Za-z0-9_-]{22}$/);
const kinds = ["payment_exception", "stock_reorder", "quota_limit", "job_failure", "agent_health", "source_degraded", "backup_health", "report_digest"] as const;
const severities = ["critical", "material", "routine"] as const;
const states = ["OPEN", "ACKNOWLEDGED", "RESOLVED"] as const;
const deliveries = ["PENDING", "SENT", "FAILED", "UNKNOWN", "DEFERRED_QUIET_HOURS", "SUPPRESSED_COOLDOWN"] as const;
const reportStates = ["NOT_SCHEDULED", "PENDING", "SENT", "FAILED", "UNKNOWN"] as const;
const reportGrains = ["daily", "weekly", "monthly"] as const;
const completeness = ["complete", "partial", "unknown"] as const;
const quotaKinds = ["worker_requests", "d1_storage", "d1_reads", "r2_storage", "job_queue", "agent_health", "backup_freshness"] as const;
const quotaStates = ["ok", "warning", "critical", "unknown"] as const;
const auditCategories=["payment","returns","products","delivery","marketing","orders","access"] as const;
const auditCopy=["Тўлов","Қайтариш","Товар","Етказиш","Маркетинг","Буюртма","Кириш ва созлама"] as const;
const dataSchema = z.discriminatedUnion("kind", [
  z.object({kind:z.literal("audit"),items:z.array(z.object({created_at:z.string(),outcome:z.string(),category:z.enum(auditCategories)}).strict()).max(50)}).strict(),
  z.object({ kind: z.literal("alerts"), items: z.array(z.object({ id: z.string().optional(), revision: z.number().int().positive().optional(), category: z.enum(kinds), severity: z.enum(severities),
    channel: z.literal("telegram"), title: z.string().optional(), summary: z.string().optional(), state: z.enum(states), delivery_status: z.enum(deliveries), created_at: z.string(), action_path: z.enum(actionPaths).or(productRecord).nullable() }).strict()).max(50) }).strict(),
  z.object({ kind: z.literal("reports"), items: z.array(z.object({ grain: z.enum(reportGrains), period_key: z.string(), timezone: z.string(),
    completeness: z.enum(completeness), telegram_delivery_status: z.enum(reportStates), generated_at: z.string() }).strict()).max(30) }).strict(),
  z.object({ kind: z.literal("quotas"), items: z.array(z.object({ resource_kind: z.enum(quotaKinds), utilization_pct: z.number().nullable(),
    status: z.enum(quotaStates), measured_at: z.string() }).strict()).max(7) }).strict(),
]);

const COPY = {
  tj: { crumb: "Назорат / Сабти огоҳиҳо", title: "Огоҳиномаҳо ва таърих", settings: "Танзимоти дастрасӣ", head: "Ҳодисаҳо ва масъулон", audit: "Сабти тағйирот", held: "Сабти умумии тағйирот ба ин экран пайваст нест.", views: ["Муҳим", "Ҳама", "Telegram", "Агент", "Ҳисобот", "Захираҳо"], empty: "Сабти тасдиқшуда дар ин бахш нест.", hint: "Танҳо огоҳиҳои сабтшуда; ин навбати амалҳо ё рӯйхати паёмҳои муштариён нест.", col: ["Вақт / Ҳодиса", "Иҷрокунанда", "Манбаъ", "Вазъият", "Амал"], reportsCol: ["Вақт / Ҳисобот", "Давра", "Минтақаи вақт", "Пуррагӣ", "Ирсоли Telegram"], quotaCol: ["Вақт / Захира", "Истифода", "Вазъият"], open: "Кушодан", kinds: ["Мушкилоти пардохт", "Пуркунии захира", "Маҳдудияти захира", "Хатои вазифа", "Ҳолати агент", "Ҷавоби манбаъ", "Ҳолати нусхаи эҳтиётӣ", "Хулосаи ҳисобот"], severities: ["Фаврӣ", "Муҳим", "Оддӣ"], states: ["Кушода", "Дида шуд, ҳал нашудааст", "Ҳал шуд"], deliveries: ["Дар интизорӣ", "Фиристода шуд", "Ирсол нашуд", "Ирсол номаълум", "То анҷоми вақти ором", "Фосилаи байни паёмҳо"], reports: ["Рӯзона", "Ҳафтаина", "Моҳона"], complete: ["Пурра", "Нопурра", "Номаълум"], notPlanned: "Ба нақша гирифта нашудааст", quotas: ["Дархостҳои Worker", "Захираи D1", "Хондани D1", "Захираи R2", "Навбати вазифаҳо", "Ҳолати агент", "Навии нусхаи эҳтиётӣ"], quotaStates: ["Мӯътадил", "Огоҳӣ", "Бӯҳронӣ", "Номаълум"] },
  ru: { crumb: "Контроль / Журнал уведомлений", title: "Уведомления и история", settings: "Настройки доступа", head: "События и ответственные", audit: "Журнал изменений", held: "Общий журнал изменений к этому экрану не подключён.", views: ["Важные", "Все", "Telegram", "Агент", "Отчёты", "Ресурсы"], empty: "В этом разделе нет подтверждённых записей.", hint: "Только сохранённые сигналы, не очередь действий и не сообщения клиентов.", col: ["Время / Событие", "Исполнитель", "Источник", "Статус", "Действие"], reportsCol: ["Время / Отчёт", "Период", "Часовой пояс", "Полнота", "Доставка в Telegram"], quotaCol: ["Время / Ресурс", "Использование", "Статус"], open: "Открыть", kinds: ["Проблема оплаты", "Пополнение запасов", "Лимит ресурсов", "Ошибка задачи", "Состояние агента", "Сбой источника", "Резервное копирование", "Сводка отчёта"], severities: ["Критично", "Важно", "Обычный"], states: ["Открыто", "Просмотрено, не решено", "Решено"], deliveries: ["Ожидает", "Отправлено", "Не отправлено", "Доставка неизвестна", "Отложено до конца тихих часов", "Интервал между сообщениями"], reports: ["День", "Неделя", "Месяц"], complete: ["Полный", "Неполный", "Неизвестно"], notPlanned: "Не запланирована", quotas: ["Запросы Worker", "Хранилище D1", "Чтения D1", "Хранилище R2", "Очередь задач", "Состояние агента", "Свежесть резервной копии"], quotaStates: ["В норме", "Предупреждение", "Критично", "Неизвестно"] },
} as const;
const UZ = {
  title: "Хабарлар", head: "Қайд этилган хабарлар", views: ["Муҳим", "Барчаси", "Telegram", "Агент", "Ҳисоботлар", "Ресурслар", "Ўзгаришлар"],
  empty: "Бу бўлимда тасдиқланган ёзув йўқ.",
  hint: "Фақат қайд этилган хабарлар. Бу харидор билан ёзишмалар эмас.",
  col: ["Вақт ва ҳодиса", "Манба", "Ҳолат", "Амал"],
  reportsCol: ["Вақт ва ҳисобот", "Давр", "Вақт минтақаси", "Тўлиқлиги", "Telegram ҳолати"],
  quotaCol: ["Вақт ва ресурс", "Фойдаланиш", "Ҳолат"], open: "Очиш",
  kinds: ["Тўловдаги муаммо", "Қолдиқни тўлдириш", "Ресурс лимити", "Вазифадаги хато", "Агент ҳолати", "Манбадаги узилиш", "Захира нусхаси", "Ҳисобот хулосаси"],
  severities: ["Шошилинч", "Муҳим", "Оддий"], states: ["Очиқ", "Кўрилган, ҳали ҳал қилинмаган", "Ҳал қилинган"],
  deliveries: ["Кутилмоқда", "Юборилган", "Етмаган", "Етиб боргани номаълум", "Сокин вақт тугашини кутяпти", "Юбориш оралиғи"],
  reports: ["Кунлик", "Ҳафталик", "Ойлик"], complete: ["Тўлиқ", "Чала", "Номаълум"], notPlanned: "Режалаштирилмаган",
  quotas: ["Worker сўровлари", "D1 хотираси", "D1 ўқишлари", "R2 жойи", "Вазифалар навбати", "Агент ҳолати", "Захира нусхаси"],
  quotaStates: ["Меъёрда", "Огоҳлантириш", "Шошилинч", "Номаълум"],
} as const;
const views = ["important", "all", "telegram", "agent", "reports", "quotas", "audit"] as const;
const widths = ["28%", "20.5%", "17.5%", "17.5%", "16.5%"];

export function OperationsHistory({ lang, navigate, uzbek = false }: { lang: Lang; navigate?: ((path: string) => void) | undefined; uzbek?: boolean }) {
  const t = uzbek ? UZ : COPY[lang];
  const locale = uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : "tg-TJ";
  const [view, setView] = useState<typeof views[number]>("important");
  const state = useOwnerRead(`/api/v1/owner/operations/history?view=${view}`, dataSchema, 12_000);
  const data = state.status === "ready" ? state.data : null;
  const show = (path: string, name: string, className: string) => <a className={className} href={path} onClick={(e) => {
    if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    e.preventDefault(); navigate(path);
  }}>{name}</a>;
  const date = (raw: string) => <time className="block text-xs text-ink-secondary" dateTime={raw}>{Number.isFinite(Date.parse(raw)) ? new Date(raw).toLocaleString(locale, uzbek ? { timeZone: "Asia/Dushanbe" } : undefined) : "—"}</time>;
  const td = (children: ReactNode, key: string | number) => <td key={key} className="h-[86px] break-words border-b border-divider px-2.5 py-2 text-sm">{children}</td>;
  const cols = view==="audit"?["Вақт", "Бўлим", "Натижа"]:view === "reports" ? t.reportsCol : view === "quotas" ? t.quotaCol : t.col;
  return <section data-testid="operations-history">
    {!uzbek && <p className="min-h-5 text-sm leading-5 text-ink-secondary">{COPY[lang].crumb}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      {!uzbek && show("/admin/settings", COPY[lang].settings, "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]")}
    </header>
    <div className={`flex min-w-0 items-center gap-2 overflow-x-auto ${uzbek ? "mt-4" : "mt-[32px]"}`} data-admin-no-swipe>
      {(uzbek?views:views.slice(0,-1)).map((value, index) => <button type="button" key={value} aria-pressed={view === value} onClick={() => setView(value)}
        className={`min-h-10 min-w-[99px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-sm font-medium ${view === value ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`}>{t.views[index]}</button>)}
      {!uzbek && <span title={COPY[lang].held} aria-disabled="true" className="inline-flex min-h-10 shrink-0 items-center rounded-[10px] bg-paper-raised px-3 text-sm text-ink-secondary">{COPY[lang].audit} · —</span>}
    </div>
    <section data-testid="operations-history-panel" aria-busy={state.status === "loading" || undefined} className={`min-w-0 rounded-2xl bg-paper-raised px-4 pb-5 pt-5 ${uzbek ? "mt-4" : "mt-[26px] lg:min-h-[664px]"}`}>
      <h2 className="px-2 text-[19px] font-bold leading-[27px]">{view === "reports" ? t.views[4] : view === "quotas" ? t.views[5] : view==="audit"?"Ўзгаришлар":t.head}</h2>
      {uzbek && view === "reports" && <BuildOperationsReport changed={state.retry}/>}
      {uzbek && view === "telegram" && <OwnerTelegramChannelPanel />}
      {uzbek && view === "quotas" && <RecordQuotaCheckControl onRecorded={state.retry} />}
      <div role="region" tabIndex={0} aria-label={view === "reports" ? t.views[4] : view === "quotas" ? t.views[5] : view==="audit"?"Ўзгаришлар":t.head} className="mt-[15px] overflow-x-auto">
        <table className="w-full min-w-[650px] table-fixed text-left">
          <thead><tr>{cols.map((label, i) => <th key={label} scope="col" style={cols.length === 5 ? { width: widths[i] } : undefined} className="h-[42px] bg-card-surface px-2.5 text-[13px] font-semibold first:rounded-l-lg last:rounded-r-lg">{label}</th>)}</tr></thead>
          <tbody>{data?.kind==="audit"&&data.items.map((item,i)=><tr key={i}>{[
            date(item.created_at), auditCopy[auditCategories.indexOf(item.category)],
            item.outcome==="applied"?"Қайд этилган":item.outcome==="denied"?"Рухсат берилмаган":item.outcome==="failed"?"Бажарилмаган":"Кўриб чиқиш керак",
          ].map(td)}</tr>)}{data?.kind === "alerts" && data.items.map((item, i) => <tr key={item.id ?? i}>{[
            // The Shop writes its notices in Uzbek; other languages keep the general name.
            <>{date(item.created_at)}<strong>{uzbek && item.title ? item.title : t.kinds[kinds.indexOf(item.category)]}</strong>{uzbek && item.summary && <p className="text-xs text-ink-secondary">{item.summary}</p>}</>,
            ...(!uzbek ? ["—"] : []), "Telegram",
            <><strong>{t.states[states.indexOf(item.state)]}</strong><p>{t.deliveries[deliveries.indexOf(item.delivery_status)]}</p><span className="text-xs text-ink-secondary">{t.severities[severities.indexOf(item.severity)]}</span></>,
            <>{item.action_path && show(item.action_path, t.open, "inline-flex min-h-11 items-center font-semibold text-cinnabar-dark")}
              {uzbek && item.id && item.revision && item.state !== "RESOLVED" && <AlertDecision id={item.id} key={item.revision}
                revision={item.revision} state={item.state} done={state.retry} />}
              {!item.action_path && (!uzbek || !item.id || item.state === "RESOLVED") && "—"}
            </>,
          ].map(td)}</tr>)}
          {data?.kind === "reports" && data.items.map((item, i) => <tr key={i}>{[
            <>{date(item.generated_at)}<strong>{t.reports[reportGrains.indexOf(item.grain)]}</strong></>, item.period_key, item.timezone,
            t.complete[completeness.indexOf(item.completeness)], item.telegram_delivery_status === "NOT_SCHEDULED" ? t.notPlanned : t.deliveries[deliveries.indexOf(item.telegram_delivery_status)],
          ].map(td)}</tr>)}
          {data?.kind === "quotas" && data.items.map((item, i) => <tr key={i}>{[
            <>{date(item.measured_at)}<strong>{t.quotas[quotaKinds.indexOf(item.resource_kind)]}</strong></>,
            item.utilization_pct == null ? "—" : `${item.utilization_pct.toLocaleString(locale)}%`,
            t.quotaStates[quotaStates.indexOf(item.status)],
          ].map(td)}</tr>)}</tbody>
        </table>
      </div>
      {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={4} uzbek={uzbek} /> : !data?.items.length && <p className="px-2 py-5 text-sm">{t.empty}</p>}
      {data?.kind === "alerts" && <p className="mt-3 px-2 text-xs text-ink-secondary">{t.hint}</p>}
    </section>
  </section>;
}
