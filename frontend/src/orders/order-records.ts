import { customerOrderRecordsSchema } from "@hsk-ai-shop/shared";
import { useEffect, useState } from "react";
import { withCustomerReadDeadline } from "../account/customerRead";
import type { ShopOrdersTab } from "./orders-tab";

export function loadJson(url: string, signal: AbortSignal): Promise<unknown> {
  return withCustomerReadDeadline(signal, async (requestSignal) => {
    if (!navigator.onLine) throw new Error("orders_offline");
    const r = await fetch(url, { cache: "no-store", credentials: "same-origin", signal: requestSignal });
    if (!r.ok) throw new Error("orders_unavailable");
    return r.json() as Promise<unknown>;
  });
}

export type ReadState<T> =
  | { kind: "idle" | "loading" | "error" }
  | { kind: "ready"; value: T };

export type OrderList = ReturnType<typeof customerOrderRecordsSchema.parse>;

/** Only two lists, held in the current mounted owner's view; never storage/global. */
export function useCustomerOrderRecords(ownerKey: string | null, tab: ShopOrdersTab, enabled: boolean) {
  const [cache, setCache] = useState<{ ownerKey: string; records: Partial<Record<"active" | "history", ReadState<OrderList>>> }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => { setCache((prev) => prev?.ownerKey === ownerKey ? prev : undefined); }, [ownerKey]);
  const matchingCache = cache?.ownerKey === ownerKey ? cache.records : undefined;
  const current = tab === "requests" ? undefined : matchingCache?.[tab];

  useEffect(() => {
    if (!enabled || !ownerKey || tab === "requests" || current?.kind === "ready" || current?.kind === "error") return;
    const controller = new AbortController();
    const write = (state: ReadState<OrderList>) => {
      if (!controller.signal.aborted) setCache((prev) => ({
        ownerKey, records: { ...(prev?.ownerKey === ownerKey ? prev.records : {}), [tab]: state },
      }));
    };
    const start = setTimeout(() => {
      void loadJson(`/api/v1/customer/orders/records?tab=${tab}`, controller.signal)
        .then((reply) => write({ kind: "ready", value: customerOrderRecordsSchema.parse(reply) }))
        .catch(() => write({ kind: "error" }));
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [enabled, ownerKey, tab, retry, current?.kind]);

  return {
    state: current ?? { kind: "loading" as const },
    retry: () => {
      if (!ownerKey || tab === "requests") return;
      setCache((prev) => ({ ownerKey, records: { ...(prev?.ownerKey === ownerKey ? prev.records : {}), [tab]: { kind: "loading" } } }));
      setRetry((n) => n + 1);
    },
  };
}
