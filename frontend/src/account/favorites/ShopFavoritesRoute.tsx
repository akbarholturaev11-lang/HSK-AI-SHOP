import { withCustomerReadDeadline } from "../customerRead";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { z } from "zod";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../../locales";
import { Button, IconButton } from "../../ui";
import { removeSavedFavorite } from "./favoriteActions";

const sources = ["all", "laklak", "china"] as const;
type Source = typeof sources[number];
type Session = { status: "loading" | "guest" | "error" } | { status: "signed-in"; ownerKey: string };

const mediaSchema = z.object({
  url: z.string().regex(/^\/api\/v1\/catalog\/media\/med_[A-Za-z0-9_-]{22}\.webp$/),
  alt_tj: z.string(), alt_ru: z.string(),
});
const offerSchema = z.object({
  channel: z.enum(["laklak", "china"]), price_minor: z.number().int().positive(),
  valid_for_ms: z.number().int().positive(), image: mediaSchema.nullable(),
});
const pageSchema = z.object({
  total: z.number().int().nonnegative(), next: z.string().regex(/^fav_[A-Za-z0-9_-]{1,96}$/).nullable(),
  items: z.array(z.object({
    id: z.string(), product: z.object({ slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), title_tj: z.string(), title_ru: z.string() }).nullable(),
    offers: z.array(offerSchema).max(2),
  })),
});
type Offer = z.infer<typeof offerSchema> & { expiresAt: number };
type Item = Omit<z.infer<typeof pageSchema>["items"][number], "offers"> & { offers: Offer[] };

const copy = {
  tj: {
    title: "Писандидаҳо", sources: { all: "Ҳама", laklak: "LakLak", china: "Аз Чин" },
    loading: "Писандидаҳо бор мешаванд", sessionLoading: "Ҳисоб санҷида мешавад",
    error: "Писандидаҳо бор нашуданд.", sessionError: "Ҳисоб санҷида нашуд.",
    empty: "Ҳоло моли писандида нест.", filtered: "Барои ин бахш мол дастрас нест.",
    filteredPartial: "Дар ин саҳифа мол нест. Саҳифаи навбатиро бинед.",
    guest: "Барои дидани писандидаҳо ба ҳисоби худ ворид шавед.",
    signin: "Ворид шудан", retry: "Аз нав кӯшиш кардан", more: "Бештар нишон додан",
    unavailable: "Моли сабтшуда ҳоло дастрас нест.", unavailableAccount: "Писандидаҳо барои ин ҳисоб дастрас нестанд.",
    remove: "Аз писандидаҳо хориҷ кардан", removeError: "Хориҷ кардан тасдиқ нашуд. Рӯйхатро нав кунед.", readOnly: "Тағйир додани писандидаҳо ҳоло дастрас нест.", count: "Шумораи молҳои сабтшуда: {count}",
    saved: "Сабтшуда", refresh: "Навсозӣ", stockExpired: "Мавҷудият дигар тасдиқ нашудааст.",
  },
  ru: {
    title: "Избранное", sources: { all: "Все", laklak: "LakLak", china: "Из Китая" },
    loading: "Загружаем избранное", sessionLoading: "Проверяем аккаунт",
    error: "Не удалось загрузить избранное.", sessionError: "Не удалось проверить аккаунт.",
    empty: "В избранном пока ничего нет.", filtered: "В этом разделе нет доступных товаров.",
    filteredPartial: "На этой странице товаров нет. Посмотрите следующую страницу.",
    guest: "Войдите в аккаунт, чтобы увидеть избранное.",
    signin: "Войти", retry: "Повторить", more: "Показать ещё",
    unavailable: "Сохранённый товар сейчас недоступен.", unavailableAccount: "Избранное недоступно для этого аккаунта.",
    remove: "Удалить из избранного", removeError: "Удаление не подтверждено. Обновите список.", readOnly: "Изменение избранного пока недоступно.", count: "Сохранённых товаров: {count}",
    saved: "Сохранено", refresh: "Обновить", stockExpired: "Наличие больше не подтверждено.",
  },
} as const;
type Copy = typeof copy[Lang];

export interface ShopFavoritesRouteProps {
  lang: Lang;
  session: Session;
  onBack: () => void;
  onOpenProduct: (slug: string) => void;
  onSignIn?: () => void;
  onRetrySession?: () => void;
  canRemove?: boolean;
  onRemoved?: ((slug: string | undefined) => void) | undefined;
  recommendations?: ReactNode;
  navigation?: ReactNode;
}

function Skeleton({ label }: { label: string }) {
  return <div role="status" data-testid="favorites-skeleton" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    <span className="sr-only">{label}</span>
    {Array.from({ length: 2 }, (_, n) => <div key={n} aria-hidden="true" className="grid content-start gap-2">
      <span className="aspect-square rounded-md bg-card-surface motion-safe:animate-pulse" />
      <span className="h-4 w-20 rounded bg-divider motion-safe:animate-pulse" />
      <span className="h-4 w-3/4 rounded bg-divider motion-safe:animate-pulse" />
      <span className="h-3 w-2/3 rounded bg-card-surface motion-safe:animate-pulse" />
    </div>)}
  </div>;
}

function FavoriteCard({ item, offer, lang, t, onOpenProduct, onRemove, busy, removing }: {
  item: Item; offer: Offer | undefined; lang: Lang; t: Copy; onOpenProduct: (slug: string) => void;
  onRemove?: (() => void) | undefined; busy: boolean; removing: boolean;
}) {
  const msg = getMessages(lang);
  const title = item.product ? (lang === "ru" ? item.product.title_ru : item.product.title_tj) : t.unavailable;
  const image = offer?.image;
  const content = <>
    <div className="aspect-square overflow-hidden rounded-md bg-card-surface">
      {image ? <img src={image.url} alt={lang === "ru" ? image.alt_ru : image.alt_tj} loading="lazy" className="h-full w-full object-cover" />
        : <div aria-hidden="true" className="grid h-full place-items-center text-center text-xs text-ink-secondary">{msg.card.noImage}</div>}
    </div>
    {offer && <p className="text-base font-bold tabular-nums">{offer.channel === "china" ? formatTemplate(msg.offer.priceFrom, { price: formatTjs(offer.price_minor) }) : formatTjs(offer.price_minor)}</p>}
    <h2 className="text-sm font-semibold [overflow-wrap:anywhere]">{title}</h2>
    {item.product && <p className={`text-xs font-semibold ${offer?.channel === "laklak" ? "text-jade-ink" : offer ? "text-gold-ink" : "text-ink-secondary"}`}>
      {offer?.channel === "laklak" ? msg.offer.laklakInStock : offer?.channel === "china" ? msg.offer.chinaPreorder : msg.offer.unverified}
    </p>}
  </>;
  return <article className="relative min-w-0">
    {onRemove ? <button type="button" data-testid={`favorite-remove-${item.id}`} aria-label={`${t.remove}: ${title}`}
      aria-pressed="true" aria-busy={removing || undefined} disabled={busy} onClick={onRemove}
      className="absolute right-1 top-1 z-10 grid size-11 place-items-center rounded-full bg-paper-raised/95 text-cinnabar-dark disabled:opacity-60">
      <SavedHeart />
    </button> : <span role="img" aria-label={t.saved} className="pointer-events-none absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-paper-raised text-cinnabar-dark"><SavedHeart /></span>}
    {item.product ? (
      <a href={`${lang === "ru" ? "/ru" : ""}/p/${encodeURIComponent(item.product.slug)}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0 || !item.product) return;
          e.preventDefault(); onOpenProduct(item.product.slug);
        }}
        className="grid gap-1.5 rounded-md text-ink no-underline"
      >{content}</a>
    ) : <div className="grid gap-1.5">{content}</div>}
  </article>;
}

function SavedHeart() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M12 20.5s-7-4.35-9-8.5C1.5 8.85 3.6 5.5 6.9 5.5c1.9 0 3.4 1.05 5.1 2.75 1.7-1.7 3.2-2.75 5.1-2.75 3.3 0 5.4 3.35 3.9 6.5-2 4.15-9 8.5-9 8.5Z" /></svg>;
}

type Data = { items: Item[]; total: number; next: string | null };
type Status = "loading" | "ready" | "error" | "unauthorized" | "unavailable";
function FavoritesRecords({ lang, source, t, onOpenProduct, onSignIn, canRemove, onRemoved }: {
  lang: Lang; source: Source; t: Copy; onOpenProduct: (slug: string) => void; onSignIn: ShopFavoritesRouteProps["onSignIn"]; canRemove: boolean; onRemoved: ShopFavoritesRouteProps["onRemoved"];
}) {
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [clock, setClock] = useState(Date.now);
  const [failedAfter, setFailedAfter] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const removalController = useRef<AbortController | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState(false);
  const remove = async (item: Item) => {
    if (!canRemove || removalController.current || inFlight.current || removeError) return;
    const ctrl = new AbortController();
    removalController.current = ctrl;
    setRemoving(item.id);
    try {
      await removeSavedFavorite(item.id, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setData((previous) => previous ? {
        ...previous, total: Math.max(0, previous.total - 1), items: previous.items.filter((row) => row.id !== item.id),
      } : previous);
      onRemoved?.(item.product?.slug);
    } catch {
      if (!ctrl.signal.aborted) setRemoveError(true);
    } finally {
      if (removalController.current === ctrl) { removalController.current = null; setRemoving(null); }
    }
  };
  const load = useCallback((after: string | null) => {
    if (inFlight.current || removalController.current) return;
    if (after === null) setRemoveError(false);
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    const requestTime = Date.now();
    setStatus("loading");
    const query = after === null ? "" : `?after=${encodeURIComponent(after)}`;
    void withCustomerReadDeadline(ctrl.signal, async (signal) => {
        const response = await fetch(`/api/v1/customer/favorites${query}`, { signal, credentials: "same-origin", cache: "no-store" });
        if (signal.aborted) return;
        if (response.status === 401 || response.status === 404) {
          setData(null);
          setStatus(response.status === 401 ? "unauthorized" : "unavailable");
          return;
        }
        if (!response.ok) throw new Error("favorites_unavailable");
        const result = pageSchema.parse(await response.json());
        if (signal.aborted) return;
        const items = result.items.map((item) => ({ ...item, offers: item.offers.map((offer) => ({ ...offer, expiresAt: requestTime + offer.valid_for_ms })) }));
        setData((old) => ({
          items: after !== null && old ? [...new Map([...old.items, ...items].map((item) => [item.id, item])).values()] : items,
          total: result.total, next: result.next,
        }));
        setClock(Date.now());
        setStatus("ready");
      }).catch(() => {
        if (!ctrl.signal.aborted) { setFailedAfter(after); setStatus("error"); }
      }).finally(() => { if (inFlight.current === ctrl) inFlight.current = null; });
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => load(null), 0);
    return () => { clearTimeout(timer); inFlight.current?.abort(); inFlight.current = null; removalController.current?.abort(); removalController.current = null; };
  }, [load]);
  useEffect(() => {
    if (!data) return;
    let next = Infinity;
    for (const item of data.items) for (const offer of item.offers) {
      if (offer.expiresAt > clock && offer.expiresAt < next) next = offer.expiresAt;
    }
    const timer = Number.isFinite(next) ? setTimeout(() => setClock(Date.now()), Math.max(1, Math.min(2_147_483_647, next - Date.now()))) : undefined;
    const wake = () => setClock(Date.now());
    document.addEventListener("visibilitychange", wake);
    return () => { if (timer !== undefined) clearTimeout(timer); document.removeEventListener("visibilitychange", wake); };
  }, [clock, data]);

  if (status === "unauthorized") return <div className="space-y-3 rounded-[16px] bg-card-surface p-4">
    <p>{t.guest}</p>{onSignIn && <Button onClick={onSignIn} variant="primary">{t.signin}</Button>}
  </div>;
  if (status === "unavailable") return <p role="status" className="rounded-[16px] bg-card-surface p-4">{t.unavailableAccount}</p>;
  if (!data && status === "loading") return <Skeleton label={t.loading} />;
  const now = Math.max(clock, Date.now());
  const visible = (data?.items ?? []).flatMap((item) => {
    const offer = item.offers.find((value) => value.expiresAt > now && (source === "all" || value.channel === source));
    return source === "all" || offer ? [{ item, offer }] : [];
  });
  const expired = data?.items.some((item) => item.offers.some((offer) => offer.expiresAt <= now));
  return <>
    {data && <>
      <p className="sr-only">{formatTemplate(t.count, { count: String(data.total) })}</p>
      {visible.length > 0 ? <div data-testid="favorites-grid" className="grid grid-cols-2 gap-x-3 gap-y-5 lg:grid-cols-4">
        {visible.map(({ item, offer }) => <FavoriteCard key={item.id} item={item} offer={offer} lang={lang} t={t} onOpenProduct={onOpenProduct}
          onRemove={canRemove ? () => { void remove(item); } : undefined} busy={removing !== null || status !== "ready" || removeError}
          removing={removing === item.id} />)}
      </div> : <p className="rounded-[16px] bg-card-surface p-4" role="status">{data.total === 0 ? t.empty : data.next ? t.filteredPartial : t.filtered}</p>}
      {data.total > 0 && !canRemove && <p className="mt-5 text-sm text-ink-secondary">{t.readOnly}</p>}
    </>}
    {removeError && <div className="mt-4 rounded-xl bg-card-surface p-4"><p role="alert">{t.removeError}</p><Button className="mt-2" onClick={() => load(null)}>{t.refresh}</Button></div>}
    {status === "error" ? <div className="mt-4 space-y-3 rounded-[16px] bg-card-surface p-4"><p role="alert">{t.error}</p><Button onClick={() => load(failedAfter)}>{t.retry}</Button></div>
      : <div className="mt-4 flex flex-wrap gap-2">
        {data?.next && <Button pending={status === "loading"} disabled={removing !== null || removeError} onClick={() => load(data.next)}>{t.more}</Button>}
        {expired && <><span className="sr-only" role="status">{t.stockExpired}</span><Button disabled={status === "loading" || removing !== null || removeError} onClick={() => load(null)}>{t.refresh}</Button></>}
      </div>}
  </>;
}

export function ShopFavoritesRoute({ lang, session, onBack, onOpenProduct, onSignIn, onRetrySession, recommendations, navigation, canRemove = false, onRemoved }: ShopFavoritesRouteProps) {
  const t = copy[lang];
  const [source, setSource] = useState<Source>("all");
  return <div className="min-h-dvh bg-paper-raised text-ink" data-testid="shop-favorites">
    <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
      <div className="shop-buyer-frame shop-buyer-detail-heading mx-auto flex min-h-[72px] max-w-[1200px] items-center gap-1.5 px-1.5 sm:px-5">
        <IconButton label={getMessages(lang).nav.back} onClick={onBack} className="shop-buyer-back">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
          <span className="hidden lg:inline" aria-hidden="true">{getMessages(lang).nav.back}</span>
      </IconButton>
        <h1 className="text-[22px] font-bold leading-tight">{t.title}</h1>
      </div>
    </header>
    <main className="shop-buyer-frame mx-auto max-w-[1200px] px-4 pt-1.5 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-8">
      <div role="group" aria-label={t.title} className="flex flex-wrap gap-2" data-testid="favorite-sources">
        {sources.map((item) => <button type="button" aria-pressed={source === item} onClick={() => setSource(item)} key={item}
          className={`min-h-11 min-w-0 rounded-full text-sm font-semibold ${item === "all" ? "w-[90px]" : item === "laklak" ? "w-[108px]" : "w-[96px]"}`}>
          <span className={`flex min-h-9 items-center justify-center rounded-full px-1 ${source === item ? "bg-cinnabar-dark text-paper-raised" : "bg-card-surface text-ink"}`}>{t.sources[item]}</span>
        </button>)}
      </div>
      <section className="mt-[26px]" data-testid="favorites-content" aria-label={t.sources[source]}>
        {session.status === "signed-in" ? <FavoritesRecords key={session.ownerKey} lang={lang} source={source} t={t} onOpenProduct={onOpenProduct} onSignIn={onSignIn} canRemove={canRemove} onRemoved={onRemoved} />
          : session.status === "loading" ? <Skeleton label={t.sessionLoading} />
          : session.status === "guest" ? <div className="space-y-3 rounded-[16px] bg-card-surface p-4"><p>{t.guest}</p>{onSignIn && <Button onClick={onSignIn} variant="primary">{t.signin}</Button>}</div>
          : <div className="space-y-3 rounded-[16px] bg-card-surface p-4"><p role="alert">{t.sessionError}</p>{onRetrySession && <Button onClick={onRetrySession}>{t.retry}</Button>}</div>}
      </section>
      {recommendations && <section className="mt-8">{recommendations}</section>}
    </main>
    {navigation}
  </div>;
}
