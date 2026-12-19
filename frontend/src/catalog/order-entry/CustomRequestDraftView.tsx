// Step 6.5: Separate C05.1 custom request draft view opened from C04.2 or
// verified no-match search (S04.01d, S03.02a).
// Inquiry draft only: no payment, no confirmed order, no mandatory address,
// and no automatic public catalog entry. Protected submission wires in group 9.
import { getMessages, type Lang } from "../../locales";
import { Button, IconButton, OfflineBanner, QuantityControl, type OrderDraft } from "../../ui";
import { validateCustomDraft, type OrderEntryOrigin } from "./state";

const DRAFT_COPY = {
  tj: {
    heading: "Фармоиш аз Чин",
    descriptionLabel: "Ном ё тавсифи мол *",
    descriptionPlaceholder: "Масалан: Планшет барои хат ё дигар моли зарурӣ",
    descriptionRequired: "Ном ё тавсифи молро нависед.",
    quantityLabel: "Миқдор",
    optionalHeading: "Маълумоти иловагӣ",
    optionalHint: "Пур кардани ин қисм ихтиёрист.",
    linkLabel: "Пайванди мол",
    linkPlaceholder: "https://...",
    linkInvalid: "Пайванди дурусти https:// ворид кунед.",
    specsLabel: "Хусусиятҳо",
    specsPlaceholder: "Ранг, андоза, модел ё талаботи дигар",
    noPaymentNotice: "Ҳоло пардохт лозим нест. Ин дархост барои санҷиши нарх ва имкони харид аст.",
    eligibilityNotice:
      "Ҳама дархостҳо аз рӯи қонун, талаботи шариат, бехатарӣ, интиқол ва манбаи воқеӣ санҷида мешаванд. Моли тасдиқнашуда ба каталоги умумӣ намедарояд.",
    resultHint: "Натиҷаро дар «Дархостҳои ман» мебинед.",
    submitCta: "Фармоиш додан",
    signInCta: "Ворид шудан",
    submissionPendingNote: "Барои фиристодан ба ҳисоби худ ворид шавед.",
    fromNoMatchBadge: "Аз ҷустуҷӯ интиқол ёфт",
  },
  ru: {
    heading: "Заказ из Китая",
    descriptionLabel: "Название или описание товара *",
    descriptionPlaceholder: "Например: Планшет для письма или другой нужный товар",
    descriptionRequired: "Укажите название или описание товара.",
    quantityLabel: "Количество",
    optionalHeading: "Дополнительная информация",
    optionalHint: "Заполнять этот раздел необязательно.",
    linkLabel: "Ссылка на товар",
    linkPlaceholder: "https://...",
    linkInvalid: "Введите корректную ссылку https://.",
    specsLabel: "Характеристики",
    specsPlaceholder: "Цвет, размер, модель или другие требования",
    noPaymentNotice: "Сейчас оплата не нужна. Это запрос на проверку цены и возможности покупки.",
    eligibilityNotice:
      "Все запросы проверяются на соответствие закону, требованиям шариата, безопасности, доставки и реальному источнику. Неодобренные товары не попадают в публичный каталог.",
    resultHint: "Результат вы увидите в «Моих запросах».",
    submitCta: "Заказать",
    signInCta: "Войти",
    submissionPendingNote: "Для отправки войдите в свой аккаунт.",
    fromNoMatchBadge: "Перенесено из поиска",
  },
} as const;

export function getCustomDraftCopy(lang: Lang) {
  return DRAFT_COPY[lang];
}

export interface CustomRequestDraftViewProps {
  lang: Lang;
  offline?: boolean;
  authenticated: boolean;
  origin: OrderEntryOrigin;
  draft: OrderDraft;
  // Optional protected submission callback wired in group 9. When omitted,
  // the form preserves the draft safely without claiming a confirmed order.
  onSubmitDraft?: (draft: OrderDraft) => void;
  submitting?: boolean;
  submissionNotice?: string;
  onRequireAuth?: (draft: OrderDraft) => void;
  onChangeDraft: (patch: Partial<Pick<OrderDraft, "query" | "quantity" | "notes" | "sourceUrl">>) => void;
  onBack: () => void;
}

export function CustomRequestDraftView({
  lang,
  offline = false,
  authenticated,
  origin,
  draft,
  onSubmitDraft,
  submitting = false,
  submissionNotice,
  onRequireAuth,
  onChangeDraft,
  onBack,
}: CustomRequestDraftViewProps) {
  const t = getMessages(lang);
  const copy = DRAFT_COPY[lang];
  const validation = validateCustomDraft(draft);
  const canOpenSignIn = !authenticated && onRequireAuth !== undefined;
  const submissionWired = onSubmitDraft !== undefined || canOpenSignIn;

  return (
    <div data-testid="custom-request-draft-screen" className="min-h-dvh bg-paper text-ink">
      {offline && <OfflineBanner lang={lang} />}

      <header className="sticky top-0 z-20 border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 max-w-[560px] items-center gap-2 px-4 py-2">
          <IconButton label={t.nav.back} data-testid="custom-draft-back" onClick={onBack}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
            </svg>
          </IconButton>
          <h1 className="text-base font-semibold text-ink">{copy.heading}</h1>
        </div>
      </header>

      <main className="mx-auto flex max-w-[560px] flex-col gap-5 px-4 pb-10 pt-5">
        {origin === "no_match" && draft.query.trim() !== "" && (
          <p data-testid="custom-draft-origin-badge" className="rounded-md bg-gold-soft px-3.5 py-2 text-xs font-medium text-ink">
            {copy.fromNoMatchBadge}
          </p>
        )}

        <form
          data-testid="custom-request-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!validation.valid || submitting || offline) return;
            if (!authenticated && onRequireAuth) {
              onRequireAuth(draft);
              return;
            }
            if (authenticated && onSubmitDraft) {
              onSubmitDraft(draft);
            }
          }}
        >
          {/* Required product description */}
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">{copy.descriptionLabel}</span>
            <textarea
              name="query"
              rows={3}
              maxLength={2000}
              required
              data-testid="custom-draft-query"
              value={draft.query}
              placeholder={copy.descriptionPlaceholder}
              onChange={(e) => onChangeDraft({ query: e.target.value })}
              className="w-full rounded-md border border-divider bg-paper-raised px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-secondary"
            />
            {validation.missingDescription && draft.query.length > 0 && (
              <span className="text-xs text-cinnabar-dark">{copy.descriptionRequired}</span>
            )}
          </label>

          {/* Quantity */}
          <div className="flex items-center justify-between gap-3 rounded-md border border-divider bg-paper-raised px-4 py-3">
            <span className="text-sm font-medium text-ink">{copy.quantityLabel}</span>
            <QuantityControl
              value={draft.quantity}
              min={1}
              max={99}
              lang={lang}
              onChange={(qty) => onChangeDraft({ quantity: qty })}
            />
          </div>

          {/* Optional section */}
          <fieldset className="flex flex-col gap-3 rounded-md border border-divider bg-paper-raised p-4">
            <legend className="px-1 text-sm font-semibold text-ink">{copy.optionalHeading}</legend>
            <p className="text-xs text-ink-secondary">{copy.optionalHint}</p>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-ink-secondary">{copy.linkLabel}</span>
              <input
                type="url"
                maxLength={1000}
                name="sourceUrl"
                data-testid="custom-draft-url"
                value={draft.sourceUrl}
                placeholder={copy.linkPlaceholder}
                onChange={(e) => onChangeDraft({ sourceUrl: e.target.value })}
                className="min-h-11 w-full rounded-md border border-divider bg-paper px-3 text-sm text-ink placeholder:text-ink-secondary"
              />
              {validation.invalidUrl && (
                <span data-testid="custom-draft-url-error" className="text-xs text-cinnabar-dark">
                  {copy.linkInvalid}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-ink-secondary">{copy.specsLabel}</span>
              <textarea
                maxLength={1000}
                name="notes"
                rows={2}
                data-testid="custom-draft-notes"
                value={draft.notes}
                placeholder={copy.specsPlaceholder}
                onChange={(e) => onChangeDraft({ notes: e.target.value })}
                className="w-full rounded-md border border-divider bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-secondary"
              />
            </label>
          </fieldset>

          {/* Truthful inquiry & S03.02a eligibility disclosures (no payment, no public catalog leak) */}
          <div data-testid="custom-draft-disclosure" className="flex flex-col gap-1.5 rounded-md bg-card-surface px-4 py-3 text-xs text-ink-secondary">
            <p className="font-medium text-ink">{copy.noPaymentNotice}</p>
            <p>{copy.eligibilityNotice}</p>
            <p>{copy.resultHint}</p>
          </div>

          {submissionNotice && <p role="status">{submissionNotice}</p>}
          {(() => {
            const invalid = validation.invalidUrl ? copy.linkInvalid : copy.descriptionRequired;
            const disabledReason = !validation.valid
              ? invalid
              : !submissionWired
                ? copy.submissionPendingNote
                : null;
            return (
              <Button
                id="custom-draft-submit"
                type="submit"
                variant="primary"
                data-testid="custom-draft-submit"
                disabled={disabledReason !== null || submitting || offline}
                aria-busy={submitting}
                {...(disabledReason !== null ? { disabledReason } : {})}
                className="w-full"
              >
                {canOpenSignIn ? copy.signInCta : copy.submitCta}
              </Button>
            );
          })()}
        </form>
      </main>
    </div>
  );
}
