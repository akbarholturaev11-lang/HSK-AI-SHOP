// Step 6.5: C04.2 Order tab custom-request entry, retained no-match prefill,
// separate C05.1 draft view, and S03.02a/S04.01d boundary tests.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type { PublicCatalogCard } from "@hsk-ai-shop/shared";
import {
  applyNoMatchPrefill,
  closeCustomRequestDraft,
  createOrderEntryState,
  getCustomDraftCopy,
  getOrderEntryCopy,
  openCustomRequestDraft,
  OrderEntryView,
  syncDraftToSession,
  updateCustomDraft,
  validateCustomDraft,
} from "../src/catalog/order-entry";
import { continueNoMatchToOrder, createInitialSessionState } from "../src/ui";

const VERIFIED_CARD: PublicCatalogCard = {
  product_id: "prd_orderrec000123456789ab",
  sku_id: "sku_orderrec000123456789ab",
  slug: "vocab-cards-50",
  title_tj: "Кортҳои луғат · 50 дона",
  title_ru: "Словарные карточки · 50 шт.",
  categories: ["memorization"],
  image_url: null,
  image_alt_tj: null,
  image_alt_ru: null,
  channel: "china",
  sold_by: "hsk_ai_shop",
  price_tjs_minor: 2900,
  price_preliminary: true,
  availability: "in_stock",
  available_qty: null,
  fresh: true,
  observed_at: "2026-12-18T10:00:00.000Z",
  stale_after: "2026-12-19T10:00:00.000Z",
  eta_min_days: 25,
  eta_max_days: 35,
  action: { kind: "preorder" },
};

describe("6.5 C04.2 Order entry and separate custom request draft", () => {
  it("shows a new visitor the focused custom CTA + verified products on C04.2 (not an empty order list or embedded form)", () => {
    const session = createInitialSessionState();
    const entry = createOrderEntryState(session);
    expect(entry.draftOpen).toBe(false);
    expect(entry.origin).toBe("order_tab");

    const html = renderToString(
      <OrderEntryView
        lang="tj"
        authenticated={false}
        entryState={entry}
        recommendationsStatus="ready"
        recommendations={[VERIFIED_CARD]}
        favoriteIds={new Set()}
        onSelectTab={() => undefined}
        onChangeLang={() => undefined}
        onOpenCustomDraft={() => undefined}
        onCloseCustomDraft={() => undefined}
        onChangeDraft={() => undefined}
        onRetryRecommendations={() => undefined}
        onOpenProduct={() => undefined}
        onToggleFavorite={() => undefined}
        onRequireAuthForFavorite={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="order-entry-screen"');
    expect(html).toContain('data-testid="order-open-custom-cta"');
    expect(html).toContain(getOrderEntryCopy("tj").heroTitle);
    expect(html).toContain(`data-testid="product-card-${VERIFIED_CARD.product_id}"`);
    expect(html).toContain('data-testid="mobile-nav"');
    expect(html).toContain('data-testid="desktop-nav"');
    // Must NOT embed the full request form on C04.2 and must NOT show an empty order list
    expect(html).not.toContain('data-testid="custom-request-form"');
    expect(html).not.toContain("Фармоишҳои ман");
  });

  it("auto-opens separate C05.1 draft from verified no-match search, preserves edits on Back, and keeps group-9 submission unwired safely", () => {
    let session = createInitialSessionState();
    session = continueNoMatchToOrder(session, "Планшет барои хат", 240, 1000);
    let entry = createOrderEntryState(session, { autoOpenFromNoMatch: true, now: 1000 });

    expect(entry.draftOpen).toBe(true);
    expect(entry.origin).toBe("no_match");
    expect(entry.sourceSearchQuery).toBe("Планшет барои хат");
    expect(entry.draft.query).toBe("Планшет барои хат");

    // User edits quantity, notes, and optional link
    entry = updateCustomDraft(
      entry,
      { quantity: 2, notes: "Ранги сиёҳ, экрани 10 дюйм", sourceUrl: "https://supplier.example/tablet" },
      2000,
    );
    expect(validateCustomDraft(entry.draft)).toEqual({
      valid: true,
      missingDescription: false,
      invalidUrl: false,
    });

    // Separate draft form renders with origin badge, prefilled query, S03.02a disclosure, and unwired submit disabled
    const draftHtml = renderToString(
      <OrderEntryView
        lang="tj"
        authenticated={false}
        entryState={entry}
        recommendationsStatus="ready"
        recommendations={[VERIFIED_CARD]}
        favoriteIds={new Set()}
        onSelectTab={() => undefined}
        onChangeLang={() => undefined}
        onOpenCustomDraft={() => undefined}
        onCloseCustomDraft={() => undefined}
        onChangeDraft={() => undefined}
        onRetryRecommendations={() => undefined}
        onOpenProduct={() => undefined}
        onToggleFavorite={() => undefined}
        onRequireAuthForFavorite={() => undefined}
      />,
    );
    expect(draftHtml).toContain('data-testid="custom-request-draft-screen"');
    expect(draftHtml).toContain('data-testid="custom-draft-origin-badge"');
    expect(draftHtml).toContain("Планшет барои хат");
    expect(draftHtml).toContain('data-testid="custom-draft-disclosure"');
    expect(draftHtml).toContain(getCustomDraftCopy("tj").noPaymentNotice);
    expect(draftHtml).toContain(getCustomDraftCopy("tj").submissionPendingNote);

    // Going Back preserves the draft and origin context without losing edits
    entry = closeCustomRequestDraft(entry);
    session = syncDraftToSession(session, entry.draft);
    expect(entry.draftOpen).toBe(false);
    expect(entry.origin).toBe("no_match");
    expect(entry.draft.quantity).toBe(2);
    expect(entry.draft.notes).toBe("Ранги сиёҳ, экрани 10 дюйм");
    expect(session.publicDraft?.query).toBe("Планшет барои хат");

    // Returning to C04.2 shows saved-draft indicator
    const backHtml = renderToString(
      <OrderEntryView
        lang="tj"
        authenticated={false}
        entryState={entry}
        recommendationsStatus="error"
        recommendations={[]}
        recommendationsOperationKey="op_order_rec_1"
        favoriteIds={new Set()}
        onSelectTab={() => undefined}
        onChangeLang={() => undefined}
        onOpenCustomDraft={() => undefined}
        onCloseCustomDraft={() => undefined}
        onChangeDraft={() => undefined}
        onRetryRecommendations={() => undefined}
        onOpenProduct={() => undefined}
        onToggleFavorite={() => undefined}
        onRequireAuthForFavorite={() => undefined}
      />,
    );
    expect(backHtml).toContain('data-testid="order-saved-draft-indicator"');
    expect(backHtml).toContain('data-testid="order-open-custom-cta"');
    // Recommendations block error is isolated and retryable while custom CTA stays usable
    expect(backHtml).toContain('data-testid="block-error-order-recommendations"');
    expect(backHtml).toContain('data-testid="block-retry-order-recommendations"');
  });

  it("validates invalid URLs, preserves existing notes on repeated no-match prefill, and keeps TJ/RU copy Uzbek-free", () => {
    let entry = openCustomRequestDraft(createOrderEntryState(createInitialSessionState()));
    expect(validateCustomDraft(updateCustomDraft(entry, { query: "A", sourceUrl: "https://example.test/p" }).draft).valid).toBe(true);
    expect(validateCustomDraft(updateCustomDraft(entry, { query: "A", sourceUrl: "http://example.test/p" }).draft).invalidUrl).toBe(true);
    entry = updateCustomDraft(entry, { query: " ", notes: "Муҳим", sourceUrl: "not-a-url" });
    expect(validateCustomDraft(entry.draft)).toEqual({
      valid: false,
      missingDescription: true,
      invalidUrl: true,
    });

    entry = applyNoMatchPrefill(entry, "Ручкаи каллиграфия");
    expect(entry.draft.query).toBe("Ручкаи каллиграфия");
    expect(entry.draft.notes).toBe("Муҳим");
    expect(entry.draftOpen).toBe(true);

    const allCopy = JSON.stringify([
      getOrderEntryCopy("tj"),
      getOrderEntryCopy("ru"),
      getCustomDraftCopy("tj"),
      getCustomDraftCopy("ru"),
    ]);
    expect(allCopy).not.toMatch(/[ўЎʻʼ]/);
  });
});
