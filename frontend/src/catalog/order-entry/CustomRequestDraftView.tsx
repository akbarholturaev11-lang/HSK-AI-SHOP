// Step 6.5: Separate C05.1 custom request draft view opened from C04.2 or
// verified no-match search (S04.01d, S03.02a).
// Inquiry draft only: no payment, no confirmed order, no mandatory address,
// and no automatic public catalog entry. Protected submission wires in group 9.
import { MAX_REFERENCE_PHOTOS } from "../../inquiry/requests-api";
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
    checkingSession: "Ҳисоб санҷида мешавад…",
    configureChannel: "Пайваст кардани огоҳиномаҳо", channelVerified: "Канали огоҳинома тасдиқ шуд. Акнун метавонед дархостро фиристед.",
    attachmentLabel: "Илова кардани акс",
    attachmentUnavailable: "Замимаи акс ҳоло дастрас нест. Метавонед пайвандро илова кунед.",
    attachmentHint: "То 8 акси мол.",
    attachmentSignIn: "Барои илова кардани акс ворид шавед.",
    attachmentReady: "Акс омода аст",
    attachmentReplace: "Аз нав интихоб кунед",
    attachmentRemove: "Хориҷ кардани акс",
    attachmentBlock: "Акси гумшударо аз нав интихоб ё хориҷ кунед.",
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
    checkingSession: "Проверяем аккаунт…",
    configureChannel: "Подключить уведомления", channelVerified: "Канал уведомлений подтверждён. Теперь можно отправить запрос.",
    attachmentLabel: "Добавить фото",
    attachmentUnavailable: "Фото пока нельзя прикрепить. Можно добавить ссылку.",
    attachmentHint: "До 8 фото товара.",
    attachmentSignIn: "Войдите, чтобы добавить фото.",
    attachmentReady: "Фото готово",
    attachmentReplace: "Выберите заново",
    attachmentRemove: "Убрать фото",
    attachmentBlock: "Выберите недостающее фото заново или уберите его.",
    fromNoMatchBadge: "Перенесено из поиска",
  },
} as const;

export function getCustomDraftCopy(lang: Lang) {
  return DRAFT_COPY[lang];
}

export interface ReferencePhotoControls {
  available: boolean;
  availableSlots: ReadonlySet<string>;
  previews: ReadonlyMap<string, string>;
  add(files: readonly File[], replace?: string): void;
  remove(slot: string): void;
}

const PaperClip = () => <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0 text-ink-secondary" fill="none" stroke="currentColor" strokeWidth="1.8">
  <path d="m8 13 6-6a2 2 0 1 1 3 3l-7 7a4 4 0 1 1-6-6l7-7" strokeLinecap="round" strokeLinejoin="round" />
</svg>;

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
  confirmationPending?: boolean;
  draftHidden?: boolean;
  submissionNotice?: string;
  submissionBlocked?: string;
  checkingSession?: boolean;
  onRetrySession?: () => void;
  onConfigureChannel?: () => void;
  channelVerified?: boolean;
  references?: ReferencePhotoControls;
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
  confirmationPending = false,
  draftHidden = false,
  submissionNotice,
  submissionBlocked,
  checkingSession = false,
  onRetrySession,
  onConfigureChannel,
  channelVerified = false,
  references,
  onRequireAuth,
  onChangeDraft,
  onBack,
}: CustomRequestDraftViewProps) {
  const t = getMessages(lang);
  const copy = DRAFT_COPY[lang];
  const validation = validateCustomDraft(draft);
  const canOpenSignIn = !authenticated && onRequireAuth !== undefined;
  const submissionWired = onSubmitDraft !== undefined || canOpenSignIn;
  const editingLocked = submitting || confirmationPending || draftHidden;
  const invalidReason = validation.invalidUrl ? copy.linkInvalid : copy.descriptionRequired;
  const slots = draft.referenceSlots ?? [];
  const attachmentMissing = slots.some(slot => !references?.availableSlots.has(slot));
  const disabledReason = checkingSession ? copy.checkingSession : onRetrySession && submissionBlocked ? submissionBlocked
    : !validation.valid ? invalidReason : submissionBlocked ?? (slots.length > 0 && !references?.available ? copy.attachmentUnavailable
      : attachmentMissing && !confirmationPending ? copy.attachmentBlock : !submissionWired ? copy.submissionPendingNote : undefined);

  return (
    <div data-testid="custom-request-draft-screen" className="min-h-dvh bg-paper-raised text-ink">
      {offline && <OfflineBanner lang={lang} />}

      <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
        <div className="shop-buyer-detail-heading shop-task-frame mx-auto flex min-h-[72px] max-w-[560px] items-center gap-1.5 px-1.5">
          <IconButton label={t.nav.back} data-testid="custom-draft-back" onClick={onBack} className="shop-buyer-back">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
            </svg>
            <span className="hidden lg:inline" aria-hidden="true">{t.nav.back}</span>
          </IconButton>
          <h1 className="text-[22px] font-bold leading-tight text-ink">{copy.heading}</h1>
        </div>
      </header>

      <main className={`shop-task-frame mx-auto flex max-w-[560px] flex-col gap-4 px-4 pt-6 ${submissionNotice ? "pb-[calc(15rem+env(safe-area-inset-bottom))]" : "pb-[calc(7rem+env(safe-area-inset-bottom))]"}`}>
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
            if (disabledReason || submitting || offline || draftHidden) return;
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
          <label className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-ink">{copy.descriptionLabel}</span>
            <textarea
              name="query"
              rows={3}
              maxLength={2000}
              required
              disabled={editingLocked}
              data-testid="custom-draft-query"
              value={draft.query}
              placeholder={copy.descriptionPlaceholder}
              onChange={(e) => onChangeDraft({ query: e.target.value })}
              className="block min-h-18 w-full field-sizing-content resize-none rounded-md bg-card-surface px-3.5 py-3 text-base leading-6 text-ink placeholder:text-ink-secondary"
            />
            {validation.missingDescription && draft.query.length > 0 && (
              <span className="text-xs text-cinnabar-dark">{copy.descriptionRequired}</span>
            )}
          </label>

          {/* Quantity */}
          <fieldset disabled={editingLocked} className="mt-2 flex min-h-11 items-center justify-between gap-3 border-0">
            <span className="text-base font-semibold text-ink">{copy.quantityLabel}</span>
            <QuantityControl
              value={draft.quantity}
              min={1}
              max={99}
              lang={lang}
              onChange={(qty) => onChangeDraft({ quantity: qty })}
            />
          </fieldset>

          {/* Optional section */}
          <fieldset disabled={editingLocked} className="mt-4 flex flex-col gap-5 border-0">
            <legend className="mb-2 text-xl font-bold text-ink">{copy.optionalHeading}</legend>
            <p className="text-sm text-ink-secondary">{copy.optionalHint}</p>
            {references?.available ? (
              <div className="flex flex-col gap-3">
                {slots.length < MAX_REFERENCE_PHOTOS && <label htmlFor="custom-draft-photo"
                  className="flex min-h-16 cursor-pointer items-center gap-3 rounded-md bg-card-surface p-3.5 active:opacity-80 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue">
                  <PaperClip />
                  <span>
                    <span className="block text-sm font-semibold">{copy.attachmentLabel}</span>
                    <span className="block text-xs text-ink-secondary">{copy.attachmentHint}</span>
                  </span>
                  <input id="custom-draft-photo" data-testid="custom-draft-photo" type="file" multiple className="sr-only" accept="image/*"
                    onChange={(event) => {
                      references.add(Array.from(event.currentTarget.files ?? []));
                      event.currentTarget.value = "";
                    }} />
                </label>}
                {slots.length > 0 && <ul className="flex flex-wrap gap-3">
                  {slots.map((slot, index) => {
                    const preview = references.previews.get(slot);
                    const ready = references.availableSlots.has(slot);
                    return <li key={slot} className="relative" data-testid="custom-draft-photo-slot">
                      {preview
                        ? <img src={preview} alt={`${copy.attachmentReady} ${String(index + 1)}`} className="size-20 rounded-md object-cover" />
                        : ready
                          ? <span className="grid size-20 place-items-center rounded-md bg-card-surface p-1 text-center text-xs text-ink-secondary">{copy.attachmentReady}</span>
                          : <label className="grid size-20 cursor-pointer place-items-center rounded-md border border-dashed border-cinnabar-dark p-1 text-center text-xs text-cinnabar-dark has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue">
                            {copy.attachmentReplace}
                            <input type="file" className="sr-only" accept="image/*" onChange={(event) => {
                              references.add(Array.from(event.currentTarget.files ?? []).slice(0, 1), slot);
                              event.currentTarget.value = "";
                            }} />
                          </label>}
                      <button type="button" aria-label={`${copy.attachmentRemove} ${String(index + 1)}`} onClick={() => references.remove(slot)}
                        className="absolute -right-3 -top-3 grid size-11 place-items-center">
                        <span aria-hidden="true" className="grid size-6 place-items-center rounded-full bg-ink text-paper-raised">
                          <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
                        </span>
                      </button>
                    </li>;
                  })}
                </ul>}
              </div>
            ) : canOpenSignIn ? (
              // Files chosen before signing in would be lost on the way, so the
              // account comes first; what is already written is kept.
              <button type="button" data-testid="custom-attachment-sign-in" onClick={() => onRequireAuth(draft)}
                className="flex min-h-16 items-center gap-3 rounded-md bg-card-surface p-3.5 text-left active:opacity-80">
                <PaperClip />
                <span>
                  <span className="block text-sm font-semibold">{copy.attachmentLabel}</span>
                  <span className="block text-xs text-ink-secondary">{copy.attachmentSignIn}</span>
                </span>
              </button>
            ) : (
            <div className="flex min-h-16 items-center gap-3 rounded-md bg-card-surface p-3.5" data-testid="custom-attachment-unavailable">
              <PaperClip />
              <div>
                <p className="text-sm font-semibold">{copy.attachmentLabel}</p>
                <p className="text-xs text-ink-secondary">{copy.attachmentUnavailable}</p>
              </div>
            </div>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold text-ink">{copy.linkLabel}</span>
              <input
                type="url"
                maxLength={1000}
                name="sourceUrl"
                data-testid="custom-draft-url"
                value={draft.sourceUrl}
                placeholder={copy.linkPlaceholder}
                onChange={(e) => onChangeDraft({ sourceUrl: e.target.value })}
                className="min-h-12 w-full rounded-md bg-card-surface px-3.5 text-base text-ink placeholder:text-ink-secondary"
              />
              {validation.invalidUrl && (
                <span data-testid="custom-draft-url-error" className="text-xs text-cinnabar-dark">
                  {copy.linkInvalid}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold text-ink">{copy.specsLabel}</span>
              <textarea
                maxLength={1000}
                name="notes"
                rows={3}
                data-testid="custom-draft-notes"
                value={draft.notes}
                placeholder={copy.specsPlaceholder}
                onChange={(e) => onChangeDraft({ notes: e.target.value })}
                className="block min-h-18 w-full field-sizing-content resize-none rounded-md bg-card-surface px-3.5 py-3 text-base leading-6 text-ink placeholder:text-ink-secondary"
              />
            </label>
          </fieldset>

          {/* Truthful inquiry & S03.02a eligibility disclosures (no payment, no public catalog leak) */}
          <div data-testid="custom-draft-disclosure" className="flex flex-col gap-1.5 text-sm text-ink-secondary">
            <p className="font-medium text-ink">{copy.noPaymentNotice}</p>
            <p>{copy.eligibilityNotice}</p>
            <p>{copy.resultHint}</p>
          </div>

          {channelVerified && !offline && <p role="status" data-testid="custom-draft-channel-ready" className="rounded-md bg-jade-soft px-3 py-2 text-sm text-jade-ink">{copy.channelVerified}</p>}
          {onRetrySession && <Button onClick={onRetrySession}>{t.states.retry}</Button>}
          <div className="form-action-bar fixed inset-x-0 bottom-0 z-10 bg-paper-raised px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="mx-auto flex max-w-[528px] flex-col gap-2 [&>div]:w-full">
              {/* Next to the button that was pressed, never below the fold. */}
              {submissionNotice && <p role="alert" className="rounded-md bg-cinnabar-soft px-3 py-2 text-sm">{submissionNotice}</p>}
              {onConfigureChannel && !offline && <Button onMouseDown={(e) => e.preventDefault()} onClick={onConfigureChannel} data-testid="custom-draft-channel">{copy.configureChannel}</Button>}
              {/* Keeps the field focused, so the bar does not move under the finger. */}
              <Button id="custom-draft-submit" type="submit" onMouseDown={(e) => e.preventDefault()} variant="primary" data-testid="custom-draft-submit"
                disabled={Boolean(disabledReason) || offline || draftHidden}
                pending={submitting || checkingSession}
                {...(disabledReason ? { disabledReason } : {})}
                className="w-full text-base font-semibold"
              >{canOpenSignIn ? copy.signInCta : confirmationPending ? t.states.retry : copy.submitCta}</Button>
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}
