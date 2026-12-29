// The one look of a payment, from the terms to the result (approved C07.3): a mark
// or one large sum, plain rows in a card, one full-width action.
import type { ReactNode } from "react";
import { formatTjs } from "../locales";

type Attributes = Record<string, string>;

const MARKS = {
  check: "m3.5 12 5.4 5.4L20 6.5",
  clock: "M12 6.5V12l3.5 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  alert: "M12 7.5v5.5m0 3.4v.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  back: "M9 7 4.5 11.5 9 16m-4-4.5h9a5.5 5.5 0 0 1 5.5 5.5",
} as const;

/** Where the payment stands, in the shape of the approved payment result. */
export function PaymentState({ mark, tone = "gold", title, text, testId, attributes }: {
  mark: keyof typeof MARKS; tone?: "jade" | "gold" | "cinnabar"; title: string; text?: string | undefined; testId?: string; attributes?: Record<string, string>;
}) {
  const look = { jade: "bg-jade-soft text-jade-ink", gold: "bg-gold-soft text-gold-ink", cinnabar: "bg-cinnabar-soft text-cinnabar-dark" }[tone];
  return <div role="status" className="pt-6 text-center" data-testid={testId} {...attributes}>
    <div className={`mx-auto grid size-[72px] place-items-center rounded-full ${look}`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="size-8"><path d={MARKS[mark]} /></svg>
    </div>
    <h2 className="mt-5 text-2xl font-bold">{title}</h2>
    {text && <p className="mx-auto mt-3 max-w-[34ch] text-sm leading-6 text-ink-secondary">{text}</p>}
  </div>;
}

export function PaymentSum({ label, minor, until, children }: { label: string; minor: number; until: ReactNode; children?: ReactNode }) {
  return <div className="pt-4 text-center">
    <p className="text-sm text-ink-secondary">{label}</p>
    <p className="mt-1 text-[34px] font-bold leading-tight">{formatTjs(minor)}</p>
    <p className="mt-1 text-sm text-ink-secondary">{until}</p>
    {children}
  </div>;
}

export function PaymentCard({ children, attributes }: { children: ReactNode; attributes?: Attributes }) {
  return <dl className="divide-y divide-divider rounded-2xl border border-divider bg-paper-raised" {...attributes}>{children}</dl>;
}

export function PaymentRow({ label, value, note, onCopy, copied, copyText, attributes }: {
  label: string; value: ReactNode; note?: string | undefined; onCopy?: (() => void) | undefined; copied?: boolean; copyText?: string; attributes?: Attributes;
}) {
  return <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
    <dt className="shrink-0 text-sm text-ink-secondary">{label}</dt>
    <dd className="flex min-w-0 items-center justify-end gap-1 text-right text-[15px] font-semibold" {...attributes}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{value}{note && <span className="block text-xs font-normal text-ink-secondary">{note}</span>}</span>
      {onCopy && <button type="button" aria-label={`${copyText}: ${label}`} onClick={onCopy}
        className={`-mr-2.5 grid size-11 shrink-0 place-items-center rounded-md ${copied ? "text-jade-ink" : "text-cinnabar-dark"}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="size-5">
          {copied ? <path d={MARKS.check} /> : <><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5v-1A2.5 2.5 0 0 0 13 5H7.5A2.5 2.5 0 0 0 5 7.5V13a2.5 2.5 0 0 0 2.5 2.5h1" /></>}
        </svg>
      </button>}
    </dd>
  </div>;
}
