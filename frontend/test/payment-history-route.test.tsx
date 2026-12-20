import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { displayedAmount, PaymentHistoryContent, PaymentHistoryDetail, readPaymentHistory } from "../src/account/payment-history";
import type { HistoryTransaction } from "../src/account/payment-history";

const noop = () => undefined;
const payment: HistoryTransaction = { kind: "payment", status: "partial_shortfall", id: "brt_verified", order_ref: "HSK-SYNTH",
  currency: "TJS", amount_minor: 2900, occurred_at: "2026-12-20T12:00:00.000Z" };
const refund: HistoryTransaction = { ...payment, id: "rfnd_verified", kind: "refund", status: "verified_refund",
  amount_minor: 3200, occurred_at: "2026-11-18T12:00:00.000Z" };
const page = { scope: "verified_shop_only" as const, items: [payment, refund], next: null };

it("shows separate signed payments and refunds and distinct monthly/date groups", () => {
  const ui = renderToString(<PaymentHistoryContent lang="tj" filter="all" onFilter={noop} onMore={noop} onOpen={noop}
    onRetry={noop} state={{ kind: "ready", page, loadingMore: false, moreFailed: false }} />);
  expect(ui).toContain("−29 TJS");
  expect(ui).toContain("+32 TJS");
  expect(ui).toContain("Қисман расид");
  expect(ui).toContain(payment.occurred_at);
  expect(ui).toContain(refund.occurred_at);
  expect(ui.match(/<h2/g)).toHaveLength(2);
  expect(displayedAmount(payment, "ru")).toBe("−29 TJS");
});

it("describes partial funds without claiming completion, keeps reference private, and labels verified refund", () => {
  const render = (transaction: HistoryTransaction) => renderToString(<PaymentHistoryDetail lang="ru" transaction={transaction}
    onBack={noop} onHelp={noop} onOpenOrder={noop} onOpenReturns={noop} />);
  expect(render(payment)).toContain("Получен частично");
  expect(render(payment)).not.toContain("Платёж подтверждён");
  expect(render(payment)).toContain("Не показывается");
  expect(render(refund)).toContain("Средства возвращены");
});

it("shows the Dushanbe date after midnight in both storefront languages", () => {
  const transaction = { ...payment, occurred_at: "2026-12-31T21:36:00.000Z" };
  const render = (lang: "tj" | "ru") => renderToString(<PaymentHistoryDetail lang={lang} transaction={transaction}
    onBack={noop} onHelp={noop} onOpenOrder={noop} onOpenReturns={noop} />);
  expect(render("tj")).toContain("1 январи 2027, соати 02:36 (Душанбе)");
  expect(render("ru")).toMatch(/1 января 2027.*02:36 \(Душанбе\)/);
});

it("validates data, uses private no-store GET, and sends an explicit bound cursor", async () => {
  const cursor = { before_at: payment.occurred_at, before_id: payment.id };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(page)).mockResolvedValueOnce(Response.json({
    ...page, items: [{ ...payment, status: "receipt_uploaded" }],
  }));
  expect(await readPaymentHistory("payments",cursor,undefined,fetcher)).toEqual(page);
  const received = new URL(String(fetcher.mock.calls[0]?.[0]), "https://unit.example");
  expect(received.pathname).toBe("/api/v1/customer/payment-history");
  expect(received.searchParams.get("before_id")).toBe(cursor.before_id);
  expect(received.searchParams.get("before_at")).toBe(cursor.before_at);
  expect(fetcher.mock.calls[0]?.[1]).toEqual({ cache: "no-store", credentials: "same-origin" });
  await expect(readPaymentHistory("all",null,undefined,fetcher)).rejects.toThrow();
});
