import type { CustomerOrderRecord } from "@hsk-ai-shop/shared";

const beforeReceipt = ["delay", "change_of_mind", "other"] as const;
const afterReceipt = ["damaged", "defective", "wrong_or_missing", "other"] as const;
export type RemedyReason = (typeof beforeReceipt)[number] | (typeof afterReceipt)[number];
type RemedyAnswer = { note: string; photoUnavailable: boolean };
export type RemedyDraft = RemedyAnswer & {
  reason: RemedyReason | null;
  answersByReason: Partial<Record<RemedyReason, RemedyAnswer>>;
};
export type RemedySupportDraft = Pick<CustomerOrderRecord, "logistics" | "status"> & { draft: RemedyDraft };
const emptyRemedyAnswer: RemedyAnswer = { note: "", photoUnavailable: false };
export const emptyRemedyDraft: RemedyDraft = { reason: null, answersByReason: {}, ...emptyRemedyAnswer };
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
  const applicable = remedyReasons(logistics);
  if (current.reason === reason || !applicable.includes(reason)) return current;
  // A different question starts blank unless the shopper already answered it
  // in this open order. Never transfer evidence answers to another reason.
  const answersByReason = { ...current.answersByReason };
  if (current.reason && applicable.includes(current.reason)) {
    answersByReason[current.reason] = {
      note: current.note, photoUnavailable: remedyMayNeedPhoto(current.reason) && current.photoUnavailable,
    };
  }
  return { reason, answersByReason, ...(answersByReason[reason] ?? emptyRemedyAnswer) };
}
