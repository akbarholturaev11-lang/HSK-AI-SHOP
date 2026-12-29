// C05.2: the request is accepted, and its one step is the Shop's Telegram bot,
// where the price comes (owner decision 2026-12-29). One button, no second
// choice and nothing to read; the arrow is the way out for a buyer without
// Telegram. Not a payment or delivery decision.
import { TelegramButton, useTelegramLink, type TelegramLink } from "../account/pair/TelegramLink";
import type { Lang } from "../locales";
import { Button, IconButton } from "../ui";

export interface C052InquirySubmittedProps {
  locale: Lang;
  orderRef: string;
  requestsRoute?: string;
  onOpenRequests: (route: string) => void;
}

const COPY = {
  tj: { heading: "Дархост қабул шуд", telegram: "Нархро дар Telegram гирифтан", open: "Дархостҳои ман", back: "Бозгашт" },
  ru: { heading: "Запрос принят", telegram: "Получить цену в Telegram", open: "Мои запросы", back: "Назад" },
} as const;

export function C052InquirySubmitted(props: C052InquirySubmittedProps) {
  return <InquiryAccepted {...props} link={useTelegramLink()} />;
}

export function InquiryAccepted({ locale, orderRef, requestsRoute = "/orders?tab=requests", onOpenRequests, link }: C052InquirySubmittedProps & { link: TelegramLink }) {
  const t = COPY[locale];
  // Without a bot, or once the chat is connected, the one step is the list.
  const bot = link.state !== "failed" && !(link.connected && link.opened);
  const open = () => onOpenRequests(requestsRoute);
  return (
    <section data-c052-inquiry-submitted={orderRef} aria-labelledby="request-submitted-title"
      className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col bg-paper-raised px-4 pt-[env(safe-area-inset-top)] pb-[max(1rem,env(safe-area-inset-bottom))] text-ink">
      <div className="flex h-[70px] items-center">{bot && <IconButton label={t.back} data-c052-action="open-requests" className="-ml-2" onClick={open}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
      </IconButton>}</div>
      <div className="flex flex-1 flex-col items-center justify-center pb-16">
        <div className="grid size-20 place-items-center rounded-full bg-jade-soft text-jade-ink">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-10" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="m5 12 4.5 4.5L19 7" />
          </svg>
        </div>
        <h1 id="request-submitted-title" className="mt-7 text-center text-2xl font-bold">{t.heading}</h1>
      </div>
      {bot ? <TelegramButton link={link} label={t.telegram} lang={locale} />
        : <Button variant="primary" onClick={open} data-c052-action="open-requests" className="w-full rounded-xl text-base font-semibold">{t.open}</Button>}
    </section>
  );
}
