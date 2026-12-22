import { z } from "zod";
import { EXPECTED_INQUIRY_OWNER_HEADER, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import type { OrderDraft } from "../ui";

const REQUESTS_API = "/api/v1/customer/orders/custom-requests";

export interface CustomerRequestReceipt {
  public_ref: string;
  order_status: string;
  revision: number;
  request_text: string;
  request_quantity: number;
}

export async function canSubmitCustomerRequest(signal?: AbortSignal): Promise<boolean> {
  const response = await fetch("/api/v1/auth/session", { cache: "no-store", ...(signal ? { signal } : {}) });
  if (!response.ok) throw new Error("session_unavailable");
  const session = await response.json() as { authenticated?: boolean; status?: string; acknowledgements_accepted?: boolean };
  return session.authenticated === true && session.status === "active" && session.acknowledgements_accepted === true;
}

const submissionReceipt = z.object({
  public_ref: z.string().regex(/^[A-Z0-9-]{8,64}$/),
  order_status: z.literal("inquiry_submitted"),
  revision: z.number().int().positive(),
  request_text: z.string().min(1).max(2000),
  request_quantity: z.number().int().min(1).max(99),
});

export async function sendCustomerRequest(draft: OrderDraft, key: string, expectedOwner: string, timeoutMs = 15_000): Promise<CustomerRequestReceipt> {
  if (expectedOwner.length === 0) throw new Error("state_conflict");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const description = draft.query.trim();
  const quantity = draft.quantity;
  // Without a readable success receipt, the request may already have
  // committed. The caller keeps the original draft and operation key.
  const unconfirmed = (cause: unknown) => new Error(
    controller.signal.aborted ? "submission_timeout" : "receipt_unconfirmed", { cause },
  );
  try {
    const response = await fetch(REQUESTS_API, {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key, [EXPECTED_INQUIRY_OWNER_HEADER]: expectedOwner },
      body: JSON.stringify({
        intent_key: key,
        request_text: description,
        request_quantity: quantity,
        ...(draft.notes.trim() ? { request_preferences: draft.notes.trim() } : {}),
        ...(draft.sourceUrl.trim() ? { request_source_url: draft.sourceUrl.trim() } : {}),
      }),
    }).catch((cause: unknown) => { throw unconfirmed(cause); });
    if (response.status === 408 || response.status >= 500) throw unconfirmed(new Error(`HTTP ${response.status}`));
    const result: unknown = await response.json().catch((cause: unknown) => {
      if (response.ok) throw unconfirmed(cause);
      throw new Error("request_unavailable", { cause });
    });
    if (!response.ok) {
      const error = z.object({
        error_code: z.string().optional(),
        error: z.object({ code: z.string().optional() }).optional(),
      }).safeParse(result);
      throw new Error(error.success ? error.data.error_code ?? error.data.error?.code ?? "request_unavailable" : "request_unavailable");
    }
    const received = submissionReceipt.safeParse(result);
    if (!received.success || received.data.request_text !== description || received.data.request_quantity !== quantity) {
      throw unconfirmed(new Error("unexpected inquiry receipt"));
    }
    return received.data;
  } finally {
    clearTimeout(timer);
  }
}

type CustomerRequestListItem = CustomerRequestReceipt & {
  quote_unavailable_reason?: "not_found" | "unsupported" | null;
};
type CustomerRequestList = { requests: CustomerRequestListItem[]; has_more: boolean };

export async function loadCustomerRequests(signal: AbortSignal): Promise<CustomerRequestList> {
  const response = await fetch(`${REQUESTS_API}?outcomes=1`, { cache: "no-store", signal });
  if (!response.ok) throw new Error(response.status === 401 ? "unauthorized" : "request_unavailable");
  return await response.json() as CustomerRequestList;
}
