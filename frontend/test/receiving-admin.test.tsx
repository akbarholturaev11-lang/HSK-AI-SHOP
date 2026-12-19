// Step 10.6. A06.5 Receiving methods admin UI tests (TJ/RU only, no secrets).
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  A065ReceivingMethods,
  RECEIVING_COPY,
  validateReceivingForm,
} from "../src/admin/receiving";

describe("Step 10.6 A06.5 receiving methods admin UI", () => {
  it("renders TJ and RU copy with no Uzbek characters and warns when no active method exists", () => {
    const htmlTj = renderToString(
      <A065ReceivingMethods
        lang="tj"
        methods={[]}
        onCreate={async () => {}}
        onToggleActive={async () => {}}
      />,
    );
    expect(htmlTj).toContain(RECEIVING_COPY.tj.title);
    expect(htmlTj).toContain(RECEIVING_COPY.tj.noActiveWarning);
    expect(htmlTj).not.toMatch(/[oO]ʻ|[gG]ʻ|ў/);

    const htmlRu = renderToString(
      <A065ReceivingMethods
        lang="ru"
        methods={[
          {
            id: "rm_001",
            bank_name: "Alif Bank",
            recipient_name: "HSK AI Merchant",
            account_or_card: "5058 2700 0000 1111",
            qr_evidence_ref: null,
            active: true,
            verified: true,
            version: 2,
            revision: 2,
          },
        ]}
        onCreate={async () => {}}
        onToggleActive={async () => {}}
      />,
    );
    expect(htmlRu).toContain(RECEIVING_COPY.ru.title);
    expect(htmlRu).toContain("Alif Bank");
    expect(htmlRu).toContain("v2");
    expect(htmlRu).not.toContain(RECEIVING_COPY.ru.noActiveWarning);
  });

  it("blocks missing fields and any PIN/CVV/password in receiving form validation", () => {
    expect(
      validateReceivingForm(
        { bankName: "", recipientName: "A", accountOrCard: "12", active: true },
        "ru",
      ),
    ).toBe(RECEIVING_COPY.ru.errRequired);

    expect(
      validateReceivingForm(
        {
          bankName: "Alif Bank",
          recipientName: "Merchant",
          accountOrCard: "5058 2700 1111 CVV 123",
          active: true,
        },
        "tj",
      ),
    ).toBe(RECEIVING_COPY.tj.errForbiddenSecret);

    expect(
      validateReceivingForm(
        {
          bankName: "Alif Bank",
          recipientName: "HSK AI Merchant",
          accountOrCard: "5058 2700 0000 1111",
          active: true,
        },
        "ru",
      ),
    ).toBeNull();
  });
});
