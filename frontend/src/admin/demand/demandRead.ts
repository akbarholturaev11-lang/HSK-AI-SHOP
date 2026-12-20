import { z } from "zod";

const count = z.number().int().nonnegative();
export const demandReadSchema = z.object({
  periodStart: z.iso.datetime(),
  periodEnd: z.iso.datetime(),
  funnel: z.object({
    visits: count,
    productViews: count,
    qrScans: count,
    externalClicks: count,
    requestsCreated: count,
    quotesIssued: count,
    checkoutStarted: count,
    fundsReceived: count,
    verifiedSales: count,
    fulfilled: count,
    refunded: count,
  }),
  products: z.array(z.object({
    productId: z.string().min(1).max(160),
    views: count,
    externalClicks: count,
    requestsCreated: count,
    verifiedSales: count,
    signalTier: z.enum(["weak_single_view", "intermediate_repeated_interest", "strong_intent", "observed_demand"]),
  })).max(20),
});
export type DemandRead = z.infer<typeof demandReadSchema>;
export const periods = ["today", "week", "month"] as const;
export type DemandPeriod = typeof periods[number];

/** UTC calendar windows match the existing owner finance dashboard; end is exclusive. */
export function demandWindow(period: DemandPeriod, now: Date) {
  const y = now.getUTCFullYear(), m = now.getUTCMonth(), d = now.getUTCDate();
  return {
    periodStart: new Date(Date.UTC(y, m, period === "month" ? 1 : period === "week" ? d - 6 : d)).toISOString(),
    periodEnd: new Date(Date.UTC(y, m, d + 1)).toISOString(),
  };
}
export function demandReadPath(scope: ReturnType<typeof demandWindow>) {
  return "/api/v1/owner/recommendations/demand?" + new URLSearchParams({ ...scope, searchSourceStatus: "unavailable" });
}
