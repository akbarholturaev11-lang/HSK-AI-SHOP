import { useEffect, useState } from "react";
import { z } from "zod";

const sessionSchema = z.discriminatedUnion("authenticated", [
  z.object({ authenticated: z.literal(false), custom_reference_photos: z.literal(true).optional() }),
  z.object({
    authenticated: z.literal(true),
    customer_id: z.string().min(1),
    custom_reference_photos: z.literal(true).optional(),
    status: z.enum(["active", "restricted"]),
    acknowledgements_accepted: z.boolean(),
    expires_at: z.iso.datetime(),
    checkout_draft_scope: z.string().regex(/^[a-f0-9]{64}$/).optional().catch(undefined),
  }),
]);

export type ShopCustomerSession =
  | { kind: "idle" | "loading" | "guest" | "unavailable"; customReferencePhotos?: true }
  | { kind: "customer"; status: "active" | "restricted"; documentsAccepted: boolean; expiresAt: string; ownerKey?: string; checkoutDraftScope?: string; customReferencePhotos?: true };

type Fetcher = typeof fetch;
const builtinFetch: Fetcher = (...args) => fetch(...args);

export async function readShopCustomerSession(
  fetcher: Fetcher = builtinFetch,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<ShopCustomerSession> {
  try {
    const response = await fetcher("/api/v1/auth/session", {
      credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}),
    });
    if (!response.ok) return { kind: "unavailable" };
    const session = sessionSchema.safeParse(await response.json());
    if (!session.success) return { kind: "unavailable" };
    if (!session.data.authenticated) return { kind: "guest",
      ...(session.data.custom_reference_photos ? { customReferencePhotos: true } : {}) };
    if (Date.parse(session.data.expires_at) <= now) return { kind: "guest" };
    return { kind: "customer", status: session.data.status,
      documentsAccepted: session.data.acknowledgements_accepted, expiresAt: session.data.expires_at, ownerKey: session.data.customer_id,
      ...(session.data.custom_reference_photos ? { customReferencePhotos: true } : {}),
      ...(session.data.checkout_draft_scope ? { checkoutDraftScope: session.data.checkout_draft_scope } : {}) };
  } catch {
    return { kind: "unavailable" };
  }
}

/** Mount once in CustomerStorefront. Enable lazily on first account visit; keep
 * enabled while traversing boards. Refresh by changing revision after confirmed
 * sign-in/out. Drop stale render data immediately when revision changes. */
export function useShopCustomerSession(enabled: boolean, revision: number, fetcher: Fetcher = builtinFetch): ShopCustomerSession {
  const [entry, setEntry] = useState<{ revision: number; value: ShopCustomerSession }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let alive = true;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      if (alive) setEntry({ revision, value: { kind: "unavailable" } });
    }, 5000);
    // Allow StrictMode's initial cleanup before reaching the private endpoint.
    const start = setTimeout(() => {
      void readShopCustomerSession(fetcher, controller.signal).then((value) => {
        if (alive && !timedOut) setEntry({ revision, value });
      }).finally(() => clearTimeout(timer));
    }, 0);
    return () => { alive = false; clearTimeout(start); clearTimeout(timer); controller.abort(); };
  }, [enabled, revision, fetcher]);
  if (!enabled) return { kind: "idle" };
  if (entry?.revision !== revision) return { kind: "loading" };
  if (entry.value.kind === "customer" && Date.parse(entry.value.expiresAt) <= Date.now()) return { kind: "guest" };
  return entry.value;
}

export async function signOutShopCustomer(fetcher: Fetcher = builtinFetch): Promise<boolean> {
  try {
    const response = await fetcher("/api/v1/auth/logout", { method: "POST", credentials: "same-origin", cache: "no-store" });
    if (!response.ok) return false;
    return z.object({ signed_out: z.literal(true) }).safeParse(await response.json()).success;
  } catch {
    return false;
  }
}
