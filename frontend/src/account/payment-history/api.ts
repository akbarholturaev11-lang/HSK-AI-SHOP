import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const row = z.object({
  id, amount_minor: z.number().int().positive(), currency: z.enum(["TJS", "CNY", "USD"]), occurred_at: z.iso.datetime(),
  order_ref: z.string().regex(/^HSK-[A-Z0-9-]{4,28}$/),
});
export const historyItemSchema = z.discriminatedUnion("kind", [
  row.extend({ kind: z.literal("payment"), status: z.enum(["exact", "partial_shortfall", "excess_overpaid", "late_preserved"]) }).strict(),
  row.extend({ kind: z.literal("refund"), status: z.literal("verified_refund") }).strict(),
]);
const cursorSchema = z.object({ before_at: z.iso.datetime(), before_id: id }).strict();
export const paymentHistorySchema = z.object({
  scope: z.literal("verified_shop_only"), items: z.array(historyItemSchema).max(20), next: cursorSchema.nullable(),
}).strict();
export type HistoryPage = z.infer<typeof paymentHistorySchema>;
export type HistoryTransaction = z.infer<typeof historyItemSchema>;
export type PaymentHistoryFilter = "all" | "payments" | "refunds";
export type HistoryCursor = z.infer<typeof cursorSchema>;
export const defaultPaymentFetch: typeof fetch = (...args) => fetch(...args);

export async function readPaymentHistory(filter: PaymentHistoryFilter, cursor: HistoryCursor | null = null,
  signal?: AbortSignal, fetcher: typeof fetch = defaultPaymentFetch): Promise<HistoryPage> {
  const params = new URLSearchParams({ filter });
  if (cursor) {
    params.set("before_at", cursor.before_at);
    params.set("before_id", cursor.before_id);
  }
  const response = await fetcher(`/api/v1/customer/payment-history?${params.toString()}`, {
    credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error("payment_history_unavailable");
  return paymentHistorySchema.parse(await response.json());
}
