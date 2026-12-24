import { type ReactNode, useEffect, useState } from "react";
import type { AdminOverview, AdminSection } from "@hsk-ai-shop/shared";
import { ApiError, type AccessClient } from "./access/api";
import type { Lang } from "./access/copy";

const COPY = {
  tj: {
    title: "Шарҳи умумӣ", alerts: "Огоҳиномаҳо", periods: ["Ҳафта", "Имрӯз", "Моҳ", "Ҳамаи манбаъҳо"],
    filtersUnavailable: "Филтрҳо пас аз пайвастани манбаи фурӯш дастрас мешаванд.",
    metrics: ["Фурӯш", "Фоидаи соф", "Фармоишҳои фаъол", "Баррасӣ лозим"],
    sales: "Фурӯш аз рӯи рӯз", next: "Амали навбатӣ",
    actions: ["Санҷиши пардохт", "Хариди мол", "Дархости нарх", "Паёмҳои мизоҷон", "Захираи кам"],
    cards: ["Маҳсулоти нашршуда", "Партияҳои кушода", "Таҳлили талабот"],
    details: "Тафсилот", unavailable: "Маълумот дастрас нест", loading: "Боргирӣ…",
    error: "Маълумот бор нашуд.", offline: "Ба интернет пайваст нестед.", retry: "Такрор",
    queue: "Кушодани навбат", actionCount: "Дар навбат",
  },
  ru: {
    title: "Обзор", alerts: "Уведомления", periods: ["Неделя", "Сегодня", "Месяц", "Все источники"],
    filtersUnavailable: "Фильтры станут доступны после подключения источника продаж.",
    metrics: ["Продажи", "Чистая прибыль", "Активные заказы", "Требуют внимания"],
    sales: "Продажи по дням", next: "Следующее действие",
    actions: ["Проверка оплаты", "Закупка", "Запрос цены", "Сообщения клиентов", "Мало товара"],
    cards: ["Опубликованные товары", "Открытые партии", "Анализ спроса"],
    details: "Подробнее", unavailable: "Данные недоступны", loading: "Загрузка…",
    error: "Не удалось загрузить данные.", offline: "Нет подключения к интернету.", retry: "Повторить",
    queue: "Открыть очередь", actionCount: "В очереди",
  },
} as const;

const UZ = {
  title: "Асосий", alerts: "Хабарлар", periods: ["Ҳафта", "Бугун", "Ой", "Барча манбалар"],
  filtersUnavailable: "Савдо манбаси улангач, филтрлар ишлайди.",
  metrics: ["Сотув", "Соф фойда", "Фаол буюртмалар", "Кўриб чиқиш керак"],
  sales: "Кунлик сотув", next: "Кейинги амал",
  actions: ["Тўловни текшириш", "Товар хариди", "Нарх сўрови", "Мижоз хатлари", "Қолдиғи кам"],
  cards: ["Сотувдаги товарлар", "Очиқ жўнатмалар", "Талаб таҳлили"],
  details: "Батафсил", unavailable: "Маълумот йўқ", loading: "Юкланяпти…",
  error: "Маълумот юкланмади.", offline: "Интернетга уланмаган.", retry: "Қайта уриниш",
  queue: "Навбатни очиш", actionCount: "Навбатда",
} as const;

const panel = "min-w-0 rounded-2xl bg-paper-raised";
const metricPaths = ["/admin/finance", "/admin/finance", "/admin/queue", "/admin/alerts"] as const;
const actionPaths = ["/admin/payments", "/admin/purchase", "/admin/quotes", "/admin/support", "/admin/marketplace"] as const;
const summaryPaths = ["/admin/products", "/admin/batches", "/admin/demand"] as const;

type OverviewState =
  | { kind: "loading" }
  | { kind: "ready"; data: AdminOverview }
  | { kind: "error"; offline: boolean };

export function overviewCount(data: AdminOverview | null, section: AdminSection, count: string): number | null {
  const entry = data?.sections.find((item) => item.section === section);
  return entry?.available ? entry.counts[count] ?? null : null;
}

const overviewClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dushanbe", day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatOverviewCheckedAt(stamp: string | undefined): string | null {
  if (!stamp) return null;
  const date = new Date(stamp);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(overviewClock.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.day}.${parts.month}.${parts.year} · ${parts.hour}:${parts.minute} (Душанбе)`;
}

function Link({ path, navigate, className, children }: {
  path: string; navigate: (path: string) => void; className: string; children: ReactNode;
}) {
  return <a href={path} className={className} onClick={(e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigate(path);
  }}>{children}</a>;
}

function BoxValue({ count, loading, unavailable }: { count: number | null; loading: boolean; unavailable: string }) {
  if (loading) return <span aria-hidden className="block h-8 w-20 max-w-full animate-pulse rounded-lg bg-card-surface motion-reduce:animate-none" />;
  return count === null ? <span className="block text-lg font-semibold text-ink-secondary" title={unavailable}><span aria-hidden>—</span><span className="sr-only">{unavailable}</span></span> : <span className="block text-[25px] font-bold tabular-nums leading-9">{count}</span>;
}

export function AdminOverviewScreen({ lang, uzbek = false, client, navigate, onSessionEnded }: {
  lang: Lang; uzbek?: boolean; client: Pick<AccessClient, "overview">; navigate: (path: string) => void; onSessionEnded: () => void;
}) {
  const t = uzbek ? UZ : COPY[lang];
  const [state, setState] = useState<OverviewState>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    // Do not start a second request when React checks mount cleanup in StrictMode.
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      try {
        const data = await client.overview(controller.signal);
        if (!controller.signal.aborted) setState({ kind: "ready", data });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          onSessionEnded();
        } else {
          setState({ kind: "error", offline: !navigator.onLine });
        }
      }
    });
    return () => controller.abort();
  }, [client, onSessionEnded, retry]);

  const loading = state.kind === "loading";
  const data = state.kind === "ready" ? state.data : null;
  const checkedAt = formatOverviewCheckedAt(data?.generated_at);
  // Sales/ranges/net profit are not returned by the mounted overview. Never
  // use the board's example figures or infer revenue from queue/product totals.
  const metrics = [null, null, overviewCount(data, "orders", "open"), data?.queue.total ?? null];
  const actions = [overviewCount(data, "finance", "payments_to_confirm"), overviewCount(data, "orders", "to_purchase"),
    overviewCount(data, "orders", "to_quote"), overviewCount(data, "orders", "support_open"), null];
  const summary = [overviewCount(data, "products", "products_published"), overviewCount(data, "orders", "batches_open"), null];
  const interactive = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cinnabar-dark";
  return <main data-testid="admin-overview" aria-busy={loading || undefined} className="mx-auto max-w-[1190px] px-4 pb-9 pt-7 text-ink sm:px-8">
    {checkedAt && data && <time className="text-sm text-ink-secondary" dateTime={data.generated_at}>{checkedAt}</time>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
    </header>
    {!uzbek && <div className="mt-[32px] flex flex-wrap gap-2.5" aria-label={t.filtersUnavailable}>
      {t.periods.map((period, index) => <button type="button" disabled title={t.filtersUnavailable} key={period} className={`min-h-10 min-w-[99px] rounded-[10px] px-3 text-sm font-medium ${index === 3 ? "sm:w-[154px]" : ""} ${index === 0 ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`}>{period}</button>)}
      <span className="my-auto text-xs text-ink-secondary">{t.filtersUnavailable}</span>
    </div>}
    {loading && <div role="status" className="sr-only">{t.loading}</div>}
    {state.kind === "error" && <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper-raised px-4 py-2">
      <span>{state.offline ? t.offline : t.error}</span><button className={`min-h-11 rounded-lg px-3 font-semibold text-cinnabar-dark ${interactive}`} type="button" onClick={() => { setState({ kind: "loading" }); setRetry((n) => n + 1); }}>{t.retry}</button>
    </div>}
    <div className="mt-[26px] grid grid-cols-2 gap-3.5 xl:grid-cols-4">
      {t.metrics.map((label, index) => <Link path={(metricPaths[index] ?? "/admin/overview")} navigate={navigate} key={label} className={`${panel} ${interactive} min-h-[114px] p-[18px]`}>
        <span className="block text-sm leading-5 text-ink-secondary">{label}</span>
        <div className="mt-3.5"><BoxValue count={metrics[index] ?? null} loading={loading} unavailable={t.unavailable} /></div>
      </Link>)}
    </div>
    <div className="mt-6 grid gap-5 xl:grid-cols-2">
      <section className={`${panel} min-h-[330px] px-6 pb-4 pt-5`}>
        <h2 className="text-[19px] font-bold leading-[27px]">{t.sales}</h2>
        {loading ? <div aria-hidden className="my-9 h-[190px] animate-pulse rounded-xl bg-card-surface motion-reduce:animate-none" /> :
          <div className="flex min-h-[226px] items-center justify-center text-center text-sm text-ink-secondary">{t.unavailable}</div>}
      </section>
      <section className={`${panel} min-h-[330px] px-6 pb-4 pt-5`}>
        <div className="flex min-h-[27px] flex-wrap items-center justify-between gap-1">
          <h2 className="text-[19px] font-bold leading-[27px]">{t.next}</h2>
          {data !== null && <Link path="/admin/queue" navigate={navigate} className={`relative inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-cinnabar-dark before:absolute before:-inset-y-3 before:inset-x-0 ${interactive}`}>{t.queue}<span className="tabular-nums"><span className="sr-only">{t.actionCount}: </span>{data.queue.total}</span></Link>}
        </div>
        <ul className="mt-3 flex flex-col gap-3">
          {t.actions.map((label, index) => <li key={label}><Link path={(actionPaths[index] ?? "/admin/overview")} navigate={navigate} className={`flex min-h-12 items-center justify-between gap-1.5 rounded-lg text-[15px] ${interactive}`}>
            <span>{label}</span><span className="ml-auto text-cinnabar-dark"><BoxValue count={actions[index] ?? null} loading={loading} unavailable={t.unavailable} /></span><span aria-hidden className="text-ink-secondary">›</span>
          </Link></li>)}
        </ul>
      </section>
    </div>
    <div className="mt-[22px] grid gap-[18px] sm:grid-cols-3">
      {t.cards.map((label, index) => <Link path={(summaryPaths[index] ?? "/admin/overview")} navigate={navigate} key={label} className={`${panel} ${interactive} min-h-[174px] p-[22px]`}>
        <span className="block text-[15px] text-ink-secondary">{label}</span>
        <div className="mt-4"><BoxValue count={summary[index] ?? null} loading={loading} unavailable={t.unavailable} /></div>
        <span className="mt-6 block text-sm font-semibold text-cinnabar-dark">{t.details} <span aria-hidden>→</span></span>
      </Link>)}
    </div>
  </main>;
}
