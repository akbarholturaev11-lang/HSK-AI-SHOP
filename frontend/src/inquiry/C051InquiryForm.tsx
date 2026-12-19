// Step 9.2: C05.1 Custom inquiry form (PLAN S03.02a, S04.01e).
// - Description (nonblank), positive integer quantity (default 1), optional
//   authorized photo attachments, optional source link & preferences.
// - Validates ONLY on submission (never while drafting).
// - Collects NO price, address, delivery phone, or payment at inquiry.
// - Routes to Requests (/orders?tab=requests) once on confirmed submission.
import { useState, type FormEvent } from "react";
import type { Lang } from "../locales";

export interface InquiryPhotoAttachment {
  evidenceId: string;
  label: string;
}

export interface CustomInquiryDraftPayload {
  description: string;
  quantity: number;
  sourceUrl: string;
  preferences: string;
  attachmentEvidenceIds: string[];
}

export interface C051SubmitOutcome {
  ok: boolean;
  nextRoute?: string | null;
  errorCode?: string | null;
}

export interface C051InquiryFormProps {
  locale: Lang;
  initialQuery?: string;
  initialQuantity?: number;
  attachments?: InquiryPhotoAttachment[];
  lostLocalPhotoAccess?: boolean;
  onBack?: () => void;
  onAttachPhoto?: () => void;
  onRemovePhoto?: (evidenceId: string) => void;
  onSubmit: (payload: CustomInquiryDraftPayload) => Promise<C051SubmitOutcome> | C051SubmitOutcome;
  onRouteToRequests?: (route: string) => void;
}

const C051_COPY: Record<
  Lang,
  {
    back: string;
    heading: string;
    notice: string;
    descriptionLabel: string;
    descriptionPlaceholder: string;
    quantityLabel: string;
    decreaseQty: string;
    increaseQty: string;
    photoLabel: string;
    attachPhoto: string;
    removePhoto: string;
    lostPhotoNote: string;
    sourceUrlLabel: string;
    sourceUrlPlaceholder: string;
    preferencesLabel: string;
    preferencesPlaceholder: string;
    submitCta: string;
    submittingCta: string;
    errMissingDescription: string;
    errInvalidQuantity: string;
    errReachability: string;
    errForeignAttachment: string;
    errGeneric: string;
  }
> = {
  tj: {
    back: "Бозгашт",
    heading: "Дархости мол аз Чин",
    notice: "Мо молро дар Чин меёбем ва пас аз санҷиш дар паёмҳои мағоза ва канали пайвастшуда хабар медиҳем. Суроға ва пардохт танҳо пас аз тасдиқи нарх пурсида мешавад.",
    descriptionLabel: "Ном ё тавсифи мол",
    descriptionPlaceholder: "Масалан: қалами хушнависӣ, китоби HSK 3 ё модели дақиқ...",
    quantityLabel: "Миқдор",
    decreaseQty: "Кам кардани миқдор",
    increaseQty: "Зиёд кардани миқдор",
    photoLabel: "Акси мол (ихтиёрӣ)",
    attachPhoto: "Иловаи акс",
    removePhoto: "Нест кардан",
    lostPhotoNote: "Дастрасӣ ба файли маҳаллӣ қатъ шуд — лутфан танҳо акси гумшударо дубора интихоб кунед.",
    sourceUrlLabel: "Пайванди манбаъ (ихтиёрӣ)",
    sourceUrlPlaceholder: "Пайванди маҳсулот дар Pinduoduo ё 1688",
    preferencesLabel: "Ранг, андоза ё эзоҳ (ихтиёрӣ)",
    preferencesPlaceholder: "Масалан: ранги сиёҳ, андозаи M",
    submitCta: "Фармоиш додан",
    submittingCta: "Ирсол...",
    errMissingDescription: "Лутфан ном ё тавсифи молро ворид кунед.",
    errInvalidQuantity: "Миқдор бояд адади мусбати бутун бошад.",
    errReachability: "Барои ирсоли дархости нав як канали тасдиқшудаи огоҳӣ (Telegram ё Web Push) лозим аст.",
    errForeignAttachment: "Акси интихобшуда тасдиқ нашуд. Лутфан акси худро дубора бор кунед.",
    errGeneric: "Ирсоли дархост муваффақ нашуд. Лутфан дубора кӯшиш кунед.",
  },
  ru: {
    back: "Назад",
    heading: "Запрос товара из Китая",
    notice: "Мы найдём товар в Китае и сообщим результат во входящих магазина и в подключённом канале. Адрес и оплата потребуются только после подтверждения цены.",
    descriptionLabel: "Название или описание товара",
    descriptionPlaceholder: "Например: каллиграфическая ручка, учебник HSK 3 или точная модель...",
    quantityLabel: "Количество",
    decreaseQty: "Уменьшить количество",
    increaseQty: "Увеличить количество",
    photoLabel: "Фото товара (необязательно)",
    attachPhoto: "Добавить фото",
    removePhoto: "Удалить",
    lostPhotoNote: "Доступ к локальному файлу прерван — выберите только недостающее фото заново.",
    sourceUrlLabel: "Ссылка на источник (необязательно)",
    sourceUrlPlaceholder: "Ссылка на товар в Pinduoduo или 1688",
    preferencesLabel: "Цвет, размер или пожелания (необязательно)",
    preferencesPlaceholder: "Например: чёрный цвет, размер M",
    submitCta: "Заказать",
    submittingCta: "Отправка...",
    errMissingDescription: "Пожалуйста, укажите название или описание товара.",
    errInvalidQuantity: "Количество должно быть целым положительным числом.",
    errReachability: "Для нового запроса нужен один подтверждённый канал уведомлений (Telegram или Web Push).",
    errForeignAttachment: "Не удалось подтвердить прикреплённое фото. Загрузите его повторно.",
    errGeneric: "Не удалось отправить запрос. Попробуйте ещё раз.",
  },
};

export function C051InquiryForm({
  locale,
  initialQuery = "",
  initialQuantity = 1,
  attachments = [],
  lostLocalPhotoAccess = false,
  onBack,
  onAttachPhoto,
  onRemovePhoto,
  onSubmit,
  onRouteToRequests,
}: C051InquiryFormProps) {
  const t = C051_COPY[locale];
  const [description, setDescription] = useState(initialQuery);
  const [quantity, setQuantity] = useState(initialQuantity >= 1 ? initialQuantity : 1);
  const [sourceUrl, setSourceUrl] = useState("");
  const [preferences, setPreferences] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [routedOnce, setRoutedOnce] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const mapServerError = (code: string | null | undefined): string => {
    if (code === "missing_description" || code === "invalid_inquiry_description") {
      return t.errMissingDescription;
    }
    if (code === "invalid_quantity") return t.errInvalidQuantity;
    if (code === "reachability_required" || code === "stale_notification_channel") {
      return t.errReachability;
    }
    if (code === "foreign_attachment" || code === "unsupported_attachment_type") {
      return t.errForeignAttachment;
    }
    return t.errGeneric;
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    // Validate strictly at submission, never while drafting.
    const trimmed = description.trim();
    if (trimmed.length === 0) {
      setSubmitError(t.errMissingDescription);
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      setSubmitError(t.errInvalidQuantity);
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const result = await onSubmit({
        description: trimmed,
        quantity,
        sourceUrl: sourceUrl.trim(),
        preferences: preferences.trim(),
        attachmentEvidenceIds: attachments.map((a) => a.evidenceId),
      });
      if (!result.ok) {
        setSubmitError(mapServerError(result.errorCode));
        return;
      }
      if (!routedOnce) {
        setRoutedOnce(true);
        onRouteToRequests?.(result.nextRoute ?? "/orders?tab=requests");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      data-c051-inquiry-form="true"
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          marginBottom: "12px",
        }}
      >
        <button
          type="button"
          data-c051-action="back"
          aria-label={t.back}
          onClick={onBack}
          style={{
            background: "var(--color-card-surface)",
            color: "var(--color-ink)",
            border: "1px solid var(--color-divider)",
            borderRadius: "10px",
            padding: "8px 12px",
          }}
        >
          {t.back}
        </button>
        <h1>{t.heading}</h1>
      </header>

      <p
        data-c051-notice="true"
        style={{
          background: "var(--color-paper-raised)",
          color: "var(--color-ink-secondary)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "12px",
          marginBottom: "16px",
          fontSize: "14px",
        }}
      >
        {t.notice}
      </p>

      <form onSubmit={handleSubmit} noValidate>
        <div style={{ marginBottom: "14px" }}>
          <label
            htmlFor="c051-description"
            style={{ display: "block", fontWeight: 600, marginBottom: "6px" }}
          >
            {t.descriptionLabel}
          </label>
          <textarea
            id="c051-description"
            data-c051-field="description"
            value={description}
            onChange={(ev) => setDescription(ev.target.value)}
            placeholder={t.descriptionPlaceholder}
            rows={3}
            style={{
              width: "100%",
              background: "var(--color-paper-raised)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "10px 12px",
              boxSizing: "border-box",
            }}
          />
        </div>

        <div style={{ marginBottom: "14px" }}>
          <span style={{ display: "block", fontWeight: 600, marginBottom: "6px" }}>
            {t.quantityLabel}
          </span>
          <div
            data-c051-stepper="true"
            style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}
          >
            <button
              type="button"
              data-c051-action="qty-dec"
              aria-label={t.decreaseQty}
              disabled={quantity <= 1}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              style={{
                minWidth: "44px",
                minHeight: "44px",
                background: "var(--color-card-surface)",
                color: "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
              }}
            >
              −
            </button>
            <span data-c051-qty-value="true" style={{ fontWeight: 600, minWidth: "24px", textAlign: "center" }}>
              {quantity}
            </span>
            <button
              type="button"
              data-c051-action="qty-inc"
              aria-label={t.increaseQty}
              onClick={() => setQuantity((q) => Math.min(1000, q + 1))}
              style={{
                minWidth: "44px",
                minHeight: "44px",
                background: "var(--color-card-surface)",
                color: "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
              }}
            >
              +
            </button>
          </div>
        </div>

        <div style={{ marginBottom: "14px" }}>
          <span style={{ display: "block", fontWeight: 600, marginBottom: "6px" }}>
            {t.photoLabel}
          </span>
          <button
            type="button"
            data-c051-action="attach-photo"
            onClick={onAttachPhoto}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 14px",
            }}
          >
            {t.attachPhoto}
          </button>

          {lostLocalPhotoAccess ? (
            <p
              data-c051-lost-photo="true"
              style={{
                background: "var(--color-gold-soft)",
                color: "var(--color-gold-ink)",
                borderRadius: "8px",
                padding: "8px 10px",
                fontSize: "13px",
                marginTop: "8px",
              }}
            >
              {t.lostPhotoNote}
            </p>
          ) : null}

          {attachments.length > 0 ? (
            <ul
              data-c051-attachments="true"
              style={{ listStyle: "none", padding: 0, margin: "8px 0 0", display: "flex", flexWrap: "wrap", gap: "8px" }}
            >
              {attachments.map((photo) => (
                <li
                  key={photo.evidenceId}
                  data-c051-attachment={photo.evidenceId}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "var(--color-paper-raised)",
                    border: "1px solid var(--color-divider)",
                    borderRadius: "8px",
                    padding: "4px 8px",
                    fontSize: "13px",
                  }}
                >
                  <span>{photo.label}</span>
                  <button
                    type="button"
                    data-c051-remove-attachment={photo.evidenceId}
                    aria-label={`${t.removePhoto} ${photo.label}`}
                    onClick={() => onRemovePhoto?.(photo.evidenceId)}
                    style={{
                      background: "transparent",
                      color: "var(--color-ink-secondary)",
                      border: "none",
                      cursor: "pointer",
                    }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div style={{ marginBottom: "14px" }}>
          <label
            htmlFor="c051-source-url"
            style={{ display: "block", fontWeight: 600, marginBottom: "6px" }}
          >
            {t.sourceUrlLabel}
          </label>
          <input
            id="c051-source-url"
            type="url"
            data-c051-field="source-url"
            value={sourceUrl}
            onChange={(ev) => setSourceUrl(ev.target.value)}
            placeholder={t.sourceUrlPlaceholder}
            style={{
              width: "100%",
              background: "var(--color-paper-raised)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "10px 12px",
              boxSizing: "border-box",
            }}
          />
        </div>

        <div style={{ marginBottom: "16px" }}>
          <label
            htmlFor="c051-preferences"
            style={{ display: "block", fontWeight: 600, marginBottom: "6px" }}
          >
            {t.preferencesLabel}
          </label>
          <input
            id="c051-preferences"
            type="text"
            data-c051-field="preferences"
            value={preferences}
            onChange={(ev) => setPreferences(ev.target.value)}
            placeholder={t.preferencesPlaceholder}
            style={{
              width: "100%",
              background: "var(--color-paper-raised)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "10px 12px",
              boxSizing: "border-box",
            }}
          />
        </div>

        {submitError !== null ? (
          <p
            role="alert"
            data-c051-error="true"
            style={{
              background: "var(--color-gold-soft)",
              color: "var(--color-gold-ink)",
              borderRadius: "10px",
              padding: "10px 12px",
              marginBottom: "14px",
              fontSize: "14px",
            }}
          >
            {submitError}
          </p>
        ) : null}

        <button
          type="submit"
          data-c051-action="submit"
          disabled={submitting}
          style={{
            width: "100%",
            minHeight: "48px",
            background: "var(--color-cinnabar-dark)",
            color: "var(--color-paper-raised)",
            border: "none",
            borderRadius: "12px",
            fontWeight: 600,
          }}
        >
          {submitting ? t.submittingCta : t.submitCta}
        </button>
      </form>
    </section>
  );
}
