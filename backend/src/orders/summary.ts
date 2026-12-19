// Step 9.6: C08.1-C08.4 verified order summary projections
// (PLAN S04.01g, S04.04a, S07.01h).
//
// - Pure projections of verified database facts across Active / Requests / History.
// - Partial receipt NEVER completes an order (receivedQty < orderedQty stays active).
// - Unknown ETA stays explicitly `unknown` (never invents a fallback date).
// - A pending case outranks routine progress without hiding actual payment facts.
// - A lost/revoked notification channel surfaces a non-blocking repair flag
//   and NEVER gates access to existing orders.
import { checkNotificationReadiness } from "../notifications/channels";
import type {
  LogisticsState,
  OrderKind,
  OrderStatus,
  PaymentState,
  ProcurementState,
} from "./intent";

export type OrdersTab = "active" | "requests" | "history";

export type HeadlinePriority =
  | "pending_case"
  | "partial_receipt"
  | "routine_progress"
  | "completed"
  | "cancelled";

export interface PendingCaseFact {
  caseId: string;
  kind: "return" | "refund" | "dispute" | "support";
  status: "open" | "under_review" | "action_required";
  summary: string;
}

export interface OrderExternalFacts {
  receivedQty?: number;
  verifiedPaidTjsMinor?: number;
  verifiedEtaIso?: string | null;
  pendingCase?: PendingCaseFact | null;
}

export interface OrderSummaryProjection {
  orderId: string;
  orderRef: string;
  tab: OrdersTab;
  orderKind: OrderKind;
  itemTitle: string;
  orderedQty: number;
  receivedQty: number;
  isPartialReceipt: boolean;
  isCompleted: boolean;
  headlinePriority: HeadlinePriority;
  orderStatus: OrderStatus;
  paymentFact: {
    paymentState: PaymentState;
    verifiedPaidTjsMinor: number;
    quotedTotalTjsMinor: number | null;
  };
  procurementState: ProcurementState;
  logisticsState: LogisticsState;
  eta: {
    status: "verified" | "unknown";
    isoDate: string | null;
  };
  pendingCase: PendingCaseFact | null;
  activeQuoteRevision: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerOrdersListProjection {
  channelNeedsRepair: boolean;
  active: OrderSummaryProjection[];
  requests: OrderSummaryProjection[];
  history: OrderSummaryProjection[];
}

interface OrderJoinRow {
  id: string;
  order_ref: string;
  order_kind: OrderKind;
  order_status: OrderStatus;
  payment_state: PaymentState;
  procurement_state: ProcurementState;
  logistics_state: LogisticsState;
  quoted_total_tjs_minor: number | null;
  active_quote_revision: number;
  created_at: string;
  updated_at: string;
  quantity: number;
  title_tj_snapshot: string | null;
  title_ru_snapshot: string | null;
  inquiry_description: string | null;
}

export function projectOrderSummary(
  row: OrderJoinRow,
  facts: OrderExternalFacts = {},
): OrderSummaryProjection {
  const orderedQty = row.quantity;
  const rawReceived =
    facts.receivedQty !== undefined
      ? facts.receivedQty
      : row.logistics_state === "received"
        ? orderedQty
        : 0;
  const receivedQty = Math.max(0, Math.min(orderedQty, rawReceived));
  const isPartialReceipt = receivedQty > 0 && receivedQty < orderedQty;
  const pendingCase = facts.pendingCase ?? null;

  // Partial receipt or an open pending case NEVER completes an order.
  const isCompleted =
    row.order_status === "completed" &&
    !isPartialReceipt &&
    receivedQty >= orderedQty &&
    pendingCase === null;

  const isCancelled = row.order_status === "cancelled" && pendingCase === null;

  let tab: OrdersTab;
  if (isCompleted || isCancelled) {
    tab = "history";
  } else if (
    row.order_kind === "custom_inquiry" &&
    pendingCase === null &&
    !isPartialReceipt &&
    (row.order_status === "inquiry_submitted" ||
      row.order_status === "quote_pending" ||
      row.order_status === "quote_ready" ||
      row.order_status === "expired")
  ) {
    tab = "requests";
  } else {
    tab = "active";
  }

  // Pending case always outranks routine progress (and partial receipt).
  let headlinePriority: HeadlinePriority;
  if (pendingCase !== null) {
    headlinePriority = "pending_case";
  } else if (isPartialReceipt) {
    headlinePriority = "partial_receipt";
  } else if (isCompleted) {
    headlinePriority = "completed";
  } else if (isCancelled) {
    headlinePriority = "cancelled";
  } else {
    headlinePriority = "routine_progress";
  }

  const verifiedEta =
    facts.verifiedEtaIso !== undefined &&
    facts.verifiedEtaIso !== null &&
    facts.verifiedEtaIso.trim().length > 0
      ? facts.verifiedEtaIso.trim()
      : null;

  const itemTitle =
    row.title_tj_snapshot ??
    row.title_ru_snapshot ??
    row.inquiry_description ??
    row.order_ref;

  return {
    orderId: row.id,
    orderRef: row.order_ref,
    tab,
    orderKind: row.order_kind,
    itemTitle,
    orderedQty,
    receivedQty,
    isPartialReceipt,
    isCompleted,
    headlinePriority,
    orderStatus: isPartialReceipt && row.order_status === "completed" ? "active" : row.order_status,
    paymentFact: {
      paymentState: row.payment_state,
      verifiedPaidTjsMinor: facts.verifiedPaidTjsMinor ?? 0,
      quotedTotalTjsMinor: row.quoted_total_tjs_minor,
    },
    procurementState: row.procurement_state,
    logisticsState: row.logistics_state,
    eta:
      verifiedEta !== null
        ? { status: "verified", isoDate: verifiedEta }
        : { status: "unknown", isoDate: null },
    pendingCase,
    activeQuoteRevision: row.active_quote_revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listCustomerOrderSummaries(
  db: D1Database,
  customerId: string,
  externalFactsByOrderId: Record<string, OrderExternalFacts> = {},
): Promise<CustomerOrdersListProjection> {
  // Check channel readiness for non-blocking repair banner only — NEVER gate reads.
  const readiness = await checkNotificationReadiness(db, customerId);
  const channelNeedsRepair = !readiness.ready;

  const rows = await db
    .prepare(
      `SELECT o.id, o.order_ref, o.order_kind, o.order_status, o.payment_state,
              o.procurement_state, o.logistics_state, o.quoted_total_tjs_minor,
              o.active_quote_revision, o.created_at, o.updated_at,
              oi.quantity, oi.title_tj_snapshot, oi.title_ru_snapshot, oi.inquiry_description
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id AND oi.line_no = 1
       WHERE o.customer_id = ?
       ORDER BY o.created_at DESC, o.id DESC`,
    )
    .bind(customerId)
    .all<OrderJoinRow>();

  const active: OrderSummaryProjection[] = [];
  const requests: OrderSummaryProjection[] = [];
  const history: OrderSummaryProjection[] = [];

  for (const row of rows.results) {
    const projected = projectOrderSummary(row, externalFactsByOrderId[row.id]);
    if (projected.tab === "active") active.push(projected);
    else if (projected.tab === "requests") requests.push(projected);
    else history.push(projected);
  }

  return { channelNeedsRepair, active, requests, history };
}

export async function getCustomerOrderSummary(
  db: D1Database,
  customerId: string,
  orderId: string,
  externalFacts: OrderExternalFacts = {},
): Promise<{ channelNeedsRepair: boolean; summary: OrderSummaryProjection } | null> {
  const readiness = await checkNotificationReadiness(db, customerId);
  const row = await db
    .prepare(
      `SELECT o.id, o.order_ref, o.order_kind, o.order_status, o.payment_state,
              o.procurement_state, o.logistics_state, o.quoted_total_tjs_minor,
              o.active_quote_revision, o.created_at, o.updated_at,
              oi.quantity, oi.title_tj_snapshot, oi.title_ru_snapshot, oi.inquiry_description
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id AND oi.line_no = 1
       WHERE o.customer_id = ? AND o.id = ?`,
    )
    .bind(customerId, orderId)
    .first<OrderJoinRow>();

  if (row === null) return null;
  return {
    channelNeedsRepair: !readiness.ready,
    summary: projectOrderSummary(row, externalFacts),
  };
}
