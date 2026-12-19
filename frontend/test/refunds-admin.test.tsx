// Step 12.4. A06.3 Refund payout admin UI tests (TJ/RU, destination review warning, secret guard).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  A063RefundPayouts,
  REFUND_ADMIN_COPY,
  validateTransferEvidence,
  type RefundPayoutQueueItem,
} from "../src/admin/refunds";

const SAMPLE_ITEMS: RefundPayoutQueueItem[] = [
  {
    intentId: "rfnd_1",
    caseId: "cs_salam_01",
    entitlementSource: "salam_12_2",
    amountMinor: 7000,
    disputedHeldMinor: 0,
    currency: "TJS",
    destinationId: "rdst_1",
    destinationVersion: 2,
    destinationRevision: 1,
    bankName: "Alif Bank",
    maskedDestination: "************4444",
    destinationReviewStatus: "pending_review",
    intentStatus: "approved_pending",
    intentRevision: 1,
  },
];

describe("Step 12.4 — A06.3 Refund payout UI", () => {
  it("renders approval != payout note and changed-destination warning in TJ and RU without Uzbek chars", () => {
    const uzbekRe = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;
    for (const lang of ["tj", "ru"] as const) {
      const html = renderToStaticMarkup(
        <A063RefundPayouts
          lang={lang}
          items={SAMPLE_ITEMS}
          onApproveDestination={vi.fn()}
          onInitiateTransfer={vi.fn()}
          onConfirmTransfer={vi.fn()}
        />,
      );
      expect(html).toContain(REFUND_ADMIN_COPY[lang].approvalNotPayoutNote);
      expect(html).toContain(REFUND_ADMIN_COPY[lang].changedDestWarning);
      expect(html).toContain("************4444");
      expect(uzbekRe.test(html)).toBe(false);
    }
  });

  it("rejects empty evidence and forbidden secret keywords (PIN/CVV/OTP)", () => {
    expect(validateTransferEvidence("", "ru")).toBe(REFUND_ADMIN_COPY.ru.errEvidenceRequired);
    expect(validateTransferEvidence("tx-123 CVV 999", "tj")).toBe(
      REFUND_ADMIN_COPY.tj.errForbiddenSecret,
    );
    expect(validateTransferEvidence("bank-tx-2026-001", "ru")).toBeNull();
  });
});
