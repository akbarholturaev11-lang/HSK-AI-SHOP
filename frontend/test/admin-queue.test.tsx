// Step 14.3. A03.1 Owner actionable queue UI tests (TJ/RU, retained failure banner).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { A031ActionQueue, QUEUE_COPY } from "../src/admin/queue";

describe("Step 14.3 — A03.1 Action Queue UI", () => {
  it("renders queued items and retained failure notice in TJ & RU without Uzbek chars", () => {
    const uzbekRe = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;
    for (const lang of ["tj", "ru"] as const) {
      const html = renderToStaticMarkup(
        <A031ActionQueue
          lang={lang}
          items={[
            {
              actionableId: "pay:ord-1",
              category: "payment_confirm",
              urgency: "critical",
              createdAt: "2026-12-19T08:00:00.000Z",
              title: "Order #1",
              domainHandlerId: "payments.reconcile",
              lastFailureReason: "bank_pending",
            },
          ]}
          onExecute={vi.fn()}
        />,
      );
      expect(html).toContain(QUEUE_COPY[lang].title);
      expect(html).toContain("bank_pending");
      expect(uzbekRe.test(html)).toBe(false);
    }
  });
});
