// C05.2: a verified submission receipt, not a payment or delivery decision.
import type { Lang } from "../locales";
import { Button } from "../ui";

export interface C052InquirySubmittedProps {
  locale: Lang;
  orderRef: string;
  description: string;
  quantity: number;
  requestsRoute?: string;
  notificationsConfigured?: boolean;
  onOpenRequests?: (route: string) => void;
  onNewInquiry?: () => void;
}

const COPY = {
  tj: {
    heading: "Дархост қабул шуд",
    payment: "Ҳоло пардохт лозим нест.",
    body: "Ҳолати дархостро дар «Дархостҳои ман» мебинед.",
    notificationBody: "Вақте ки натиҷа омода шавад, дар канали пайвастшуда хабар медиҳем.",
    ref: "Рақами дархост", quantity: "Миқдор",
    open: "Дархостҳои ман", another: "Дархости нав",
  },
  ru: {
    heading: "Запрос принят",
    payment: "Оплата пока не нужна.",
    body: "Статус запроса можно проверить в разделе «Мои запросы».",
    notificationBody: "Когда результат будет готов, сообщим в подключённом канале.",
    ref: "Номер запроса", quantity: "Количество",
    open: "Мои запросы", another: "Новый запрос",
  },
} as const;

export function C052InquirySubmitted({
  locale, orderRef, description, quantity,
  requestsRoute = "/orders?tab=requests", notificationsConfigured = false,
  onOpenRequests, onNewInquiry,
}: C052InquirySubmittedProps) {
  const t = COPY[locale];
  return (
    <section data-c052-inquiry-submitted="true" aria-labelledby="request-submitted-title"
      className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col bg-paper-raised px-4 pt-[calc(7.125rem+env(safe-area-inset-top))] pb-[calc(7rem+env(safe-area-inset-bottom))] text-ink">
      <div className="mx-auto grid size-20 place-items-center rounded-full bg-jade-soft text-jade-ink">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-10" fill="none" stroke="currentColor" strokeWidth="2">
          <path strokeLinecap="round" strokeLinejoin="round" d="m5 12 4.5 4.5L19 7" />
        </svg>
      </div>
      <h1 id="request-submitted-title" className="mt-7 text-center text-2xl font-bold">{t.heading}</h1>
      <p className="mt-3 text-center text-base text-ink-secondary">{t.payment}</p>
      <dl data-c052-summary="true" className="mt-[3.4rem] grid min-h-[168px] content-start gap-3 rounded-[16px] bg-card-surface p-4">
        <div><dt className="sr-only">{t.ref}</dt><dd className="break-all text-sm font-medium text-ink-secondary" data-c052-order-ref="true">{orderRef}</dd></div>
        <div><dt className="sr-only">{t.heading}</dt><dd className="text-[17px] font-semibold [overflow-wrap:anywhere]" data-c052-description="true">{description}</dd></div>
        <div className="flex flex-wrap gap-2 text-sm text-ink-secondary"><dt>{t.quantity}</dt><dd data-c052-quantity="true">{quantity}</dd></div>
      </dl>
      <p className="mt-9 px-2 text-center text-sm text-ink-secondary">
        {t.body}{notificationsConfigured ? ` ${t.notificationBody}` : ""}
      </p>
      {onNewInquiry && <Button onClick={onNewInquiry} data-c052-action="new-inquiry" className="mt-4 self-center">{t.another}</Button>}
      {onOpenRequests && <div className="fixed inset-x-0 bottom-0 bg-paper-raised px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <Button variant="primary" onClick={() => onOpenRequests(requestsRoute)} data-c052-action="open-requests"
          className="mx-auto flex w-full max-w-[528px] text-base font-semibold"
        >{t.open}</Button>
      </div>}
    </section>
  );
}
