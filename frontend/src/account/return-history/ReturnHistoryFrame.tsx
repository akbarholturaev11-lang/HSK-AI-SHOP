import type { ReactNode, Ref } from "react";
import { getMessages, type Lang } from "../../locales";
import { IconButton } from "../../ui";

export function ReturnHeading({ lang, title, onBack, heading }: {
  lang: Lang; title: string; onBack: () => void; heading?: Ref<HTMLHeadingElement>;
}) {
  return <header className="shop-buyer-detail-heading shop-tracking-header sticky top-0 z-20 -mx-4 flex min-h-[72px] items-center gap-1.5 bg-paper-raised px-1.5">
    <IconButton label={getMessages(lang).nav.back} onClick={onBack} className="shop-buyer-back">
      <svg aria-hidden="true" className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
      <span className="hidden lg:inline" aria-hidden="true">{getMessages(lang).nav.back}</span>
    </IconButton>
    <h1 ref={heading} tabIndex={-1} className="min-w-0 break-words text-[22px] font-bold leading-8">{title}</h1>
  </header>;
}

export function ReturnSkeleton({ label }: { label: string }) {
  return <div role="status" aria-label={label} className="h-[254px] space-y-6 motion-safe:animate-pulse">
    <div aria-hidden="true" className="flex justify-between"><span className="h-[22px] w-2/5 rounded bg-card-surface" /><span className="h-[22px] w-1/4 rounded bg-card-surface" /></div>
    <div aria-hidden="true" className="flex items-center gap-4"><span className="size-20 shrink-0 rounded-xl bg-card-surface" /><div className="w-full space-y-3"><div className="h-5 w-3/4 rounded bg-card-surface" /><div className="h-4 w-1/2 rounded bg-card-surface" /></div></div>
    <div aria-hidden="true" className="h-[34px] rounded-lg bg-card-surface" />
    <div aria-hidden="true" className="h-12 rounded-xl bg-card-surface" />
  </div>;
}

export function ReturnHistoryFrame({ lang, onBack, failure }: { lang: Lang; onBack: () => void; failure?: ReactNode }) {
  return <>
    <ReturnHeading lang={lang} title={lang === "ru" ? "Возвраты" : "Баргардонӣ"} onBack={onBack} />
    <div aria-hidden="true" className="mt-1 grid min-h-11 grid-cols-2 items-center gap-2">
      <span className="h-9 rounded-full bg-card-surface" /><span className="h-9 rounded-full bg-card-surface" />
    </div>
    <div className="mt-[35px]">{failure ?? <ReturnSkeleton label={lang === "ru" ? "Загрузка обращений" : "Муроҷиатҳо бор мешаванд"} />}</div>
  </>;
}
