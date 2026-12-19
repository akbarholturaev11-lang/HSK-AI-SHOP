// Step 11.5. C09.3 Common per-unit receipt authority, 24h/72h/storage notices,
// and direct-to-carrier storage responsibility (PLAN S07.01d, S07.01i, S08.03a).
import { digestToken } from "../auth/credentials";
import { runCreate, runUpdate, storedResult } from "../operations";
import type { Principal } from "../auth/policy";
import type { WarehouseReleaseRow } from "./release";

export type ReceiptStatus = "open" | "partially_received" | "received";
export type ReceiptSource = "carrier_handover" | "customer_receipt";
export type ReceiptNoticeKind = "reminder_24h" | "attention_72h" | "paid_storage_started";

export interface HandoverReceiptRow {
  id: string;
  release_id: string;
  authorized_customer_ref: string;
  total_units: number;
  received_units: number;
  disputed_units: number;
  status: ReceiptStatus;
  milestone_at: string;
  paid_storage_start_at: string | null;
  reminder_24h_sent_at: string | null;
  attention_72h_sent_at: string | null;
  storage_notice_sent_at: string | null;
  storage_exception_open: number;
  storage_direct_to_carrier: number;
  actor_ref: string;
  revision: number;
  last_operation_key: string;
}

function isOpsActor(p: Principal): boolean {
  return p.kind === "owner" || p.kind === "agent";
}

function isValidIso(s: string): boolean {
  return !Number.isNaN(Date.parse(s));
}

export interface OpenReceiptTrackerInput {
  key: string;
  releaseId: string;
  totalUnits: number;
  milestoneAt: string;
  paidStorageStartAt?: string | null;
}

export type OpenReceiptTrackerResult =
  | {
      outcome: "applied" | "replayed";
      receiptId: string;
      totalUnits: number;
      receivedUnits: number;
      remainingUnits: number;
      status: ReceiptStatus;
      revision: number;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Opens per-unit receipt tracking for a ready warehouse release.
 * Warehouse arrival/readiness alone NEVER marks receipt (starts at received_units = 0, status = 'open').
 */
export async function openReceiptTracker(
  db: D1Database,
  principal: Principal,
  input: OpenReceiptTrackerInput,
): Promise<OpenReceiptTrackerResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (
    !Number.isSafeInteger(input.totalUnits) ||
    input.totalUnits <= 0 ||
    !isValidIso(input.milestoneAt) ||
    (input.paidStorageStartAt != null && !isValidIso(input.paidStorageStartAt))
  ) {
    return { outcome: "invalid", reason: "invalid_receipt_tracker_fields" };
  }

  const release = await db
    .prepare("SELECT * FROM warehouse_releases WHERE id = ?")
    .bind(input.releaseId)
    .first<WarehouseReleaseRow>();
  if (release === null) return { outcome: "not_found" };
  if (release.status === "pending_readiness" || release.status === "held_missing_carrier_id") {
    return { outcome: "blocked", reason: "warehouse_not_ready" };
  }

  const receiptId = `hr_${(await digestToken(`hr:${input.releaseId}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify(["logistics.receipt_open", input]));

  let res;
  try {
    res = await runCreate(db, {
      table: "handover_receipts",
      id: receiptId,
      resourceType: "logistics",
      credentialId: principal.credentialId,
      operation: {
        key: input.key,
        actor: principal.ref,
        action: "logistics.receipt_open",
        payloadHash,
      },
      values: {
        release_id: input.releaseId,
        authorized_customer_ref: release.authorized_customer_ref,
        total_units: input.totalUnits,
        received_units: 0,
        disputed_units: 0,
        status: "open",
        milestone_at: input.milestoneAt,
        paid_storage_start_at: input.paidStorageStartAt ?? null,
        reminder_24h_sent_at: null,
        attention_72h_sent_at: null,
        storage_notice_sent_at: null,
        storage_exception_open: 0,
        storage_direct_to_carrier: 1,
        actor_ref: principal.ref,
      },
      audit: { total_units: input.totalUnits },
      result: { receiptId, totalUnits: input.totalUnits, revision: 1 },
    });
  } catch (err) {
    const existing = await db
      .prepare("SELECT id FROM handover_receipts WHERE release_id = ?")
      .bind(input.releaseId)
      .first<{ id: string }>();
    if (existing !== null) return { outcome: "conflict" };
    throw err;
  }

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { receiptId: string; totalUnits: number; revision: number },
    );
    const total = prev?.totalUnits ?? input.totalUnits;
    return {
      outcome: res.outcome,
      receiptId: prev?.receiptId ?? receiptId,
      totalUnits: total,
      receivedUnits: 0,
      remainingUnits: total,
      status: "open",
      revision: prev?.revision ?? 1,
    };
  }
  return { outcome: res.outcome };
}

export interface RecordHandoverReceiptInput {
  key: string;
  receiptId: string;
  expectedRevision: number;
  source: ReceiptSource;
  quantityReceived: number;
  quantityDisputed?: number;
  evidenceRef: string;
  occurredAt: string;
}

export type RecordHandoverReceiptResult =
  | {
      outcome: "applied" | "replayed";
      receiptId: string;
      receivedUnits: number;
      remainingUnits: number;
      disputedUnits: number;
      status: ReceiptStatus;
      revision: number;
      inferredCarrierFeePaid: false;
    }
  | {
      outcome: "duplicate_evidence";
      receiptId: string;
      receivedUnits: number;
      remainingUnits: number;
      disputedUnits: number;
      status: ReceiptStatus;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Common receipt authority for both pickup and delivery (S07.01d):
 * - Accepts verified carrier handover (ops actor) OR authenticated customer receipt
 *   matching authorized_customer_ref when carrier confirmation is unavailable.
 * - Duplicate confirmation (same operation key OR same evidenceRef) never reduces
 *   remaining quantity twice.
 * - Partial handover completes only the evidenced quantity and leaves remaining open.
 */
export async function recordHandoverReceipt(
  db: D1Database,
  principal: Principal,
  input: RecordHandoverReceiptInput,
): Promise<RecordHandoverReceiptResult> {
  const qtyReceived = input.quantityReceived;
  const qtyDisputed = input.quantityDisputed ?? 0;
  if (
    !Number.isSafeInteger(qtyReceived) ||
    qtyReceived < 0 ||
    !Number.isSafeInteger(qtyDisputed) ||
    qtyDisputed < 0 ||
    (qtyReceived === 0 && qtyDisputed === 0) ||
    input.evidenceRef.trim().length < 3 ||
    !isValidIso(input.occurredAt)
  ) {
    return { outcome: "invalid", reason: "invalid_receipt_evidence" };
  }

  const row = await db
    .prepare("SELECT * FROM handover_receipts WHERE id = ?")
    .bind(input.receiptId)
    .first<HandoverReceiptRow>();
  if (row === null) return { outcome: "not_found" };

  if (input.source === "carrier_handover") {
    if (!isOpsActor(principal)) return { outcome: "forbidden" };
  } else {
    if (principal.ref !== row.authorized_customer_ref) return { outcome: "forbidden" };
  }

  // Duplicate evidence protection: same evidence_ref never reduces quantity twice
  const dup = await db
    .prepare("SELECT id FROM handover_receipt_events WHERE receipt_id = ? AND evidence_ref = ?")
    .bind(row.id, input.evidenceRef.trim())
    .first<{ id: string }>();
  if (dup !== null) {
    return {
      outcome: "duplicate_evidence",
      receiptId: row.id,
      receivedUnits: row.received_units,
      remainingUnits: row.total_units - row.received_units,
      disputedUnits: row.disputed_units,
      status: row.status,
    };
  }

  const nextReceived = row.received_units + qtyReceived;
  const nextDisputed = row.disputed_units + qtyDisputed;
  if (nextReceived > row.total_units) {
    return { outcome: "blocked", reason: "quantity_exceeds_total_units" };
  }
  if (nextDisputed > row.total_units) {
    return { outcome: "blocked", reason: "disputed_exceeds_total_units" };
  }

  const nextStatus: ReceiptStatus =
    nextReceived === row.total_units
      ? "received"
      : nextReceived > 0
        ? "partially_received"
        : "open";
  const nextRemaining = row.total_units - nextReceived;

  const eventId = `hre_${(await digestToken(`hre:${row.id}:${input.evidenceRef.trim()}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify(["logistics.receipt_confirm", input]));

  const res = await runUpdate(db, {
    table: "handover_receipts",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.receipt_confirm",
      payloadHash,
    },
    set: {
      received_units: nextReceived,
      disputed_units: nextDisputed,
      status: nextStatus,
      actor_ref: principal.ref,
    },
    audit: {
      source: input.source,
      qty_received: qtyReceived,
      qty_disputed: qtyDisputed,
      status: nextStatus,
    },
    result: {
      receiptId: row.id,
      receivedUnits: nextReceived,
      remainingUnits: nextRemaining,
      disputedUnits: nextDisputed,
      status: nextStatus,
      revision: input.expectedRevision + 1,
    },
  });

  if (res.outcome === "applied") {
    await db
      .prepare(
        "INSERT OR IGNORE INTO handover_receipt_events (id, receipt_id, source, quantity_received, quantity_disputed, evidence_ref, actor_ref, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        eventId,
        row.id,
        input.source,
        qtyReceived,
        qtyDisputed,
        input.evidenceRef.trim(),
        principal.ref,
        input.occurredAt,
      )
      .run();
  }

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) =>
        v as {
          receiptId: string;
          receivedUnits: number;
          remainingUnits: number;
          disputedUnits: number;
          status: ReceiptStatus;
          revision: number;
        },
    );
    return {
      outcome: res.outcome,
      receiptId: prev?.receiptId ?? row.id,
      receivedUnits: prev?.receivedUnits ?? nextReceived,
      remainingUnits: prev?.remainingUnits ?? nextRemaining,
      disputedUnits: prev?.disputedUnits ?? nextDisputed,
      status: prev?.status ?? nextStatus,
      revision: prev?.revision ?? input.expectedRevision + 1,
      inferredCarrierFeePaid: false,
    };
  }
  return { outcome: res.outcome };
}

export interface EvaluateReceiptNoticesInput {
  key: string;
  receiptId: string;
  expectedRevision: number;
  nowIso: string;
}

export type EvaluateReceiptNoticesResult =
  | {
      outcome: "applied" | "replayed" | "noop";
      receiptId: string;
      sentNotices: ReceiptNoticeKind[];
      combined: boolean;
      suppressed: boolean;
      completedByTimer: false;
      forfeitedByTimer: false;
      remainingUnits: number;
      status: ReceiptStatus;
      revision: number;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Evaluates 24h reminder, 72h admin attention, and actual paid-storage start notice (S07.01i).
 * - Combines coincident notices into one evaluation pass.
 * - Suppresses all notices when remaining_units === 0 (received).
 * - Timer NEVER marks receipt, forfeiture, or auto-charge.
 */
export async function evaluateReceiptNotices(
  db: D1Database,
  principal: Principal,
  input: EvaluateReceiptNoticesInput,
): Promise<EvaluateReceiptNoticesResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.nowIso)) return { outcome: "invalid", reason: "invalid_timestamp" };

  const row = await db
    .prepare("SELECT * FROM handover_receipts WHERE id = ?")
    .bind(input.receiptId)
    .first<HandoverReceiptRow>();
  if (row === null) return { outcome: "not_found" };

  const remainingUnits = row.total_units - row.received_units;
  if (remainingUnits === 0 || row.status === "received") {
    return {
      outcome: "noop",
      receiptId: row.id,
      sentNotices: [],
      combined: false,
      suppressed: true,
      completedByTimer: false,
      forfeitedByTimer: false,
      remainingUnits: 0,
      status: row.status,
      revision: row.revision,
    };
  }

  const nowMs = Date.parse(input.nowIso);
  const milestoneMs = Date.parse(row.milestone_at);
  const elapsedHours = (nowMs - milestoneMs) / 3_600_000;

  const due: ReceiptNoticeKind[] = [];
  const set: Record<string, string | number | null> = { actor_ref: principal.ref };

  if (elapsedHours >= 24 && row.reminder_24h_sent_at === null) {
    due.push("reminder_24h");
    set.reminder_24h_sent_at = input.nowIso;
  }
  if (elapsedHours >= 72 && row.attention_72h_sent_at === null) {
    due.push("attention_72h");
    set.attention_72h_sent_at = input.nowIso;
  }
  if (
    row.paid_storage_start_at !== null &&
    nowMs >= Date.parse(row.paid_storage_start_at) &&
    row.storage_notice_sent_at === null
  ) {
    due.push("paid_storage_started");
    set.storage_notice_sent_at = input.nowIso;
  }

  if (due.length === 0) {
    return {
      outcome: "noop",
      receiptId: row.id,
      sentNotices: [],
      combined: false,
      suppressed: false,
      completedByTimer: false,
      forfeitedByTimer: false,
      remainingUnits,
      status: row.status,
      revision: row.revision,
    };
  }

  const payloadHash = await digestToken(JSON.stringify(["logistics.receipt_notice", input, due]));
  const res = await runUpdate(db, {
    table: "handover_receipts",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.receipt_notice",
      payloadHash,
    },
    set,
    audit: { count: due.length },
    result: { sentNotices: due, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { sentNotices: ReceiptNoticeKind[]; revision: number },
    );
    const notices = prev?.sentNotices ?? due;
    return {
      outcome: res.outcome,
      receiptId: row.id,
      sentNotices: notices,
      combined: notices.length > 1,
      suppressed: false,
      completedByTimer: false,
      forfeitedByTimer: false,
      remainingUnits,
      status: row.status,
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  return { outcome: res.outcome };
}

export interface ReportStorageIssueInput {
  key: string;
  receiptId: string;
  expectedRevision: number;
  occurredAt: string;
}

export type ReportStorageIssueResult =
  | {
      outcome: "applied" | "replayed";
      receiptId: string;
      storageExceptionOpen: true;
      storageCollectedDirectlyByCarrier: true;
      isShopCharge: false;
      lawfulPickupRightsPreserved: true;
      titleTransferred: false;
      revision: number;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Routes carrier-reported expired paid storage or disputed storage charge to existing
 * admin exception review without automatic deduction, appropriation, or title transfer (S08.03a).
 */
export async function reportStorageIssue(
  db: D1Database,
  principal: Principal,
  input: ReportStorageIssueInput,
): Promise<ReportStorageIssueResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.occurredAt)) return { outcome: "invalid", reason: "invalid_timestamp" };

  const row = await db
    .prepare("SELECT * FROM handover_receipts WHERE id = ?")
    .bind(input.receiptId)
    .first<HandoverReceiptRow>();
  if (row === null) return { outcome: "not_found" };

  const payloadHash = await digestToken(JSON.stringify(["logistics.storage_exception", input]));
  const res = await runUpdate(db, {
    table: "handover_receipts",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.storage_exception",
      payloadHash,
    },
    set: {
      storage_exception_open: 1,
      actor_ref: principal.ref,
    },
    audit: { status: "exception_open" },
    result: { revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { revision: number });
    return {
      outcome: res.outcome,
      receiptId: row.id,
      storageExceptionOpen: true,
      storageCollectedDirectlyByCarrier: true,
      isShopCharge: false,
      lawfulPickupRightsPreserved: true,
      titleTransferred: false,
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  return { outcome: res.outcome };
}
