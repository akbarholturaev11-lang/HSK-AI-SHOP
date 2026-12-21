import type { ReactNode } from "react";
import type { Lang } from "../locales";

function Heading({ title, back, backText }: { title: string; back: () => void; backText: string }) {
  return <header className="shop-buyer-detail-heading flex h-[70px] items-center gap-1">
    <button type="button" aria-label={backText} className="shop-buyer-back -ml-2 grid size-11 shrink-0 place-items-center rounded-sm" onClick={back}>
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      <span className="hidden lg:inline" aria-hidden="true">{backText}</span>
    </button>
    <h1 className="min-w-0 break-words text-[22px] font-bold leading-[30px]">{title}</h1>
  </header>;
}

export function CheckoutLoading({ label }: { label: string }) {
  return <div className="grid gap-4 pt-5" role="status"><span className="sr-only">{label}</span>
    {[80, 72, 72].map((height, i) => <div key={i} className="rounded-md bg-card-surface motion-safe:animate-pulse" style={{ height }} aria-hidden="true" />)}
  </div>;
}

export function CheckoutFrame({ lang, back, title, children }: {
  lang: Lang; back: () => void; title?: string; children: ReactNode;
}) {
  const ru = lang === "ru";
  return <main className="shop-buyer-frame shop-checkout-frame mx-auto min-h-dvh max-w-[560px] bg-paper-raised px-4 pt-[env(safe-area-inset-top)] text-ink">
    <Heading title={title ?? (ru ? "Предложение цены" : "Пешниҳоди нарх")} backText={ru ? "Назад" : "Бозгашт"} back={back} />
    {children}
  </main>;
}
