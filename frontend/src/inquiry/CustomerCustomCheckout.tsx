import { useEffect, useState } from "react";
import type { CustomerCustomCheckout } from "@hsk-ai-shop/shared";
import type { Lang } from "../locales";
import {
  checkoutFetch, effectiveQuoteState, readQuotePreview, readSavedCheckoutPreview,
  type PreviewResult, type SavedPreviewResult,
} from "./checkoutPreview";

const COPY = {
  tj: {
    back: "Бозгашт", ready: "Тасдиқи фармоиш", quote: "Пешниҳоди нарх", expired: "Муҳлат гузашт",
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
    preferences: "Ҷои қабул дар ҳисоб", saved: "Маълумоти сабтшуда", emptySaved: "Маълумоти сабтшуда ёфт нашуд.",
    noHome: "Барои гирифтани мол аз анбор суроғаи хона лозим нест.", notAvailable: "Маълумоти сабтшуда дастрас нест.",
    savedLoad: "Боргирии суроғаҳои сабтшуда…", savedError: "Маълумоти сабтшуда бор нашуд.",
    search: "Шаҳр ё ноҳияро ёбед", none: "Шаҳр ё ноҳияи мувофиқ нест.", localityInactive: "Дигар дастрас нест",
  },
  ru: {
    back: "Назад", ready: "Подтверждение заказа", quote: "Предложение цены", expired: "Срок истёк",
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
    preferences: "Место получения в аккаунте", saved: "Сохранённые данные", emptySaved: "Сохранённых данных нет.",
    noHome: "Для самовывоза со склада не нужен домашний адрес.", notAvailable: "Сохранённые данные недоступны.",
    savedLoad: "Загрузка сохранённых адресов…", savedError: "Не удалось загрузить сохранённые данные.",
    search: "Найти город или район", none: "Нет подходящего города или района.", localityInactive: "Больше недоступен",
  },
} as const;
type Copy = typeof COPY[Lang];
type Page = "review" | "recipient" | "route";
type ReadIdentity = { ref: string; revision: number };

function Heading({ title, back, backText }: { title: string; back: () => void; backText: string }) {
  return <header className="flex h-[70px] items-center gap-1.5">
    <button type="button" aria-label={backText} className="-ml-2 grid size-11 shrink-0 place-items-center rounded-sm" onClick={back}>
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
    </button>
    <h1 className="min-w-0 break-words text-[24px] font-semibold leading-[30px]">{title}</h1>
  </header>;
}

function Loading({ label }: { label: string }) {
  return <div className="grid gap-4 pt-5" role="status"><span className="sr-only">{label}</span>
    {[80, 72, 72].map((height, i) => <div key={i} className="rounded-md bg-card-surface motion-safe:animate-pulse" style={{ height }} aria-hidden="true" />)}
  </div>;
}

function SavedReadView({ type, lang, t, saved, retry, support }: {
  type: "route" | "recipient"; lang: Lang; t: Copy; saved: SavedPreviewResult; retry: () => void; support: () => void;
}) {
  const [search, setSearch] = useState("");
  const query = search.normalize("NFKC").trim().toLocaleLowerCase(lang === "ru" ? "ru" : "tg");
  const detail = saved.status === "ready" ? saved.data : null;
  const localName = (locality: { label_tj: string; label_ru: string }) => lang === "ru" ? locality.label_ru : locality.label_tj;
  const addresses = detail?.addresses ?? [];
  const knownAreas = new Map<string, { label: string; available: boolean }>();
  if (detail?.default_locality) knownAreas.set(detail.default_locality.id, { label: localName(detail.default_locality), available: true });
  for (const address of addresses) knownAreas.set(address.locality.id, { label: localName(address.locality), available: address.locality.available });
  const areas = [...knownAreas].filter(([, row]) => row.label.toLocaleLowerCase(lang === "ru" ? "ru" : "tg").includes(query));
  return <section className="pb-8 pt-[18px]" data-quote-side={type} data-saved-preview={saved.status}>
    {type === "route" && <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(event) => setSearch(event.target.value)}
      className="min-h-12 w-full rounded-md bg-card-surface px-4 text-[16px]" />}
    <h2 className={type === "route" ? "mb-5 mt-8 text-xl font-semibold" : "mb-5 text-xl font-semibold"}>{type === "route" ? t.preferences : t.contact}</h2>
    {saved.status === "loading" && <Loading label={t.savedLoad} />}
    {saved.status === "unavailable" && <p role="status" className="rounded-md bg-card-surface p-4 text-sm">{t.notAvailable}</p>}
    {saved.status === "error" && <div role="alert" className="rounded-md bg-card-surface p-4 text-sm">{t.savedError}
      <button type="button" onClick={retry} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></div>}
    {detail && type === "route" && (areas.length
      ? <ul className="grid gap-3">{areas.map(([key, row]) => <li key={key} className="min-h-[76px] break-words rounded-md border border-divider p-4">
        <strong>{row.label}</strong><p className="mt-1 text-sm text-ink-secondary">{row.available ? t.saved : t.localityInactive}</p>
      </li>)}</ul> : <p role="status" className="rounded-md bg-card-surface p-4 text-sm">{query ? t.none : t.emptySaved}</p>)}
    {detail && type === "recipient" && (addresses.length
      ? <ul className="grid gap-3">{addresses.map((address) => <li key={address.id} className="break-words rounded-md border border-divider p-4">
        <strong className="block">{address.label}</strong>
        <dl className="mt-2 grid gap-2 text-sm">
          <div><dt>{t.name}</dt><dd className="font-medium">{address.recipient_name}</dd></div>
          <div><dt>{t.phone}</dt><dd className="font-medium">{address.masked_phone}</dd></div>
          <div><dt>{t.route}</dt><dd className="font-medium">{localName(address.locality)}{address.locality.available ? "" : " · " + t.localityInactive}</dd></div>
        </dl>
      </li>)}</ul> : <p role="status" className="rounded-md bg-card-surface p-4 text-sm">{t.emptySaved}</p>)}
    {detail?.has_more && type === "recipient" && <p className="mt-3 text-sm">{lang === "ru" ? "Показаны последние 50 адресов." : "50 суроғаи охирин нишон дода мешаванд."}</p>}
    <p className="mt-7 rounded-md bg-card-surface p-4 text-sm leading-5 text-ink-secondary">{t.context}</p>
    <p className="mt-4 text-sm text-ink-secondary">{t.noHome}</p>
    <button type="button" onClick={support} className="mt-6 min-h-11 w-full text-cinnabar-dark">{t.help}</button>
  </section>;
}

function RequiredBlock({ label, title, value, onOpen }: { label: string; title: string; value: string; onOpen: () => void }) {
  return <section>
    <h2 className="mb-3 text-xl font-semibold leading-[27px]">{label}</h2>
    <button type="button" onClick={onOpen} aria-label={title} className="flex min-h-[72px] w-full flex-col justify-center rounded-md border border-divider px-4 py-3 text-left">
      <span className="text-sm font-semibold">{title}</span><span className="mt-1 text-sm text-ink-secondary">{value}</span>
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
    <section className="min-h-20 rounded-md bg-card-surface p-3">
      <h2 className="break-words text-[17px] font-semibold [overflow-wrap:anywhere]">{quote.item_label}</h2>
      <p className="mt-1 text-sm text-ink-secondary">№{quote.public_ref} · {t.revision} {quote.quote_revision} · {t.quantity}: {quote.quantity}</p>
    </section>
    <div className="mt-[42px] grid gap-8">
      <RequiredBlock label={t.recipient} title={t.contact} value={t.unconfirmed} onOpen={() => open("recipient")} />
      <RequiredBlock label={t.delivery} title={t.route} value={t.unconfirmed} onOpen={() => open("route")} />
    </div>
    <dl className="mt-4 grid gap-2 text-sm">
      <div><dt>{t.deliveryDeadline}</dt><dd className="text-ink-secondary">{t.unconfirmed}</dd></div>
      <div><dt>{t.quoteDeadline}</dt><dd><time dateTime={quote.deadline}>{date}</time></dd></div>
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

export function CustomerCheckout({ ref, lang, back, support, access = "owner", signIn, retrySession, fetcher = checkoutFetch }: {
  ref: string; lang: Lang; back: () => void; support: () => void; fetcher?: typeof fetch;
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
  return <main className="mx-auto min-h-dvh max-w-[560px] bg-paper-raised px-4 pt-[env(safe-area-inset-top)] text-ink">
    <Heading title={header} backText={t.back} back={view === "review" ? back : () => setSide(undefined)} />
    {access === "offline" ? <p role="status" className="rounded-md bg-card-surface p-4 text-sm">
      {lang === "ru" ? "Нет подключения к интернету." : "Пайвасти интернет нест."}</p>
      : view !== "review" ? <SavedReadView key={view} type={view} lang={lang} t={t} saved={saved}
      retry={() => setSavedRevision((n) => n + 1)} support={support} />
      : quote?.status === "review" ? <Review quote={quote} lang={lang} t={t} open={(panel) => setSide({ ref, panel })} />
      : read.status === "loading" ? <Loading label={t.loading} />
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
  </main>;
}
