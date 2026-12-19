import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { formatTjs, type Lang } from "../../locales";
import { Button, IconButton, OfflineBanner } from "../../ui";
import type { CatalogDraft } from "./catalog-draft";
import type { ProductRouteAvailability } from "./ProductRouteState";

export function CatalogSelectionReview({
  draft, product, loadingState, lang, offline, onBack, onSupport, onRetry,
}: {
  draft: CatalogDraft | null; product: PublicProductDetailResponse | null;
  loadingState: ProductRouteAvailability | "ready"; lang: Lang; offline: boolean;
  onBack: () => void; onSupport: () => void; onRetry: () => void;
}) {
  const ru = lang === "ru";
  const sku = product?.product_id === draft?.productId ? product?.skus.find((s) => s.sku_id === draft?.skuId) : undefined;
  const offer = sku?.offers.find((o) => o.channel === "china");
  const available = draft && offer && offer.fresh && offer.action?.kind === "preorder" && offer.price_tjs_minor !== null &&
    (offer.available_qty === null || draft.quantity <= offer.available_qty);
  const estimatedTotal = available && offer.price_tjs_minor !== null ? offer.price_tjs_minor * draft.quantity : null;
  const changed = available && draft.unitPriceTjsMinor !== offer.price_tjs_minor;
  const busy = draft !== null && loadingState === "loading";
  return <div data-testid="catalog-selection-review" className="min-h-dvh bg-paper-raised text-ink">
    {offline && <OfflineBanner lang={lang} />}
    <header className="sticky top-0 z-20 border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-16 max-w-[580px] items-center gap-1 px-2">
        <IconButton label={ru ? "Назад" : "Бозгашт"} onClick={onBack}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
        </IconButton>
        <h1 className="text-xl font-bold">{ru ? "Подтверждение заказа" : "Тасдиқи фармоиш"}</h1>
      </div>
    </header>
    <main className="mx-auto flex max-w-[580px] flex-col gap-4 p-4" aria-busy={busy}>
      {busy ? <>
        <p className="sr-only" role="status">{ru ? "Проверяем выбранный товар" : "Моли интихобшуда санҷида мешавад"}</p>
        <div aria-hidden="true" data-testid="catalog-review-skeleton" className="flex min-h-28 gap-3 rounded-[16px] border border-divider p-4 motion-safe:animate-pulse">
          <div className="size-20 shrink-0 rounded-md bg-card-surface" /><div className="flex min-w-0 flex-1 flex-col gap-3"><div className="h-5 w-4/5 rounded-sm bg-card-surface" /><div className="h-4 w-2/3 rounded-sm bg-card-surface" /><div className="h-5 w-20 rounded-sm bg-card-surface" /></div>
        </div>
      </> : !draft || !product || !sku ? <section className="rounded-[16px] bg-card-surface p-4">
        <p role="status">{loadingState === "error" && draft ? (ru ? "Не удалось проверить выбранный товар." : "Моли интихобшуда санҷида нашуд.") : (ru ? "Вернитесь к товару и выберите вариант и количество." : "Ба саҳифаи мол баргашта, навъ ва миқдорро интихоб кунед.")}</p>
        {loadingState === "error" && draft && <Button className="mt-3" variant="secondary" disabled={offline} onClick={onRetry}>{ru ? "Повторить" : "Боз кӯшиш кардан"}</Button>}
      </section> : <section className="flex min-h-28 gap-3 rounded-[16px] border border-divider p-4">
        {sku.media[0] && <img className="size-20 shrink-0 rounded-md bg-card-surface object-cover" width={80} height={80} src={sku.media[0].url} alt={ru ? sku.media[0].alt_ru : sku.media[0].alt_tj} />}
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="break-words font-semibold">{ru ? product.title_ru : product.title_tj}</h2>
          <p className="text-sm text-ink-secondary">{[...Object.values(sku.attributes), ru ? `В упаковке: ${sku.pack_qty}` : `Дар баста: ${sku.pack_qty}`].join(" · ")}</p>
          <p data-testid="catalog-reviewed-quantity" className="text-sm">{ru ? "Количество" : "Миқдор"}: {draft.quantity}</p>
          {estimatedTotal !== null && <p className="text-sm font-medium" data-testid="catalog-reviewed-estimate">{ru ? "Предварительно" : "Тахминан"}: {formatTjs(estimatedTotal)}</p>}
          {changed && <p role="status" className="mt-1 text-sm text-cinnabar-dark">{ru ? "Предварительная цена изменилась. Проверьте выбор снова." : "Нархи пешакӣ тағйир ёфт. Интихобро аз нав санҷед."}</p>}
          {!available && <p role="status" className="mt-1 text-sm text-cinnabar-dark">{ru ? "Для этого количества предложение не подтверждено." : "Барои ин миқдор пешниҳод тасдиқ нашуд."}</p>}
        </div>
      </section>}
      <p id="catalog-checkout-disabled" className="rounded-md bg-card-surface p-3 text-sm text-ink-secondary">{ru ? "Заказ и оплата пока недоступны. Доставка и окончательная цена не подтверждены." : "Фармоиш ва пардохт ҳоло дастрас нестанд. Расонидан ва нархи ниҳоӣ тасдиқ нашудаанд."}</p>
      <Button variant="primary" disabled aria-describedby="catalog-checkout-disabled">{ru ? "Перейти к оплате" : "Гузаштан ба пардохт"}</Button>
      <Button variant="secondary" onClick={onSupport}>{ru ? "Поддержка" : "Кумак"}</Button>
    </main>
  </div>;
}
