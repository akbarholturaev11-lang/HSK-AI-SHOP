import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "./customerRead";

export type CustomerWriteResult =
  | { kind: "done"; data: unknown }
  /** `unknown` means the server's answer was lost: the same write may be sent again. */
  | { kind: "conflict" | "signed-out" | "refused" | "unknown" };

const browserFetch: typeof fetch = (...args) => fetch(...args);

/** One buyer's writes. An unanswered request keeps its operation key, so
 * pressing the button again cannot save the same thing twice. */
export function createCustomerWriter(fetcher: typeof fetch = browserFetch) {
  let pending: { request: string; key: string } | undefined;
  return async (method: "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<CustomerWriteResult> => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = `${method} ${path} ${payload ?? ""}`;
    if (pending?.request !== request) pending = { request, key: crypto.randomUUID() };
    const { key } = pending;
    try {
      return await withCustomerReadDeadline(new AbortController().signal, async (signal): Promise<CustomerWriteResult> => {
        const response = await fetcher(`/api/v1/customer/${path}`, {
          method, credentials: "same-origin", cache: "no-store", signal,
          headers: { [OPERATION_KEY_HEADER]: key, ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
          ...(payload === undefined ? {} : { body: payload }),
        });
        if (response.status >= 500) return { kind: "unknown" };
        pending = undefined;
        if (response.ok) return { kind: "done", data: await response.json() };
        return { kind: response.status === 401 ? "signed-out" : response.status === 409 ? "conflict" : "refused" };
      }, 10_000);
    } catch {
      return { kind: "unknown" };
    }
  };
}
