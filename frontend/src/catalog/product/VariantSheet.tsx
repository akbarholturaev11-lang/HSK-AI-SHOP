// Step 6.4: C04.1 Variant and quantity bottom sheet (S04.01c, S04.02a).
// Binds exact SKU image, price, availability, quantity, and estimated subtotal.
// Disables invalid combinations; preserves selection on close; single SKU only
// (no cart / add-to-cart); Continue never places an order or payment.
import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../../locales";
import { Button, FilterChip, IconButton, QuantityControl } from "../../ui";
import {
  buildSingleSkuOrderIntent,
  collectAttributeOptions,
  collectPackOptions,
  getSelectedOffer,
  getSelectedSku,
  isAttributeOptionValid,
  isPackOptionValid,
  type ProductSelectionState,
  type SingleSkuOrderIntent,
} from "./state";

const SHEET_COPY = {
  tj: {
    title: "Интихоби мол",
    packLabel: "Баста",
    packUnit: "дона",
    subtotalLabel: "Ҷамъи тахминӣ",
    preliminaryNote: "Нархи ниҳоӣ бо интиқоли карго пеш аз тасдиқ ҳисоб мешавад.",
    invalidVariant: "Ин мувофиқа дастрас нест",
    unavailableOffer: "Ин навъ ҳоло барои фармоиш дастрас нест",
    continueCta: "Идома додан",
  },
  ru: {
    title: "Выбор товара",
    packLabel: "Упаковка",
    packUnit: "шт.",
    subtotalLabel: "Примерный итог",
    preliminaryNote: "Итоговая цена с доставкой карго рассчитывается до подтверждения.",
    invalidVariant: "Эта комбинация недоступна",
    unavailableOffer: "Этот вариант сейчас недоступен для заказа",
    continueCta: "Продолжить",
  },
} as const;

export function getVariantSheetCopy(lang: Lang) {
  return SHEET_COPY[lang];
}

export interface VariantSheetProps {
  open: boolean;
  lang: Lang;
  product: PublicProductDetailResponse;
  state: ProductSelectionState;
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
  onSelectAttribute,
  onSelectPack,
  onChangeQuantity,
  onContinue,
  onClose,
}: VariantSheetProps) {
  if (!open) return null;
  const t = getMessages(lang);
  const copy = SHEET_COPY[lang];

  const sku = getSelectedSku(product, state);
  const chinaOffer = sku?.offers.find((o) => o.channel === "china") ?? getSelectedOffer(sku, state.selectedChannel);
  const primaryMedia = sku?.media[0] ?? null;
  const attrOptions = collectAttributeOptions(product.skus);
  const packOptions = collectPackOptions(product.skus);
  const intent = buildSingleSkuOrderIntent(product, state);

  const unitPriceText =
    chinaOffer && chinaOffer.price_tjs_minor !== null && chinaOffer.action !== null
      ? chinaOffer.price_preliminary
        ? formatTemplate(t.offer.priceFrom, { price: formatTjs(chinaOffer.price_tjs_minor) })
        : formatTjs(chinaOffer.price_tjs_minor)
      : t.offer.unverified;

  const disabledReason =
    sku === null ? copy.invalidVariant : intent === null ? copy.unavailableOffer : undefined;

  return (
    <div
      data-testid="variant-sheet-backdrop"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 lg:items-center lg:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="variant-sheet-title"
        data-testid="variant-sheet"
        className="w-full max-w-[480px] rounded-t-lg bg-paper-raised p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink lg:rounded-lg lg:pb-5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="variant-sheet-title" className="text-base font-semibold">
            {copy.title}
          </h2>
          <IconButton label={t.nav.close} data-testid="variant-sheet-close" onClick={onClose}>
            ×
          </IconButton>
        </div>

        {/* Selected SKU summary bound to exact image and unit price */}
        <div className="mt-4 flex items-center gap-3">
          <div className="size-20 shrink-0 overflow-hidden rounded-md bg-card-surface">
            {primaryMedia ? (
              <img
                src={primaryMedia.url}
                alt={lang === "ru" ? primaryMedia.alt_ru : primaryMedia.alt_tj}
                data-testid="variant-sheet-image"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-2 text-center text-xs text-ink-secondary">
                {t.card.noImage}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p data-testid="variant-sheet-unit-price" className="text-base font-semibold tabular-nums">
              {unitPriceText}
            </p>
            <p className="mt-0.5 break-words text-xs text-ink-secondary">
              {lang === "ru" ? product.title_ru : product.title_tj}
            </p>
          </div>
        </div>

        {/* Attribute selectors (invalid combinations disabled, no silent substitution) */}
        <div className="mt-5 flex flex-col gap-4">
          {attrOptions.map(({ key, values }) => (
            <fieldset key={key} className="flex flex-col gap-2">
              <legend className="text-xs font-semibold capitalize text-ink-secondary">{key}</legend>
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
                      {val}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}

          {/* Pack selector */}
          {packOptions.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-xs font-semibold text-ink-secondary">{copy.packLabel}</legend>
              <div className="flex flex-wrap gap-2">
                {packOptions.map((pack) => {
                  const selected = state.selectedPackQty === pack;
                  const valid = isPackOptionValid(product.skus, state, pack);
                  return (
                    <div key={pack} className={!valid ? "opacity-40" : ""}>
                      <FilterChip
                        label={`${pack} ${copy.packUnit}`}
                        selected={selected}
                        onClick={() => {
                          if (valid) onSelectPack(pack);
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}

          {/* Quantity stepper (single SKU only) */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-ink">{t.states.quantityLabel}</span>
            <QuantityControl value={state.quantity} min={1} max={99} lang={lang} onChange={onChangeQuantity} />
          </div>
        </div>

        {/* Estimated subtotal + single dominant primary Continue CTA */}
        <div className="mt-5 border-t border-divider pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm text-ink-secondary">{copy.subtotalLabel}</span>
            <span data-testid="variant-sheet-subtotal" className="text-base font-semibold tabular-nums">
              {intent ? formatTjs(intent.estimatedSubtotalTjsMinor) : "—"}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-secondary">{copy.preliminaryNote}</p>

          <div className="mt-4">
            <Button
              id="variant-continue"
              variant="primary"
              data-testid="variant-sheet-continue"
              className="w-full"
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
  );
}
