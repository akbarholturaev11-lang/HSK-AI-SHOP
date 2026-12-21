import { z } from "zod";

const attemptShape = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("pending"), uploadKey: z.uuid(), attachKey: z.uuid(), additional: z.literal(true).optional() }).strict(),
  z.object({ mode: z.literal("recorded") }).strict(),
]);
const checkpointShape = z.object({ orderRef: z.string(), attempt: attemptShape }).strict();
const key = "shopReceiptRecovery";
const prepareKey = "shopPaymentPrepare";
const prepareShape = z.object({ orderRef: z.string(), operationKey: z.uuid() }).strict();

export type ReceiptCheckpoint = z.infer<typeof attemptShape>;

export function classifyReceiptRead(data: {
  state: "ready" | "unavailable" | "review" | "verified" | "refunded" | "payable";
  can_submit_receipt?: boolean | undefined;
  receipt_operation_recorded?: boolean | undefined;
}, additional = false): "recorded" | "retry_same" | "unknown" {
  if (additional && data.state === "review") {
    if (data.receipt_operation_recorded === true) return "recorded";
    if (data.receipt_operation_recorded === false && data.can_submit_receipt === true) return "retry_same";
    return "unknown";
  }
  if (data.state === "review" || data.state === "verified" || data.state === "refunded") return "recorded";
  if (!additional && (data.state === "payable" || data.state === "unavailable") && data.can_submit_receipt === true) return "retry_same";
  return "unknown";
}

export function readReceiptCheckpoint(orderRef: string): ReceiptCheckpoint | null {
  try {
    const saved = checkpointShape.safeParse(window.history.state?.[key]);
    return saved.success && saved.data.orderRef === orderRef ? saved.data.attempt : null;
  } catch { return null; }
}

export function saveReceiptCheckpoint(orderRef: string, attempt: ReceiptCheckpoint): void {
  try {
    // Only this order entry and opaque operation keys survive reload. Never
    // keep the file, its name/digest, evidence reference or payment details.
    window.history.replaceState({ ...window.history.state, [key]: { orderRef, attempt } }, "");
  } catch { /* In-memory recovery still works if history is unavailable. */ }
}

export function readPrepareCheckpoint(orderRef:string):string|null {
  try {
    const saved=prepareShape.safeParse(window.history.state?.[prepareKey]);
    return saved.success&&saved.data.orderRef===orderRef?saved.data.operationKey:null;
  } catch { return null; }
}

export function savePrepareCheckpoint(orderRef:string,operationKey:string|null):void {
  try {
    const state:Record<string,unknown>={...window.history.state};
    if(operationKey)state[prepareKey]={orderRef,operationKey};
    else delete state.shopPaymentPrepare;
    window.history.replaceState(state, "");
  } catch { /* No destination, amount or payment snapshot is ever persisted. */ }
}
