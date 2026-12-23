// Step 6.5: C04.2 Order entry and separate C05.1 custom request draft state
// (S04.01d, S03.02a).
// - Keeps Order tab focused on custom request CTA + verified contextual products.
// - Preserves original no-match search query and existing draft edits on Back.
// - Pure inquiry draft only: never creates a confirmed order, payment, or public
//   catalog item. Protected submission is wired in group 9.
import type { OrderDraft, ShopSessionState } from "../../ui";

export type OrderEntryOrigin = "order_tab" | "no_match";

export interface OrderEntryState {
  draftOpen: boolean;
  origin: OrderEntryOrigin;
  sourceSearchQuery: string | null;
  draft: OrderDraft;
}

export interface CustomDraftValidation {
  valid: boolean;
  missingDescription: boolean;
  invalidUrl: boolean;
}

export const MAX_CUSTOM_QTY = 99;

export function emptyOrderDraft(now = Date.now()): OrderDraft {
  return {
    query: "",
    quantity: 1,
    notes: "",
    sourceUrl: "",
    updatedAt: now,
  };
}

export function clampCustomQty(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(Math.round(value), MAX_CUSTOM_QTY));
}

export function createOrderEntryState(
  session: ShopSessionState,
  options?: { autoOpenFromNoMatch?: boolean; now?: number },
): OrderEntryState {
  const now = options?.now ?? Date.now();
  const autoOpen = options?.autoOpenFromNoMatch === true;
  const existing = session.publicDraft;
  const draft: OrderDraft = existing ? { ...existing } : emptyOrderDraft(now);

  return {
    draftOpen: autoOpen,
    origin: autoOpen ? "no_match" : "order_tab",
    sourceSearchQuery: autoOpen && draft.query.trim() !== "" ? draft.query.trim() : null,
    draft,
  };
}

export function openCustomRequestDraft(state: OrderEntryState, now = Date.now()): OrderEntryState {
  return {
    ...state,
    draftOpen: true,
    draft: { ...state.draft, updatedAt: now },
  };
}

// Going Back from the separate form preserves draft edits and origin context (S04.01d).
export function closeCustomRequestDraft(state: OrderEntryState): OrderEntryState {
  return {
    ...state,
    draftOpen: false,
  };
}

// Entering from a verified no-match CTA opens the separate form, prefills the
// original search query, and preserves any existing draft notes/quantity/link.
export function applyNoMatchPrefill(
  state: OrderEntryState,
  query: string,
  now = Date.now(),
): OrderEntryState {
  const trimmed = query.trim();
  return {
    ...state,
    draftOpen: true,
    origin: "no_match",
    sourceSearchQuery: trimmed !== "" ? trimmed : state.sourceSearchQuery,
    draft: {
      ...state.draft,
      query: trimmed,
      updatedAt: now,
    },
  };
}

export function updateCustomDraft(
  state: OrderEntryState,
  patch: Partial<Pick<OrderDraft, "query" | "quantity" | "notes" | "sourceUrl" | "referenceSlots">>,
  now = Date.now(),
): OrderEntryState {
  return {
    ...state,
    draft: {
      ...state.draft,
      ...(patch.query !== undefined ? { query: patch.query } : {}),
      ...(patch.quantity !== undefined ? { quantity: clampCustomQty(patch.quantity) } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.sourceUrl !== undefined ? { sourceUrl: patch.sourceUrl } : {}),
      ...(patch.referenceSlots !== undefined ? { referenceSlots: patch.referenceSlots } : {}),
      updatedAt: now,
    },
  };
}

export function validateCustomDraft(draft: OrderDraft): CustomDraftValidation {
  const missingDescription = draft.query.trim().length === 0;
  const trimmedUrl = draft.sourceUrl.trim();
  let invalidUrl = false;
  if (trimmedUrl !== "") {
    try {
      invalidUrl = new URL(trimmedUrl).protocol !== "https:";
    } catch {
      invalidUrl = true;
    }
  }
  return {
    valid: !missingDescription && !invalidUrl,
    missingDescription,
    invalidUrl,
  };
}

// Syncs the draft back into session.publicDraft without touching privateState
// or publishing anything into the public catalog (S03.02a).
export function syncDraftToSession(session: ShopSessionState, draft: OrderDraft): ShopSessionState {
  return {
    ...session,
    publicDraft: { ...draft },
  };
}
