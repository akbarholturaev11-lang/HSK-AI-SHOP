// Step 6.4: C04.1 Variant and quantity bottom sheet (S04.01c, S04.02a).
// Binds exact SKU image, price, availability, quantity, and estimated subtotal.
// Disables choices no variant on sale has; names the chosen variant; preserves
// selection on close; single SKU only
// (no cart / add-to-cart); Continue never places an order or payment.
import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { useEffect, useRef } from "react";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../../locales";
import { Button, IconButton, QuantityControl } from "../../ui";
import { SwipePhotoStrip } from "../../ui/SwipePhotoStrip";
import { productGallery } from "./photos";
import {
  attributeLabel,
  buildSingleSkuOrderIntent,
  chosenLabels,
  collectAttributeOptions,
  collectPackOptions,
  getSelectedOffer,
  getSelectedSku,
  isAttributeOptionValid,
  isPackOptionValid,
  type ProductSelectionState,
  type SingleSkuOrderIntent,
} from "./state";
import { variantOfferBlocked, variantVerificationCopy, type VariantVerification } from "./variant-revalidation";

const SHEET_COPY = {
  tj: {
    title: "Интихоби мол",
    packLabel: "Баста",
    packUnit: "дона",
    subtotalLabel: "Ҷамъи тахминӣ",
    invalidVariant: "Ин мувофиқа дастрас нест",
    unavailableOffer: "Ин навъ ҳоло барои фармоиш дастрас нест",
    continueCta: "Идома додан",
  },
  ru: {
    title: "Выбор товара",
    packLabel: "Упаковка",
    packUnit: "шт.",
    subtotalLabel: "Примерный итог",
    invalidVariant: "Эта комбинация недоступна",
    unavailableOffer: "Этот вариант сейчас недоступен для заказа",
    continueCta: "Продолжить",
  },
} as const;

// The names an agent gives a choice, in the buyer's language.
const ATTRIBUTE_NAMES: Record<string, Record<Lang, string>> = {
  color: { tj: "Ранг", ru: "Цвет" }, colour: { tj: "Ранг", ru: "Цвет" }, size: { tj: "Андоза", ru: "Размер" }, level: { tj: "Сатҳ", ru: "Уровень" },
  material: { tj: "Мавод", ru: "Материал" }, model: { tj: "Модел", ru: "Модель" }, thickness: { tj: "Ғафсӣ", ru: "Толщина" },
};
export const attributeName = (key: string, lang: Lang) => ATTRIBUTE_NAMES[key]?.[lang] ?? (lang === "ru" ? "Вариант" : "Навъ");

export function getVariantSheetCopy(lang: Lang) {
  return SHEET_COPY[lang];
}

export interface VariantSheetProps {
  open: boolean;
  lang: Lang;
  product: PublicProductDetailResponse;
  state: ProductSelectionState;
  variantVerification?: VariantVerification;
  onRetryVariant?: () => void;
  offline?: boolean;
  onSelectAttribute: (key: string, value: string) => void;
  onSelectPack: (packQty: number) => void;
  onChangeQuantity: (qty: number) => void;
  onContinue: (intent: SingleSkuOrderIntent) => void;
  onClose: () => void;
}

export function VariantSheet({
  open,
  lang,
  product,
  state,
  variantVerification = "idle",
  onRetryVariant,
  offline = false,
  onSelectAttribute,
  onSelectPack,
  onChangeQuantity,
  onContinue,
  onClose,
}: VariantSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const target = dialog.current;
    target?.showModal();
    return () => target?.close();
  }, [open]);
  if (!open) return null;
  const t = getMessages(lang);
  const copy = SHEET_COPY[lang];
  const verificationCopy = variantVerificationCopy(lang);
  const blocked = variantOfferBlocked(variantVerification);
  const verificationLabel = variantVerification === "failed" ? verificationCopy.failed : verificationCopy.checking;
  const retry = variantVerification === "failed" ? onRetryVariant : undefined;

  const sku = getSelectedSku(product, state);
  const selectedOffer = blocked ? null : sku?.offers.find((o) => o.channel === "china") ??
    getSelectedOffer(sku, state.selectedChannel, variantVerification === "ready");
  const photos = productGallery(product, sku).map((photo) => ({ url: photo.url, alt: lang === "ru" ? photo.alt_ru : photo.alt_tj }));
  const attrOptions = collectAttributeOptions(product.skus);
  const packOptions = collectPackOptions(product.skus);
  const intent = blocked ? null : buildSingleSkuOrderIntent(product, state);

  const unitPriceText =
    selectedOffer && selectedOffer.price_tjs_minor !== null && selectedOffer.action !== null
      ? selectedOffer.price_preliminary
        ? formatTemplate(t.offer.priceFrom, { price: formatTjs(selectedOffer.price_tjs_minor) })
        : formatTjs(selectedOffer.price_tjs_minor)
      : t.offer.unverified;

  const disabledReason =
    blocked ? verificationLabel : sku === null ? copy.invalidVariant : intent === null ? copy.unavailableOffer : undefined;

  return (
    <dialog
      ref={dialog}
      data-testid="variant-sheet-backdrop"
      aria-labelledby="variant-sheet-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent backdrop:bg-ink/37"
    >
      <div className="flex h-full items-end justify-center lg:items-center" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        data-testid="variant-sheet"
        className="shop-desktop-variant relative flex w-full max-w-[480px] min-h-[min(528px,calc(100dvh-env(safe-area-inset-top)))] max-h-[calc(100dvh-env(safe-area-inset-top))] flex-col overflow-y-auto overscroll-contain rounded-t-[16px] bg-paper-raised px-4 pt-2.5 pb-[calc(0.25rem+env(safe-area-inset-bottom))] text-ink lg:max-h-[90dvh] lg:rounded-[16px]"
      >
        <div aria-hidden="true" className="mx-auto h-1 w-10 rounded-full bg-divider lg:hidden" />
        <div className="shop-variant-heading mt-2 flex min-h-12 items-center justify-between gap-2">
          <h2 id="variant-sheet-title" className="text-xl font-bold">
            {copy.title}
          </h2>
          <IconButton label={t.nav.close} data-testid="variant-sheet-close" onClick={onClose} className="-mr-2 min-h-12 min-w-12">
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" /></svg>
          </IconButton>
        </div>

        {/* Selected SKU summary bound to exact image and unit price */}
        <div className="shop-variant-summary mt-4 flex items-center gap-4">
          <div className="shop-variant-media size-20 shrink-0 overflow-hidden rounded-md bg-card-surface">
            {photos.length ? (
              <SwipePhotoStrip photos={photos} subject={sku?.sku_id ?? "overview"} testId="variant-photo-strip" imageTestId="variant-sheet-image" heroLoading="eager"
                label={lang === "ru" ? "Фотографии товара" : "Суратҳои мол"} />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-2 text-center text-xs text-ink-secondary">
                {t.card.noImage}
              </div>
            )}
          </div>
          <div className="shop-variant-price min-w-0 flex-1">
            <p className="break-words text-base font-semibold">
              {lang === "ru" ? product.title_ru : product.title_tj}
            </p>
            {/* What is chosen now, in words: a tap may also change the pack or the color. */}
            {state.selectedPackQty !== null &&
              <p aria-live="polite" data-testid="variant-sheet-chosen" className="mt-1 break-words text-sm text-ink-secondary">{[...chosenLabels(product, state, lang), `${state.selectedPackQty} ${copy.packUnit}`].join(" · ")}</p>}
            {/* The price gives way to the check for a moment, and to the retry when the check fails (its reason stands
                under the button below). The place is as high as the highest of them, so the sheet stays still. */}
            <div className="mt-1.5 grid min-h-7 items-center *:[grid-area:1/1]">
              <span aria-hidden="true" className="invisible text-sm">{verificationCopy.checking}</span>
              {blocked ? <p role="status" data-testid="variant-sheet-check" className={retry ? "sr-only" : "text-sm text-ink-secondary"}>{verificationLabel}</p> :
                <p data-testid="variant-sheet-unit-price" className="text-lg font-bold tabular-nums">{unitPriceText}</p>}
              {retry && <button type="button" data-testid="variant-sheet-retry"
                className="-my-2 min-h-11 justify-self-start font-semibold text-cinnabar-dark disabled:opacity-60" disabled={offline}
                onClick={retry}>{verificationCopy.retry}</button>}
            </div>
          </div>
        </div>

        {/* Attribute selectors (a choice no variant on sale has is disabled) */}
        <div className="shop-variant-controls mt-7 flex flex-col gap-5">
          {/* Groups, not fieldsets: iPhone Safari counts a fieldset's legend twice, so the sheet
              opened too high and dropped at the first tap. */}
          {attrOptions.map(({ key, values }, i) => (
            <div key={key} role="group" aria-labelledby={`variant-group-${i}`}>
              <p id={`variant-group-${i}`} className="text-base font-semibold capitalize text-ink">{attributeName(key, lang)}</p>
              <div className="flex flex-wrap gap-2">
                {values.map((val) => {
                  const selected = state.selectedAttributes[key] === val;
                  const valid = isAttributeOptionValid(product.skus, state, key, val);
                  return (
                    <button
                      key={val}
                      type="button"
                      data-testid={`variant-attr-${key}-${val}`}
                      aria-pressed={selected}
                      disabled={!valid}
                      onClick={() => onSelectAttribute(key, val)}
                      className={`inline-flex min-h-11 items-center justify-center rounded-md border px-3.5 py-2 text-sm font-medium disabled:opacity-40 ${
                        selected
                          ? "border-cinnabar-dark bg-cinnabar-soft text-cinnabar-dark"
                          : "border-divider bg-paper-raised text-ink"
                      }`}
                    >
                      {attributeLabel(product.skus, key, val, state.selectedPackQty, lang)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Pack selector */}
          {packOptions.length > 0 && (
            <div role="group" aria-labelledby="variant-group-pack">
              <p id="variant-group-pack" className="text-base font-semibold text-ink">{copy.packLabel}</p>
              <div className="flex flex-wrap gap-2">
                {packOptions.map((pack) => {
                  const selected = state.selectedPackQty === pack;
                  const valid = isPackOptionValid(product.skus, state, pack);
                  return (
                    <button
                      key={pack}
                      type="button"
                      disabled={!valid}
                      aria-pressed={selected}
                      onClick={() => onSelectPack(pack)}
                      className={`min-h-11 min-w-11 rounded-full px-4 text-sm font-semibold disabled:opacity-40 ${selected ? "bg-cinnabar-dark text-paper-raised" : "bg-card-surface text-ink"}`}
                    >
                      {pack} {copy.packUnit}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity stepper (single SKU only) */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-base font-semibold text-ink">{t.states.quantityLabel}</span>
            <QuantityControl value={state.quantity} min={1} max={99} lang={lang} onChange={onChangeQuantity} />
          </div>
        </div>

        {/* Estimated subtotal + single dominant primary Continue CTA */}
        <div className="shop-variant-bottom mt-auto pt-5">
          <div className="border-t border-divider pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-base font-medium text-ink-secondary">{copy.subtotalLabel}</span>
            <span data-testid="variant-sheet-subtotal" className="text-xl font-bold tabular-nums" aria-live="polite">
              {intent ? formatTemplate(t.offer.priceFrom, { price: formatTjs(intent.estimatedSubtotalTjsMinor) }) : "—"}
            </span>
          </div>

          {/* Room for the reason under the button, so it comes and goes without moving the sheet. */}
          <div className="mt-4 min-h-17">
            <Button
              id="variant-continue"
              variant="primary"
              data-testid="variant-sheet-continue"
              className="min-h-12 w-full text-base font-semibold"
              disabled={intent === null}
              {...(disabledReason ? { disabledReason } : {})}
              onClick={() => {
                if (intent !== null) onContinue(intent);
              }}
            >
              {copy.continueCta}
            </Button>
          </div>
          </div>
        </div>
      </div>
      </div>
    </dialog>
  );
}
