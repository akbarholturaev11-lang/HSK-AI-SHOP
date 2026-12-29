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
// One look with the approved C07.3 result: a mark, one large sum, plain rows,
// one full-width action.
import { useState, type ReactNode } from "react";
import type { Lang } from "../locales";
import { Button } from "../ui";
import { PaymentCard, PaymentRow, PaymentState, PaymentSum } from "./PaymentParts";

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
  /** Why the last receipt was refused, in the buyer's language. */
  refusedText?: string | undefined;
  onUploadReceipt?: (() => void) | undefined;
  allowExistingReceipt?: boolean;
  showUnavailableGate?: boolean;
  /** What has already come. */
  progress?: ReactNode;
  onCopyAccount?: (() => void) | undefined;
  accountCopied?: boolean;
  pending?: boolean;
}

const C07_COPY = {
  tj: {
    heading: "Пардохт",
    amount: "Барои пардохт",
    until: "То",
    method: "Бонк",
    recipient: "Қабулкунанда",
    account: "Ҳисоб / корт",
    reference: "Шарҳ",
    copy: "Нусха",
    copied: "Нусха шуд",
    upload: "Расидро фиристед",
    how: "Аввал пулро гузаронед, баъд расидро фиристед.",
    gate: "Реквизитҳо ҳоло дастрас нестанд",
    gateText: "Пул нафиристед. Агар аллакай фиристода бошед, расидро фиристед.",
    pending: "Расид дар санҷиш",
    pendingText: "Пулро дар бонк месанҷем. Дубора пардохт накунед.",
    matched: "Пардохт тасдиқ шуд",
    matchedText: "Маблағ ба суратҳисоб ворид шуд.",
    rejected: "Расид қабул нашуд",
  },
  ru: {
    heading: "Оплата",
    amount: "К оплате",
    until: "До",
    method: "Банк",
    recipient: "Получатель",
    account: "Счёт / карта",
    reference: "Комментарий",
    copy: "Копировать",
    copied: "Скопировано",
    upload: "Отправить чек",
    how: "Сначала переведите деньги, затем отправьте чек.",
    gate: "Реквизиты сейчас недоступны",
    gateText: "Не переводите деньги. Если уже перевели, отправьте чек.",
    pending: "Чек на проверке",
    pendingText: "Проверяем деньги в банке. Не платите повторно.",
    matched: "Платёж подтверждён",
    matchedText: "Деньги поступили на счёт.",
    rejected: "Чек не принят",
  },
} as const;

// A card number is read in fours; anything else stays as the bank wrote it.
const inFours = (account: string) => {
  const digits = account.replace(/\s/g, "");
  return /^\d{12,24}$/.test(digits) ? digits.replace(/(\d{4})(?=\d)/g, "$1 ") : account;
};

export function C07ManualPayment({
  locale,
  orderId,
  p4GateAvailable,
  instruction,
  uploadedReceiptStatus = "none",
  refusedText,
  onUploadReceipt,
  allowExistingReceipt = false,
  showUnavailableGate = true,
  progress,
  onCopyAccount,
  accountCopied = false,
  pending = false,
}: C07ManualPaymentProps) {
  const t = C07_COPY[locale];
  const shown = p4GateAvailable ? instruction : null;
  const [referenceCopied, setReferenceCopied] = useState(false);
  const status = { data: { "data-c07-receipt-status": uploadedReceiptStatus } };

  return <section data-c07-manual-payment={orderId} className="shop-desktop-payment space-y-6" aria-label={t.heading}>
    {/* C07.3: Receipt review status (never instant payment recognition) */}
    {uploadedReceiptStatus === "pending_review" ? <PaymentState mark="clock" title={t.pending} text={t.pendingText} attributes={status.data} />
      : uploadedReceiptStatus === "matched" ? <PaymentState mark="check" tone="jade" title={t.matched} text={t.matchedText} attributes={status.data} />
      : uploadedReceiptStatus === "rejected" ? <PaymentState mark="alert" tone="cinnabar" title={t.rejected} text={refusedText} attributes={status.data} /> : null}

    {!shown && progress}

    {/* C07.1: Show verified instructions ONLY when P4 gate is available */}
    {shown ? <>
      <PaymentSum label={t.amount} minor={shown.amountDueTjsMinor} until={`${t.until} ${shown.expiresAt}`}>{progress}</PaymentSum>
      <PaymentCard attributes={{ "data-c07-instructions": "true", "data-c07-receiving-revision": String(shown.receivingRevision) }}>
        <PaymentRow label={t.method} value={shown.methodLabel} />
        <PaymentRow label={t.recipient} value={shown.recipientName} />
        <PaymentRow label={t.account} value={inFours(shown.accountMasked)} onCopy={onCopyAccount} copied={accountCopied} copyText={accountCopied ? t.copied : t.copy} attributes={{ "data-c07-account": "true" }} />
        <PaymentRow label={t.reference} value={shown.referenceCode} copied={referenceCopied} copyText={referenceCopied ? t.copied : t.copy} attributes={{ "data-c07-reference": "true" }}
          onCopy={() => void navigator.clipboard?.writeText(shown.referenceCode).then(() => setReferenceCopied(true), () => undefined)} />
      </PaymentCard>
    </> : showUnavailableGate && uploadedReceiptStatus === "none" ? <PaymentState mark="alert" title={t.gate} text={t.gateText} attributes={{ "data-c07-gate-unavailable": "true" }} /> : null}

    {/* C07.2: Private receipt upload — available whenever an existing order has verified instructions */}
    {(shown || allowExistingReceipt) && <div className="space-y-3 text-center">
      <Button variant="primary" pending={pending} data-c07-action="upload-receipt" onClick={onUploadReceipt} className="w-full rounded-xl text-base font-semibold">{t.upload}</Button>
      {shown && <p className="text-sm text-ink-secondary">{t.how}</p>}
    </div>}
  </section>;
}
