// Step 9.7: C07.1 / C07.2 / C07.3 Manual payment instructions, private
// receipt upload bound to existing intent & receiving revision, and pending
// review confirmation (PLAN S08.01a).
//
// - Shows verified payment instructions ONLY when P4 gate is available; shows
//   zero account details when unavailable.
// - Uploading a receipt creates a pending_review record, never instant payment
//   recognition.
// - Losing Push / notification channel NEVER blocks uploading an existing receipt.
// - Strictly TJ first, RU second copy. Zero Uzbek chars. Approved G0-07 tokens.
import type { Lang } from "../locales";

export interface C07VerifiedInstruction {
  receivingMethodId: string;
  receivingRevision: number;
  methodLabel: string;
  recipientName: string;
  accountMasked: string;
  referenceCode: string;
  amountDueTjsMinor: number;
  currency: "TJS";
  expiresAt: string;
}

export interface C07ManualPaymentProps {
  locale: Lang;
  orderId: string;
  orderRef: string;
  p4GateAvailable: boolean;
  instruction: C07VerifiedInstruction | null;
  uploadedReceiptStatus?: "none" | "pending_review" | "matched" | "rejected";
  uploadedEvidenceId?: string | null;
  onUploadReceipt?: () => void;
  allowExistingReceipt?: boolean;
  showUnavailableGate?: boolean;
  onOpenHistory?: () => void;
}

const C07_COPY: Record<
  Lang,
  {
    heading: string;
    gateUnavailableTitle: string;
    gateUnavailableDesc: string;
    methodLabel: string;
    recipientLabel: string;
    accountLabel: string;
    referenceLabel: string;
    amountLabel: string;
    deadlineLabel: string;
    revisionLabel: string;
    uploadCta: string;
    uploadHint: string;
    pendingReviewBadge: string;
    pendingReviewDesc: string;
    matchedBadge: string;
    rejectedBadge: string;
    openHistoryCta: string;
  }
> = {
  tj: {
    heading: "Пардохт ва боргузории расид",
    gateUnavailableTitle: "Дастурҳои пардохт ҳоло дастрас нестанд",
    gateUnavailableDesc: "Маълумоти пардохт танҳо пас аз тасдиқи шартҳои фаъоли P4 нишон дода мешавад.",
    methodLabel: "Усули қабул",
    recipientLabel: "Қабулкунанда",
    accountLabel: "Ҳисоб / корт",
    referenceLabel: "Рамзи таъинот",
    amountLabel: "Маблағи пардохт",
    deadlineLabel: "Мӯҳлат то",
    revisionLabel: "Нусхаи реквизит",
    uploadCta: "Боргузории расиди шахсӣ",
    uploadHint: "Расид ба таври махфӣ боргузорӣ мешавад ва танҳо пас аз санҷиши воқеӣ тасдиқ мегардад.",
    pendingReviewBadge: "Дар баррасӣ (пардохт ҳоло эътироф нашудааст)",
    pendingReviewDesc: "Расиди шумо қабул шуд ва барои санҷиши соҳиби мағоза ирсол гардид.",
    matchedBadge: "Пардохт тасдиқ шуд",
    rejectedBadge: "Расид рад шуд — лутфан расиди дурустро бор кунед",
    openHistoryCta: "Таърихи пардохтҳо",
  },
  ru: {
    heading: "Оплата и загрузка квитанции",
    gateUnavailableTitle: "Платёжные инструкции сейчас недоступны",
    gateUnavailableDesc: "Реквизиты для оплаты отображаются только при активном и подтверждённом шлюзе P4.",
    methodLabel: "Способ приёма",
    recipientLabel: "Получатель",
    accountLabel: "Счёт / карта",
    referenceLabel: "Назначение платежа",
    amountLabel: "Сумма к оплате",
    deadlineLabel: "Срок оплаты до",
    revisionLabel: "Версия реквизитов",
    uploadCta: "Загрузить приватную квитанцию",
    uploadHint: "Квитанция хранится приватно; сама загрузка не означает подтверждение оплаты до проверки.",
    pendingReviewBadge: "На проверке (оплата ещё не зачислена)",
    pendingReviewDesc: "Квитанция получена и передана владельцу магазина на сверку.",
    matchedBadge: "Оплата подтверждена",
    rejectedBadge: "Квитанция отклонена — загрузите корректный документ",
    openHistoryCta: "История платежей",
  },
};

function formatTjs(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function C07ManualPayment({
  locale,
  orderId,
  orderRef,
  p4GateAvailable,
  instruction,
  uploadedReceiptStatus = "none",
  uploadedEvidenceId = null,
  onUploadReceipt,
  allowExistingReceipt = false,
  showUnavailableGate = true,
  onOpenHistory,
}: C07ManualPaymentProps) {
  const t = C07_COPY[locale];
  const hasVerifiedInstruction = p4GateAvailable && instruction !== null;

  return (
    <section
      data-c07-manual-payment={orderId}
      className="shop-desktop-payment"
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h1>{t.heading}</h1>
      <p style={{ fontSize: "13px", color: "var(--color-ink-secondary)" }}>{orderRef}</p>

      {/* C07.1: Show verified instructions ONLY when P4 gate is available */}
      {!hasVerifiedInstruction ? (showUnavailableGate ?
        <div
          data-c07-gate-unavailable="true"
          style={{
            background: "var(--color-gold-soft)",
            color: "var(--color-gold-ink)",
            borderRadius: "12px",
            padding: "14px",
            marginBottom: "14px",
          }}
        >
          <strong>{t.gateUnavailableTitle}</strong>
          <p style={{ margin: "6px 0 0", fontSize: "13px" }}>{t.gateUnavailableDesc}</p>
        </div> : null
      ) : (
        <div
          data-c07-instructions="true"
          data-c07-receiving-revision={instruction.receivingRevision}
          style={{
            background: "var(--color-paper-raised)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "14px",
            marginBottom: "14px",
            display: "grid",
            gap: "6px",
            fontSize: "14px",
          }}
        >
          <div>{`${t.methodLabel}: ${instruction.methodLabel}`}</div>
          <div>{`${t.recipientLabel}: ${instruction.recipientName}`}</div>
          <div data-c07-account="true">{`${t.accountLabel}: ${instruction.accountMasked}`}</div>
          <div data-c07-reference="true">{`${t.referenceLabel}: ${instruction.referenceCode}`}</div>
          <div style={{ fontWeight: 600 }}>
            {`${t.amountLabel}: ${formatTjs(instruction.amountDueTjsMinor)}`}
          </div>
          <div style={{ fontSize: "13px", color: "var(--color-ink-secondary)" }}>
            {`${t.deadlineLabel}: ${instruction.expiresAt}`} ·{" "}
            {`${t.revisionLabel}: r${instruction.receivingRevision}`}
          </div>
        </div>
      )}

      {/* C07.3: Receipt review status (never instant payment recognition) */}
      {uploadedReceiptStatus !== "none" ? (
        <div
          data-c07-receipt-status={uploadedReceiptStatus}
          style={{
            background:
              uploadedReceiptStatus === "matched"
                ? "var(--color-jade-soft)"
                : "var(--color-gold-soft)",
            color:
              uploadedReceiptStatus === "matched"
                ? "var(--color-jade-ink)"
                : "var(--color-gold-ink)",
            borderRadius: "12px",
            padding: "12px",
            marginBottom: "14px",
            fontSize: "13px",
          }}
        >
          <strong>
            {uploadedReceiptStatus === "pending_review"
              ? t.pendingReviewBadge
              : uploadedReceiptStatus === "matched"
                ? t.matchedBadge
                : t.rejectedBadge}
          </strong>
          {uploadedReceiptStatus === "pending_review" ? (
            <p style={{ margin: "6px 0 0" }}>{t.pendingReviewDesc}</p>
          ) : null}
          {uploadedEvidenceId ? (
            <div data-c07-evidence-id={uploadedEvidenceId} style={{ marginTop: "4px" }}>
              {uploadedEvidenceId}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* C07.2: Private receipt upload — available whenever an existing order has verified instructions */}
      <div className="shop-payment-actions" style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
        {(hasVerifiedInstruction || allowExistingReceipt) ? (
          <button
            type="button"
            data-c07-action="upload-receipt"
            onClick={onUploadReceipt}
            style={{
              background: "var(--color-cinnabar-dark)",
              color: "var(--color-paper-raised)",
              border: "none",
              borderRadius: "12px",
              padding: "10px 16px",
              fontWeight: 600,
            }}
          >
            {t.uploadCta}
          </button>
        ) : null}

        {onOpenHistory ? (
          <button
            type="button"
            data-c07-action="open-history"
            onClick={onOpenHistory}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "10px 16px",
              fontWeight: 600,
            }}
          >
            {t.openHistoryCta}
          </button>
        ) : null}
      </div>

      {hasVerifiedInstruction ? (
        <p style={{ fontSize: "12px", color: "var(--color-ink-secondary)", marginTop: "10px" }}>
          {t.uploadHint}
        </p>
      ) : null}
    </section>
  );
}
