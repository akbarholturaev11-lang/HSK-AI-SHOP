import { useEffect, useRef, useState, type ReactNode } from "react";
import { customerHandoverSchema, type CustomerHandover, type CustomerOrderRecord } from "@hsk-ai-shop/shared";
import type { Lang } from "../locales";
import { Button, IconButton } from "../ui";
import { useReviewedDeliveryWrite } from "./useReviewedDeliveryWrite";
import { ReviewedCarrierDeliveryControl } from "./ReviewedCarrierDeliveryControl";

const copy = {
  tj: {
    back: "Бозгашт", pickup: "Омодаи қабул", delivery: "Расонидан ба хона", receipt: "Қабули мол",
    open: "Тафсилоти қабул", ready: "Борро гирифта метавонед", pending: "Омодагии бор ҳанӯз тасдиқ нашудааст.",
    held: "Дастури карго ҳанӯз пурра нест.", unavailable: "Маълумоти қабул бор нашуд.", retry: "Аз нав кӯшиш кардан",
    offline: "Пайвасти интернет нест.", loading: "Маълумот бор мешавад", recipient: "Қабулкунанда", phone: "Телефон", reveal: "Рақами пурра", contact: "Тамоси анбор",
    qr: "Дар анбор QR-и аслии карго лозим аст. Дар ин ҷо QR дастрас нест.",
    prepaid: "Каргои байналмилалиро фурӯшанда пардохтааст.", quote: "Карго нархро тасдиқ кард",
    direct: "Пардохти расониданро ҳангоми гирифтани мол бевосита ба ронандаи карго диҳед.",
    deliveryMissing: "Расонидан ба хона ҳанӯз тасдиқ нашудааст.", feeUnknown: "Ҳаққи расонидан ҳанӯз тасдиқ нашудааст.",
    deliveryState: { pickup_active: "Гирифтан аз анбор", delivery_quote_pending_consent: "Интизори розигӣ ба шартҳои расонидан", delivery_consented: "Шартҳои расонидан қабул шуданд", delivery_dispatched: "Ба расонидан супорида шуд", dispatch_outcome_unknown: "Натиҷаи ирсол ҳанӯз тасдиқ нашудааст", carrier_withdrawn_needs_resolution: "Карго аз расонидан даст кашид. Тарзи гирифтани бор ҳоло тағйир наёфтааст.", completed: "Қабул тасдиқ шуд", cancelled_verified: "Расонидан бекор шуд" },
    receiptMissing: "Қабули мол ҳанӯз сабт нашудааст.", receiptSaved: "Қабули сабтшуда",
    deliveryFacts: "Пешниҳоди карго", deliveryFee: "Ҳаққи расонидан", deliveryDetails: "Ҳолати расонидан",
    remaining: "Ҳанӯз қабул нашудааст", help: "Тамос бо дастгирӣ",
    count: "Гирифта шуд", disputed: "Дар баррасӣ", onlyRead: "Ин ҷо танҳо вазъи тасдиқшуда нишон дода мешавад.",
    finished: "Бор супорида шуд", noPickup: "Гирифтан аз анбор ҳоло дастрас нест.",
  },
  ru: {
    back: "Назад", pickup: "Готово к выдаче", delivery: "Доставка домой", receipt: "Получение товара",
    open: "Информация о получении", ready: "Посылку можно забрать", pending: "Готовность посылки пока не подтверждена.",
    held: "Инструкция перевозчика пока неполная.", unavailable: "Не удалось загрузить данные о получении.", retry: "Повторить",
    offline: "Нет подключения к интернету.", loading: "Загрузка данных", recipient: "Получатель", phone: "Телефон", reveal: "Показать номер", contact: "Контакт склада",
    qr: "На складе нужен оригинальный QR-код перевозчика. Здесь он недоступен.",
    prepaid: "Международную перевозку оплатил продавец.", quote: "Перевозчик подтвердил стоимость",
    direct: "Оплатите доставку напрямую водителю перевозчика при получении товара.",
    deliveryMissing: "Доставка домой пока не подтверждена.", feeUnknown: "Стоимость доставки пока не подтверждена.",
    deliveryState: { pickup_active: "Самовывоз со склада", delivery_quote_pending_consent: "Ожидается согласие с условиями доставки", delivery_consented: "Условия доставки приняты", delivery_dispatched: "Передано в доставку", dispatch_outcome_unknown: "Результат отправки пока не подтверждён", carrier_withdrawn_needs_resolution: "Перевозчик отказался от доставки. Способ получения пока не изменён.", completed: "Получение подтверждено", cancelled_verified: "Доставка отменена" },
    receiptMissing: "Получение товара пока не зарегистрировано.", receiptSaved: "Зарегистрированное получение",
    deliveryFacts: "Предложение перевозчика", deliveryFee: "Стоимость доставки", deliveryDetails: "Статус доставки",
    remaining: "Ещё не получено", help: "Связаться с поддержкой",
    count: "Получено", disputed: "На рассмотрении", onlyRead: "Здесь отображается только подтверждённое состояние.",
    finished: "Посылка передана", noPickup: "Самовывоз сейчас недоступен.",
  },
} as const;

type Step = "pickup" | "delivery" | "receipt";
type Result = { kind: "ready"; data: CustomerHandover } | { kind: "error" | "offline" };

export function OrderHandoverPanel({ lang, order, onBack }: { lang: Lang; order: CustomerOrderRecord; onBack: () => void }) {
  const t = copy[lang];
  const [step, setStep] = useState<Step>("pickup");
  const [showPhone, setShowPhone] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);
  const [attempt, setAttempt] = useState(0);
  const deliveryWrite=useReviewedDeliveryWrite(
    `/api/v1/customer/orders/records/${encodeURIComponent(order.ref)}/handover/delivery`,()=>setAttempt(n=>n+1));
  const [result, setResult] = useState<{ attempt: number; value: Result }>();
  useEffect(() => {
    const controller = new AbortController();
    let closed = false;
    const write = (value: Result) => {
      if (closed) return;
      clearTimeout(deadline);
      setResult({ attempt, value });
    };
    const start = setTimeout(() => {
      if (!navigator.onLine) { write({ kind: "offline" }); return; }
      void fetch(`/api/v1/customer/orders/records/${encodeURIComponent(order.ref)}/handover`, {
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
      }).then(async (reply) => {
        if (!reply.ok) throw new Error("handover_unavailable");
        write({ kind: "ready", data: customerHandoverSchema.parse(await reply.json()) });
      }).catch(() => write({ kind: navigator.onLine ? "error" : "offline" }));
    }, 0);
    const deadline = setTimeout(() => { write({ kind: "error" }); closed = true; controller.abort(); }, 5_000);
    return () => { closed = true; clearTimeout(start); clearTimeout(deadline); controller.abort(); };
  }, [attempt, order.ref]);

  const current = result?.attempt === attempt ? result.value : undefined;
  const deliveryState = current?.kind === "ready" ? current.data.delivery?.state : undefined;
  const withdrawn = deliveryState === "carrier_withdrawn_needs_resolution";
  const dispatchUnresolved = withdrawn || deliveryState === "dispatch_outcome_unknown";
  const unresolvedStatus = withdrawn ? t.deliveryState.carrier_withdrawn_needs_resolution : t.deliveryState.dispatch_outcome_unknown;
  const go = (next: Step) => { setShowPhone(false); setStep(next); };
  const back = () => step === "pickup" ? onBack() : go("pickup");
  const supportLink = `${lang === "ru" ? "/ru" : ""}/support`;
  return <main className="shop-buyer-frame shop-tracking-frame mx-auto flex min-h-dvh max-w-[600px] flex-col bg-paper-raised px-4 pb-[max(24px,env(safe-area-inset-bottom))]">
    <header className="shop-buyer-detail-heading sticky top-0 z-20 -mx-4 flex min-h-[72px] items-center gap-1 bg-paper-raised px-2 pt-[env(safe-area-inset-top)]">
      <IconButton label={t.back} onClick={back} className="shop-buyer-back"><svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg><span className="hidden lg:inline" aria-hidden="true">{t.back}</span></IconButton>
      <h1 ref={heading} tabIndex={-1} className="text-[22px] font-bold leading-8">{step === "pickup" && (current?.kind !== "ready" || dispatchUnresolved || !current.data.pickup?.warehouse_name) ? t.open : t[step]}</h1>
    </header>
    {!current ? <section role="status" aria-label={t.loading} className="mt-[22px] space-y-9 motion-safe:animate-pulse">
      <div aria-hidden="true" className="h-[108px] rounded-2xl bg-card-surface" />
      <div aria-hidden="true" className="space-y-4"><div className="h-6 w-3/5 rounded bg-card-surface" /><div className="h-4 w-4/5 rounded bg-card-surface" /><div className="h-12 rounded-xl bg-card-surface" /></div>
    </section> : current.kind !== "ready" ? <section className="mt-[22px] min-h-[108px] rounded-2xl bg-card-surface p-4">
      <p role="alert">{current.kind === "offline" ? t.offline : t.unavailable}</p><Button className="mt-3" onClick={() => setAttempt((n) => n + 1)}>{t.retry}</Button>
    </section> : (() => {
      const { pickup, delivery, receipt } = current.data;
      if (step === "delivery") {
        if (current.data.reviewed_delivery) return <div className="mt-5 flex flex-1 flex-col">
          <ReviewedCarrierDeliveryControl lang={lang} data={current.data.reviewed_delivery}
            write={deliveryWrite} onPickup={()=>go("pickup")} />
          <SupportLink href={supportLink}>{t.help}</SupportLink>
        </div>;
        const needsConsent = delivery?.state === "delivery_quote_pending_consent";
        const quotedFee = delivery?.quoted_fee;
        const showCarrierPayment = delivery?.consented_fee != null && delivery.consented_fee > 0 &&
          delivery.consented_fee === quotedFee &&
          (delivery.state === "delivery_consented" || delivery.state === "delivery_dispatched");
        const status = dispatchUnresolved ? unresolvedStatus : needsConsent
          ? quotedFee == null ? t.feeUnknown : t.deliveryState.delivery_quote_pending_consent
          : quotedFee != null ? t.quote : t.deliveryMissing;
        return <div className="mt-5 flex flex-1 flex-col">
        <Notice title={status} reference={order.ref}
          confirmed={!dispatchUnresolved && !needsConsent && quotedFee != null} alert={withdrawn} compact />
        {delivery && !dispatchUnresolved && <section className="mt-10">
          <h2 className="text-xl font-bold">{t.deliveryFacts}</h2>
          {!needsConsent && <p className="mt-4 text-[15px] text-ink-secondary">{t.deliveryState[delivery.state]}</p>}
          {quotedFee != null && <div className="mt-6"><Fact label={t.deliveryFee} value={`${(quotedFee / 100).toFixed(2)} TJS`} /></div>}
          {showCarrierPayment && <p className="mt-6 text-[15px] text-ink-secondary">{t.direct}</p>}
          <p className="mt-4 text-sm text-ink-secondary">{t.onlyRead}</p>
        </section>}
        <SupportLink href={supportLink}>{t.help}</SupportLink>
      </div>;
      }
      if (step === "receipt") return <div className="mt-[26px] flex flex-1 flex-col">
        <section className="flex min-h-20 items-center gap-4"><span aria-hidden="true" className="grid size-20 shrink-0 place-items-center rounded-xl bg-card-surface"><svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10M7 5l9 4"/></svg></span>
          <div className="min-w-0"><p className="break-words font-semibold">{lang === "ru" ? order.title_ru : order.title_tj}</p><p className="mt-1 break-all text-sm text-ink-secondary">{order.ref}</p></div>
        </section>
        <section className="mt-12"><h2 className="text-xl font-bold">{t.receiptSaved}</h2>
          {receipt ? <div className="mt-6 space-y-3">
            <Fact label={t.count} value={`${receipt.received}/${receipt.total}`} />
            {receipt.received < receipt.total && <Fact label={t.remaining} value={receipt.total - receipt.received} />}
            {receipt.disputed > 0 && <Fact label={t.disputed} value={receipt.disputed} />}
          </div> : <p role="status" className="mt-6 rounded-xl bg-card-surface p-4">{t.receiptMissing}</p>}
          <p className="mt-8 text-sm text-ink-secondary">{t.onlyRead}</p>
        </section>
        <SupportLink href={supportLink}>{t.help}</SupportLink>
      </div>;

      const readiness = dispatchUnresolved ? unresolvedStatus : pickup?.warehouse_name ? t.ready : pickup?.status === "handed_over" ? t.finished
        : pickup?.status === "held_missing_carrier_id" ? t.held
          : !pickup || pickup.status === "pending_readiness" ? t.pending : t.noPickup;
      return <div className="shop-desktop-handover mt-[22px] flex flex-1 flex-col">
        <Notice title={readiness} reference={order.ref} confirmed={!dispatchUnresolved && Boolean(pickup?.warehouse_name)} alert={withdrawn} />
        {!dispatchUnresolved && pickup?.warehouse_name && <section className="mt-[38px]">
          <h2 className="break-words text-xl font-bold">{pickup.warehouse_name}</h2>
          <p className="mt-2 break-words text-[15px] text-ink-secondary">{pickup.warehouse_address}</p>
          <dl className="mt-7 space-y-5 border-t border-divider pt-7 text-[15px]">
            {([[t.contact, pickup.warehouse_contact], [t.recipient, pickup.recipient_name]] as const).map(([key, val]) =>
              val && <div key={key} className="flex min-h-6 justify-between gap-4"><dt className="text-ink-secondary">{key}</dt><dd className="break-all text-right font-semibold">{val}</dd></div>)}
            {pickup.recipient_phone && <div className="flex min-h-11 items-center justify-between gap-4">
              <dt className="text-ink-secondary">{t.phone}</dt><dd className="break-all text-right font-semibold">
                {showPhone ? pickup.recipient_phone : <button className="min-h-11 underline underline-offset-4" aria-label={t.reveal} onClick={() => setShowPhone(true)}>•• ••• •• {pickup.recipient_phone.slice(-2)}</button>}
              </dd>
            </div>}
          </dl>
          {pickup.identification === "carrier_qr" && <p className="mt-7 text-[15px] text-ink-secondary">{t.qr}</p>}
          {pickup.seller_freight_paid && <p className="mt-3 text-[15px] text-ink-secondary">{t.prepaid}</p>}
        </section>}
        <div className="shop-handover-buttons mt-auto grid gap-6 pt-10">
          {(current.data.reviewed_delivery || (delivery && (delivery.quoted_fee != null || !["pickup_active", "cancelled_verified"].includes(delivery.state)))) &&
            <Button className="min-h-12" variant="secondary" onClick={() => go("delivery")}>{current.data.reviewed_delivery?.phase==="request_option" ||
              (!dispatchUnresolved && delivery?.quoted_fee != null) ? t.delivery : t.deliveryDetails}</Button>}
          <Button className="min-h-12" variant="primary" onClick={() => go("receipt")}>{t.receipt}</Button>
        </div>
      </div>;
    })()}
  </main>;
}

function Notice({ title, reference, confirmed = true, compact = false, alert = false }: { title: string; reference: string; confirmed?: boolean; compact?: boolean; alert?: boolean }) {
  return <div role={alert ? "alert" : "status"} className={`${compact ? "min-h-[88px]" : "min-h-[108px]"} rounded-2xl p-4 ${confirmed ? "bg-jade-soft" : "bg-card-surface"}`}>
    <p className={`text-[17px] font-semibold ${confirmed ? "text-jade-ink" : ""}`}>{title}</p>
    <p className="mt-2 break-words text-sm">{reference}</p>
  </div>;
}


function Fact({ label, value }: { label: string; value: ReactNode }) {
  return <div className="flex min-h-[58px] flex-wrap items-center justify-between gap-3 rounded-xl bg-card-surface px-4 py-2 text-[15px]">
    <span className="text-ink-secondary">{label}</span><strong className="break-words">{value}</strong>
  </div>;
}
function SupportLink({ href, children }: { href: string; children: ReactNode }) {
  return <div className="mt-auto pt-10"><a href={href} className="flex min-h-12 w-full items-center justify-center rounded-xl border border-divider bg-card-surface px-4 text-center text-sm font-semibold text-cinnabar-dark">{children}</a></div>;
}
