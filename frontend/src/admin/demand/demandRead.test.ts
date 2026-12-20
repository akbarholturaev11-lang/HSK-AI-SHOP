import { expect, it } from "vitest";
import { demandReadPath, demandReadSchema, demandWindow } from "./demandRead";

it("uses bounded UTC calendar windows and disables unverified stockout inference", () => {
  const date = new Date("2026-01-02T01:03:58Z");
  expect(demandWindow("today", date)).toEqual({
    periodStart: "2026-01-02T00:00:00.000Z", periodEnd: "2026-01-03T00:00:00.000Z",
  });
  expect(demandWindow("week", date).periodStart).toBe("2025-12-27T00:00:00.000Z");
  expect(demandWindow("month", date).periodStart).toBe("2026-01-01T00:00:00.000Z");
  const url = new URL(demandReadPath(demandWindow("month", date)), "http://localhost");
  expect(url.pathname).toBe("/api/v1/owner/recommendations/demand");
  expect(url.searchParams.get("searchSourceStatus")).toBe("unavailable");
  expect(url.searchParams.has("sourceRef")).toBe(false);
});

it("rejects missing or malformed owner demand counts instead of displaying zero; ignores private/unused properties", () => {
  const value = {
    ...demandWindow("today", new Date("2026-01-02T00:00:00Z")),
    funnel: { visits: 4, productViews: 4, qrScans: 2, externalClicks: 14, requestsCreated: 2, quotesIssued: 1, checkoutStarted: 0, fundsReceived: 0, verifiedSales: 0, fulfilled: 0, refunded: 0 },
    products: [{ productId: "fixture-product", views: 4, externalClicks: 14, requestsCreated: 2, verifiedSales: 0, signalTier: "strong_intent", ignored: "internal" }],
    abandonmentReasons: { unrelated: 7 },
  };
  const clean = demandReadSchema.parse(value);
  expect(clean.funnel.verifiedSales).toBe(0);
  expect(clean.funnel.externalClicks).toBe(14);
  expect(clean.products[0]).not.toHaveProperty("ignored");
  expect(clean).not.toHaveProperty("abandonmentReasons");
  expect(demandReadSchema.safeParse({ ...value, funnel: { ...value.funnel, verifiedSales: -1 } }).success).toBe(false);
  expect(demandReadSchema.safeParse({ ...value, funnel: { ...value.funnel, verifiedSales: undefined } }).success).toBe(false);
});
