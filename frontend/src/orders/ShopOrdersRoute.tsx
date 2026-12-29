import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import { TelegramButton, useTelegramLink } from "../account/pair/TelegramLink";
import { loadCustomerRequests } from "../inquiry/requests-api";
import { getMessages, type Lang } from "../locales";
import { Button, IconButton } from "../ui";
import { quoteUnavailableTitle } from "../quotes/C054QuoteUnavailable";
import { parseOrdersTab, tabs, type ShopOrdersSession, type ShopOrdersTab } from "./orders-tab";

export { parseOrdersTab, type ShopOrdersSession, type ShopOrdersTab };

const quoteRef = /^[A-Z0-9-]{8,64}$/;
const requestResponse = z.object({
  requests: z.array(z.object({
    public_ref: z.string().regex(quoteRef),
    order_status: z.string().min(1).max(64),
    revision: z.number().int().positive(),
    request_text: z.string().min(1).max(2000),
    request_quantity: z.number().int().min(1).max(99),
    quote_unavailable_reason: z.enum(["not_found", "unsupported"]).nullish(),
  })).max(50),
  has_more: z.boolean(),
  reachable: z.boolean().optional(),
});
type RequestResponse = z.infer<typeof requestResponse>;

const copy = {
  tj: {
    title: "Фармоишҳои ман", tabs: { active: "Фаъол", requests: "Дархостҳо", history: "Таърих" },
    requestsLoading: "Дархостҳо бор мешаванд", sessionLoading: "Ҳисоб санҷида мешавад",
    unauthorized: "Барои дидани фармоишҳо ба ҳисоби худ ворид шавед.",
    signin: "Ворид шудан", retry: "Аз нав кӯшиш кардан", sessionError: "Ҳисоб санҷида нашуд.",
    loadError: "Дархостҳо бор нашуданд.", empty: "Шумо ҳоло дархост надоред.",
    more: "50 дархости охирин нишон дода шудааст.",
    activeUnavailable: "Фармоишҳои фаъол ҳоло дар ин саҳифа дастрас нестанд.",
    historyUnavailable: "Таърихи фармоишҳо ҳоло дар ин саҳифа дастрас нест.",
    pending: "Дар ҳоли санҷиш", quote: "Пешниҳоди нарх", expired: "Муҳлат гузашт",
    openQuote: "Кушодани пешниҳод", openExpired: "Дидани пешниҳоди муҳлатгузашта",
    unknownStatus: "Ҷузъиёти ҳолат дастрас нест", unit: "дона", support: "Дастгирӣ",
  },
  ru: {
    title: "Мои заказы", tabs: { active: "Активные", requests: "Запросы", history: "История" },
    requestsLoading: "Загружаем запросы", sessionLoading: "Проверяем аккаунт",
    unauthorized: "Войдите в аккаунт, чтобы видеть свои заказы.",
    signin: "Войти", retry: "Повторить", sessionError: "Не удалось проверить аккаунт.",
    loadError: "Не удалось загрузить запросы.", empty: "У вас пока нет запросов.",
    more: "Показаны последние 50 запросов.",
    activeUnavailable: "Активные заказы пока недоступны на этой странице.",
    historyUnavailable: "История заказов пока недоступна на этой странице.",
    pending: "На проверке", quote: "Предложение цены", expired: "Срок истёк",
    openQuote: "Открыть предложение", openExpired: "Посмотреть истёкшее предложение",
    unknownStatus: "Подробности статуса недоступны", unit: "шт.", support: "Поддержка",
  },
} as const;

export interface ShopOrdersRouteProps {
  lang: Lang;
  tab: ShopOrdersTab;
  session: ShopOrdersSession;
  onBack: () => void;
  onSelectTab: (tab: ShopOrdersTab) => void;
  onOpenQuote: (ref: string) => void;
  onOpenSupport?: (ref: string) => void;
  onSignIn?: () => void;
  onRetrySession?: () => void;
  records?: { active?: ReactNode; history?: ReactNode };
  recommendations?: ReactNode;
  navigation?: ReactNode;
}

function OrdersSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-testid="shop-orders-skeleton" className="flex min-h-[156px] flex-col gap-4 rounded-[16px] bg-card-surface p-4.5">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="h-4 w-24 rounded bg-divider motion-safe:animate-pulse" />
      <span aria-hidden="true" className="h-5 w-2/3 rounded bg-divider motion-safe:animate-pulse" />
      <span aria-hidden="true" className="mt-2 h-4 w-36 rounded bg-divider motion-safe:animate-pulse" />
    </div>
  );
}

type Copy = typeof copy[Lang];

// A price goes out only to a connected chat, so a request sent without one has
// the same single tap here.
function ConnectForPrice({ lang, onConnected }: { lang: Lang; onConnected: () => void }) {
  const link = useTelegramLink(onConnected);
  if (link.state === "failed") return null;
  return <div data-testid="requests-connect-telegram" className="mb-4">
    <TelegramButton link={link} lang={lang} label={lang === "ru" ? "Получить цену в Telegram" : "Нархро дар Telegram гирифтан"} />
  </div>;
}
type RequestState =
  | { kind: "loading" | "error" | "unauthorized" }
  | { kind: "ready"; result: RequestResponse };

function RequestPanel({ lang, t, onOpenQuote, onOpenSupport, onSignIn }: {
  lang: Lang;
  t: Copy;
  onOpenQuote: ShopOrdersRouteProps["onOpenQuote"];
  onOpenSupport: ShopOrdersRouteProps["onOpenSupport"];
  onSignIn: ShopOrdersRouteProps["onSignIn"];
}) {
  const [state, setState] = useState<RequestState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    // If React probes the effect twice before a render, cancel the first
    // scheduled load before it reaches the network.
    const timer = setTimeout(() => {
      void loadCustomerRequests(controller.signal).then((raw) => {
        if (!controller.signal.aborted) setState({ kind: "ready", result: requestResponse.parse(raw) });
      }).catch((err: unknown) => {
        if (!controller.signal.aborted) setState({ kind: err instanceof Error && err.message === "unauthorized" ? "unauthorized" : "error" });
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [attempt]);

  if (state.kind === "loading") return <OrdersSkeleton label={t.requestsLoading} />;
  if (state.kind === "unauthorized") return (
    <div className="space-y-3 rounded-[16px] bg-card-surface p-4">
      <p>{t.unauthorized}</p>
      {onSignIn && <Button variant="primary" onClick={onSignIn}>{t.signin}</Button>}
    </div>
  );
  if (state.kind !== "ready") return (
    <div className="space-y-3 rounded-[16px] bg-card-surface p-4">
      <p role="alert">{t.loadError}</p>
      <Button onClick={() => { setState({ kind: "loading" }); setAttempt((value) => value + 1); }}>{t.retry}</Button>
    </div>
  );

  if (state.result.requests.length === 0) return <p className="rounded-[16px] bg-card-surface p-4.5" role="status">{t.empty}</p>;
  return (
    <>
      {state.result.reachable === false && state.result.requests.some((item) => item.order_status === "inquiry_submitted" || item.order_status === "quote_pending") &&
        <ConnectForPrice lang={lang} onConnected={() => setAttempt((value) => value + 1)} />}
      <ul className="grid gap-3" data-testid="shop-order-requests">
        {state.result.requests.map((item) => {
          const status = item.order_status;
          const quote = status === "quote_ready" || status === "awaiting_payment";
          const expired = status === "expired";
          const pending = status === "quote_pending" || status === "inquiry_submitted";
          const unavailable = status === "cancelled" ? item.quote_unavailable_reason : undefined;
          return (
            <li key={item.public_ref} className="grid gap-2">
              <article className="flex min-h-[156px] flex-col gap-4 rounded-[16px] bg-card-surface p-4.5">
                <p className="break-all text-sm font-medium text-ink-secondary">{item.public_ref}</p>
                <h2 className="break-words text-[17px] font-semibold">{item.request_text} <span className="whitespace-nowrap">· {item.request_quantity} {t.unit}</span></h2>
                <p className={`flex items-center gap-2 text-[15px] font-semibold ${quote ? "text-cinnabar-dark" : pending ? "text-gold-ink" : "text-ink-secondary"}`}>
                  {pending && <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" d="M12 7v5l3 2" /></svg>}
                  {unavailable ? quoteUnavailableTitle(lang, unavailable) :
                    quote ? t.quote : expired ? t.expired : pending ? t.pending : t.unknownStatus}
                </p>
              </article>
              {(quote || expired) && <Button
                lang={lang === "tj" ? "tg" : "ru"}
                data-testid="shop-open-quote"
                className={`min-h-12 w-full border-0 text-base font-semibold ${quote ? "bg-cinnabar-soft text-cinnabar-dark" : "bg-card-surface"}`}
                onClick={() => onOpenQuote(item.public_ref)}
              >{quote ? t.openQuote : t.openExpired}</Button>}
              {unavailable && onOpenSupport && <Button
                variant="secondary" onClick={() => onOpenSupport(item.public_ref)}
                data-testid="shop-request-support"
              >{t.support}</Button>}
            </li>
          );
        })}
      </ul>
      {state.result.has_more && <p className="mt-3 text-sm text-ink-secondary">{t.more}</p>}
    </>
  );
}

function SignedInOrders({ lang, tab, t, onOpenQuote, onOpenSupport, onSignIn, records }: {
  lang: Lang; tab: ShopOrdersTab; t: Copy; records: ShopOrdersRouteProps["records"];
  onOpenQuote: ShopOrdersRouteProps["onOpenQuote"]; onOpenSupport: ShopOrdersRouteProps["onOpenSupport"];
  onSignIn: ShopOrdersRouteProps["onSignIn"];
}) {
  const [requestsVisited, setRequestsVisited] = useState(tab === "requests");
  useEffect(() => {
    if (tab === "requests") setRequestsVisited(true);
  }, [tab]);
  return (
    <>
      {(requestsVisited || tab === "requests") && <div hidden={tab !== "requests"} data-testid="shop-requests-panel">
        <RequestPanel lang={lang} t={t} onOpenQuote={onOpenQuote} onOpenSupport={onOpenSupport} onSignIn={onSignIn} />
      </div>}
      {tab !== "requests" && (records?.[tab] ?? <p className="rounded-[16px] bg-card-surface p-4.5" role="status">
        {tab === "active" ? t.activeUnavailable : t.historyUnavailable}
      </p>)}
    </>
  );
}

export function ShopOrdersRoute({ lang, tab, session, onBack, onSelectTab, onOpenQuote, onOpenSupport, onSignIn, onRetrySession, records, recommendations, navigation }: ShopOrdersRouteProps) {
  const t = copy[lang];
  return (
    <div data-testid="shop-orders" className="min-h-dvh bg-paper-raised text-ink">
      <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
        <div className="shop-buyer-frame shop-buyer-detail-heading mx-auto flex min-h-[72px] max-w-[1000px] items-center gap-1.5 px-1.5 sm:px-5">
          <IconButton label={getMessages(lang).nav.back} onClick={onBack} data-testid="shop-orders-back" className="shop-buyer-back">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
            <span className="hidden lg:inline" aria-hidden="true">{getMessages(lang).nav.back}</span>
          </IconButton>
          <h1 className="text-[22px] font-bold leading-tight">{t.title}</h1>
        </div>
      </header>
      <main className="shop-buyer-frame mx-auto max-w-[1000px] px-4 pt-1.5 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-8">
        <nav aria-label={t.title} className={`grid gap-2 ${tab === "requests" ? "grid-cols-[0.94fr_1.46fr_1.04fr]" : "grid-cols-3"}`} data-testid="shop-orders-tabs">
          {tabs.map((item) => <button type="button" key={item} aria-current={tab === item ? "page" : undefined}
            onClick={() => { if (item !== tab) onSelectTab(item); }}
            className="min-h-11 min-w-0 rounded-full text-sm font-semibold"
          ><span className={`flex min-h-9 items-center justify-center rounded-full px-1 ${tab === item ? "bg-cinnabar-dark text-paper-raised" : "bg-card-surface text-ink"}`}>{t.tabs[item]}</span></button>)}
        </nav>
        <section aria-label={t.tabs[tab]} className={tab === "requests" ? "mt-[38px]" : "mt-[34px]"} data-testid="shop-orders-content">
          {session.status === "signed-in" ? <SignedInOrders key={session.ownerKey} lang={lang} tab={tab} t={t} records={records} onOpenQuote={onOpenQuote} onOpenSupport={onOpenSupport} onSignIn={onSignIn} />
            : session.status === "loading" ? <OrdersSkeleton label={t.sessionLoading} />
            : session.status === "guest" ? <div className="space-y-3 rounded-[16px] bg-card-surface p-4.5"><p>{t.unauthorized}</p>{onSignIn && <Button variant="primary" onClick={onSignIn}>{t.signin}</Button>}</div>
            : <div className="space-y-3 rounded-[16px] bg-card-surface p-4.5"><p role="alert">{t.sessionError}</p>{onRetrySession && <Button onClick={onRetrySession}>{t.retry}</Button>}</div>}
        </section>
        {recommendations && <section className="mt-8">{recommendations}</section>}
      </main>
      {navigation}
    </div>
  );
}
