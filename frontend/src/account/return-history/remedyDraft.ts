import type { CustomerOrderRecord } from "@hsk-ai-shop/shared";

const beforeReceipt = ["delay", "change_of_mind", "other"] as const;
const afterReceipt = ["damaged", "defective", "wrong_or_missing", "other"] as const;
export type RemedyReason = (typeof beforeReceipt)[number] | (typeof afterReceipt)[number];
export type RemedyDraft = { reason: RemedyReason | null; note: string; photoUnavailable: boolean };
export const emptyRemedyDraft: RemedyDraft = { reason: null, note: "", photoUnavailable: false };
export const remedyNoteLimit = 400;

export function remedyReasons(logistics: CustomerOrderRecord["logistics"]): readonly RemedyReason[] {
  // Do not infer receipt from an arrival estimate, ready status or a missing
  // tracking update. "Other" always keeps the support path reachable.
  return logistics === "received" ? afterReceipt : beforeReceipt;
}

export function remedyMayNeedPhoto(reason: RemedyReason | null): boolean {
  return reason === "damaged" || reason === "defective" || reason === "wrong_or_missing";
}

export function selectRemedyReason(
  logistics: CustomerOrderRecord["logistics"], current: RemedyDraft, reason: RemedyReason,
): RemedyDraft {
  if (current.reason === reason || !remedyReasons(logistics).includes(reason)) return current;
  // Notes and photo state answer the previous question, not the new branch.
  return { ...emptyRemedyDraft, reason };
}
