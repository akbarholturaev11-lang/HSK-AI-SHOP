// PLAN S08.02a and S08.02b: the buyer of a China order sees what came, what is
// left and why a receipt was not accepted.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { C07ManualPayment } from "../src/payments/C07ManualPayment";
import { PaymentPart, reviewedPaymentSchema } from "../src/payments/ReviewedCustomerPayment";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const instruction = { receivingMethodId: "verified", receivingRevision: 2, methodLabel: "Bank", recipientName: "Seller", accountMasked: "9999888877773141",
  referenceCode: "HSK-1", amountDueTjsMinor: 3500, currency: "TJS" as const, expiresAt: "30 декабря 2026 г. в 13:04" };

describe("a payment that came in part", () => {
  it("shows the part, asks only for the rest and reads the account in fours", () => {
    const part = (lang: "tj" | "ru") => <PaymentPart lang={lang} received={10000} remaining={3500} />;
    expect(text(renderToStaticMarkup(part("tj")))).toBe("Гирифта шуд 100 TJS аз 135 TJS");
    expect(renderToStaticMarkup(part("ru"))).toContain("width:74%");
    const card = renderToStaticMarkup(<C07ManualPayment locale="ru" orderId="o" orderRef="HSK-1" p4GateAvailable instruction={instruction} progress={part("ru")} />);
    expect(text(card)).toContain("К оплате 35 TJS До 30 декабря 2026 г. в 13:04 Получено 100 TJS из 135 TJS");
    expect(card).toContain("9999 8888 7777 3141");
    // Nothing technical reaches the buyer.
    expect(text(card)).not.toMatch(/P4|Версия|реквизитов: r|приватн/);
  });

  it("says why a receipt was refused and asks for another one", () => {
    const card = renderToStaticMarkup(<C07ManualPayment locale="tj" orderId="o" orderRef="HSK-1" p4GateAvailable={false} instruction={null}
      uploadedReceiptStatus="rejected" refusedText="Акси расид хонда намешавад." allowExistingReceipt showUnavailableGate={false} />);
    expect(card).toContain('data-c07-receipt-status="rejected"');
    expect(text(card)).toBe("Расид қабул нашуд Акси расид хонда намешавад. Расидро фиристед");
  });

  it("reads the Shop's answer with and without an account, and never a part of nothing", () => {
    const partial = { received_minor: 5000, remaining_minor: 3100, receipt_waits: false, pay_to: null };
    const answer = { state: "review", can_submit_receipt: true, partial };
    const pay_to = { bank_name: "Bank", recipient_name: "Seller", account_or_card: "9999 8888", receiving_version: 2, expires_at: "2027-01-01T00:00:00.000Z" };
    expect(reviewedPaymentSchema.parse(answer)).toEqual(answer);
    expect(reviewedPaymentSchema.parse({ ...answer, refused: { tj: "а", ru: "б" }, partial: { ...partial, pay_to } })).toMatchObject({ partial: { pay_to }, refused: { ru: "б" } });
    expect(reviewedPaymentSchema.safeParse({ ...answer, partial: { ...partial, received_minor: 0 } }).success).toBe(false);
  });
});
