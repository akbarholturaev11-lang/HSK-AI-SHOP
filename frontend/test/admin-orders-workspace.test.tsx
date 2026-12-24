import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminQueueItem } from "@hsk-ai-shop/shared";
import { AdminOrdersWorkspace, matchesOwnerJob, UnavailableAdminOperations } from "../src/admin/AdminOrdersWorkspace";
import { OrderRows, orderStage } from "../src/admin/orders/OrderList";
import { A031ActionQueue } from "../src/admin/queue/A031ActionQueue";

describe("A03.1 order operations workspace", () => {
  it("shows the protected queue skeleton without a fabricated order, shipment or amount", () => {
    const html = renderToStaticMarkup(<AdminOrdersWorkspace lang="tj" />);
    expect(html).toContain("Фармоишҳо ва борҳо");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toMatch(/29 TJS|№2048|CN–8942/);
  });

  it("filters only loaded action identifiers, not arbitrary customer evidence", () => {
    const job: AdminQueueItem = {
      action_id: "job:120", job_id: "120", section: "orders", kind: "quote", target_kind: "order",
      target_ref: "AUDIT-001", reason: "blocked", blocker_code: null,
      priority: 1, created_at: "2026-12-19T20:00:00Z", age_seconds: 1,
    };
    expect(matchesOwnerJob(job, " audit-001 ")).toBe(true);
    expect(matchesOwnerJob(job, "120")).toBe(true);
    expect(matchesOwnerJob(job, "quote")).toBe(false);
    expect(matchesOwnerJob(job, "")).toBe(true);
    const refund: AdminQueueItem = { ...job, action_id: "refund:rfn_123", job_id: null, section: "finance", kind: "refund_review",
      target_kind: "refund", target_ref: "rfn_123", order_ref: "HSK-QUEUE-123", case_ref: "rc-1", reason: "refund_pending" };
    expect(matchesOwnerJob(refund, "hsk-queue-123")).toBe(true);
    expect(matchesOwnerJob(refund, "rc-1")).toBe(true);
    expect(matchesOwnerJob(refund, "120")).toBe(false);
  });

  it("does not treat an unset cargo data source or a filtered result as an empty verified backlog", () => {
    const html = renderToStaticMarkup(<UnavailableAdminOperations lang="ru" label="Партии" />);
    expect(html).toContain("Подтверждённый источник");
    const filtered = renderToStaticMarkup(<A031ActionQueue lang="ru" items={[]} requestsFiltered customQueue={{ requests: [], has_more: false }} />);
    expect(filtered).toContain("совпадений нет");
    expect(filtered).not.toContain("Открытых запросов пока нет.");
  });
});

it("links only known typed queue records and preserves exact refs on direct entry", async () => {
  const { ownerQueueRecordPath, ownerQueueRecordRef } = await import("../src/admin/queue-record");
  const { parseStorefrontRoute } = await import("../src/App");
  const refund = ownerQueueRecordPath({ target_kind: "refund", target_ref: "rfnd_QA-123" });
  expect(refund).toBe("/admin/refunds?record=rfnd_QA-123");
  expect(parseStorefrontRoute(refund ?? "")).toMatchObject({ kind: "admin", path: refund });
  expect(ownerQueueRecordPath({ target_kind: "product", target_ref: "prd_QA-123" })).toBe("/admin/products?record=prd_QA-123");
  expect(ownerQueueRecordPath({ target_kind: "offer", target_ref: "p_1" })).toBeUndefined();
  const payment = ownerQueueRecordPath({ target_kind: "payment", target_ref: "HSK-QUEUE-123", kind: "payment_receipt_review", job_id: null });
  expect(payment).toBe("/admin/payments?record=HSK-QUEUE-123");
  expect(parseStorefrontRoute(payment ?? "")).toMatchObject({ kind: "admin", path: payment });
  expect(ownerQueueRecordPath({ target_kind: "payment", target_ref: "p_1", kind: "payment_receipt_review", job_id: "agent-job" })).toBeUndefined();
  expect(ownerQueueRecordPath({ target_kind: "refund", target_ref: "../unrelated" })).toBeUndefined();
  const order = ownerQueueRecordPath({ target_kind: "order", target_ref: "ord_internal", job_id: "job_source", order_ref: "HSK-QUEUE-123" });
  expect(order).toBe("/admin/quotes?record=HSK-QUEUE-123");
  expect(parseStorefrontRoute(order ?? "")).toMatchObject({ kind: "admin", path: order });
  expect(ownerQueueRecordPath({ target_kind: "order", target_ref: "HSK-UNVERIFIED", job_id: "job_unknown" })).toBeUndefined();
  expect(ownerQueueRecordRef("/admin/refunds?record=x&record=y")).toBeUndefined();
  expect(parseStorefrontRoute("/admin/settings?record=a")).toMatchObject({ path: "/admin/settings" });
});

it("says what each order waits for and opens the section where that is done", () => {
  const base = { order_status: "active", payment_state: "verified_paid", procurement_state: "purchased", logistics_state: "not_started" } as const;
  expect([
    orderStage({ ...base, order_status: "inquiry_submitted" }), orderStage({ ...base, order_status: "quote_ready" }),
    orderStage({ ...base, order_status: "awaiting_payment", payment_state: "awaiting_payment" }),
    orderStage({ ...base, order_status: "awaiting_payment", payment_state: "pending_verification" }),
    orderStage({ ...base, procurement_state: "ready_to_purchase" }), orderStage(base), orderStage({ ...base, logistics_state: "in_transit" }),
    orderStage({ ...base, logistics_state: "ready_for_collection" }), orderStage({ ...base, logistics_state: "exception" }),
    orderStage({ ...base, order_status: "cancelled", payment_state: "refund_pending" }), orderStage({ ...base, order_status: "completed" }),
  ]).toEqual(["quote", "decision", "payment", "payment_review", "purchase", "cargo", "transit", "handover", "problem", "refund", "completed"]);
  const html = renderToStaticMarkup(<OrderRows orders={[{ ...base, order_ref: "HSK-LIST-1", label: "Китоб", quantity: 2, total_tjs_minor: 2900, created_at: "2026-12-19T20:00:00Z",
    order_status: "inquiry_submitted" }]} />);
  expect(html).toContain('href="/admin/quotes?record=HSK-LIST-1"');
  expect(html).toContain("29 TJS");
});
