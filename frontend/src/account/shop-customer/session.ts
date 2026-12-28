import { useEffect, useState } from "react";
import { z } from "zod";

const documentVersion = z.string().min(1).max(64);
// Sent only while sign-in is open. A damaged value reads as closed.
const signInSchema = z.object({ terms_version: documentVersion, privacy_version: documentVersion }).optional().catch(undefined);
// The shop's own bot, named by the server only when it is configured.
const contactSchema = z.string().regex(/^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}$/).optional().catch(undefined);
const sessionSchema = z.discriminatedUnion("authenticated", [
  z.object({ authenticated: z.literal(false), sign_in: signInSchema, telegram_contact: contactSchema, custom_reference_photos: z.literal(true).optional() }),
  z.object({
    authenticated: z.literal(true),
    customer_id: z.string().min(1),
    sign_in: signInSchema,
    telegram_contact: contactSchema,
    custom_reference_photos: z.literal(true).optional(),
    status: z.enum(["active", "restricted"]),
    acknowledgements_accepted: z.boolean(),
    expires_at: z.iso.datetime(),
    checkout_draft_scope: z.string().regex(/^[a-f0-9]{64}$/).optional().catch(undefined),
  }),
]);

/** The legal documents a sign-in accepts. Absent while sign-in is closed. */
export interface ShopSignInDocuments { termsVersion: string; privacyVersion: string }

export type ShopCustomerSession =
  | { kind: "idle" | "loading" | "guest" | "unavailable"; signIn?: ShopSignInDocuments; telegramContact?: string; customReferencePhotos?: true }
  | { kind: "customer"; signIn?: ShopSignInDocuments; telegramContact?: string; status: "active" | "restricted"; documentsAccepted: boolean; expiresAt: string; ownerKey?: string; checkoutDraftScope?: string; customReferencePhotos?: true };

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
    const open = {
      ...(session.data.sign_in ? { signIn: { termsVersion: session.data.sign_in.terms_version, privacyVersion: session.data.sign_in.privacy_version } } : {}),
      ...(session.data.telegram_contact ? { telegramContact: session.data.telegram_contact } : {}),
    };
    if (!session.data.authenticated) return { kind: "guest", ...open,
      ...(session.data.custom_reference_photos ? { customReferencePhotos: true } : {}) };
    if (Date.parse(session.data.expires_at) <= now) return { kind: "guest", ...open };
    return { kind: "customer", ...open, status: session.data.status,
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
// One word on this device: a buyer was signed in here last time. Then the
// account is checked as the shop opens, so saved hearts are red from the start.
// A guest's visit makes no such request.
const RETURNING = "hsk-shop-returning";
export function isReturningCustomer(): boolean {
  try { return window.localStorage.getItem(RETURNING) === "1"; } catch { return false; }
}
export function rememberReturningCustomer(kind: ShopCustomerSession["kind"]): void {
  try {
    if (kind === "customer") window.localStorage.setItem(RETURNING, "1");
    if (kind === "guest") window.localStorage.removeItem(RETURNING);
  } catch { /* A private window keeps nothing; the first tap checks the account. */ }
}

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
  if (entry.value.kind === "customer" && Date.parse(entry.value.expiresAt) <= Date.now()) {
    const { signIn, telegramContact } = entry.value;
    return { kind: "guest", ...(signIn ? { signIn } : {}), ...(telegramContact ? { telegramContact } : {}) };
  }
  return entry.value;
}

export type SignInStart = { ok: true; url: string } | { ok: false; reason: "documents_changed" | "unavailable" };

/** Opens one server-bound transaction. The browser then leaves for HSK AI. */
export async function startShopSignIn(
  input: { method: "google" | "telegram"; returnPath: string; documents: ShopSignInDocuments },
  fetcher: Fetcher = builtinFetch,
): Promise<SignInStart> {
  try {
    const response = await fetcher("/api/v1/auth/start", {
      method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method_hint: input.method, return_path: input.returnPath, acknowledgements_accepted: true,
        terms_version: input.documents.termsVersion, privacy_version: input.documents.privacyVersion }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 409) return { ok: false, reason: "documents_changed" };
    if (!response.ok) return { ok: false, reason: "unavailable" };
    const url = new URL(z.object({ authorization_url: z.url() }).parse(await response.json()).authorization_url);
    return url.protocol === "https:" && url.pathname === "/oauth/authorize"
      ? { ok: true, url: url.href } : { ok: false, reason: "unavailable" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export async function acceptShopDocuments(documents: ShopSignInDocuments, fetcher: Fetcher = builtinFetch): Promise<boolean> {
  try {
    const response = await fetcher("/api/v1/auth/acknowledgements", {
      method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ terms_accepted: true, privacy_accepted: true,
        terms_version: documents.termsVersion, privacy_version: documents.privacyVersion }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function signOutShopCustomer(fetcher: Fetcher = builtinFetch, everywhere = false): Promise<boolean> {
  try {
    const response = await fetcher("/api/v1/auth/logout", { method: "POST", credentials: "same-origin", cache: "no-store",
      ...(everywhere ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all_devices: true }) } : {}) });
    if (!response.ok) return false;
    return z.object({ signed_out: z.literal(true) }).safeParse(await response.json()).success;
  } catch {
    return false;
  }
}
