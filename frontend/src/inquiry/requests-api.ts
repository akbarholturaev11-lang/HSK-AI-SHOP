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

export async function sendCustomerRequest(draft: OrderDraft, key: string): Promise<CustomerRequestReceipt> {
  const response = await fetch(REQUESTS_API, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({
      intent_key: key,
      request_text: draft.query.trim(),
      request_quantity: draft.quantity,
      ...(draft.notes.trim() ? { request_preferences: draft.notes.trim() } : {}),
      ...(draft.sourceUrl.trim() ? { request_source_url: draft.sourceUrl.trim() } : {}),
    }),
  });
  const result = await response.json() as CustomerRequestReceipt & { error?: { code?: string }; error_code?: string };
  if (!response.ok) throw new Error(result.error_code ?? result.error?.code ?? "request_unavailable");
  return result;
}

export async function loadCustomerRequests(signal: AbortSignal): Promise<{ requests: CustomerRequestReceipt[]; has_more: boolean }> {
  const response = await fetch(REQUESTS_API, { cache: "no-store", signal });
  if (!response.ok) throw new Error(response.status === 401 ? "unauthorized" : "request_unavailable");
  return await response.json() as { requests: CustomerRequestReceipt[]; has_more: boolean };
}
