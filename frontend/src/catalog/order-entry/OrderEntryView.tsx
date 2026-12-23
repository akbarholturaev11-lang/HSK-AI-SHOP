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
  ProductGridSkeleton,
  type NavTab,
  type OrderDraft,
} from "../../ui";
import { toProductCardItem } from "../home";
import { CustomRequestDraftView, type ReferencePhotoControls } from "./CustomRequestDraftView";
import type { OrderEntryState } from "./state";

const ORDER_ENTRY_COPY = {
  tj: {
    heading: "Фармоиш додан",
    heroTitle: "Моли лозимиро наёфтед?",
    heroBody: "Номи молро фиристед. Мо нарх ва имкони харидро аз Чин месанҷем.",
    heroCta: "Дархости нарх",
    heroNote: "Дархост фармоиши тасдиқшуда ё пардохт нест.",
    recommendationsHeading: "Барои шумо",
    draftSavedBadge: "Лоиҳаи шумо нигоҳ дошта шудааст",
  },
  ru: {
    heading: "Заказать",
    heroTitle: "Не нашли нужный товар?",
    heroBody: "Пришлите название товара. Мы проверим цену и возможность покупки в Китае.",
    heroCta: "Запросить цену",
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
  favoritesAuthenticated?: boolean;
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
  confirmationPending?: boolean;
  draftHidden?: boolean;
  submissionNotice?: string;
  submissionBlocked?: string;
  checkingSession?: boolean;
  onRetrySession?: () => void;
  onConfigureChannel?: () => void;
  channelVerified?: boolean;
  references?: ReferencePhotoControls;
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
  favoritesAuthenticated = authenticated,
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
  confirmationPending = false,
  draftHidden = false,
  submissionNotice,
  submissionBlocked,
  checkingSession,
  onRetrySession,
  onConfigureChannel,
  channelVerified,
  references,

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
        confirmationPending={confirmationPending}
        draftHidden={draftHidden}
        {...(submissionNotice ? { submissionNotice } : {})}
        {...(submissionBlocked ? { submissionBlocked } : {})}
        {...(checkingSession === undefined ? {} : { checkingSession })}
        {...(onRetrySession ? { onRetrySession } : {})}
        {...(onConfigureChannel ? { onConfigureChannel } : {})}
        {...(channelVerified ? { channelVerified } : {})}
        {...(references ? { references } : {})}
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
    <div data-testid="order-entry-screen" className="min-h-dvh bg-paper-raised text-ink">
      {offline && <OfflineBanner lang={lang} />}

      <CustomerNav activeTab="order" lang={lang} onSelectTab={onSelectTab} onChangeLang={onChangeLang} />

      <main className="shop-buyer-frame mx-auto flex max-w-[1200px] flex-col px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-[calc(22px+env(safe-area-inset-top))] sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
        <h1 className="text-[24px] font-bold leading-[33px]">{copy.heading}</h1>

        <section
          data-testid="order-custom-cta-card"
          aria-labelledby="order-custom-cta-title"
          className="shop-desktop-order-hero mt-[29px] flex max-w-[560px] flex-col rounded-2xl bg-card-surface p-5"
        >
          <svg aria-hidden="true" viewBox="0 0 32 32" className="size-8 text-cinnabar-dark" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 10 11-6 11 6v12l-11 6-11-6V10Zm0 0 11 6 11-6M16 16v12M10.5 7l11 6v5" />
          </svg>
          <h2 id="order-custom-cta-title" className="mt-6 text-xl font-bold leading-[27px]">
            {copy.heroTitle}
          </h2>
          <p className="mt-[15px] min-h-[68px] break-words text-base leading-6 text-ink-secondary">
            {copy.heroBody}
          </p>
          {hasSavedDraft && (
            <p data-testid="order-saved-draft-indicator" className="mb-2 break-words text-xs font-medium text-jade-ink">
              {copy.draftSavedBadge}{entryState.draft.query.trim() !== "" ? `: ${entryState.draft.query.trim()}` : ""}
            </p>
          )}
          <Button
            variant="primary"
            data-testid="order-open-custom-cta"
            aria-describedby="order-entry-disclosure"
            onClick={onOpenCustomDraft}
            className="mt-5 min-h-12 w-full rounded-xl bg-cinnabar-dark text-base font-semibold text-paper-raised"
          >
            {copy.heroCta}
          </Button>
          <p id="order-entry-disclosure" className="sr-only">{copy.heroNote}</p>
        </section>

        <section data-testid="order-recommendations-section" className="mt-[50px] flex flex-col gap-[17px]">
          <h2 className="text-xl font-bold leading-[27px]">{copy.recommendationsHeading}</h2>

          <AsyncBlock
            blockId="order-recommendations"
            state={blockState}
            lang={lang}
            skeleton={<ProductGridSkeleton count={2} lang={lang} />}
            onRetry={onRetryRecommendations}
            {...(recommendationsOperationKey ? { operationKey: recommendationsOperationKey } : {})}
          >
            <ProductGrid
              items={cards}
              lang={lang}
              authenticated={favoritesAuthenticated}
              onOpen={onOpenProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={onRequireAuthForFavorite}
              {...(favoritePendingIds ? { pendingFavoriteIds: favoritePendingIds } : {})}
            />
          </AsyncBlock>
        </section>
      </main>

    </div>
  );
}
