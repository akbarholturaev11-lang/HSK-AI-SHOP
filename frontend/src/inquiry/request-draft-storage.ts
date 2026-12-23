// Keep a guest draft and retry key in this browser tab, never in shared
// provider storage. Sign-in handoff does not submit the draft automatically.
import type { OrderDraft } from "../ui";

const SLOT = "hsk_shop_custom_draft_v1";
export const REFERENCE_SLOT_ID = /^[a-f0-9-]{36}$/;
const REFERENCE_EVIDENCE_ID = /^ev_[A-Za-z0-9_-]{22}$/;
export type SavedRequestIntent = { fingerprint: string; key: string; confirmationPending?: true;
  uploadedReferences?: Readonly<Record<string, string>> };
export interface SavedRequestDraft {
  draft: OrderDraft;
  intent: SavedRequestIntent | null;
  ownerKey: string | null;
}

export function customDraftFingerprint(draft: OrderDraft): string {
  return JSON.stringify([draft.query.trim(), draft.quantity, draft.notes.trim(), draft.sourceUrl.trim(), ...(draft.referenceSlots?.length ? [draft.referenceSlots] : [])]);
}

function draftStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readRequestDraft(storage = draftStorage()): SavedRequestDraft | null {
  try {
    const raw = storage?.getItem(SLOT);
    if (!raw || raw.length > 13000) return null;
    const value = JSON.parse(raw) as SavedRequestDraft;
    const d = value?.draft;
    if (!d || typeof d.query !== "string" || d.query.length > 2000 ||
      typeof d.notes !== "string" || d.notes.length > 1000 || typeof d.sourceUrl !== "string" ||
      d.sourceUrl.length > 1000 || !Number.isInteger(d.quantity) || d.quantity < 1 || d.quantity > 99 ||
      !Number.isFinite(d.updatedAt)) return null;
    if (d.referenceSlots !== undefined && (!Array.isArray(d.referenceSlots) || d.referenceSlots.length > 8 ||
      new Set(d.referenceSlots).size !== d.referenceSlots.length ||
      d.referenceSlots.some(id => typeof id !== "string" || !REFERENCE_SLOT_ID.test(id)))) return null;
    const ownerKey = value.ownerKey ?? null;
    // A malformed owner tag is not a guest draft.
    if (ownerKey !== null && (typeof ownerKey !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(ownerKey))) return null;
    const intent = value.intent;
    const references = intent?.uploadedReferences;
    const uploadedReferences = references && typeof references === "object" && !Array.isArray(references) ?
      Object.fromEntries(Object.entries(references).filter(([slot, ref]) => d.referenceSlots?.includes(slot) &&
        typeof ref === "string" && REFERENCE_EVIDENCE_ID.test(ref))) : {};
    return {
      draft: d,
      ownerKey,
      intent: intent && intent.fingerprint === customDraftFingerprint(d) && typeof intent.key === "string" &&
        /^[A-Za-z0-9_-]{16,128}$/.test(intent.key) ? {
          fingerprint: intent.fingerprint, key: intent.key,
          ...(intent.confirmationPending === true ? { confirmationPending: true } : {}),
          ...(ownerKey !== null && Object.keys(uploadedReferences).length > 0 ? { uploadedReferences } : {}),
        } : null,
    };
  } catch {
    return null;
  }
}

export function hasRequestDraftContent(draft: OrderDraft): boolean {
  return Boolean(draft.query.trim() || draft.notes.trim() || draft.sourceUrl.trim() || draft.quantity !== 1 || draft.referenceSlots?.length);
}

export function saveRequestDraft(draft: OrderDraft, intent: SavedRequestIntent | null, storage = draftStorage(), ownerKey: string | null = null) {
  try {
    if (hasRequestDraftContent(draft)) {
      storage?.setItem(SLOT, JSON.stringify({ draft, ownerKey, intent: intent?.fingerprint === customDraftFingerprint(draft) ? intent : null }));
    } else {
      storage?.removeItem(SLOT);
    }
  } catch {
    // Private mode or unavailable browser storage must not block local form use.
  }
}

// Marker only: sanitized /order is the sole auth return path. Draft data and
// the operation key stay in their existing dedicated tab-local slot.
const RESUME_SLOT = "hsk_shop_custom_resume_v1";
const RESUME_MS = 30 * 60_000;
export function markRequestDraftResume(storage = draftStorage(), now = Date.now()): void {
  try { storage?.setItem(RESUME_SLOT, String(now + RESUME_MS)); } catch { /* tab-local handoff only */ }
}

export function clearRequestDraftResume(storage = draftStorage()): void {
  try { storage?.removeItem(RESUME_SLOT); } catch { /* tab-local handoff only */ }
}
export function consumeRequestDraftResume(storage = draftStorage(), now = Date.now()): boolean {
  try {
    const until = Number(storage?.getItem(RESUME_SLOT));
    storage?.removeItem(RESUME_SLOT);
    return Number.isFinite(until) && until > now && until <= now + RESUME_MS;
  } catch {
    return false;
  }
}
