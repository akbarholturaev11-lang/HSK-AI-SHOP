import { useCallback, useEffect, useRef, useState } from "react";
import type { CustomerCustomCheckout, CustomerLocalityDirectory } from "@hsk-ai-shop/shared";
import type { Lang } from "../locales";
import { customerNumberFormat, formatDushanbeTime } from "../locales/dushanbe-time";
import { accountVectors, type AccountIconName } from "../account/shop-customer/vectors";
import { CheckoutFrame, CheckoutLoading } from "./CheckoutFrame";
import { AcceptedCheckoutAgreement, BoundCheckoutAgreement, contactAction, paymentTitle } from "./BoundCheckoutAgreement";
import { matchesLocality, readLocalityDirectory } from "../account/address-book/localityDirectory";
import {
  checkoutFetch, effectiveQuoteState, readQuotePreview, readSavedCheckoutPreview,
  type PreviewResult, type SavedPreviewResult,
} from "./checkoutPreview";
import {
  draftLocality, draftRecipient, emptyDeliveryDraft, revalidateDraftLocality, revalidateDraftRecipient,
  type CheckoutDeliveryDraft, type CheckoutDraftLocality, type CheckoutDraftRecipient,
} from "./checkoutDeliveryDraft";

const COPY = {
  tj: {
    ready: "Тасдиқи фармоиш", quote: "Пешниҳоди нарх", expired: "Муҳлат гузашт",
    expiredStatus: "Пешниҳод ба охир расид", pending: "Пешниҳод ҳоло омода нест.",
    held: "Пешниҳод муваққатан боздошта шуд", rejected: "Ин дархост иҷро намешавад",
    rejectedNote: "Барои ин дархост пардохт накунед. Агар савол дошта бошед, бо мо тамос гиред.",
    pendingNote: "Ҳанӯз нархи тасдиқшуда нест. Дархости шумо нигоҳ дошта шудааст.",
    expiredNote: "Пешниҳоди қаблӣ дигар амал намекунад. Агар нарх иваз шавад, пешниҳоди нав алоҳида нишон дода мешавад.",
    unavailable: "Пешниҳод дастрас нест.", guest: "Барои дидани пешниҳод ба ҳисоби худ ворид шавед.",
    error: "Пешниҳод бор нашуд.", loading: "Боргирии пешниҳод…", retry: "Аз нав санҷидан",
    help: "Тамос бо мо", ref: "Дархост", revision: "Нусхаи", quantity: "Миқдор",
    recipient: "Қабулкунанда", route: "Шаҳр ва масир", delivery: "Расонидан", name: "Ном", phone: "Телефон",
    unconfirmed: "Барои ин фармоиш тасдиқ нашудааст.", quoteDeadline: "Муҳлати эътибори пешниҳод",
    deliveryDeadline: "Муҳлати расонидан", total: "Ҳамагӣ", contact: "Маълумоти тамос",
    serviceFee: "Ҳаққи хизмат", shippingEstimate: "Расонидан (тахминӣ)",
    payment: "Пардохт", paymentBlocked: "Ҳоло қабул кардани шартҳо ва пардохт дастрас нест.",
    terms: "Шартҳои харид ва баргардонидани мол", context: "Ин маълумоти сабтшудаи ҳисоб аст. Он масир, нарх ва қабулкунандаи фармоишро тасдиқ намекунад.",
    preferences: "Ҷои қабул", defaultPlace: "Интихоби асосии ҳисоб", saved: "Маълумоти сабтшуда", emptySaved: "Маълумоти сабтшуда ёфт нашуд.",
    noHome: "Барои гирифтани мол аз анбор суроғаи хона лозим нест.", notAvailable: "Маълумоти сабтшуда дастрас нест.",
    savedLoad: "Боргирии суроғаҳои сабтшуда…", savedError: "Маълумоти сабтшуда бор нашуд.",
    search: "Шаҳр ё ноҳияро ёбед", none: "Шаҳр ё ноҳияи мувофиқ нест.", localityInactive: "Дигар дастрас нест",
    shippingChina: "Расонидан аз Чин", shippingUnknown: "Масир, нарх ва муҳлати расонидани ин фармоиш ҳанӯз тасдиқ нашудааст.",
    findSupport: "Шаҳри худро наёфтед?", savedAddresses: "Суроғаҳои сабтшуда",
    localitiesLoading: "Шаҳрҳо ва ноҳияҳо бор мешаванд…", localitiesError: "Рӯйхати шаҳрҳо ва ноҳияҳо бор нашуд.",
    truncated: "Танҳо қисми рӯйхат нишон дода мешавад.", partialNone: "Дар қисми боршуда натиҷа ёфт нашуд.",
    emptyLocalities: "Ҳоло ягон шаҳр ё ноҳия дастрас нест.",
    chooseLocality: "Интихоб кардан", locationChosen: "Ҷои интихобшуда", chooseRecipient: "Интихобро тасдиқ кунед", draft: "Пешнавис",
    unavailableRecipient: "Маълумоти тамос нопурра аст.",
    draftNote: "Ин интихоб танҳо дар пешнавис мемонад. Масир ва нархро тасдиқ намекунад.",
  },
  ru: {
    ready: "Подтверждение заказа", quote: "Предложение цены", expired: "Срок истёк",
    expiredStatus: "Срок предложения истёк", pending: "Предложение пока не готово.",
    held: "Предложение временно приостановлено", rejected: "Этот запрос не может быть выполнен",
    rejectedNote: "Не оплачивайте этот запрос. Если остались вопросы, свяжитесь с нами.",
    pendingNote: "Подтверждённой цены пока нет. Ваш запрос сохранён.",
    expiredNote: "Прежние условия больше не действуют. Если цена изменится, новое предложение будет показано отдельно.",
    unavailable: "Предложение недоступно.", guest: "Войдите в аккаунт, чтобы посмотреть предложение.",
    error: "Не удалось загрузить предложение.", loading: "Загрузка предложения…", retry: "Проверить снова",
    help: "Связаться с нами", ref: "Запрос", revision: "Версия", quantity: "Количество",
    recipient: "Получатель", route: "Город и маршрут", delivery: "Доставка", name: "Имя", phone: "Телефон",
    unconfirmed: "Для этого заказа не подтверждено.", quoteDeadline: "Действует до",
    deliveryDeadline: "Срок доставки", total: "Итого", contact: "Контактные данные",
    serviceFee: "Плата за услугу", shippingEstimate: "Доставка (оценка)",
    payment: "Оплата", paymentBlocked: "Принятие условий и оплата пока недоступны.",
    terms: "Условия покупки и возврата товара", context: "Это сохранённые данные аккаунта. Они не подтверждают маршрут, цену или получателя заказа.",
    preferences: "Место получения", defaultPlace: "Основное в аккаунте", saved: "Сохранённые данные", emptySaved: "Сохранённых данных нет.",
    noHome: "Для самовывоза со склада не нужен домашний адрес.", notAvailable: "Сохранённые данные недоступны.",
    savedLoad: "Загрузка сохранённых адресов…", savedError: "Не удалось загрузить сохранённые данные.",
    search: "Найти город или район", none: "Нет подходящего города или района.", localityInactive: "Больше недоступен",
    shippingChina: "Доставка из Китая", shippingUnknown: "Маршрут, цена и срок доставки этого заказа ещё не подтверждены.",
    findSupport: "Не нашли свой город?", savedAddresses: "Сохранённые адреса",
    localitiesLoading: "Загружаем города и районы…", localitiesError: "Не удалось загрузить список городов и районов.",
    truncated: "Показана только часть списка.", partialNone: "В загруженной части ничего не найдено.",
    emptyLocalities: "Пока нет доступных городов или районов.",
    chooseLocality: "Выбрать", locationChosen: "Выбранное место", chooseRecipient: "Подтвердить выбор", draft: "Черновик",
    unavailableRecipient: "Не хватает контактных данных.",
    draftNote: "Это выбор в черновике. Он не подтверждает маршрут и цену.",
  },
} as const;
type Copy = typeof COPY[Lang];
type Side = "recipient" | "route";
type Page = "review" | Side;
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

function SavedReadView({ type, lang, t, saved, retry, support, addressesPage, fetcher,
  draft, pickLocality, pickRecipient, onDirectoryReady,
}: {
  type: Side; lang: Lang; t: Copy; saved: SavedPreviewResult; retry: () => void; support: () => void;
  addressesPage?: (() => void) | undefined;
  fetcher: typeof fetch;
  draft: CheckoutDeliveryDraft;
  pickLocality: (choice: CheckoutDraftLocality) => void;
  pickRecipient: (choice: CheckoutDraftRecipient) => void;
  onDirectoryReady: (rows: CustomerLocalityDirectory) => void;
}) {
  const [search, setSearch] = useState("");
  // Tentative option changes are discarded by Back. Only the pane's select
  // button brings a valid choice into the current, memory-only quote draft.
  const [viewedChoice, setViewedChoice] = useState<string | undefined>(
    () => (type === "route" ? draft.locality : draft.recipient)?.id,
  );
  const isRoute = type === "route";
  const [directory, setDirectory] = useState<CustomerLocalityDirectory | "error">();
  const [directoryAttempt, setDirectoryAttempt] = useState(0);
  useEffect(() => {
    if (!isRoute) return;
    const controller = new AbortController();
    const start = setTimeout(() => {
      void readLocalityDirectory(controller.signal, fetcher).then((rows) => {
        if (!controller.signal.aborted) {
          setDirectory(rows);
          onDirectoryReady(rows);
        }
      }).catch(() => { if (!controller.signal.aborted) setDirectory("error"); });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [isRoute, directoryAttempt, fetcher, onDirectoryReady]);
  const query = search.trim();
  const detail = saved.status === "ready" ? saved.data : null;
  const localName = (locality: { label_tj: string; label_ru: string }) => lang === "ru" ? locality.label_ru : locality.label_tj;
  const addresses = detail?.addresses ?? [];
  const defaultContact = addresses.find((row) => row.is_default && draftRecipient(row))
    ?? addresses.find((row) => draftRecipient(row));
  const contact = addresses.find(({ id }) => id === (viewedChoice ?? defaultContact?.id));
  const selectedRecipient = contact ? draftRecipient(contact) : null;
  const directoryReady = directory !== undefined && directory !== "error";
  const activeLocality = saved.status !== "unavailable" && directoryReady
    ? directory.localities.find((row) => row.id === (viewedChoice ?? detail?.default_locality?.id))
    : undefined;
  type Area = CustomerLocalityDirectory["localities"][number];
  const knownAreas = new Map<string, Omit<Area, "region_tj" | "region_ru"> & Partial<Pick<Area, "region_tj" | "region_ru">> & { selectable: boolean; isDefault: boolean; inactive: boolean }>();
  if (detail?.default_locality) knownAreas.set(detail.default_locality.id, {
    ...detail.default_locality, selectable: false, isDefault: true, inactive: detail.default_locality_unavailable,
  });
  for (const address of addresses) {
    const area = address.locality;
    if (!knownAreas.has(area.id)) knownAreas.set(area.id, { ...area, selectable: false, isDefault: false, inactive: !area.available });
  }
  if (directoryReady) for (const area of directory.localities) {
    knownAreas.set(area.id, { ...area, selectable: saved.status !== "unavailable", isDefault: area.id === detail?.default_locality?.id, inactive: false });
  }
  const areas = [...knownAreas.values()].filter((row) => matchesLocality(row, query));
  const confirm = () => {
    if (isRoute && activeLocality) pickLocality(draftLocality(activeLocality));
    if (!isRoute && selectedRecipient) pickRecipient(selectedRecipient);
  };
  return <section className={`pb-8 ${isRoute ? "pt-[18px]" : "pt-[30px]"}`} data-quote-side={type} data-saved-preview={saved.status}>
    {isRoute && <label className="relative flex min-h-12 items-center rounded-md bg-card-surface px-3 text-ink-secondary">
      <SearchSymbol />
      <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(event) => setSearch(event.target.value)}
        className="min-h-12 w-full min-w-0 bg-transparent pl-3 text-[16px] text-ink" />
    </label>}
    <h2 className={`${isRoute ? "mt-[38px]" : ""} mb-[21px] text-xl font-bold leading-[27px]`}>{t.preferences}</h2>
    {isRoute && directory === undefined && <SavedRowsSkeleton label={t.localitiesLoading} />}
    {isRoute && directory === "error" && <p role="alert" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{t.localitiesError}
      <button type="button" className="block min-h-11 text-cinnabar-dark" onClick={() => { setDirectory(undefined); setDirectoryAttempt((n) => n + 1); }}>{t.retry}</button></p>}
    {saved.status === "loading" && !isRoute && <SavedRowsSkeleton label={t.savedLoad} />}
    {saved.status === "unavailable" && <p role="status" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{t.notAvailable}</p>}
    {saved.status === "error" && <div role="alert" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{t.savedError}
      <button type="button" onClick={retry} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></div>}
    {isRoute && (detail || directoryReady) && (areas.length
      ? <ul className="grid gap-3" data-testid="shop-locality-directory">{areas.map((row) => <li key={row.id} data-locality-id={row.id}>
        <label className={savedRow + (activeLocality?.id === row.id ? " bg-cinnabar-soft" : " bg-card-surface")}>
          <input type="radio" name="checkout-draft-locality"
            aria-label={[localName(row), lang === "ru" ? row.region_ru : row.region_tj].filter(Boolean).join(" · ")}
            checked={activeLocality?.id === row.id} disabled={!row.selectable}
            onChange={() => setViewedChoice(row.id)} className="size-5 shrink-0 accent-cinnabar-dark" />
          <span className="min-w-0 break-words"><strong className="block">{localName(row)}</strong>
            <span className="mt-1 block text-[13px] text-ink-secondary">{[
              lang === "ru" ? row.region_ru : row.region_tj,
              row.inactive ? t.localityInactive : row.isDefault ? t.defaultPlace : null,
            ].filter(Boolean).join(" · ")}</span></span>
        </label>
      </li>)}</ul> : directoryReady && <p role="status" className="min-h-[76px] rounded-md bg-card-surface p-4 text-sm">{
        query ? directory.has_more ? t.partialNone : t.none : t.emptyLocalities
      }</p>)}
    {isRoute && directoryReady && directory.has_more && <p className="mt-2 text-sm text-ink-secondary">{t.truncated}</p>}
    {detail && !isRoute && (addresses.length
      ? <ul className="grid gap-3">{addresses.map((address) => <li key={address.id}>
        <label className={savedRow + (selectedRecipient?.id === address.id ? " bg-cinnabar-soft" : " bg-card-surface")}>
          <input type="radio" name="checkout-draft-recipient" aria-label={address.label || localName(address.locality)}
            checked={selectedRecipient?.id === address.id} disabled={draftRecipient(address) === null}
            onChange={() => setViewedChoice(address.id)} className="size-5 shrink-0 accent-cinnabar-dark" />
          <span className="min-w-0 break-words"><strong className="block">{localName(address.locality)}{address.label ? ` · ${address.label}` : ""}</strong>
            <span className="mt-1 block text-[13px] text-ink-secondary">{!address.locality.available ? t.localityInactive : draftRecipient(address) ? t.saved : t.unavailableRecipient}</span></span>
        </label>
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
    <div className="sticky bottom-0 mt-6 bg-paper-raised pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {isRoute && activeLocality && !areas.some((row) => row.id === activeLocality.id) &&
        <p role="status" className="mb-2 text-sm text-ink-secondary">{t.locationChosen}: {localName(activeLocality)}</p>}
      <button type="button" data-testid="checkout-draft-select" onClick={confirm} disabled={isRoute ? !activeLocality : !selectedRecipient}
        className="min-h-12 w-full rounded-md bg-cinnabar-dark font-semibold text-paper-raised disabled:bg-card-surface disabled:text-ink-secondary">
        {isRoute ? t.chooseLocality : t.chooseRecipient}
      </button>
    </div>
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

type ReviewQuote = Extract<CustomerCustomCheckout, { status: "review" }>;

function formatQuoteAmount(value: number, nf: Intl.NumberFormat): string {
  const minor = BigInt(value);
  const decimal = nf.formatToParts(1.1).find(({ type }) => type === "decimal")?.value ?? ".";
  const cents = minor % 100n;
  return nf.format(minor / 100n) + (cents ? decimal + cents.toString().padStart(2, "0") : "") + " TJS";
}

export function CheckoutQuoteCosts({ quote, lang }: { quote: ReviewQuote; lang: Lang }) {
  const t = COPY[lang];
  const nf = customerNumberFormat();
  return <dl className="mt-6 grid gap-2 border-t border-divider pt-5" data-testid="checkout-quote-costs">
    {quote.service_fee_minor !== undefined && <div className="flex justify-between gap-3 text-sm">
      <dt>{t.serviceFee}</dt><dd className="text-right tabular-nums">{formatQuoteAmount(quote.service_fee_minor, nf)}</dd>
    </div>}
    {quote.shipping_estimate_minor !== undefined && <div className="flex justify-between gap-3 text-sm">
      <dt>{t.shippingEstimate}</dt><dd className="text-right tabular-nums">{formatQuoteAmount(quote.shipping_estimate_minor, nf)}</dd>
    </div>}
    <div className="flex justify-between gap-3 text-[22px] font-semibold">
      <dt>{t.total}</dt><dd className="min-w-0 text-right tabular-nums">{formatQuoteAmount(quote.exact_total_minor, nf)}</dd>
    </div>
  </dl>;
}

function Review({ quote, lang, t, open, draft }: {
  quote: ReviewQuote; lang: Lang; t: Copy; open: (page: Side) => void; draft: CheckoutDeliveryDraft;
}) {
  const amount = formatQuoteAmount(quote.exact_total_minor, customerNumberFormat());
  const date = formatDushanbeTime(quote.deadline, lang);
  return <div data-quote-preview="review" className="shop-checkout-split pb-6 pt-5">
    <div className="contents lg:block">
    <section className="flex min-h-20 items-start gap-4">
      <span className="grid size-20 shrink-0 place-items-center rounded-md bg-card-surface text-ink-secondary" data-quote-item-image-placeholder><QuoteSymbol name="box" className="size-8" /></span>
      <div className="min-w-0 pt-2.5">
        <h2 className="break-words text-base font-semibold [overflow-wrap:anywhere]">{quote.item_label}</h2>
        <p className="mt-3 text-sm text-ink-secondary">{t.quantity}: {quote.quantity} · {amount}</p>
      </div>
    </section>
    <div className="mt-[42px] grid gap-8" data-testid="checkout-draft-review">
      <RequiredBlock label={t.recipient} symbol="user" title={t.contact}
        value={draft.recipient ? `${t.draft}: ${draft.recipient.name}` : t.unconfirmed} onOpen={() => open("recipient")} />
      <RequiredBlock label={t.delivery} symbol="pin" title={t.route}
        value={draft.locality ? `${t.draft}: ${lang === "ru" ? draft.locality.label_ru : draft.locality.label_tj}` : t.unconfirmed}
        onOpen={() => open("route")} />
    </div>
    {(draft.locality || draft.recipient) && <p className="mt-3 text-sm text-ink-secondary">{t.draftNote}</p>}
    <dl className="mt-4 grid gap-2 text-sm">
      <div><dt>{t.deliveryDeadline}</dt><dd className="text-ink-secondary">{t.unconfirmed}</dd></div>
      <div><dt>{t.quoteDeadline}</dt><dd><time dateTime={quote.deadline}>{`${date} (Душанбе)`}</time></dd></div>
      <div className="text-ink-secondary"><dt className="sr-only">{t.ref}</dt><dd>№{quote.public_ref} · {t.revision} {quote.quote_revision}</dd></div>
    </dl>
    </div>
    <div className="contents lg:block lg:rounded-2xl lg:border lg:border-divider lg:p-6">
    <CheckoutQuoteCosts quote={quote} lang={lang} />
    <label className="mt-6 flex items-start gap-3 text-sm text-ink-secondary">
      <input className="size-[22px] shrink-0" type="checkbox" disabled aria-describedby="quote-payment-gate" />{t.terms}
    </label>
    <button type="button" disabled aria-describedby="quote-payment-gate" className="mt-4 min-h-12 w-full rounded-md bg-cinnabar-soft font-semibold text-ink-secondary">
      {t.payment} · {amount}</button>
    <p id="quote-payment-gate" role="status" className="mt-2 text-sm text-ink-secondary">{t.paymentBlocked}</p>
    </div>
  </div>;
}

// The caller keys the whole checkout by owner/session; this nested scope is
// replaced when the active quote changes or leaves review (including expiry).
// Draft IDs and labels live here only, never in a URL, storage, or a request.
function CheckoutReviewScope({ quote, lang, t, back, support, addressesPage, fetcher }: {
  quote: ReviewQuote; lang: Lang; t: Copy; back: () => void; support: () => void;
  addressesPage?: (() => void) | undefined; fetcher: typeof fetch;
}) {
  const [view, setView] = useState<Page>("review");
  const [draft, setDraft] = useState(emptyDeliveryDraft);
  const [saved, setSaved] = useState<SavedPreviewResult>({ status: "loading" });
  const [readAttempt, setReadAttempt] = useState(0);
  useEffect(() => {
    if (view === "review") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void readSavedCheckoutPreview(controller.signal, fetcher).then((result) => {
        if (controller.signal.aborted) return;
        setSaved(result);
        if (result.status === "ready") setDraft((current) => revalidateDraftRecipient(current, result.data));
        if (result.status === "unavailable") setDraft(emptyDeliveryDraft);
      }).catch(() => {
        if (!controller.signal.aborted) setSaved({ status: "error" });
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [view, readAttempt, fetcher]);
  const onDirectoryReady = useCallback((directory: CustomerLocalityDirectory) => {
    setDraft((current) => revalidateDraftLocality(current, directory));
  }, []);
  const open = (panel: Side) => {
    setSaved({ status: "loading" });
    setView(panel);
  };
  const close = () => setView("review");
  return <CheckoutFrame lang={lang} title={view === "route" ? t.route : view === "recipient" ? t.recipient : t.ready}
    back={view === "review" ? back : close}>
    {view === "review" ? <Review quote={quote} lang={lang} t={t} open={open} draft={draft} />
      : <SavedReadView key={view} type={view} lang={lang} t={t} saved={saved} draft={draft}
        retry={() => { setSaved({ status: "loading" }); setReadAttempt((n) => n + 1); }}
        support={support} addressesPage={addressesPage} fetcher={fetcher} onDirectoryReady={onDirectoryReady}
        pickLocality={(locality) => { setDraft((current) => ({ ...current, locality })); close(); }}
        pickRecipient={(recipient) => { setDraft((current) => ({ ...current, recipient })); close(); }} />}
  </CheckoutFrame>;
}

export function CustomerCheckout({ ref, lang, back, support, addressesPage, access = "owner", signIn, retrySession, fetcher = checkoutFetch, checkoutDraftScope }: {
  ref: string; lang: Lang; back: () => void; support: () => void; addressesPage?: () => void; fetcher?: typeof fetch;
  access?: "owner" | "loading" | "guest" | "offline" | "error"; signIn?: () => void; retrySession?: () => void; checkoutDraftScope?: string | undefined;
}) {
  const t = COPY[lang];
  const [revision, setRevision] = useState(0);
  const [value, setValue] = useState<ReadIdentity & { result: PreviewResult }>();
  const [clock, setClock] = useState(() => Date.now());
  const read: PreviewResult = access === "owner" && value?.ref === ref && value.revision === revision ? value.result
    : { status: access === "guest" ? "unauthorized" : access === "error" ? "error" : "loading" };
  const rawQuote = read.status === "ready" ? read.quote : null;
  const boundReview = rawQuote?.status === "review" && rawQuote.agreement_configured === true;
  const quote = rawQuote && !boundReview ? effectiveQuoteState(rawQuote, Math.max(clock, Date.now())) : rawQuote;
  const quoteDeadline = rawQuote?.status === "review" ? rawQuote.deadline : null;
  const deadlineReloads = useRef(new Set<string>());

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
      if (wait <= 0) {
        if (boundReview) {
          // Re-read bound state at cutoff; the device clock cannot erase
          // a server-committed acceptance whose response is still in flight.
          const key = `${ref}:${quoteDeadline}`;
          if (!deadlineReloads.current.has(key)) {
            deadlineReloads.current.add(key);
            setRevision((next) => next + 1);
          }
        } else setClock(Date.now());
      } else timer = setTimeout(tick, Math.min(wait, 2_147_000_000));
    };
    tick();
    return () => clearTimeout(timer);
  }, [quoteDeadline, boundReview, ref]);

  if (quote?.status === "accepted") return <CheckoutFrame lang={lang} title={paymentTitle[lang]} back={back} actions={[contactAction(lang, support)]}>
    <AcceptedCheckoutAgreement lang={lang} orderRef={quote.public_ref} fetcher={fetcher} />
  </CheckoutFrame>;
  if (quote?.status === "review") {
    const scope = JSON.stringify([quote.public_ref, quote.quote_revision, quote.deadline, quote.quantity, quote.exact_total_minor]);
    if (quote.agreement_configured) return <BoundCheckoutAgreement key={scope} quote={quote} costs={<CheckoutQuoteCosts quote={quote} lang={lang} />} lang={lang} back={back} support={support}
      addressesPage={addressesPage} fetcher={fetcher} checkoutDraftScope={checkoutDraftScope} refreshQuote={() => setRevision((n) => n + 1)} />;
    return <CheckoutReviewScope key={scope} quote={quote} lang={lang} t={t} back={back} support={support}
      addressesPage={addressesPage} fetcher={fetcher}/>;
  }
  const retry = () => setRevision((n) => n + 1);
  const header = quote?.status === "expired" ? t.expired : t.quote;
  return <CheckoutFrame lang={lang} title={header} back={back}>
    {access === "offline" ? <p role="status" className="rounded-md bg-card-surface p-4 text-sm">
      {lang === "ru" ? "Нет подключения к интернету." : "Пайвасти интернет нест."}</p>
      : read.status === "loading" ? <CheckoutLoading label={t.loading} />
      : <section className="pb-9 pt-7" data-quote-preview={quote?.status ?? read.status}>
        <h2 className="text-center text-[24px] font-semibold" role="status">{quote?.status === "expired" ? t.expiredStatus :
          quote?.status === "held" ? t.held : quote?.status === "rejected" ? t.rejected :
          quote?.status === "pending" ? t.pending : read.status === "error" ? t.error : read.status === "unauthorized" ? t.guest : t.unavailable}</h2>
        {quote && <p className="mt-3 break-words text-center text-sm text-ink-secondary">{t.ref} №{quote.public_ref}</p>}
        {quote && <div className="mt-8 min-h-[84px] rounded-md border border-divider p-4">
          <strong className="break-words [overflow-wrap:anywhere]">{quote.item_label}</strong>
          <p className="mt-2 text-sm text-ink-secondary">{t.quantity}: {quote.quantity}</p>
        </div>}
        {quote && <p className="mt-6 rounded-md bg-card-surface p-4 text-sm leading-5">{quote.status === "expired" ? t.expiredNote : quote.status === "rejected" ? t.rejectedNote : t.pendingNote}</p>}
        <button type="button" onClick={support} className="mt-6 min-h-11 w-full text-cinnabar-dark">{t.help}</button>
        {read.status === "unauthorized" ? (signIn ? <button type="button" onClick={() => {
          // The private read can reject a session after its initial preview.
          if (access === "owner") retrySession?.();
          signIn();
        }} className="min-h-12 w-full rounded-md bg-cinnabar-dark font-semibold text-paper-raised">
          {lang === "ru" ? "Войти" : "Ворид шудан"}</button> : null)
          : <button type="button" onClick={access === "error" ? retrySession : retry} className="min-h-12 w-full rounded-md bg-cinnabar-dark font-semibold text-paper-raised">{t.retry}</button>}
      </section>}
  </CheckoutFrame>;
}
