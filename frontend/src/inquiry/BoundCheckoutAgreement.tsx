import { useEffect, useRef, useState, type ReactNode } from "react";
import { z } from "zod";
import { OPERATION_KEY_HEADER, type CustomerCustomCheckout } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../account/customerRead";
import type { Lang } from "../locales";
import { formatDushanbeTime } from "../locales/dushanbe-time";
import { CheckoutFrame } from "./CheckoutFrame";
import { ReviewedCustomerPayment } from "../payments/ReviewedCustomerPayment";
import { Button } from "../ui/Button";
import { CheckoutPickupChoice, CheckoutPickupPreview, readPickupDraft, savePickupDraft } from "./CheckoutPickupDraft";

const agreementCopy = {
  tj: { heading:"Тасдиқи фармоиш", terms:"Шартҳои фармоиш", read:"Хондани шартҳо", consent:"Ман ба шартҳои ин фармоиш розӣ ҳастам",
    supplier:"Фурӯшанда", route:"Гирифтан аз анбор", recipient:"Қабулкунанда", select:"Қабулкунандаро интихоб кунед",
    add:"Суроғаҳо ва қабулкунандагон", addNote:"Сабти қабулкунандаро барои ҳамин шаҳр интихоб ё илова кунед.",
    until:"Муҳлати расонидан", quoteUntil:"Пешниҳод амал мекунад то", accept:"Қабул кардан ва идома додан", loading:"Боргирӣ…",
    sourceCost:"Арзиши мол аз таъминкунанда", freightCost:"Хароҷоти боркашонӣ (тахмин)", direct:"Алоҳида ба боркашон пардохт мешавад; ба ҷамъи мағоза дохил нест.",
    entrusted:"Амонат барои боркашонӣ ба маблағи фармоиш дохил аст.", rate:"Қурби тасдиқшуда",
    accepted:"Шартҳо қабул шуданд", noPay:"Ҳоло дастури пардохти тасдиқшуда нест. Пул нафиристед.", support:"Тамос бо мо",
    invalid:"Шартҳо ё масир дигар дастрас нестанд. Аз нав санҷед.", unknown:"Натиҷа тасдиқ нашуд. Аввал ҳолатро аз нав санҷед.",
    retry:"Аз нав санҷидан", retryReady:"Қабули шартҳо ҳанӯз сабт нашудааст. Метавонед бо ҳамон интихоб дубора фиристед.", resend:"Дубора фиристодан" },
  ru: { heading:"Подтверждение заказа", terms:"Условия заказа", read:"Читать условия", consent:"Я принимаю условия этого заказа",
    supplier:"Продавец", route:"Получение на складе", recipient:"Получатель", select:"Выберите получателя",
    add:"Адреса и получатели", addNote:"Выберите или добавьте получателя для этого города.",
    until:"Срок доставки", quoteUntil:"Предложение действует до", accept:"Принять и продолжить", loading:"Загрузка…",
    sourceCost:"Стоимость товара у поставщика", freightCost:"Расходы на перевозку (оценка)", direct:"Оплачивается перевозчику отдельно; не входит в сумму магазина.",
    entrusted:"Депозит на перевозку включён в сумму заказа.", rate:"Подтверждённый курс",
    accepted:"Условия приняты", noPay:"Подтверждённых реквизитов пока нет. Не переводите деньги.", support:"Связаться с нами",
    invalid:"Условия или маршрут больше недоступны. Проверьте снова.", unknown:"Результат не подтверждён. Сначала проверьте статус.",
    retry:"Проверить снова", retryReady:"Принятие пока не зарегистрировано. Можно отправить повторно с теми же данными.", resend:"Отправить повторно" },
} as const;
const revision = z.number().int().positive();
const agreement = z.discriminatedUnion("state", [z.object({state:z.literal("available"), order_revision:revision, quote_revision:revision,
  policy_version:revision, seller_legal_name:z.string(), terms_tj:z.string().min(1).max(10000), terms_ru:z.string().min(1).max(10000),
  delivery_locality_id:z.string(), locality_tj:z.string(), locality_ru:z.string(), pickup_point_name:z.string(), pickup_point_address:z.string(),
  earliest_delivery_days:revision, latest_delivery_days:revision, delivery_deadline_at:z.string().datetime(),
  supplier_unit_minor:revision, supplier_original_minor:revision, supplier_currency:z.enum(["CNY","USD","TJS"]), supplier_tjs_minor:revision,
  supplier_fx_micros:revision, freight_mode:z.enum(["carrier_direct","entrusted_agency_funds"]), freight_original_minor:revision,
  freight_currency:z.enum(["CNY","USD","TJS"]), freight_tjs_minor:revision, freight_fx_micros:revision,
  recipients:z.array(z.object({id:z.string(), revision, name:z.string(), masked_phone:z.string(), is_default:z.boolean()}).strict()).max(50)}).strict(),
  z.object({state:z.literal("unavailable")}).strict(), z.object({state:z.literal("accepted")}).strict()]);
type Agreement = z.infer<typeof agreement>;
const acceptResult = z.object({state:z.literal("accepted"),order_revision:revision}).strict();

export function AcceptedCheckoutAgreement({ lang, orderRef, fetcher, support }: { lang: Lang; orderRef: string; fetcher: typeof fetch; support: () => void }) {
  const t = agreementCopy[lang];
  return <div className="space-y-4 py-8" data-testid="bound-quote-accepted">
    <h2 className="text-xl font-bold">{t.accepted}</h2><ReviewedCustomerPayment key={orderRef} orderRef={orderRef} lang={lang} fetcher={fetcher} />
    <button type="button" className="min-h-11 text-cinnabar-dark" onClick={support}>{t.support}</button>
  </div>;
}

export function BoundCheckoutAgreement({ quote, costs, lang, back, support, addressesPage, fetcher, refreshQuote, checkoutDraftScope }: {
  quote: Extract<CustomerCustomCheckout,{status:"review"}>; costs:ReactNode; lang: Lang; back: () => void; support: () => void;
  addressesPage?: (() => void) | undefined; fetcher:typeof fetch; refreshQuote:()=>void; checkoutDraftScope?: string | undefined;
}) {
  const t = agreementCopy[lang];
  const [value,setValue] = useState<Agreement | null>(null);
  const path = `/api/v1/customer/orders/custom-requests/${encodeURIComponent(quote.public_ref)}/agreement`;
  useEffect(() => {
    const controller = new AbortController();
    void withCustomerReadDeadline(controller.signal, async (signal) => {
      const response = await fetcher(path,{cache:"no-store",credentials:"same-origin",signal});
      const read = response.ok ? agreement.parse(await response.json()) : { state:"unavailable" as const };
      if (!controller.signal.aborted) setValue(read.state === "available" && read.quote_revision !== quote.quote_revision ? {state:"unavailable"} : read);
    }).catch(() => { if (!controller.signal.aborted) setValue({state:"unavailable"}); });
    return () => controller.abort();
  },[path,quote.quote_revision,fetcher]);
  if (value?.state === "available") return <AgreementForm key={JSON.stringify([quote.quote_revision,value.order_revision,value.policy_version,value.delivery_locality_id,checkoutDraftScope,lang])}
    quote={quote} costs={costs} value={value} lang={lang} back={back} support={support} openAddresses={addressesPage} path={path} fetcher={fetcher}
    refresh={refreshQuote} done={refreshQuote} checkoutDraftScope={checkoutDraftScope} />;
  return <CheckoutFrame lang={lang} title={t.heading} back={back}>
    {!value ? <p role="status" className="py-8">{t.loading}</p>
      : value.state === "accepted" ? <AcceptedCheckoutAgreement lang={lang} orderRef={quote.public_ref} fetcher={fetcher} support={support} />
      : <div className="space-y-4 py-8">
        <p role="status">{t.invalid}</p>
        <div className="flex flex-wrap gap-x-5">
          <button type="button" className="min-h-11 text-cinnabar-dark" onClick={refreshQuote}>{t.retry}</button>
          <button type="button" className="min-h-11 text-cinnabar-dark" onClick={support}>{t.support}</button>
        </div>
      </div>}
  </CheckoutFrame>;
}

function AgreementForm({ quote, costs, value, lang, back, support, openAddresses, path, fetcher, refresh, done, checkoutDraftScope }: {
  quote: Extract<CustomerCustomCheckout,{status:"review"}>; costs:ReactNode; value:Extract<Agreement,{state:"available"}>; lang:Lang;
  back:()=>void; support:()=>void; openAddresses?: (() => void) | undefined; path:string; fetcher:typeof fetch;
  refresh:()=>void; done:()=>void; checkoutDraftScope?: string | undefined;
}) {
  const t = agreementCopy[lang];
  const number = new Intl.NumberFormat(lang === "ru" ? "ru" : "tg",{maximumFractionDigits:6});
  const amount = (minor:number,currency:string) => `${number.format(minor / 100)} ${currency}`;
  const fx = (currency:string,value:number) => `${t.rate}: 1 ${currency} = ${number.format(value/1_000_000)} TJS`;
  const [showTerms,setShowTerms] = useState(false);
  const [address,setAddress] = useState("");
  const pickupScope = checkoutDraftScope ? {
    ref: quote.public_ref, quoteRevision: value.quote_revision, boundCity: value.delivery_locality_id, sessionScope: checkoutDraftScope,
  } : undefined;
  const [pickup,setPickup] = useState(() => readPickupDraft(pickupScope, value.delivery_locality_id));
  const alternatePickup = pickup !== value.delivery_locality_id;
  const [consent,setConsent] = useState(false);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState<"conflict"|"unknown"|"retryable"|null>(null);
  const inFlight = useRef(false);
  const request = useRef<{key:string;body:string}|null>(null);
  const recipient = value.recipients.find((r) => r.id === address);
  const frozen = pending || error !== null;
  const changePickup = (locality: string) => {
    if (frozen || locality === pickup) return;
    savePickupDraft(pickupScope, locality);
    setPickup(locality);
    setAddress("");
    setConsent(false);
    request.current = null;
  };
  async function accept() {
    if (alternatePickup || !recipient || !consent || inFlight.current || error === "conflict") return;
    if (error !== "unknown" && Date.parse(quote.deadline) <= Date.now()) return;
    const body = JSON.stringify({expected_order_revision:value.order_revision, expected_quote_revision:value.quote_revision,
      policy_version:value.policy_version, recipient_address_id:recipient.id, recipient_address_revision:recipient.revision,
      terms_accepted:true, displayed_locale:lang});
    if ((error === "unknown" || error === "retryable") && request.current?.body !== body) return;
    if (request.current?.body !== body) request.current = {key:crypto.randomUUID(),body};
    const intent = request.current;
    // Keep the current action label while its request is in flight. A
    // read-only status check must never look like a new consent submission.
    inFlight.current = true; setPending(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16000);
    try {
      if (error === "unknown") {
        // Reconcile through the existing owner-scoped read. A still-available
        // response permits only a separate, explicit retry of this exact intent.
        const response = await fetcher(path,{cache:"no-store",credentials:"same-origin",signal:controller.signal});
        if ([401,403,404,409].includes(response.status)) return setError("conflict");
        if (!response.ok) throw new Error("unknown");
        const current = agreement.parse(await response.json());
        if (current.state === "accepted") { done(); return; }
        if (current.state !== "available" || current.order_revision !== value.order_revision ||
          current.quote_revision !== value.quote_revision || current.policy_version !== value.policy_version ||
          current.delivery_locality_id !== value.delivery_locality_id || Date.parse(quote.deadline) <= Date.now() ||
          !current.recipients.some((r) => r.id === recipient.id && r.revision === recipient.revision)) return setError("conflict");
        return setError("retryable");
      }
      const response = await fetcher(path,{method:"POST", credentials:"same-origin", cache:"no-store", signal:controller.signal, body:intent.body,
        headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:intent.key, Accept:"application/json"}});
      if (response.status === 408 || response.status >= 500) throw new Error("unknown");
      if (!response.ok) return setError("conflict");
      const res = acceptResult.parse(await response.json());
      if (res.order_revision !== value.order_revision + 1) throw new Error("unknown");
      done();
    } catch { setError("unknown"); }
    finally { clearTimeout(timer); inFlight.current = false; setPending(false); }
  }
  if (showTerms) return <CheckoutFrame lang={lang} title={t.terms} back={() => setShowTerms(false)}>
    <article className="space-y-3 py-6" data-testid="bound-quote-terms"><h2 className="text-lg font-semibold">{value.seller_legal_name} · №{value.policy_version}</h2>
      <p className="whitespace-pre-wrap break-words text-sm leading-6">{lang === "ru" ? value.terms_ru : value.terms_tj}</p></article>
  </CheckoutFrame>;
  return <CheckoutFrame lang={lang} title={t.heading} back={back}>
    <div className="shop-bound-agreement py-6" data-testid="bound-quote-agreement">
      <div className="contents lg:block">
      <h2 className="text-xl font-semibold break-words">{quote.item_label} · {quote.quantity}</h2>
      <CheckoutPickupChoice lang={lang} selected={pickup} current={value.delivery_locality_id}
        currentLabel={lang === "ru" ? value.locality_ru : value.locality_tj} disabled={frozen} fetcher={fetcher} choose={changePickup} />
      {!alternatePickup && <>
      <dl className="grid gap-2 text-sm"><div><dt className="font-semibold">{t.supplier}</dt><dd>{value.seller_legal_name}</dd></div>
        <div><dt className="font-semibold">{t.route}</dt><dd>{lang === "ru" ? value.locality_ru : value.locality_tj} · {value.pickup_point_name}</dd><dd>{value.pickup_point_address}</dd></div>
        <div><dt>{t.until}</dt><dd><time dateTime={value.delivery_deadline_at}>{formatDushanbeTime(value.delivery_deadline_at, lang)}</time></dd></div>
        <div><dt>{t.quoteUntil}</dt><dd><time dateTime={quote.deadline}>{formatDushanbeTime(quote.deadline,lang)}</time></dd></div></dl>
      <label className="block text-sm font-semibold">{t.recipient}<select className="mt-2 min-h-12 w-full rounded-md border border-divider bg-card-surface px-2 text-base" disabled={frozen}
        value={address} onChange={(e) => {setAddress(e.target.value);setConsent(false);}}>
        <option value="">{t.select}</option>{value.recipients.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.masked_phone}</option>)}</select></label>
      {!value.recipients.length && <p className="text-sm text-ink-secondary">{t.addNote}</p>}
      {openAddresses && <button type="button" disabled={frozen} className="min-h-11 text-sm text-cinnabar-dark" onClick={openAddresses}>{t.add}</button>}
      </>}
      </div>
      <div className="contents lg:block lg:rounded-2xl lg:border lg:border-divider lg:p-6">
      {alternatePickup ? <CheckoutPickupPreview key={pickup} lang={lang} path={path} locality={pickup}
        orderRevision={value.order_revision} quoteRevision={value.quote_revision} support={support} fetcher={fetcher} /> : <>
      <dl className="grid gap-3 text-sm" data-testid="bound-quote-cost-basis">
        <div><dt className="font-semibold">{t.sourceCost}</dt><dd>{amount(value.supplier_unit_minor,value.supplier_currency)} × {quote.quantity} = {amount(value.supplier_original_minor,value.supplier_currency)}
          {value.supplier_currency !== "TJS" && ` · ${amount(value.supplier_tjs_minor,"TJS")}`}</dd>
          {value.supplier_currency !== "TJS" && <dd className="text-ink-secondary">{fx(value.supplier_currency,value.supplier_fx_micros)}</dd>}</div>
        <div><dt className="font-semibold">{t.freightCost}</dt><dd>{amount(value.freight_original_minor,value.freight_currency)}
          {value.freight_currency !== "TJS" && ` · ${amount(value.freight_tjs_minor,"TJS")}`}</dd>
          {value.freight_currency !== "TJS" && <dd className="text-ink-secondary">{fx(value.freight_currency,value.freight_fx_micros)}</dd>}
          <dd className="text-ink-secondary">{value.freight_mode === "carrier_direct" ? t.direct : t.entrusted}</dd></div>
      </dl>
      {costs}
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 text-sm"><label className="flex items-center gap-2"><input className="size-[22px]" type="checkbox" checked={consent}
        disabled={!recipient || frozen} onChange={(e) => setConsent(e.target.checked)} />{t.consent}</label>
        <button type="button" onClick={() => setShowTerms(true)} className="min-h-11 text-cinnabar-dark underline">{t.read}</button></div>
      {/* Keep the notice in flow until the authoritative result arrives so
          the pending action and the independent Support control stay put. */}
      {error === "retryable" ? <p role={pending ? undefined : "status"}>{t.retryReady}</p>
        : error && <p role={pending ? undefined : "alert"}>{error === "conflict" ? t.invalid : t.unknown}</p>}
      <Button variant="primary" pending={pending} disabled={!recipient || !consent || error === "conflict"}
        onClick={() => void accept()} className="w-full text-base font-semibold disabled:bg-card-surface disabled:text-ink-secondary">
        {error === "unknown" ? t.retry : error === "retryable" ? t.resend : t.accept}</Button>
      {error === "conflict" && <button type="button" className="min-h-11 text-cinnabar-dark" onClick={refresh}>{t.retry}</button>}
      <button type="button" className="min-h-11 text-cinnabar-dark" onClick={support}>{t.support}</button>
      </>}
      </div>
    </div>
  </CheckoutFrame>;
}
