import { getMessages, type Lang } from "../../locales";
import { Button, IconButton, OfflineBanner } from "../../ui";

export type ProductRouteAvailability = "loading" | "error" | "missing";

export function ProductRouteState({
  state, lang, onBack, onRetry, offline = false,
}: {
  state: ProductRouteAvailability; lang: Lang; onBack: () => void; onRetry: () => void; offline?: boolean;
}) {
  const t = getMessages(lang);
  const ru = lang === "ru";
  const loading = state === "loading";
  return <div className="min-h-dvh bg-paper-raised text-ink" data-testid="product-route-state" data-state={state}>
    {offline && <OfflineBanner lang={lang} />}
    <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-2 px-1.5 sm:px-4 lg:px-6">
        <IconButton label={t.nav.back} data-testid="product-back" onClick={onBack}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
        </IconButton>
      </div>
    </header>
    <main className="mx-auto max-w-[1200px] px-4 pb-28 sm:px-6 lg:px-8" aria-busy={loading}>
      {loading ? <>
        <p className="sr-only" role="status">{ru ? "Загружаем товар" : "Мол бор шуда истодааст"}</p>
        <div data-testid="product-skeleton" aria-hidden="true" className="grid grid-cols-1 gap-5 motion-safe:animate-pulse lg:grid-cols-2 lg:items-start">
          <div className="mx-auto aspect-square w-full max-w-[560px] rounded-[16px] bg-card-surface" />
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex min-h-8 items-center justify-between"><div className="h-7 w-24 rounded-sm bg-card-surface" /><div className="h-7 w-28 rounded-full bg-card-surface" /></div>
            <div className="h-6 w-2/3 rounded-sm bg-card-surface" />
            <div className="h-5 w-3/4 rounded-sm bg-card-surface" />
            <div className="h-14 w-full rounded-sm border-y border-divider bg-card-surface" />
            <div className="h-5 w-24 rounded-sm bg-card-surface" />
            <div className="h-16 w-full rounded-sm bg-card-surface" />
          </div>
        </div>
      </> : <section className="mx-auto max-w-[560px] rounded-[16px] bg-card-surface p-5">
        <h1 className="font-semibold">{state === "missing" ? (ru ? "Товар не найден" : "Мол ёфт нашуд") : (ru ? "Не удалось загрузить товар" : "Мол бор нашуд")}</h1>
        {state === "error" && <Button variant="secondary" className="mt-4" onClick={onRetry} disabled={offline}>{ru ? "Повторить" : "Боз кӯшиш кардан"}</Button>}
      </section>}
    </main>
    {loading && <div className="fixed inset-x-0 bottom-0 z-30 border-t border-divider bg-paper-raised px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden" aria-hidden="true">
      <div className="mx-auto flex max-w-[560px] gap-3"><div className="size-12 rounded-md bg-card-surface" /><div className="h-12 flex-1 rounded-md bg-card-surface" /></div>
    </div>}
  </div>;
}
