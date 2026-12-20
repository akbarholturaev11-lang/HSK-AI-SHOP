import { useEffect, useState } from "react";
import type { CustomerCustomCheckout } from "@hsk-ai-shop/shared";
import type { Lang } from "../locales";
import { accountVectors, type AccountIconName } from "../account/shop-customer/vectors";
import { CheckoutFrame, CheckoutLoading } from "./CheckoutFrame";
import {
  checkoutFetch, effectiveQuoteState, readQuotePreview, readSavedCheckoutPreview,
  type PreviewResult, type SavedPreviewResult,
} from "./checkoutPreview";

const COPY = {
  tj: {
    ready: "Тасдиқи фармоиш", quote: "Пешниҳоди нарх", expired: "Муҳлат гузашт",
    expiredStatus: "Пешниҳод ба охир расид", pending: "Пешниҳод ҳоло омода нест.",
    pendingNote: "Ҳанӯз нархи тасдиқшуда нест. Дархости шумо нигоҳ дошта шудааст.",
    expiredNote: "Пешниҳоди қаблӣ дигар амал намекунад. Агар нарх иваз шавад, пешниҳоди нав алоҳида нишон дода мешавад.",
    unavailable: "Пешниҳод дастрас нест.", guest: "Барои дидани пешниҳод ба ҳисоби худ ворид шавед.",
    error: "Пешниҳод бор нашуд.", loading: "Боргирии пешниҳод…", retry: "Аз нав санҷидан",
    help: "Тамос бо мо", ref: "Дархост", revision: "Нусхаи", quantity: "Миқдор",
    recipient: "Қабулкунанда", route: "Шаҳр ва масир", delivery: "Расонидан", name: "Ном", phone: "Телефон",
    unconfirmed: "Барои ин фармоиш тасдиқ нашудааст.", quoteDeadline: "Муҳлати эътибори пешниҳод",
    deliveryDeadline: "Муҳлати расонидан", total: "Ҳамагӣ", contact: "Маълумоти тамос",
    payment: "Пардохт", paymentBlocked: "Ҳоло қабул кардани шартҳо ва пардохт дастрас нест.",
    terms: "Шартҳои харид ва баргардонидани мол", context: "Ин маълумоти сабтшудаи ҳисоб аст. Он масир, нарх ва қабулкунандаи фармоишро тасдиқ намекунад.",
    preferences: "Ҷои қабул", defaultPlace: "Интихоби асосии ҳисоб", saved: "Маълумоти сабтшуда", emptySaved: "Маълумоти сабтшуда ёфт нашуд.",
    noHome: "Барои гирифтани мол аз анбор суроғаи хона лозим нест.", notAvailable: "Маълумоти сабтшуда дастрас нест.",
    savedLoad: "Боргирии суроғаҳои сабтшуда…", savedError: "Маълумоти сабтшуда бор нашуд.",
    search: "Шаҳр ё ноҳияро ёбед", none: "Шаҳр ё ноҳияи мувофиқ нест.", localityInactive: "Дигар дастрас нест",
    shippingChina: "Расонидан аз Чин", shippingUnknown: "Масир, нарх ва муҳлати расонидани ин фармоиш ҳанӯз тасдиқ нашудааст.",
    findSupport: "Шаҳри худро наёфтед?", savedAddresses: "Суроғаҳои сабтшуда",
  },
  ru: {
    ready: "Подтверждение заказа", quote: "Предложение цены", expired: "Срок истёк",
    expiredStatus: "Срок предложения истёк", pending: "Предложение пока не готово.",
    pendingNote: "Подтверждённой цены пока нет. Ваш запрос сохранён.",
    expiredNote: "Прежние условия больше не действуют. Если цена изменится, новое предложение будет показано отдельно.",
    unavailable: "Предложение недоступно.", guest: "Войдите в аккаунт, чтобы посмотреть предложение.",
    error: "Не удалось загрузить предложение.", loading: "Загрузка предложения…", retry: "Проверить снова",
    help: "Связаться с нами", ref: "Запрос", revision: "Версия", quantity: "Количество",
    recipient: "Получатель", route: "Город и маршрут", delivery: "Доставка", name: "Имя", phone: "Телефон",
    unconfirmed: "Для этого заказа не подтверждено.", quoteDeadline: "Действует до",
    deliveryDeadline: "Срок доставки", total: "Итого", contact: "Контактные данные",
    payment: "Оплата", paymentBlocked: "Принятие условий и оплата пока недоступны.",
    terms: "Условия покупки и возврата товара", context: "Это сохранённые данные аккаунта. Они не подтверждают маршрут, цену или получателя заказа.",
    preferences: "Место получения", defaultPlace: "Основное в аккаунте", saved: "Сохранённые данные", emptySaved: "Сохранённых данных нет.",
    noHome: "Для самовывоза со склада не нужен домашний адрес.", notAvailable: "Сохранённые данные недоступны.",
    savedLoad: "Загрузка сохранённых адресов…", savedError: "Не удалось загрузить сохранённые данные.",
    search: "Найти город или район", none: "Нет подходящего города или района.", localityInactive: "Больше недоступен",
    shippingChina: "Доставка из Китая", shippingUnknown: "Маршрут, цена и срок доставки этого заказа ещё не подтверждены.",
    findSupport: "Не нашли свой город?", savedAddresses: "Сохранённые адреса",
  },
} as const;
type Copy = typeof COPY[Lang];
type Page = "review" | "recipient" | "route";
type ReadIdentity = { ref: string; revision: number };

function QuoteSymbol({ name, className }: { name: AccountIconName; className?: string }) {
  const icon = accountVectors[name];
  return <svg aria-hidden="true" viewBox={icon.viewBox} fill="none" className={className ?? "size-6 shrink-0"}>
    {icon.paths.map(({ d, width }) => <path key={d} d={d} stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>;
}
function SearchSymbol() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" className="size-6 shrink-0">
    <circle cx="10.75" cy="10.75" r="6.75"/><path strokeLinecap="round" d="m16 16 4.5 4.5"/>
  </svg>;
}
function NextSymbol() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" className="ml-auto size-5 shrink-0 text-ink-secondary">
    <path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6"/>
  </svg>;
}

const savedRow = "flex min-h-[76px] items-center gap-3 rounded-md px-3 py-2";
function SavedRowsSkeleton({ label }: { label: string }) {
  return <div role="status" aria-busy="true" className="grid gap-3">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true" className={savedRow + " bg-card-surface motion-safe:animate-pulse"}>
      <span className="size-6 shrink-0 rounded-full bg-paper" /><div className="grid grow gap-2"><span className="h-4 w-2/3 rounded bg-paper" /><span className="h-3 w-1/2 rounded bg-paper" /></div>
    </div>
  </div>;
}

function SavedReadView({ type, lang, t, saved, retry, support, addressesPage }: {
  type: "route" | "recipient"; lang: Lang; t: Copy; saved: SavedPreviewResult; retry: () => void; support: () => void;
  addressesPage?: (() => void) | undefined;
}) {
  const [search, setSearch] = useState("");
  const [viewedContact, viewContact] = useState<string>();
  const isRoute = type === "route";
  const fold = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase(lang === "ru" ? "ru" : "tg");
  const query = fold(search);
  const detail = saved.status === "ready" ? saved.data : null;
  const localName = (locality: { label_tj: string; label_ru: string }) => lang === "ru" ? locality.label_ru : locality.label_tj;
  const addresses = detail?.addresses ?? [];
  const contact = addresses.find(({ id }) => id === viewedContact) ?? addresses.find(({ is_default }) => is_default) ?? addresses[0];
  const knownAreas = new Map<string, { label: string; available: boolean; isDefault: boolean }>();
  if (detail?.default_locality) knownAreas.set(detail.default_locality.id, { label: localName(detail.default_locality), available: !detail.default_locality_unavailable, isDefault: true });
  for (const address of addresses) {
    const area = address.locality;
    if (!knownAreas.has(area.id)) knownAreas.set(area.id, { label: localName(area), available: area.available, isDefault: false });
  }
  const areas = [...knownAreas].filter(([, row]) => fold(row.label).includes(query));
  return <section className={`pb-8 ${isRoute ? "pt-[18px]" : "pt-[30px]"}`} data-quote-side={type} data-saved-preview={saved.status}>
    {isRoute && <label className="relative flex min-h-12 items-center rounded-md bg-card-surface px-3 text-ink-secondary">
      <SearchSymbol />
      <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(event) => setSearch(event.target.value)}
        className="min-h-12 w-full min-w-0 bg-transparent pl-3 text-[16px] text-ink" />
    </label>}
    <h2 className={`${isRoute ? "mt-[38px]" : ""} mb-[21px] text-xl font-bold leading-[27px]`}>{t.preferences}</h2>
    {saved.status === "loading" && <SavedRowsSkeleton label={t.savedLoad} />}
    {saved.status === "unavailable" && <p role="status" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{t.notAvailable}</p>}
    {saved.status === "error" && <div role="alert" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{t.savedError}
      <button type="button" onClick={retry} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></div>}
    {detail && isRoute && (areas.length
      ? <ul className="grid gap-3">{areas.map(([key, row]) => <li key={key} className={savedRow + (row.isDefault && row.available ? " bg-cinnabar-soft" : " bg-card-surface")}>
        <QuoteSymbol name="pin" className="size-6 shrink-0 text-cinnabar-dark" />
        <div className="min-w-0 break-words"><strong className="block">{row.label}</strong>
          <p className="mt-1 text-[13px] text-ink-secondary">{!row.available ? t.localityInactive : row.isDefault ? t.defaultPlace : t.saved}</p></div>
      </li>)}</ul> : <p role="status" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{query ? t.none : t.emptySaved}</p>)}
    {detail && !isRoute && (addresses.length
      ? <ul className="grid gap-3">{addresses.map((address) => <li key={address.id}>
        <button type="button" aria-pressed={contact?.id === address.id} onClick={() => viewContact(address.id)}
          className={savedRow + " w-full text-left" + (contact?.id === address.id ? " bg-cinnabar-soft" : " bg-card-surface")}>
          <QuoteSymbol name="pin" className="size-6 shrink-0 text-cinnabar-dark" />
          <div className="min-w-0 break-words"><strong className="block">{localName(address.locality)}{address.label ? ` · ${address.label}` : ""}</strong>
            <span className="mt-1 block text-[13px] text-ink-secondary">{address.locality.available ? t.saved : t.localityInactive}</span></div>
          <NextSymbol />
        </button>
      </li>)}</ul> : <p role="status" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{t.emptySaved}</p>)}
    {detail?.has_more && !isRoute && <p className="mt-3 text-sm">{lang === "ru" ? "Показаны последние 50 адресов." : "50 суроғаи охирин нишон дода мешаванд."}</p>}
    {isRoute ? <>
      <h2 className="mb-[21px] mt-[46px] text-xl font-bold leading-[27px]">{t.shippingChina}</h2>
      <p className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm text-ink-secondary">{t.shippingUnknown}</p>
      <button type="button" onClick={support} className="mt-6 min-h-11 w-full font-semibold text-cinnabar-dark">{t.findSupport}</button>
    </> : <>
      {addressesPage && <button type="button" onClick={addressesPage} className="mt-[26px] flex min-h-14 w-full items-center gap-3 text-left font-semibold">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-card-surface"><QuoteSymbol name="pin" /></span>{t.savedAddresses}<NextSymbol />
      </button>}
      <h2 className="mb-6 mt-7 border-t border-divider pt-8 text-xl font-bold leading-[27px]">{t.contact}</h2>
      <dl className="grid gap-6 text-sm">
        <div><dt className="font-semibold">{t.name}</dt><dd className="mt-2 flex min-h-12 items-center rounded-md bg-card-surface px-3.5 [overflow-wrap:anywhere]">{contact?.recipient_name || "—"}</dd></div>
        <div><dt className="font-semibold">{t.phone}</dt><dd className="mt-2 flex min-h-12 items-center rounded-md bg-card-surface px-3.5 break-all">{contact?.masked_phone || "—"}</dd></div>
      </dl>
    </>}
    <p className="mt-7 rounded-md bg-card-surface p-4 text-sm leading-5 text-ink-secondary">{t.context}</p>
    {!isRoute && <p className="mt-4 text-sm text-ink-secondary">{t.noHome}</p>}
  </section>;
}

function RequiredBlock({ label, symbol, title, value, onOpen }: { label: string; symbol: "user" | "pin"; title: string; value: string; onOpen: () => void }) {
  return <section>
    <h2 className="mb-[15px] text-xl font-bold leading-[27px]">{label}</h2>
    <button type="button" onClick={onOpen} aria-label={title} className="flex min-h-[72px] w-full items-center gap-3 text-left">
      <span className="grid size-10 shrink-0 place-items-center rounded-md bg-card-surface"><QuoteSymbol name={symbol} /></span>
      <span className="min-w-0"><span className="block font-semibold">{title}</span><span className="mt-1 block text-[13px] text-ink-secondary">{value}</span></span>
      <NextSymbol />
    </button>
  </section>;
}

function Review({ quote, lang, t, open }: {
  quote: Extract<CustomerCustomCheckout, { status: "review" }>; lang: Lang; t: Copy; open: (page: Exclude<Page, "review">) => void;
}) {
  const locale = lang === "ru" ? "ru" : "tg";
  const nf = new Intl.NumberFormat(locale);
  const minor = BigInt(quote.exact_total_minor);
  const decimal = nf.formatToParts(1.1).find(({ type }) => type === "decimal")?.value ?? ".";
  const cents = minor % 100n;
  const amount = nf.format(minor / 100n) + (cents ? decimal + cents.toString().padStart(2, "0") : "") + " TJS";
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }).format(new Date(quote.deadline));
  return <div data-quote-preview="review" className="pb-6 pt-5">
    <section className="flex min-h-20 items-start gap-4">
      <span className="grid size-20 shrink-0 place-items-center rounded-md bg-card-surface text-ink-secondary" data-quote-item-image-placeholder><QuoteSymbol name="box" className="size-8" /></span>
      <div className="min-w-0 pt-2.5">
        <h2 className="break-words text-base font-semibold [overflow-wrap:anywhere]">{quote.item_label}</h2>
        <p className="mt-3 text-sm text-ink-secondary">{t.quantity}: {quote.quantity} · {amount}</p>
      </div>
    </section>
    <div className="mt-[42px] grid gap-8">
      <RequiredBlock label={t.recipient} symbol="user" title={t.contact} value={t.unconfirmed} onOpen={() => open("recipient")} />
      <RequiredBlock label={t.delivery} symbol="pin" title={t.route} value={t.unconfirmed} onOpen={() => open("route")} />
    </div>
    <dl className="mt-4 grid gap-2 text-sm">
      <div><dt>{t.deliveryDeadline}</dt><dd className="text-ink-secondary">{t.unconfirmed}</dd></div>
      <div><dt>{t.quoteDeadline}</dt><dd><time dateTime={quote.deadline}>{date}</time></dd></div>
      <div className="text-ink-secondary"><dt className="sr-only">{t.ref}</dt><dd>№{quote.public_ref} · {t.revision} {quote.quote_revision}</dd></div>
    </dl>
    <div className="mt-6 flex justify-between gap-3 border-t border-divider pt-5 text-[22px] font-semibold">
      <span>{t.total}</span><span className="min-w-0 text-right tabular-nums">{amount}</span>
    </div>
    <label className="mt-6 flex items-start gap-3 text-sm text-ink-secondary">
      <input className="size-[22px] shrink-0" type="checkbox" disabled aria-describedby="quote-payment-gate" />{t.terms}
    </label>
    <button type="button" disabled aria-describedby="quote-payment-gate" className="mt-4 min-h-12 w-full rounded-md bg-cinnabar-soft font-semibold text-ink-secondary">
      {t.payment} · {amount}</button>
    <p id="quote-payment-gate" role="status" className="mt-2 text-sm text-ink-secondary">{t.paymentBlocked}</p>
  </div>;
}

export function CustomerCheckout({ ref, lang, back, support, addressesPage, access = "owner", signIn, retrySession, fetcher = checkoutFetch }: {
  ref: string; lang: Lang; back: () => void; support: () => void; addressesPage?: () => void; fetcher?: typeof fetch;
  access?: "owner" | "loading" | "guest" | "offline" | "error"; signIn?: () => void; retrySession?: () => void;
}) {
  const t = COPY[lang];
  const [revision, setRevision] = useState(0);
  const [value, setValue] = useState<ReadIdentity & { result: PreviewResult }>();
  const [side, setSide] = useState<{ ref: string; panel: Page }>();
  const [savedRevision, setSavedRevision] = useState(0);
  const [savedValue, setSavedValue] = useState<ReadIdentity & { result: SavedPreviewResult }>();
  const [clock, setClock] = useState(() => Date.now());
  const read: PreviewResult = access === "owner" && value?.ref === ref && value.revision === revision ? value.result
    : { status: access === "guest" ? "unauthorized" : access === "error" ? "error" : "loading" };
  const quote = read.status === "ready" ? effectiveQuoteState(read.quote, Math.max(clock, Date.now())) : null;
  const view = quote?.status === "review" && side?.ref === ref ? side.panel : "review";
  const saved: SavedPreviewResult = savedValue?.ref === ref && savedValue.revision === savedRevision
    ? savedValue.result : { status: "loading" };
  const quoteDeadline = quote?.status === "review" ? quote.deadline : null;
  const savedOpen = view !== "review" || (quote?.status === "review" && saved.status === "ready");
  const savedLoaded = saved.status === "ready";

  useEffect(() => {
    if (access !== "owner") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void readQuotePreview(ref, controller.signal, fetcher).then((result) => {
        if (!controller.signal.aborted) setValue({ ref, revision, result });
      }).catch(() => {
        if (!controller.signal.aborted) setValue({ ref, revision, result: { status: "error" } });
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [ref, revision, fetcher, access]);

  useEffect(() => {
    if (quoteDeadline === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const wait = Date.parse(quoteDeadline) - Date.now();
      if (wait <= 0) setClock(Date.now());
      else timer = setTimeout(tick, Math.min(wait, 2_147_000_000));
    };
    tick();
    return () => clearTimeout(timer);
  }, [quoteDeadline]);

  useEffect(() => {
    if (access !== "owner" || !savedOpen || savedLoaded) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void readSavedCheckoutPreview(controller.signal, fetcher).then((result) => {
        if (!controller.signal.aborted) setSavedValue({ ref, revision: savedRevision, result });
      }).catch(() => {
        if (!controller.signal.aborted) setSavedValue({ ref, revision: savedRevision, result: { status: "error" } });
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [ref, savedRevision, savedOpen, savedLoaded, fetcher, access]);

  const retry = () => {
    setRevision((n) => n + 1); setSavedRevision((n) => n + 1); setSide(undefined);
  };
  const header = view === "recipient" ? t.recipient : view === "route" ? t.route :
    quote?.status === "review" ? t.ready : quote?.status === "expired" ? t.expired : t.quote;
  return <CheckoutFrame lang={lang} title={header} back={view === "review" ? back : () => setSide(undefined)}>
    {access === "offline" ? <p role="status" className="rounded-md bg-card-surface p-4 text-sm">
      {lang === "ru" ? "Нет подключения к интернету." : "Пайвасти интернет нест."}</p>
      : view !== "review" ? <SavedReadView key={view} type={view} lang={lang} t={t} saved={saved}
      retry={() => setSavedRevision((n) => n + 1)} support={support} addressesPage={addressesPage} />
      : quote?.status === "review" ? <Review quote={quote} lang={lang} t={t} open={(panel) => setSide({ ref, panel })} />
      : read.status === "loading" ? <CheckoutLoading label={t.loading} />
      : <section className="pb-9 pt-7" data-quote-preview={quote?.status ?? read.status}>
        <h2 className="text-center text-[24px] font-semibold" role="status">{quote?.status === "expired" ? t.expiredStatus :
          quote?.status === "pending" ? t.pending : read.status === "error" ? t.error : read.status === "unauthorized" ? t.guest : t.unavailable}</h2>
        {quote && <p className="mt-3 break-words text-center text-sm text-ink-secondary">{t.ref} №{quote.public_ref}</p>}
        {quote && <div className="mt-8 min-h-[84px] rounded-md border border-divider p-4">
          <strong className="break-words [overflow-wrap:anywhere]">{quote.item_label}</strong>
          <p className="mt-2 text-sm text-ink-secondary">{t.quantity}: {quote.quantity}</p>
        </div>}
        {quote && <p className="mt-6 rounded-md bg-card-surface p-4 text-sm leading-5">{quote.status === "expired" ? t.expiredNote : t.pendingNote}</p>}
        <button type="button" onClick={support} className="mt-6 min-h-11 w-full text-cinnabar-dark">{t.help}</button>
        {access === "guest" ? (signIn ? <button type="button" onClick={signIn} className="min-h-12 w-full rounded-md bg-cinnabar-dark font-semibold text-paper-raised">
          {lang === "ru" ? "Войти" : "Ворид шудан"}</button> : null)
          : <button type="button" onClick={access === "error" ? retrySession : retry} className="min-h-12 w-full rounded-md bg-cinnabar-dark font-semibold text-paper-raised">{t.retry}</button>}
      </section>}
  </CheckoutFrame>;
}
