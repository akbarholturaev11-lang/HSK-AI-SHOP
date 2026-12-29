import { useEffect, useRef, useState, type ReactNode } from "react";
import { z } from "zod";
import { OPERATION_KEY_HEADER, type CustomerCustomCheckout } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../account/customerRead";
import type { Lang } from "../locales";
import { customerNumberFormat, formatDushanbeTime } from "../locales/dushanbe-time";
import { CheckoutFrame } from "./CheckoutFrame";
import { PaymentCard, PaymentRow, PaymentSum } from "../payments/PaymentParts";
import { ReviewedCustomerPayment } from "../payments/ReviewedCustomerPayment";
import { Button } from "../ui/Button";
import { CheckoutPickupChoice, CheckoutPickupPreview, readPickupDraft, savePickupDraft } from "./CheckoutPickupDraft";

const agreementCopy = {
  tj: { heading:"Тасдиқи фармоиш", terms:"Шартҳои фармоиш", read:"Муфассал", consent:"Шартҳоро қабул мекунам", details:"Тафсилоти фармоиш", toPay:"Барои пардохт", before:"То", goods:"Мол", pieces:"дона",
    supplier:"Фурӯшанда", route:"Гирифтан аз анбор", recipient:"Қабулкунанда", select:"Қабулкунандаро интихоб кунед",
    add:"Суроғаҳо ва қабулкунандагон", addNote:"Сабти қабулкунандаро барои ҳамин шаҳр интихоб ё илова кунед.",
    until:"Муҳлати расонидан", accept:"Ба пардохт", loading:"Боргирӣ…",
    sourceCost:"Мол аз таъминкунанда", freightCost:"Боркашонӣ (тахмин)", direct:"Алоҳида ба боркашон пардохт мешавад; ба ҷамъи мағоза дохил нест.",
    entrusted:"Амонат барои боркашонӣ ба маблағи фармоиш дохил аст.",
    support:"Тамос бо мо",
    invalid:"Шартҳо ё масир дигар дастрас нестанд. Аз нав санҷед.", unknown:"Натиҷа тасдиқ нашуд. Аввал ҳолатро аз нав санҷед.",
    retry:"Аз нав санҷидан", retryReady:"Қабули шартҳо ҳанӯз сабт нашудааст. Метавонед бо ҳамон интихоб дубора фиристед.", resend:"Дубора фиристодан" },
  ru: { heading:"Подтверждение заказа", terms:"Условия заказа", read:"Подробнее", consent:"Принимаю условия", details:"Детали заказа", toPay:"К оплате", before:"До", goods:"Товар", pieces:"шт.",
    supplier:"Продавец", route:"Получение на складе", recipient:"Получатель", select:"Выберите получателя",
    add:"Адреса и получатели", addNote:"Выберите или добавьте получателя для этого города.",
    until:"Срок доставки", accept:"Перейти к оплате", loading:"Загрузка…",
    sourceCost:"Товар у поставщика", freightCost:"Доставка (оценка)", direct:"Оплачивается перевозчику отдельно; не входит в сумму магазина.",
    entrusted:"Депозит на перевозку включён в сумму заказа.",
    support:"Связаться с нами",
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

export const paymentTitle = { tj: "Пардохт", ru: "Оплата" } as const;

export function AcceptedCheckoutAgreement({ lang, orderRef, fetcher, support }: { lang: Lang; orderRef: string; fetcher: typeof fetch; support: () => void }) {
  const t = agreementCopy[lang];
  return <div data-testid="bound-quote-accepted">
    <ReviewedCustomerPayment key={orderRef} orderRef={orderRef} lang={lang} fetcher={fetcher}
      support={<button type="button" className="min-h-11 px-3 text-sm font-medium text-cinnabar-dark" onClick={support}>{t.support}</button>} />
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
    refresh={refreshQuote} done={() => setValue({state:"accepted"})} checkoutDraftScope={checkoutDraftScope} />;
  return <CheckoutFrame lang={lang} title={value?.state === "accepted" ? paymentTitle[lang] : t.heading} back={back}>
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
  const number = customerNumberFormat({maximumFractionDigits:6});
  const amount = (minor:number,currency:string) => `${number.format(minor / 100)} ${currency}`;
  const fx = (currency:string,value:number) => `1 ${currency} = ${number.format(value/1_000_000)} TJS`;
  const [showDetails,setShowDetails] = useState(false);
  // The buyer's own default recipient, or the only one; it is shown and can be changed.
  const usual = (value.recipients.find((r) => r.is_default) ?? (value.recipients.length === 1 ? value.recipients[0] : undefined))?.id ?? "";
  const [address,setAddress] = useState(usual);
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
    setAddress(locality === value.delivery_locality_id ? usual : "");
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
  const city = lang === "ru" ? value.locality_ru : value.locality_tj;
  const cityChoice = <CheckoutPickupChoice lang={lang} selected={pickup} current={value.delivery_locality_id} currentLabel={city} disabled={frozen} fetcher={fetcher}
    choose={(locality) => { changePickup(locality); setShowDetails(false); }}
    aside={!alternatePickup && openAddresses ? <button type="button" disabled={frozen} className="min-h-11 text-sm font-medium text-cinnabar-dark disabled:opacity-65" onClick={openAddresses}>{t.add}</button> : undefined} />;
  const quiet = "min-h-11 px-3 text-sm font-medium text-cinnabar-dark disabled:opacity-60";
  if (showDetails) return <CheckoutFrame lang={lang} title={t.details} back={() => setShowDetails(false)}>
    <div className="mx-auto max-w-[560px] space-y-5 pb-8 pt-2" data-testid="bound-quote-details">
      <PaymentCard>
        <PaymentRow label={t.supplier} value={value.seller_legal_name} />
        <PaymentRow label={t.route} value={`${city} · ${value.pickup_point_name}`} note={value.pickup_point_address} />
        <PaymentRow label={t.until} value={<time dateTime={value.delivery_deadline_at}>{formatDushanbeTime(value.delivery_deadline_at, lang)}</time>} />
      </PaymentCard>
      <PaymentCard attributes={{ "data-testid": "bound-quote-cost-basis" }}>
        <PaymentRow label={t.sourceCost} value={amount(value.supplier_tjs_minor,"TJS")}
          note={`${amount(value.supplier_unit_minor,value.supplier_currency)} × ${quote.quantity}${value.supplier_currency === "TJS" ? "" : ` = ${amount(value.supplier_original_minor,value.supplier_currency)} · ${fx(value.supplier_currency,value.supplier_fx_micros)}`}`} />
        <PaymentRow label={t.freightCost} value={amount(value.freight_tjs_minor,"TJS")}
          note={value.freight_currency === "TJS" ? undefined : `${amount(value.freight_original_minor,value.freight_currency)} · ${fx(value.freight_currency,value.freight_fx_micros)}`} />
      </PaymentCard>
      <p className="px-1 text-sm text-ink-secondary">{value.freight_mode === "carrier_direct" ? t.direct : t.entrusted}</p>
      {costs}
      {cityChoice}
      <article className="space-y-3 border-t border-divider pt-5" data-testid="bound-quote-terms"><h2 className="text-lg font-semibold">{t.terms} · №{value.policy_version}</h2>
        <p className="whitespace-pre-wrap break-words text-sm leading-6">{lang === "ru" ? value.terms_ru : value.terms_tj}</p></article>
    </div>
  </CheckoutFrame>;
  // One short screen (owner, 2026-12-29): the sum, the consent, one button. All the
  // rest is behind one link, and the bank details open in this same place.
  return <CheckoutFrame lang={lang} title={paymentTitle[lang]} back={back}>
    <div className="mx-auto max-w-[560px] space-y-5 pb-8" data-testid="bound-quote-agreement">
      {!alternatePickup && <>
        <div data-testid="checkout-quote-costs"><PaymentSum label={t.toPay} minor={quote.exact_total_minor}
          until={<>{t.before} <time dateTime={quote.deadline}>{formatDushanbeTime(quote.deadline,lang)}</time></>} /></div>
        <PaymentCard>
          <PaymentRow label={t.goods} value={<span className="line-clamp-2">{quote.item_label}</span>} note={`${quote.quantity} ${t.pieces}`} />
          {value.recipients.length > 0 && <PaymentRow label={t.recipient} value={<select aria-label={t.recipient} disabled={frozen} value={address}
            className="min-h-11 w-full max-w-[220px] rounded-md border border-divider bg-card-surface px-2 text-base font-medium"
            onChange={(e) => {setAddress(e.target.value);setConsent(false);}}>
            <option value="">{t.select}</option>{value.recipients.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.masked_phone}</option>)}</select>} />}
        </PaymentCard>
        {!value.recipients.length && <div className="rounded-md bg-gold-soft px-4 py-2 text-sm text-gold-ink"><p className="py-1">{t.addNote}</p>
          {openAddresses && <button type="button" disabled={frozen} className="min-h-11 font-medium text-cinnabar-dark" onClick={openAddresses}>{t.add}</button>}</div>}
      </>}
      {alternatePickup && cityChoice}
      {alternatePickup ? <CheckoutPickupPreview key={pickup} lang={lang} path={path} locality={pickup}
        orderRevision={value.order_revision} quoteRevision={value.quote_revision} support={support} fetcher={fetcher} /> : <>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 text-[15px]"><label className="flex min-h-11 items-center gap-3"><input className="size-[22px] accent-cinnabar-dark" type="checkbox" checked={consent}
        disabled={!recipient || frozen} onChange={(e) => setConsent(e.target.checked)} />{t.consent}</label>
        <button type="button" onClick={() => setShowDetails(true)} className="min-h-11 text-sm font-medium text-cinnabar-dark underline">{t.read}</button></div>
      {/* Keep the notice in flow until the authoritative result arrives so
          the pending action and the independent Support control stay put. */}
      {error === "retryable" ? <p role={pending ? undefined : "status"} className="text-sm">{t.retryReady}</p>
        : error && <p role={pending ? undefined : "alert"} className="rounded-md bg-gold-soft px-4 py-3 text-sm text-gold-ink">{error === "conflict" ? t.invalid : t.unknown}</p>}
      <Button variant="primary" pending={pending} disabled={!recipient || !consent || error === "conflict"}
        onClick={() => void accept()} className="w-full rounded-xl text-base font-semibold disabled:bg-card-surface disabled:text-ink-secondary">
        {error === "unknown" ? t.retry : error === "retryable" ? t.resend : t.accept}</Button>
      <div className="flex flex-wrap items-center justify-center gap-x-4">
        {error === "conflict" && <button type="button" className={quiet} onClick={refresh}>{t.retry}</button>}
        <button type="button" className={quiet} onClick={support}>{t.support}</button>
      </div>
      </>}
    </div>
  </CheckoutFrame>;
}
