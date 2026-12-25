import type { OwnerCatalogJobs, OwnerJobControl } from "@hsk-ai-shop/shared";

// S06.07a, Uzbek panel only: the owner continues, returns or stops a job.
export type Step = Exclude<OwnerJobControl["action"], "settle"> | "done" | "not_done";
export const STEP: Record<Step, string> = {
  take_over: "Ўзим бажараман", hand_back: "Агентга қайтариш", unblock: "Навбатга қайтариш", complete: "Бажарилди",
  cancel: "Бекор қилиш", done: "Ташқи амал бажарилган", not_done: "Ташқи амал бажарилмаган",
};
export const SAVED: Record<Step, string> = {
  take_over: "Вазифа сизда. Агентнинг кеч қолган ёзуви қабул қилинмайди.", hand_back: "Вазифа сақланган иши билан навбатга қайтди.",
  unblock: "Вазифа навбатга қайтди.", complete: "Вазифа якунланди.", cancel: "Вазифа бекор қилинди.",
  done: "Ташқи амал бажарилган деб сақланди.", not_done: "Ташқи амал бажарилмаган деб сақланди.",
};
export const BLOCKER: Readonly<Record<string, string>> = {
  missing_fields: "Маълумот етишмаяпти", missing_evidence: "Далил етишмаяпти", missing_product: "Товар танланмаган",
  missing_channel: "Канал танланмаган", channel_mismatch: "Канал мос келмади", ambiguous_pack: "Тўплам миқдори аниқ эмас",
  unapproved_domain: "Манба сайти рўйхатда йўқ", unsupported_costing: "Нарх асоси таннархга ярамайди",
};

// An unresolved outside effect has to be settled before the job may move on.
export function jobSteps(item: Pick<OwnerCatalogJobs["items"][number], "kind" | "state" | "external_effect_state" | "owner_holding">): Step[] {
  const settled = item.external_effect_state === "NONE" || item.external_effect_state === "DONE";
  if (item.state === "SUCCEEDED" || item.state === "CANCELLED") return [];
  if (item.owner_holding) {
    if (!settled) return ["done", "not_done", "hand_back"];
    return [...(item.kind === "catalog.intake" ? [] : ["complete" as const]), "hand_back", "cancel"];
  }
  return ["take_over", ...(settled && item.state === "BLOCKED" ? ["unblock" as const] : []), ...(settled && item.state !== "FAILED" ? ["cancel" as const] : [])];
}

export const jobStepBody = (step: Step, revision: number): OwnerJobControl => step === "done" || step === "not_done"
  ? { action: "settle", effect: step === "done" ? "DONE" : "NONE", expected_revision: revision }
  : { action: step, expected_revision: revision };
