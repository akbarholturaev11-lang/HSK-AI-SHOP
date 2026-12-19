// Step 12.4. A06.3 Owner-only refund payout panel (PLAN S08.03a).
import { useState, type FormEvent } from "react";
import { Button } from "../../ui/Button";
import { BlockMessage } from "../../ui/Card";
import { REFUND_ADMIN_COPY, type RefundAdminLang } from "./copy";

export interface RefundPayoutQueueItem {
  intentId: string;
  caseId: string;
  entitlementSource: "salam_12_2" | "agency_12_3";
  amountMinor: number;
  disputedHeldMinor: number;
  currency: string;
  destinationId: string;
  destinationVersion: number;
  destinationRevision: number;
  bankName: string;
  maskedDestination: string;
  destinationReviewStatus: "pending_review" | "approved" | "rejected";
  intentStatus:
    | "approved_pending"
    | "transfer_in_progress"
    | "unknown_reconciling"
    | "verified_refund"
    | "failed";
  intentRevision: number;
}

export interface A063RefundPayoutsProps {
  lang: RefundAdminLang;
  items: readonly RefundPayoutQueueItem[];
  onApproveDestination: (destinationId: string, expectedRevision: number) => Promise<void>;
  onInitiateTransfer: (
    intentId: string,
    expectedRevision: number,
    destinationVersion: number,
  ) => Promise<void>;
  onConfirmTransfer: (
    intentId: string,
    expectedRevision: number,
    transferEvidenceRef: string,
    obligationsEnded: boolean,
  ) => Promise<void>;
}

const FORBIDDEN_SECRET_RE = /\b(pin|cvv|cvc|otp|password|passcode|secret)\b/i;

export function validateTransferEvidence(evidence: string, lang: RefundAdminLang): string | null {
  const c = REFUND_ADMIN_COPY[lang];
  if (FORBIDDEN_SECRET_RE.test(evidence)) return c.errForbiddenSecret;
  if (evidence.trim().length < 3) return c.errEvidenceRequired;
  return null;
}

export function A063RefundPayouts({
  lang,
  items,
  onApproveDestination,
  onInitiateTransfer,
  onConfirmTransfer,
}: A063RefundPayoutsProps) {
  const c = REFUND_ADMIN_COPY[lang];
  const [evidenceByIntent, setEvidenceByIntent] = useState<Record<string, string>>({});
  const [endedByIntent, setEndedByIntent] = useState<Record<string, boolean>>({});
  const [errByIntent, setErrByIntent] = useState<Record<string, string | null>>({});

  async function handleConfirm(e: FormEvent, item: RefundPayoutQueueItem) {
    e.preventDefault();
    const ev = evidenceByIntent[item.intentId] ?? "";
    const validationErr = validateTransferEvidence(ev, lang);
    if (validationErr) {
      setErrByIntent((prev) => ({ ...prev, [item.intentId]: validationErr }));
      return;
    }
    setErrByIntent((prev) => ({ ...prev, [item.intentId]: null }));
    await onConfirmTransfer(
      item.intentId,
      item.intentRevision,
      ev.trim(),
      endedByIntent[item.intentId] === true,
    );
  }

  function statusLabel(status: RefundPayoutQueueItem["intentStatus"]): string {
    switch (status) {
      case "approved_pending":
        return c.intentApprovedPending;
      case "transfer_in_progress":
        return c.intentInProgress;
      case "unknown_reconciling":
        return c.intentUnknown;
      case "verified_refund":
        return c.intentVerified;
      case "failed":
        return c.intentFailed;
    }
  }

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-lg font-semibold text-ink">{c.title}</h2>
        <p className="text-sm text-muted">{c.subtitle}</p>
        <p className="mt-1 text-xs text-muted">{c.approvalNotPayoutNote}</p>
      </header>

      {items.length === 0 ? (
        <BlockMessage text={c.empty} />
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const destNeedsReview = item.destinationReviewStatus !== "approved";
            const canInitiate =
              !destNeedsReview &&
              (item.intentStatus === "approved_pending" || item.intentStatus === "failed");
            const canConfirm =
              !destNeedsReview &&
              (item.intentStatus === "transfer_in_progress" ||
                item.intentStatus === "unknown_reconciling");

            return (
              <li
                key={item.intentId}
                className="rounded-lg border border-border bg-surface p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-medium text-ink">
                    {item.caseId} ·{" "}
                    {item.entitlementSource === "salam_12_2" ? c.sourceSalam : c.sourceAgency}
                  </div>
                  <span className="text-xs font-medium text-muted">
                    {statusLabel(item.intentStatus)}
                  </span>
                </div>

                <div className="text-sm text-ink">
                  {c.undisputedLabel}: <strong>{(item.amountMinor / 100).toFixed(2)} {item.currency}</strong>
                  {item.disputedHeldMinor > 0 ? (
                    <span className="ml-3 text-muted">
                      {c.disputedHeldLabel}: {(item.disputedHeldMinor / 100).toFixed(2)} {item.currency}
                    </span>
                  ) : null}
                </div>

                <div className="text-xs text-muted">
                  {c.destinationLabel}: {item.bankName} · {item.maskedDestination} ({c.versionPrefix}
                  {item.destinationVersion}) —{" "}
                  {item.destinationReviewStatus === "approved"
                    ? c.statusApprovedDest
                    : item.destinationReviewStatus === "rejected"
                      ? c.statusRejectedDest
                      : c.statusPendingReview}
                </div>

                {destNeedsReview ? (
                  <BlockMessage
                    text={c.changedDestWarning}
                    action={
                      <Button
                        type="button"
                        onClick={() =>
                          onApproveDestination(item.destinationId, item.destinationRevision)
                        }
                      >
                        {c.btnApproveDest}
                      </Button>
                    }
                  />
                ) : null}

                {canInitiate ? (
                  <Button
                    type="button"
                    onClick={() =>
                      onInitiateTransfer(
                        item.intentId,
                        item.intentRevision,
                        item.destinationVersion,
                      )
                    }
                  >
                    {c.btnInitiate}
                  </Button>
                ) : null}

                {canConfirm ? (
                  <form onSubmit={(e) => handleConfirm(e, item)} className="space-y-2">
                    <input
                      type="text"
                      value={evidenceByIntent[item.intentId] ?? ""}
                      onChange={(e) =>
                        setEvidenceByIntent((prev) => ({
                          ...prev,
                          [item.intentId]: e.target.value,
                        }))
                      }
                      placeholder={c.evidencePlaceholder}
                      className="w-full rounded border border-border bg-bg px-3 py-2 text-sm text-ink"
                    />
                    <label className="flex items-center gap-2 text-xs text-muted">
                      <input
                        type="checkbox"
                        checked={endedByIntent[item.intentId] === true}
                        onChange={(e) =>
                          setEndedByIntent((prev) => ({
                            ...prev,
                            [item.intentId]: e.target.checked,
                          }))
                        }
                      />
                      {c.obligationsEndedLabel}
                    </label>
                    {errByIntent[item.intentId] ? (
                      <p className="text-xs text-danger">{errByIntent[item.intentId]}</p>
                    ) : null}
                    <Button type="submit">{c.btnConfirm}</Button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
