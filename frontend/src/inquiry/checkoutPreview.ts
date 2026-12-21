import { z } from "zod";
import { customerCustomCheckoutSchema, type CustomerCustomCheckout } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../account/customerRead";

export type PreviewResult = { status: "loading" | "unauthorized" | "unavailable" | "error" }
  | { status: "ready"; quote: CustomerCustomCheckout };

const areaSchema = z.object({ id: z.string().min(1), label_tj: z.string().min(1), label_ru: z.string().min(1) });
const previewSchema = z.object({
  default_locality: areaSchema.nullable(),
  default_locality_unavailable: z.boolean(),
  addresses: z.array(z.object({
    id: z.string().min(1), label: z.string(), recipient_name: z.string(),
    masked_phone: z.string().regex(/^(?:\+?\d{2,5} \*{4} \d{2}|\*{3})$/),
    is_default: z.boolean(), locality: areaSchema.extend({ available: z.boolean() }),
  })).max(50),
  has_more: z.boolean(),
});
export type SavedCheckoutPreview = z.infer<typeof previewSchema>;
export type SavedPreviewResult = { status: "loading" | "unavailable" | "error" }
  | { status: "ready"; data: SavedCheckoutPreview };
export const checkoutFetch: typeof fetch = (...args) => fetch(...args);

export async function readQuotePreview(ref: string, caller: AbortSignal, fetcher: typeof fetch = checkoutFetch): Promise<PreviewResult> {
  return withCustomerReadDeadline(caller, async (signal): Promise<PreviewResult> => {
    const response = await fetcher(`/api/v1/customer/orders/custom-requests/${encodeURIComponent(ref)}/checkout?breakdown=1&decisions=1`,
      { cache: "no-store", credentials: "same-origin", signal });
    if (response.status === 401) return { status: "unauthorized" };
    if ([403, 404, 409].includes(response.status)) return { status: "unavailable" };
    if (!response.ok) throw new Error("quote_unavailable");
    const quote = customerCustomCheckoutSchema.parse(await response.json());
    if (quote.public_ref !== ref || (quote.status === "review" && !Number.isFinite(Date.parse(quote.deadline)))) {
      throw new Error("quote_reply_invalid");
    }
    return { status: "ready", quote };
  });
}

export async function readSavedCheckoutPreview(caller: AbortSignal, fetcher: typeof fetch = checkoutFetch): Promise<SavedPreviewResult> {
  return withCustomerReadDeadline(caller, async (signal): Promise<SavedPreviewResult> => {
    const response = await fetcher("/api/v1/customer/addresses", { cache: "no-store", credentials: "same-origin", signal });
    if ([401, 403, 404].includes(response.status)) return { status: "unavailable" };
    if (!response.ok) throw new Error("saved_delivery_unavailable");
    // Discard home-street data, even when present. This is account context,
    // not an independent pricing service or a saved selection on the quote.
    return { status: "ready", data: previewSchema.parse(await response.json()) };
  });
}

export function effectiveQuoteState(quote: CustomerCustomCheckout, now = Date.now()): CustomerCustomCheckout {
  if (quote.status !== "review" || Date.parse(quote.deadline) > now) return quote;
  const { public_ref, item_label, quantity } = quote;
  return { public_ref, item_label, quantity, status: "expired" };
}
