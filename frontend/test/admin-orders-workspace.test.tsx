import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminQueueItem } from "@hsk-ai-shop/shared";
import { AdminOrdersWorkspace, matchesOwnerJob, UnavailableAdminOperations } from "../src/admin/AdminOrdersWorkspace";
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
  });

  it("does not treat an unset cargo data source or a filtered result as an empty verified backlog", () => {
    const html = renderToStaticMarkup(<UnavailableAdminOperations lang="ru" label="Партии" />);
    expect(html).toContain("Подтверждённый источник");
    const filtered = renderToStaticMarkup(<A031ActionQueue lang="ru" items={[]} requestsFiltered customQueue={{ requests: [], has_more: false }} />);
    expect(filtered).toContain("совпадений нет");
    expect(filtered).not.toContain("Открытых запросов пока нет.");
  });
});
