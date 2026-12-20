import type { CustomerOrderTracking } from "@hsk-ai-shop/shared";
import { formatTjs, type Lang } from "../locales";
import { Button } from "../ui";
import { CheckoutFrame } from "../inquiry/CheckoutFrame";

const COPY = {
  tj: { title: "Натиҷаи пардохт", confirmed: "Пардохт тасдиқ шуд", received: "Маблағ ба суратҳисоб ворид шуд.", order: "Фармоиш", method: "Усул", back: "Фармоишро дидан" },
  ru: { title: "Результат оплаты", confirmed: "Платёж подтверждён", received: "Деньги поступили на счёт.", order: "Заказ", method: "Способ оплаты", back: "Посмотреть заказ" },
} as const;

const TJ_MONTHS = ["январ", "феврал", "март", "апрел", "май", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"] as const;

function receivedTime(iso: string, lang: Lang): string {
  const instant = new Date(iso);
  const timeZone = "Asia/Dushanbe";
  if (lang === "ru") return new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeStyle: "short", timeZone }).format(instant);
  // Some deployed WebKit/Chromium builds do not carry Tajik month data and
  // otherwise silently fall back to the OS language. Only use numeric parts.
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(instant);
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const month = TJ_MONTHS[Number(map.month) - 1];
  return month ? `${map.day} ${month}и ${map.year}, соати ${map.hour}:${map.minute}` : iso;
}

/** C07.3. The Worker projects a single exact bank match; this screen never accepts or retries payment. */
export function PaymentResultPanel({ lang, refNumber, result, onBack }: {
  lang: Lang;
  refNumber: string;
  result: NonNullable<CustomerOrderTracking["payment_result"]>;
  onBack: () => void;
}) {
  const t = COPY[lang];
  const date = receivedTime(result.received_at, lang);
  return <CheckoutFrame lang={lang} title={t.title} back={onBack}>
    <section className="flex min-h-[calc(100dvh-70px-env(safe-area-inset-top))] flex-col pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="shop-payment-result">
      <div className="pt-7 text-center">
        <div className="mx-auto grid size-[72px] place-items-center rounded-full bg-jade-soft text-jade-ink">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="size-8"><path d="m3.5 12 5.4 5.4L20 6.5" /></svg>
        </div>
        <h2 className="mt-5 text-2xl font-bold">{t.confirmed}</h2>
        <p className="mt-4 text-sm text-ink-secondary">{t.received}</p>
        <time dateTime={result.received_at} className="block text-sm text-ink-secondary">{date}</time>
        <p className="mt-7 text-[32px] font-bold text-jade-ink">{formatTjs(result.amount_tjs_minor)}</p>
      </div>
      <dl className="mt-10 grid gap-6 border-t border-divider py-7 text-sm">
        <div className="flex justify-between gap-4"><dt className="text-ink-secondary">{t.order}</dt><dd className="break-all text-right font-semibold">№{refNumber}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-ink-secondary">{t.method}</dt><dd className="break-all text-right font-semibold">{result.method}</dd></div>
      </dl>
      <Button variant="primary" className="mt-auto min-h-12 w-full rounded-xl" onClick={onBack}>{t.back}</Button>
    </section>
  </CheckoutFrame>;
}
