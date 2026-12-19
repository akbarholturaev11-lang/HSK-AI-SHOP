// Step 9.7: C07.1-C07.3 & C15.1-C15.4 Private payment receipt submission,
// history, and fail-closed P4 receiving instruction resolver
// (PLAN S04.01j, S08.01a).
//
// - Shows ONLY verified instructions supplied by the P4 contract; returns
//   unavailable when the P4 gate is not ready.
// - Binds each private receipt upload to an existing customer-owned order
//   intent, customer-owned evidence_objects row, and receiving_revision.
// - Uploading the same receipt twice yields ONE pending_review record and
//   NEVER recognizes payment (payment_state stays pending_verification).
// - Losing Web Push or revoking a notification channel NEVER blocks uploading
//   a receipt or viewing receipt history for an existing order.

export type PaymentReceiptStatus = "pending_review" | "matched" | "rejected" | "superseded";

export interface VerifiedPaymentInstruction {
  receivingMethodId: string;
  receivingRevision: number;
  methodLabel: string;
  recipientName: string;
  accountMasked: string;
  referenceCode: string;
  amountDueTjsMinor: number;
  currency: "TJS";
  expiresAt: string;
}

export type PaymentInstructionResolution =
  | { available: true; instruction: VerifiedPaymentInstruction; reason: null }
  | { available: false; instruction: null; reason: "p4_gate_unavailable" };

export function resolvePaymentInstructions(input: {
  gateAvailable: boolean;
  verifiedInstruction: VerifiedPaymentInstruction | null;
}): PaymentInstructionResolution {
  if (
    !input.gateAvailable ||
    input.verifiedInstruction === null ||
    !Number.isInteger(input.verifiedInstruction.receivingRevision) ||
    input.verifiedInstruction.receivingRevision < 1 ||
    input.verifiedInstruction.receivingMethodId.trim().length === 0
  ) {
    return { available: false, instruction: null, reason: "p4_gate_unavailable" };
  }
  return { available: true, instruction: input.verifiedInstruction, reason: null };
}

export interface PaymentReceiptRecord {
  id: string;
  orderId: string;
  customerId: string;
  evidenceId: string;
  receivingMethodId: string;
  receivingRevision: number;
  claimedAmountTjsMinor: number | null;
  status: PaymentReceiptStatus;
  operationKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubmitPaymentReceiptInput {
  orderId: string;
  customerId: string;
  evidenceId: string;
  receivingMethodId: string;
  receivingRevision: number;
  claimedAmountTjsMinor?: number | null;
  operationKey: string;
  now?: Date;
}

export type SubmitPaymentReceiptResult =
  | {
      ok: true;
      outcome: "created" | "replayed";
      receipt: PaymentReceiptRecord;
      paymentRecognized: false;
    }
  | {
      ok: false;
      outcome:
        | "order_not_found"
        | "forbidden_order"
        | "foreign_evidence"
        | "invalid_request";
      error: string;
    };

interface ReceiptRow {
  id: string;
  order_id: string;
  customer_id: string;
  evidence_id: string;
  receiving_method_id: string;
  receiving_revision: number;
  claimed_amount_tjs_minor: number | null;
  status: PaymentReceiptStatus;
  operation_key: string;
  created_at: string;
  updated_at: string;
}

const OP_KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;

function randomId(prefix: "prc" | "ome"): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

function mapReceipt(row: ReceiptRow): PaymentReceiptRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    customerId: row.customer_id,
    evidenceId: row.evidence_id,
    receivingMethodId: row.receiving_method_id,
    receivingRevision: row.receiving_revision,
    claimedAmountTjsMinor: row.claimed_amount_tjs_minor,
    status: row.status,
    operationKey: row.operation_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function submitPaymentReceipt(
  db: D1Database,
  input: SubmitPaymentReceiptInput,
): Promise<SubmitPaymentReceiptResult> {
  if (
    !OP_KEY_RE.test(input.operationKey) ||
    input.receivingMethodId.trim().length === 0 ||
    !Number.isInteger(input.receivingRevision) ||
    input.receivingRevision < 1 ||
    (input.claimedAmountTjsMinor !== undefined &&
      input.claimedAmountTjsMinor !== null &&
      (!Number.isSafeInteger(input.claimedAmountTjsMinor) || input.claimedAmountTjsMinor < 0))
  ) {
    return { ok: false, outcome: "invalid_request", error: "Invalid receipt submission fields" };
  }

  // Verify order exists and belongs to customer.
  // Deliberately does NOT gate on notification channel / Web Push readiness:
  // losing Push can never block uploading a receipt for an existing order.
  const order = await db
    .prepare("SELECT id, customer_id, payment_state FROM orders WHERE id = ?")
    .bind(input.orderId)
    .first<{ id: string; customer_id: string; payment_state: string }>();

  if (order === null) {
    return { ok: false, outcome: "order_not_found", error: "Order not found" };
  }
  if (order.customer_id !== input.customerId) {
    return { ok: false, outcome: "forbidden_order", error: "Order belongs to another customer" };
  }

  // Verify private evidence_objects row is owned by this customer.
  const evidence = await db
    .prepare(
      `SELECT id FROM evidence_objects
       WHERE id = ? AND owner_kind = 'customer' AND owner_ref = ?`,
    )
    .bind(input.evidenceId, input.customerId)
    .first<{ id: string }>();
  if (evidence === null) {
    return {
      ok: false,
      outcome: "foreign_evidence",
      error: "Receipt evidence is missing or not owned by customer",
    };
  }

  // Dedupe check: uploading the same evidence or same operationKey twice
  // yields ONE pending_review record without creating duplicates.
  const existing = await db
    .prepare(
      `SELECT * FROM payment_receipt_submissions
       WHERE order_id = ? AND (evidence_id = ? OR operation_key = ?)
       LIMIT 1`,
    )
    .bind(input.orderId, input.evidenceId, input.operationKey)
    .first<ReceiptRow>();
  if (existing !== null) {
    return {
      ok: true,
      outcome: "replayed",
      receipt: mapReceipt(existing),
      paymentRecognized: false,
    };
  }

  const nowIso = (input.now ?? new Date()).toISOString();
  const receiptId = randomId("prc");
  const eventId = randomId("ome");
  const claimedMinor = input.claimedAmountTjsMinor ?? null;

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO payment_receipt_submissions (
             id, order_id, customer_id, evidence_id, receiving_method_id,
             receiving_revision, claimed_amount_tjs_minor, status,
             operation_key, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?)`,
        )
        .bind(
          receiptId,
          order.id,
          input.customerId,
          input.evidenceId,
          input.receivingMethodId.trim(),
          input.receivingRevision,
          claimedMinor,
          input.operationKey,
          nowIso,
          nowIso,
        ),
      // Move payment_state to pending_verification (NEVER verified_paid!).
      db
        .prepare(
          `UPDATE orders
           SET payment_state = CASE
                 WHEN payment_state IN ('not_started', 'awaiting_payment') THEN 'pending_verification'
                 ELSE payment_state
               END,
               updated_at = ?,
               revision = revision + 1,
               last_operation_key = ?
           WHERE id = ?`,
        )
        .bind(nowIso, input.operationKey, order.id),
      db
        .prepare(
          `INSERT OR IGNORE INTO order_material_events (
             id, order_id, event_type, actor_type, actor_id, reason,
             after_json, evidence_ref, operation_key, created_at
           ) VALUES (?, ?, 'payment_receipt_uploaded', 'customer', ?, 'Customer uploaded payment receipt for review', ?, ?, ?, ?)`,
        )
        .bind(
          eventId,
          order.id,
          input.customerId,
          JSON.stringify({
            receipt_id: receiptId,
            evidence_id: input.evidenceId,
            receiving_method_id: input.receivingMethodId.trim(),
            receiving_revision: input.receivingRevision,
            status: "pending_review",
          }),
          input.evidenceId,
          input.operationKey,
          nowIso,
        ),
    ]);

    const created = await db
      .prepare("SELECT * FROM payment_receipt_submissions WHERE id = ?")
      .bind(receiptId)
      .first<ReceiptRow>();
    if (created === null) {
      return { ok: false, outcome: "invalid_request", error: "Failed to persist receipt" };
    }
    return {
      ok: true,
      outcome: "created",
      receipt: mapReceipt(created),
      paymentRecognized: false,
    };
  } catch {
    // Concurrent duplicate upload hit UNIQUE(order_id, evidence_id) or (order_id, operation_key).
    const winner = await db
      .prepare(
        `SELECT * FROM payment_receipt_submissions
         WHERE order_id = ? AND (evidence_id = ? OR operation_key = ?)
         LIMIT 1`,
      )
      .bind(input.orderId, input.evidenceId, input.operationKey)
      .first<ReceiptRow>();
    if (winner !== null) {
      return {
        ok: true,
        outcome: "replayed",
        receipt: mapReceipt(winner),
        paymentRecognized: false,
      };
    }
    return { ok: false, outcome: "invalid_request", error: "Duplicate receipt conflict" };
  }
}

export async function listCustomerPaymentReceipts(
  db: D1Database,
  customerId: string,
  filter?: { orderId?: string; status?: PaymentReceiptStatus | "all" },
): Promise<PaymentReceiptRecord[]> {
  const clauses: string[] = ["customer_id = ?"];
  const params: unknown[] = [customerId];

  if (filter?.orderId !== undefined) {
    clauses.push("order_id = ?");
    params.push(filter.orderId);
  }
  if (filter?.status !== undefined && filter.status !== "all") {
    clauses.push("status = ?");
    params.push(filter.status);
  }

  const res = await db
    .prepare(
      `SELECT * FROM payment_receipt_submissions
       WHERE ${clauses.join(" AND ")}
       ORDER BY created_at DESC, id DESC`,
    )
    .bind(...params)
    .all<ReceiptRow>();

  return res.results.map(mapReceipt);
}
