import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Lang } from "../locales";

export interface CheckoutAction { id: string; label: string; onSelect: () => void; disabled?: boolean }

// Everything beside the main step is one icon in the header (owner, 2026-12-29):
// a single action opens at once, several open as a short list.
function HeaderActions({ actions, more }: { actions: readonly CheckoutAction[]; more: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  const only = actions.length === 1 ? actions[0] : undefined;
  return <div ref={box} className="relative -mr-2 ml-auto shrink-0">
    <button type="button" data-testid="checkout-more" aria-label={only?.label ?? more} {...(only ? {} : { "aria-expanded": open })} disabled={only?.disabled}
      className="grid size-11 place-items-center rounded-md text-ink active:bg-card-surface disabled:opacity-60" onClick={() => only ? only.onSelect() : setOpen((old) => !old)}>
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={only ? 1.75 : 2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={only ? "M20 11.6a7.6 7.6 0 0 1-11.2 6.7L4.5 19.5l1.3-4.1A7.6 7.6 0 1 1 20 11.6Z" : "M5.5 12h.01M12 12h.01M18.5 12h.01"} /></svg>
    </button>
    {open && !only && <ul data-testid="checkout-more-list" className="absolute right-2 top-full z-20 min-w-[230px] max-w-[calc(100vw-2rem)] divide-y divide-divider overflow-hidden rounded-2xl border border-divider bg-paper-raised shadow-lg">
      {actions.map((action) => <li key={action.id}><button type="button" disabled={action.disabled} onClick={() => { setOpen(false); action.onSelect(); }}
        className="min-h-12 w-full px-4 py-2.5 text-left text-[15px] text-ink active:bg-card-surface disabled:opacity-60">{action.label}</button></li>)}
    </ul>}
  </div>;
}

function Heading({ title, back, backText, children }: { title: string; back: () => void; backText: string; children?: ReactNode }) {
  return <header className="shop-buyer-detail-heading flex h-[70px] items-center gap-1">
    <button type="button" aria-label={backText} className="shop-buyer-back -ml-2 grid size-11 shrink-0 place-items-center rounded-sm" onClick={back}>
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      <span className="hidden lg:inline" aria-hidden="true">{backText}</span>
    </button>
    <h1 className="min-w-0 break-words text-[22px] font-bold leading-[30px]">{title}</h1>
    {children}
  </header>;
}

export function CheckoutLoading({ label }: { label: string }) {
  return <div className="grid gap-4 pt-5" role="status"><span className="sr-only">{label}</span>
    {[80, 72, 72].map((height, i) => <div key={i} className="rounded-md bg-card-surface motion-safe:animate-pulse" style={{ height }} aria-hidden="true" />)}
  </div>;
}

export function CheckoutFrame({ lang, back, title, actions = [], children }: {
  lang: Lang; back: () => void; title?: string; actions?: readonly CheckoutAction[]; children: ReactNode;
}) {
  const ru = lang === "ru";
  return <main className="shop-buyer-frame shop-checkout-frame mx-auto min-h-dvh max-w-[560px] bg-paper-raised px-4 pt-[env(safe-area-inset-top)] text-ink">
    <Heading title={title ?? (ru ? "Предложение цены" : "Пешниҳоди нарх")} backText={ru ? "Назад" : "Бозгашт"} back={back}>
      {actions.length > 0 && <HeaderActions actions={actions} more={ru ? "Ещё" : "Амалҳои дигар"} />}
    </Heading>
    {children}
  </main>;
}
