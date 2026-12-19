// Step 6.5: C04.2 Order tab custom-request entry view (S04.01d, S03.02a).
// - Compact heading + ONE visually focused China custom-order block with short
//   localized copy and single primary CTA (opens separate C05.1 draft view).
// - Never embeds the full custom-request form on C04.2 and never shows an empty
//   order list (order history lives separately under Profile -> Orders).
// - Below: verified contextual/popular products via shared ProductGrid.
// - Persistent canonical 3-tab CustomerNav ("order" active).
import type { PublicCatalogCard } from "@hsk-ai-shop/shared";
import type { Lang } from "../../locales";
import {
  AsyncBlock,
  Button,
  CustomerNav,
  OfflineBanner,
  ProductGrid,
  type NavTab,
  type OrderDraft,
} from "../../ui";
import { toProductCardItem } from "../home";
import { CustomRequestDraftView } from "./CustomRequestDraftView";
import type { OrderEntryState } from "./state";

const ORDER_ENTRY_COPY = {
  tj: {
    heading: "Фармоиш додан",
    heroTitle: "Моли лозимиро наёфтед?",
    heroBody: "Ном ё аксашро фиристед. Мо нарх ва имкони харидро аз Чин месанҷем.",
    heroCta: "Фармоиш аз Чин",
    heroNote: "Дархост фармоиши тасдиқшуда ё пардохт нест.",
    recommendationsHeading: "Барои шумо",
    draftSavedBadge: "Лоиҳаи шумо нигоҳ дошта шудааст",
  },
  ru: {
    heading: "Заказать",
    heroTitle: "Не нашли нужный товар?",
    heroBody: "Пришлите название или фото. Мы проверим цену и возможность покупки в Китае.",
    heroCta: "Заказ из Китая",
    heroNote: "Запрос не является подтверждённым заказом или оплатой.",
    recommendationsHeading: "Для вас",
    draftSavedBadge: "Ваш черновик сохранён",
  },
} as const;

export function getOrderEntryCopy(lang: Lang) {
  return ORDER_ENTRY_COPY[lang];
}

export type OrderEntryRecommendationsStatus = "loading" | "ready" | "error";

export interface OrderEntryViewProps {
  lang: Lang;
  offline?: boolean;
  authenticated: boolean;
  entryState: OrderEntryState;
  recommendationsStatus: OrderEntryRecommendationsStatus;
  recommendations: readonly PublicCatalogCard[];
  recommendationsOperationKey?: string;
  favoriteIds: ReadonlySet<string>;
  favoritePendingIds?: ReadonlySet<string>;
  onSelectTab: (tab: NavTab) => void;
  onChangeLang: (lang: Lang) => void;
  onOpenCustomDraft: () => void;
  onCloseCustomDraft: () => void;
  onChangeDraft: (patch: Partial<Pick<OrderDraft, "query" | "quantity" | "notes" | "sourceUrl">>) => void;
  onSubmitDraft?: (draft: OrderDraft) => void;
  submitting?: boolean;
  submissionNotice?: string;
  onRequireAuthForDraft?: (draft: OrderDraft) => void;
  onRetryRecommendations: () => void;
  onOpenProduct: (productId: string) => void;
  onToggleFavorite: (productId: string, nextFavorite: boolean) => void;
  onRequireAuthForFavorite: (productId: string) => void;
}

export function OrderEntryView({
  lang,
  offline = false,
  authenticated,
  entryState,
  recommendationsStatus,
  recommendations,
  recommendationsOperationKey,
  favoriteIds,
  favoritePendingIds,
  onSelectTab,
  onChangeLang,
  onOpenCustomDraft,
  onCloseCustomDraft,
  onChangeDraft,
  onSubmitDraft,
  submitting = false,
  submissionNotice,
  onRequireAuthForDraft,
  onRetryRecommendations,
  onOpenProduct,
  onToggleFavorite,
  onRequireAuthForFavorite,
}: OrderEntryViewProps) {
  if (entryState.draftOpen) {
    return (
      <CustomRequestDraftView
        lang={lang}
        offline={offline}
        authenticated={authenticated}
        origin={entryState.origin}
        draft={entryState.draft}
        onChangeDraft={onChangeDraft}
        onBack={onCloseCustomDraft}
        submitting={submitting}
        {...(submissionNotice ? { submissionNotice } : {})}
        {...(onSubmitDraft ? { onSubmitDraft } : {})}
        {...(onRequireAuthForDraft ? { onRequireAuth: onRequireAuthForDraft } : {})}
      />
    );
  }

  const copy = ORDER_ENTRY_COPY[lang];
  const hasSavedDraft =
    entryState.draft.query.trim() !== "" ||
    entryState.draft.notes.trim() !== "" ||
    entryState.draft.sourceUrl.trim() !== "";
  const cards = recommendations.map((item) => toProductCardItem(item, lang, favoriteIds));
  const blockState =
    recommendationsStatus === "loading"
      ? "loading"
      : recommendationsStatus === "error"
        ? "error"
        : cards.length === 0
          ? "empty"
          : "ready";

  return (
    <div data-testid="order-entry-screen" className="min-h-dvh bg-paper text-ink">
      {offline && <OfflineBanner lang={lang} />}

      <header className="sticky top-0 z-20 border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 max-w-[1200px] items-center justify-between px-4 py-2 sm:px-6 lg:px-8">
          <h1 className="text-lg font-semibold text-ink">{copy.heading}</h1>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pb-12">
        {/* Focused China custom-order marketing block with ONE primary CTA (C04.2) */}
        <section
          data-testid="order-custom-cta-card"
          aria-labelledby="order-custom-cta-title"
          className="mx-auto flex w-full max-w-[560px] flex-col gap-3 rounded-lg border border-divider bg-paper-raised p-5 lg:mx-0 lg:max-w-none lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex flex-col gap-1.5">
            <h2 id="order-custom-cta-title" className="text-base font-semibold text-ink">
              {copy.heroTitle}
            </h2>
            <p className="break-words text-sm text-ink-secondary">{copy.heroBody}</p>
            <p className="text-xs text-ink-secondary">{copy.heroNote}</p>
            {hasSavedDraft && (
              <p data-testid="order-saved-draft-indicator" className="mt-1 text-xs font-medium text-jade-ink">
                {copy.draftSavedBadge}: {entryState.draft.query.trim()}
              </p>
            )}
          </div>
          <div className="shrink-0">
            <Button
              variant="primary"
              data-testid="order-open-custom-cta"
              onClick={onOpenCustomDraft}
              className="w-full lg:w-auto"
            >
              {copy.heroCta}
            </Button>
          </div>
        </section>

        {/* Verified contextual / popular products below using shared ProductGrid */}
        <section data-testid="order-recommendations-section" className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-ink">{copy.recommendationsHeading}</h2>

          <AsyncBlock
            blockId="order-recommendations"
            state={blockState}
            lang={lang}
            skeleton="grid"
            onRetry={onRetryRecommendations}
            {...(recommendationsOperationKey ? { operationKey: recommendationsOperationKey } : {})}
          >
            <ProductGrid
              items={cards}
              lang={lang}
              authenticated={authenticated}
              onOpen={onOpenProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={onRequireAuthForFavorite}
              {...(favoritePendingIds ? { favoritePendingIds } : {})}
            />
          </AsyncBlock>
        </section>
      </main>

      <CustomerNav activeTab="order" lang={lang} onSelectTab={onSelectTab} onChangeLang={onChangeLang} />
    </div>
  );
}
