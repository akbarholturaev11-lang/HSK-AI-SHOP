// Step 7.13: Scoped Service Worker registration helper for /sw.js.
export const SHOP_SW_URL = "/sw.js";
export const SHOP_SW_SCOPE = "/";

export interface SwRegistrationResult {
  registered: boolean;
  scope: string | null;
  reason: "ok" | "unsupported" | "insecure_context" | "registration_failed";
}

export async function registerShopServiceWorker(): Promise<SwRegistrationResult> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { registered: false, scope: null, reason: "unsupported" };
  }
  if (!window.isSecureContext) {
    return { registered: false, scope: null, reason: "insecure_context" };
  }
  if (!("serviceWorker" in navigator)) {
    return { registered: false, scope: null, reason: "unsupported" };
  }
  try {
    const reg = await navigator.serviceWorker.register(SHOP_SW_URL, {
      scope: SHOP_SW_SCOPE,
    });
    return { registered: true, scope: reg.scope, reason: "ok" };
  } catch {
    return { registered: false, scope: null, reason: "registration_failed" };
  }
}
