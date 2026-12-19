// Step 7.8: C11.2 Shop customer entry sheet state, safe Instagram external
// Google handoff, and draft restoration without order auto-submit
// (PLAN §3A, ID-01, ID-02, ID-07, S03.02h).
import type { OrderDraft, ShopSessionState } from "../../ui";

export type C11EntryMode =
  | "resume_ready"
  | "docs_only_known_owner"
  | "full_provider_and_docs"
  | "instagram_open_in_browser";

export type C11Provider = "google" | "telegram";

export interface C11DocumentRequirements {
  termsVersion: string;
  privacyVersion: string;
  missingTerms: boolean;
  missingPrivacy: boolean;
}

export interface C11PublicSelection {
  productSlug: string;
  skuId: string | null;
  quantity: number;
}

export interface C11EntryState {
  mode: C11EntryMode;
  knownOwner: boolean;
  isInstagramWebView: boolean;
  docs: C11DocumentRequirements;
  /** Both checkboxes ALWAYS start unchecked (ID-02). */
  termsChecked: boolean;
  privacyChecked: boolean;
  selectedProvider: C11Provider | null;
  publicSelection: C11PublicSelection | null;
  returnPath: string;
  blockedReason: string | null;
}

const SAFE_INTERNAL_PATH = /^\/(?!\/)[A-Za-z0-9._~/-]{0,256}$/;
const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;
const SAFE_SKU = /^[A-Za-z0-9_-]{1,64}$/;
const FORBIDDEN_PREFIXES = ["/api/", "/admin", "/owner", "/auth/"];

export function isSafeInternalReturnPath(path: string): boolean {
  if (!SAFE_INTERNAL_PATH.test(path)) return false;
  if (path.includes("..")) return false;
  for (const prefix of FORBIDDEN_PREFIXES) {
    if (path === prefix.slice(0, -1) || path.startsWith(prefix)) return false;
  }
  return true;
}

/**
 * Builds an external-browser URL for Instagram WebView -> Google OAuth handoff.
 * Carries ONLY safe public product, SKU, and quantity — NEVER private drafts,
 * tokens, session IDs, phone numbers, or arbitrary URLs (ID-07).
 */
export function buildSafeInstagramExternalUrl(
  shopOrigin: string,
  selection: C11PublicSelection | null,
): string {
  const base = new URL("/", shopOrigin);
  if (selection === null || !SAFE_SLUG.test(selection.productSlug)) {
    return base.toString();
  }
  const url = new URL(`/p/${selection.productSlug}`, shopOrigin);
  if (selection.skuId && SAFE_SKU.test(selection.skuId)) {
    url.searchParams.set("sku", selection.skuId);
  }
  const qty = Math.max(1, Math.min(99, Math.round(selection.quantity)));
  url.searchParams.set("qty", String(qty));
  return url.toString();
}

export function createC11EntryState(input: {
  knownOwner: boolean;
  isInstagramWebView: boolean;
  docs: C11DocumentRequirements;
  publicSelection?: C11PublicSelection | null;
  returnPath?: string;
}): C11EntryState {
  const needsDocs = input.docs.missingTerms || input.docs.missingPrivacy;
  const safePath =
    input.returnPath && isSafeInternalReturnPath(input.returnPath) ? input.returnPath : "/";

  let mode: C11EntryMode;
  if (input.knownOwner && !needsDocs) {
    mode = "resume_ready";
  } else if (input.knownOwner && needsDocs) {
    // Existing verified HSK AI session skips provider choice completely.
    mode = "docs_only_known_owner";
  } else {
    mode = "full_provider_and_docs";
  }

  return {
    mode,
    knownOwner: input.knownOwner,
    isInstagramWebView: input.isInstagramWebView,
    docs: { ...input.docs },
    // ID-02: required checkboxes ALWAYS start unchecked by default.
    termsChecked: false,
    privacyChecked: false,
    selectedProvider: null,
    publicSelection: input.publicSelection ?? null,
    returnPath: safePath,
    blockedReason: null,
  };
}

export function setC11TermsChecked(state: C11EntryState, checked: boolean): C11EntryState {
  return { ...state, termsChecked: checked, blockedReason: null };
}

export function setC11PrivacyChecked(state: C11EntryState, checked: boolean): C11EntryState {
  return { ...state, privacyChecked: checked, blockedReason: null };
}

export function areRequiredDocsChecked(state: C11EntryState): boolean {
  const termsOk = !state.docs.missingTerms || state.termsChecked;
  const privacyOk = !state.docs.missingPrivacy || state.privacyChecked;
  return termsOk && privacyOk;
}

export function chooseC11Provider(
  state: C11EntryState,
  provider: C11Provider,
): C11EntryState {
  if (state.mode === "docs_only_known_owner" || state.mode === "resume_ready") {
    return state;
  }
  // Detect Instagram WebView + Google BEFORE collecting new checkmarks when possible.
  if (provider === "google" && state.isInstagramWebView) {
    return {
      ...state,
      mode: "instagram_open_in_browser",
      selectedProvider: "google",
      blockedReason: null,
    };
  }
  if (!areRequiredDocsChecked(state)) {
    return {
      ...state,
      selectedProvider: provider,
      blockedReason: "acknowledgements_required",
    };
  }
  return {
    ...state,
    selectedProvider: provider,
    blockedReason: null,
  };
}

export interface RestoreDraftAfterAuthInput {
  session: ShopSessionState;
  callbackReturnPath: string;
  expectedReturnPath: string;
  verifiedOwnerId: string | null;
  acknowledgementsAccepted: boolean;
}

export interface RestoreDraftAfterAuthResult {
  allowed: boolean;
  reason: "ok" | "altered_callback" | "acknowledgements_required" | "unauthenticated";
  restoredDraft: OrderDraft | null;
  /** C11.2 NEVER auto-submits an order or inquiry after login (ID-02). */
  autoSubmitted: false;
  requiresExplicitSubmit: true;
  clearedPreviousPrivateState: boolean;
}

/**
 * Restores an allowed draft after verified sign-in. Blocks new private action
 * if callback was altered or terms are missing, clears prior private state on
 * account switch, and NEVER auto-submits an order.
 */
export function restoreAllowedDraftAfterAuth(
  input: RestoreDraftAfterAuthInput,
): RestoreDraftAfterAuthResult {
  if (
    !isSafeInternalReturnPath(input.callbackReturnPath) ||
    input.callbackReturnPath !== input.expectedReturnPath
  ) {
    return {
      allowed: false,
      reason: "altered_callback",
      restoredDraft: null,
      autoSubmitted: false,
      requiresExplicitSubmit: true,
      clearedPreviousPrivateState: false,
    };
  }

  if (!input.verifiedOwnerId) {
    return {
      allowed: false,
      reason: "unauthenticated",
      restoredDraft: null,
      autoSubmitted: false,
      requiresExplicitSubmit: true,
      clearedPreviousPrivateState: false,
    };
  }

  if (!input.acknowledgementsAccepted) {
    return {
      allowed: false,
      reason: "acknowledgements_required",
      restoredDraft: null,
      autoSubmitted: false,
      requiresExplicitSubmit: true,
      clearedPreviousPrivateState: false,
    };
  }

  const ownerChanged =
    input.session.privateState.ownerId !== null &&
    input.session.privateState.ownerId !== input.verifiedOwnerId;

  return {
    allowed: true,
    reason: "ok",
    restoredDraft: ownerChanged ? null : input.session.publicDraft,
    autoSubmitted: false,
    requiresExplicitSubmit: true,
    clearedPreviousPrivateState: ownerChanged,
  };
}
