import { useEffect, useRef, useState } from "react";
import { customerInboxDestinationSchema, customerInboxReadResultSchema, customerInboxSchema, type CustomerInbox, type CustomerInboxDestination, type CustomerInboxFilter } from "@hsk-ai-shop/shared";
import type { Lang } from "../locales";
import { DUSHANBE_TZ, formatDushanbeDate } from "../locales/dushanbe-time";
import { withCustomerReadDeadline } from "../account/customerRead";

const COPY = {
  tj: {
    all: "Ҳама", orders: "Фармоишҳо", offers: "Пешниҳодҳо", today: "Имрӯз", mark: "Ҳамаро хондам",
    markFailed: "Қайд нашуд. Боз кӯшиш кунед.",
    loading: "Боргирии паёмҳо…", unavailable: "Паёмҳо бор нашуданд.", retry: "Боз кӯшиш кунед",
    empty: "Дар ин бахш ҳоло паём нест.", unread: "Хонда нашудааст",
    limited: "Паёмҳои охирин нишон дода мешаванд.",
  },
  ru: {
    all: "Все", orders: "Заказы", offers: "Предложения", today: "Сегодня", mark: "Прочитать все",
    markFailed: "Не удалось отметить. Попробуйте снова.",
    loading: "Загрузка сообщений…", unavailable: "Не удалось загрузить сообщения.", retry: "Повторить",
    empty: "В этом разделе пока нет сообщений.", unread: "Не прочитано",
    limited: "Показаны последние сообщения.",
  },
} as const;

const FILTERS = ["all", "orders", "offers"] as const;
const DEFAULT_FETCH: typeof fetch = (...args) => fetch(...args);

export async function loadCustomerInbox(filter: CustomerInboxFilter, signal?: AbortSignal, fetcher: typeof fetch = DEFAULT_FETCH): Promise<CustomerInbox> {
  const response = await fetcher(`/api/v1/customer/inbox?filter=${encodeURIComponent(filter)}`, {
    cache: "no-store", credentials: "same-origin", ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error("inbox_unavailable");
  return customerInboxSchema.parse(await response.json());
}

type InboxItem = CustomerInbox["items"][number];

export async function resolveCustomerInboxDestination(item: InboxItem, signal: AbortSignal, fetcher: typeof fetch = DEFAULT_FETCH): Promise<CustomerInboxDestination> {
  if (signal.aborted) throw signal.reason;
  if (item.category !== "orders") return item.destination;
  try {
    return await withCustomerReadDeadline(signal, async (requestSignal) => {
      const response = await fetcher(`/api/v1/customer/inbox/${encodeURIComponent(item.id)}/destination`,
        { cache: "no-store", credentials: "same-origin", signal: requestSignal });
      if (!response.ok) return item.destination;
      return customerInboxDestinationSchema.parse(await response.json()).destination;
    });
  } catch (error) {
    if (signal.aborted) throw error;
    return item.destination;
  }
}

/** Marks one opened notice, or everything up to the newest one shown: a notice
 * that arrives meanwhile stays unread. */
export async function markCustomerInboxRead(target: { only: string } | { through: string; filter: CustomerInboxFilter },
  fetcher: typeof fetch = DEFAULT_FETCH, keepalive = false): Promise<number> {
  const one = "only" in target;
  const response = await fetcher(`/api/v1/customer/inbox/${one ? `${encodeURIComponent(target.only)}/` : ""}read`, {
    method: "PUT", cache: "no-store", credentials: "same-origin", keepalive, signal: AbortSignal.timeout(10_000),
    ...(one ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(target) }),
  });
  if (!response.ok) throw new Error("inbox_mark_unavailable");
  return customerInboxReadResultSchema.parse(await response.json()).unread_count;
}

type InboxViewState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; data: CustomerInbox };

export function InboxRoutePanel({ lang, navigate, fetcher = DEFAULT_FETCH }: {
  lang: Lang;
  navigate: (path: CustomerInboxDestination) => void;
  fetcher?: typeof fetch;
}) {
  const [filter, select] = useState<CustomerInboxFilter>("all");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ filter: CustomerInboxFilter; revision: number; state: InboxViewState }>();
  const [restricted, setRestricted] = useState(false);
  const readMemo = useRef(new Map<CustomerInboxFilter, { data: CustomerInbox; at: number }>());
  const openRequest = useRef<AbortController | null>(null);
  useEffect(() => () => openRequest.current?.abort(), []);
  const [marking, setMarking] = useState<"idle" | "busy" | "failed">("idle");
  const open = (item: InboxItem) => {
    // The mark must not delay the page the buyer asked for.
    if (item.unread) { readMemo.current.clear(); void markCustomerInboxRead({ only: item.id }, fetcher, true).catch(() => undefined); }
    openRequest.current?.abort();
    const request = new AbortController();
    openRequest.current = request;
    void resolveCustomerInboxDestination(item, request.signal, fetcher).then((path) => {
      if (!request.signal.aborted) navigate(path);
    }, () => { /* An abandoned or replaced click must not navigate. */ });
  };

  useEffect(() => {
    const cached = readMemo.current.get(filter);
    if (cached && Date.now() - cached.at < 30_000 && revision === 0) {
      setResult({ filter, revision, state: { kind: "ready", data: cached.data } });
      return;
    }
    const controller = new AbortController();
    let alive = true;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      if (alive) setResult({ filter, revision, state: { kind: "unavailable" } });
    }, 5000);
    const start = setTimeout(() => { void loadCustomerInbox(filter, controller.signal, fetcher)
      .then((data) => {
        if (alive && !timedOut) {
          readMemo.current.set(filter, { data, at: Date.now() });
          setRestricted(data.scope === "orders_only");
          setResult({ filter, revision, state: { kind: "ready", data } });
        }
      })
      .catch(() => {
        if (alive && !timedOut) setResult({ filter, revision, state: { kind: "unavailable" } });
      }).finally(() => clearTimeout(timer)); }, 0);
    return () => { alive = false; clearTimeout(start); clearTimeout(timer); controller.abort(); };
  }, [filter, revision, fetcher]);
  const state = result?.filter === filter && result.revision === revision ? result.state : { kind: "loading" as const };
  const markAll = () => {
    const newest = state.kind === "ready" ? state.data.items[0] : undefined;
    if (!newest || marking === "busy") return;
    setMarking("busy");
    void markCustomerInboxRead({ through: newest.id, filter }, fetcher).then(() => {
      readMemo.current.clear();
      setMarking("idle"); setRevision((value) => value + 1);
    }, () => setMarking("failed"));
  };
  return <InboxRouteContent lang={lang} filter={filter} marking={marking} onMarkAll={markAll} onFilter={(next) => { setMarking("idle"); openRequest.current?.abort(); select(next); }} open={open}
    onRetry={() => setRevision((value) => value + 1)} state={state} restricted={restricted} />;
}

export function InboxRouteContent({ lang, filter, onFilter, state, open, onRetry, onMarkAll, marking = "idle", restricted = false, now = new Date() }: {
  lang: Lang;
  filter: CustomerInboxFilter;
  state: InboxViewState;
  onFilter: (filter: CustomerInboxFilter) => void;
  open: (item: InboxItem) => void;
  onRetry: () => void;
  onMarkAll: () => void;
  marking?: "idle" | "busy" | "failed";
  restricted?: boolean;
  now?: Date;
}) {
  const t = COPY[lang];
  const dateKey = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: DUSHANBE_TZ });
  const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: DUSHANBE_TZ });
  const groups = new Map<string, { items: CustomerInbox["items"] }>();
  if (state.kind === "ready") for (const item of state.data.items) {
    const date = new Date(item.created_at);
    const key = dateKey.format(date);
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { items: [item] });
  }
  return <section className="pt-1.5" data-inbox-view={state.kind} aria-busy={state.kind === "loading"}>
    <div className="grid grid-cols-[74fr_142fr_128fr] gap-2" role="group">
      {FILTERS.map((key) => (key === "offers" && restricted) ? null : <button key={key} type="button"
        className="flex min-h-11 min-w-0 items-center justify-center rounded-full"
        aria-pressed={filter === key} onClick={() => onFilter(key)}>
        <span className={filter === key
          ? "grid min-h-9 w-full place-items-center break-words rounded-full bg-cinnabar-dark px-1 text-sm font-medium text-paper-raised"
          : "grid min-h-9 w-full place-items-center break-words rounded-full bg-card-surface px-1 text-sm font-medium text-ink"}>{t[key]}</span>
      </button>)}
    </div>
    <div className="mt-3 flex min-h-11 flex-wrap items-center justify-end gap-x-3 text-[13px]">
      {marking === "failed" && <p role="alert" className="text-ink-secondary">{t.markFailed}</p>}
      {state.kind === "ready" && state.data.items.some((item) => item.unread) && <button type="button" disabled={marking === "busy"} aria-busy={marking === "busy" || undefined}
        onClick={onMarkAll} className="min-h-11 font-medium text-cinnabar-dark disabled:opacity-60">{t.mark}</button>}
    </div>
    {state.kind === "loading" && <div role="status" className="mt-3 grid gap-4">
      <span className="sr-only">{t.loading}</span>
      {[1, 2].map((key) => <div key={key} aria-hidden="true" className="h-[72px] rounded-md border border-divider bg-card-surface" />)}
    </div>}
    {state.kind === "unavailable" && <p role="status" className="mt-3 rounded-md bg-card-surface p-4 text-sm text-ink-secondary">{t.unavailable}
      <button type="button" onClick={onRetry} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></p>}
    {state.kind === "ready" && (groups.size === 0
      ? <p role="status" className="mt-3 rounded-md bg-card-surface p-4 text-sm text-ink-secondary">{t.empty}</p>
      : [...groups].map(([key, group]) => <section key={key} className="mb-5">
        <h2 className="mb-3 text-[17px] font-semibold">{key === dateKey.format(now) ? t.today : formatDushanbeDate(group.items[0]?.created_at ?? "", lang)}</h2>
        <ul className="grid gap-4">
          {group.items.map((item) => <li key={item.id}>
            <button type="button" onClick={() => open(item)}
              className="relative flex min-h-[72px] w-full items-center gap-3 rounded-md border border-divider px-3 py-2 text-left hover:bg-card-surface">
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-card-surface text-cinnabar-dark" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                  {item.category === "orders" ? <path d="M4 6h16v14H4zM8 3v6m8-6v6M8 13h8m-8 3h5" /> : <path d="M4 10l8-6 8 6v9H4zM10 19v-5h4v5" />}
                </svg>
              </span>
              {item.unread && <><span aria-hidden="true" className="absolute left-10 top-6 size-2 rounded-full bg-cinnabar-dark" /><span className="sr-only">{t.unread}</span></>}
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-[15px] font-semibold">{lang === "ru" ? item.title_ru : item.title_tj}</span>
                <span className="block text-[13px] leading-5 text-ink-secondary">
                  {lang === "ru" ? item.body_ru : item.body_tj} · <time dateTime={item.created_at}>{clock.format(new Date(item.created_at))}</time>
                </span>
              </span>
            </button>
          </li>)}
        </ul>
      </section>)
    )}
    {state.kind === "ready" && state.data.has_more && <p role="status" className="mt-4 text-sm text-ink-secondary">{t.limited}</p>}
  </section>;
}
