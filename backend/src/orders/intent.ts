// Step 9.1. Guarded single-item order and inquiry intent command
// (PLAN S04.01e, S04.02a, S07.01h, S07.02a, S07.02b, S07.02c).
//
// - Enforces verified ownership, exact positive integer quantity and the
//   single-SKU v1 boundary (no mixed cart).
// - A request for goods from China is accepted before a notification channel is
//   connected (owner decision 2026-12-29): the buyer connects Telegram with one
//   tap from the accepted screen. A price goes out, and money is taken, only
//   from a connected buyer (checkout-authority.ts). A catalog forward sale still
//   needs the channel first.
// - Shares one canonical logical intent across browser and Telegram Mini App
//   via UNIQUE(customer_id, intent_key) + canonical payload hash.
// - Guards the atomic D1 batch against a racing channel revocation so a stale
//   channel commits zero rows for a new request while NEVER blocking access to
//   an existing order or inquiry.
import {
  assertCustomerCanStartNewActivity,
  canAccessRestrictedService,
} from "../account/deletion";
import { digestToken } from "../auth/credentials";
import { pauseActive } from "../db";
import { prefixedHexId, randomHex } from "../lib/ids";
import { quarantinedSql } from "../recovery/gates";
import { checkNotificationReadiness } from "../notifications/channels";
import { CUSTOM_SOURCING_EVENT } from "../outbox/custom-sourcing";

export type OrderKind = "china_catalog" | "custom_inquiry";
export type ContractModel = "salam_forward" | "wakalah_agency";
export type OrderOriginHost = "browser" | "miniapp";

export type OrderStatus =
  | "inquiry_submitted"
  | "quote_pending"
  | "quote_ready"
  | "awaiting_payment"
  | "active"
  | "completed"
  | "cancelled"
  | "expired"
  | "exception";

export type PaymentState =
  | "not_started"
  | "awaiting_payment"
  | "pending_verification"
  | "partially_paid"
  | "verified_paid"
  | "refund_pending"
  | "refunded"
  | "exception";

export type ProcurementState =
  | "not_started"
  | "sourcing"
  | "quote_ready"
  | "quote_expired"
  | "ready_to_purchase"
  | "purchasing"
  | "purchased"
  | "exception";

export type LogisticsState =
  | "not_started"
  | "cargo_accepted"
  | "in_transit"
  | "arrived_tj"
  | "ready_for_collection"
  | "delivery_requested"
  | "out_for_delivery"
  | "received"
  | "exception";

export interface CatalogOrderLineInput {
  kind: "china_catalog";
  skuId: string;
  quantity: number;
  bundleVersion?: number | null;
}

export interface CustomInquiryLineInput {
  kind: "custom_inquiry";
  description: string;
  quantity: number;
  sourceUrl?: string | null;
  preferences?: string | null;
  attachmentEvidenceIds?: string[];
}

export type OrderLineInput = CatalogOrderLineInput | CustomInquiryLineInput;

export interface SubmitOrderIntentInput {
  customerId: string;
  intentKey: string;
  originHost: OrderOriginHost;
  /** Set by the authenticated HTTP adapter, never read from request JSON. */
  credentialId?: string;
  items: OrderLineInput[];
  /**
   * Optional binding revision observed at checkout/inquiry review time.
   * If the customer's active notification channel changed or was revoked
   * before commit, the fresh submission is rejected with zero writes.
   */
  expectedNotificationRevision?: number;
}

export type OrderIntentErrorCode =
  | "invalid_intent_key"
  | "invalid_items"
  | "multi_item_not_supported"
  | "invalid_quantity"
  | "invalid_inquiry_description"
  | "invalid_attachment"
  | "customer_not_found"
  | "account_deletion_pending"
  | "account_deleted"
  | "reachability_required"
  | "stale_notification_channel"
  | "offer_not_orderable"
  | "intent_conflict"
  | "paused"
  | "session_changed";

export interface OrderIntentRecord {
  id: string;
  orderRef: string;
  customerId: string;
  intentKey: string;
  intentPayloadHash: string;
  orderKind: OrderKind;
  contractModel: ContractModel;
  originHost: OrderOriginHost;
  notificationBindingId: string;
  notificationBindingRevision: number;
  orderStatus: OrderStatus;
  paymentState: PaymentState;
  procurementState: ProcurementState;
  logisticsState: LogisticsState;
  currency: "TJS";
  quotedTotalTjsMinor: number | null;
  activeQuoteRevision: number;
  consentRevision: number;
  createdAt: string;
  updatedAt: string;
  revision: number;
  lastOperationKey: string;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  customerId: string;
  lineNo: number;
  itemKind: OrderKind;
  productId: string | null;
  skuId: string | null;
  offerId: string | null;
  bundleVersion: number | null;
  variantKeySnapshot: string | null;
  titleTjSnapshot: string | null;
  titleRuSnapshot: string | null;
  quantity: number;
  unitPriceTjsMinor: number | null;
  lineTotalTjsMinor: number | null;
  currency: "TJS";
  inquiryDescription: string | null;
  inquirySourceUrl: string | null;
  inquiryPreferences: string | null;
  attachmentEvidenceIds: string[];
  createdAt: string;
}

export interface OrderMaterialEventRecord {
  id: string;
  orderId: string;
  orderItemId: string | null;
  eventType: string;
  actorType: "customer" | "owner" | "agent" | "system";
  actorId: string;
  reason: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  evidenceRef: string | null;
  operationKey: string;
  createdAt: string;
}

export interface OrderIntentBundle {
  order: OrderIntentRecord;
  items: OrderItemRecord[];
}

export type SubmitOrderIntentResult =
  | {
      ok: true;
      outcome: "created" | "replayed";
      order: OrderIntentRecord;
      item: OrderItemRecord;
      errorCode: null;
    }
  | {
      ok: false;
      outcome: "rejected";
      order: null;
      item: null;
      errorCode: OrderIntentErrorCode;
    };

const INTENT_KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const EVIDENCE_ID_RE = /^[A-Za-z0-9_:-]{6,64}$/;
const MAX_QUANTITY = 1000;
const MAX_ATTACHMENTS = 5;

const newOpaqueId = (prefix: "ord" | "oi" | "ome") => prefixedHexId(prefix, 12);

function newOrderRef(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const suffix = randomHex(3).toUpperCase();
  return `HSK-${y}${m}${d}-${suffix}`;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeOptionalText(value: string | null | undefined, maxLen: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, maxLen);
}

interface OrderRow {
  id: string;
  order_ref: string;
  customer_id: string;
  intent_key: string;
  intent_payload_hash: string;
  order_kind: OrderKind;
  contract_model: ContractModel;
  origin_host: OrderOriginHost;
  notification_binding_id: string;
  notification_binding_revision: number;
  order_status: OrderStatus;
  payment_state: PaymentState;
  procurement_state: ProcurementState;
  logistics_state: LogisticsState;
  currency: "TJS";
  quoted_total_tjs_minor: number | null;
  active_quote_revision: number;
  consent_revision: number;
  created_at: string;
  updated_at: string;
  revision: number;
  last_operation_key: string;
}

interface OrderItemRow {
  id: string;
  order_id: string;
  customer_id: string;
  line_no: number;
  item_kind: OrderKind;
  product_id: string | null;
  sku_id: string | null;
  offer_id: string | null;
  bundle_version: number | null;
  variant_key_snapshot: string | null;
  title_tj_snapshot: string | null;
  title_ru_snapshot: string | null;
  quantity: number;
  unit_price_tjs_minor: number | null;
  line_total_tjs_minor: number | null;
  currency: "TJS";
  inquiry_description: string | null;
  inquiry_source_url: string | null;
  inquiry_preferences: string | null;
  attachment_evidence_ids: string;
  created_at: string;
}

interface MaterialEventRow {
  id: string;
  order_id: string;
  order_item_id: string | null;
  event_type: string;
  actor_type: "customer" | "owner" | "agent" | "system";
  actor_id: string;
  reason: string | null;
  before_json: string | null;
  after_json: string | null;
  evidence_ref: string | null;
  operation_key: string;
  created_at: string;
}

function mapOrder(row: OrderRow): OrderIntentRecord {
  return {
    id: row.id,
    orderRef: row.order_ref,
    customerId: row.customer_id,
    intentKey: row.intent_key,
    intentPayloadHash: row.intent_payload_hash,
    orderKind: row.order_kind,
    contractModel: row.contract_model,
    originHost: row.origin_host,
    notificationBindingId: row.notification_binding_id,
    notificationBindingRevision: row.notification_binding_revision,
    orderStatus: row.order_status,
    paymentState: row.payment_state,
    procurementState: row.procurement_state,
    logisticsState: row.logistics_state,
    currency: row.currency,
    quotedTotalTjsMinor: row.quoted_total_tjs_minor,
    activeQuoteRevision: row.active_quote_revision,
    consentRevision: row.consent_revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: row.revision,
    lastOperationKey: row.last_operation_key,
  };
}

function mapOrderItem(row: OrderItemRow): OrderItemRecord {
  let attachments: string[] = [];
  try {
    const parsed = JSON.parse(row.attachment_evidence_ids) as unknown;
    if (Array.isArray(parsed)) {
      attachments = parsed.filter((v): v is string => typeof v === "string");
    }
  } catch {
    attachments = [];
  }

  return {
    id: row.id,
    orderId: row.order_id,
    customerId: row.customer_id,
    lineNo: row.line_no,
    itemKind: row.item_kind,
    productId: row.product_id,
    skuId: row.sku_id,
    offerId: row.offer_id,
    bundleVersion: row.bundle_version,
    variantKeySnapshot: row.variant_key_snapshot,
    titleTjSnapshot: row.title_tj_snapshot,
    titleRuSnapshot: row.title_ru_snapshot,
    quantity: row.quantity,
    unitPriceTjsMinor: row.unit_price_tjs_minor,
    lineTotalTjsMinor: row.line_total_tjs_minor,
    currency: row.currency,
    inquiryDescription: row.inquiry_description,
    inquirySourceUrl: row.inquiry_source_url,
    inquiryPreferences: row.inquiry_preferences,
    attachmentEvidenceIds: attachments,
    createdAt: row.created_at,
  };
}

function mapMaterialEvent(row: MaterialEventRow): OrderMaterialEventRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    orderItemId: row.order_item_id,
    eventType: row.event_type,
    actorType: row.actor_type,
    actorId: row.actor_id,
    reason: row.reason,
    beforeJson: row.before_json,
    afterJson: row.after_json,
    evidenceRef: row.evidence_ref,
    operationKey: row.operation_key,
    createdAt: row.created_at,
  };
}

async function computeIntentPayloadHash(
  customerId: string,
  line: OrderLineInput,
): Promise<string> {
  // Deliberately excludes originHost so concurrent browser + Mini App
  // submissions of the same logical intent resolve to one canonical record.
  if (line.kind === "china_catalog") {
    return sha256Hex(
      JSON.stringify({
        v: 1,
        customerId,
        kind: line.kind,
        skuId: line.skuId,
        quantity: line.quantity,
        bundleVersion: line.bundleVersion ?? null,
      }),
    );
  }
  const attachments = [...(line.attachmentEvidenceIds ?? [])].sort();
  return sha256Hex(
    JSON.stringify({
      v: 1,
      customerId,
      kind: line.kind,
      description: line.description.trim(),
      quantity: line.quantity,
      sourceUrl: normalizeOptionalText(line.sourceUrl, 1000),
      preferences: normalizeOptionalText(line.preferences, 1000),
      attachmentEvidenceIds: attachments,
    }),
  );
}

async function loadIntentByKey(
  db: D1Database,
  customerId: string,
  intentKey: string,
): Promise<{ order: OrderIntentRecord; item: OrderItemRecord } | null> {
  const orderRow = await db
    .prepare(
      `SELECT id, order_ref, customer_id, intent_key, intent_payload_hash,
              order_kind, contract_model, origin_host, notification_binding_id,
              notification_binding_revision, order_status, payment_state,
              procurement_state, logistics_state, currency, quoted_total_tjs_minor,
              active_quote_revision, consent_revision, created_at, updated_at,
              revision, last_operation_key
       FROM orders
       WHERE customer_id = ? AND intent_key = ?`,
    )
    .bind(customerId, intentKey)
    .first<OrderRow>();

  if (orderRow === null) return null;

  const itemRow = await db
    .prepare(
      `SELECT id, order_id, customer_id, line_no, item_kind, product_id, sku_id,
              offer_id, bundle_version, variant_key_snapshot, title_tj_snapshot,
              title_ru_snapshot, quantity, unit_price_tjs_minor, line_total_tjs_minor,
              currency, inquiry_description, inquiry_source_url, inquiry_preferences,
              attachment_evidence_ids, created_at
       FROM order_items
       WHERE order_id = ? AND line_no = 1`,
    )
    .bind(orderRow.id)
    .first<OrderItemRow>();

  if (itemRow === null) return null;

  return { order: mapOrder(orderRow), item: mapOrderItem(itemRow) };
}

interface CatalogOfferSnapshotRow {
  product_id: string;
  product_status: string;
  title_tj: string;
  title_ru: string;
  sku_id: string;
  sku_status: string;
  variant_key: string;
  offer_id: string;
  offer_status: string;
  price_tjs_minor: number | null;
  availability_state: string;
}

/**
 * Guarded single-item order or custom inquiry submission command.
 *
 * - Rejects multi-SKU baskets (S04.02a / S07.02b) and invalid quantities before
 *   touching the database.
 * - Replays an existing matching logical intent across browser and Mini App
 *   without requiring a fresh notification check (a revoked channel never
 *   blocks access to an already-created intent).
 * - For a fresh submission, enforces active account status (blocks pending or
 *   completed deletion), current verified notification reachability, optional
 *   expectedNotificationRevision CAS, and atomic D1 batch insertion.
 */
export async function submitOrderIntent(
  db: D1Database,
  input: SubmitOrderIntentInput,
  now: Date = new Date(),
): Promise<SubmitOrderIntentResult> {
  if (!INTENT_KEY_RE.test(input.intentKey)) {
    return { ok: false, outcome: "rejected", order: null, item: null, errorCode: "invalid_intent_key" };
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { ok: false, outcome: "rejected", order: null, item: null, errorCode: "invalid_items" };
  }
  if (input.items.length > 1) {
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      errorCode: "multi_item_not_supported",
    };
  }

  const line = input.items[0];
  if (line === undefined) {
    return { ok: false, outcome: "rejected", order: null, item: null, errorCode: "invalid_items" };
  }
  if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY) {
    return { ok: false, outcome: "rejected", order: null, item: null, errorCode: "invalid_quantity" };
  }

  let normalizedAttachments: string[] = [];
  if (line.kind === "custom_inquiry") {
    const desc = line.description.trim();
    if (desc.length === 0 || desc.length > 2000) {
      return {
        ok: false,
        outcome: "rejected",
        order: null,
        item: null,
        errorCode: "invalid_inquiry_description",
      };
    }
    const rawAttachments = line.attachmentEvidenceIds ?? [];
    if (rawAttachments.length > MAX_ATTACHMENTS) {
      return {
        ok: false,
        outcome: "rejected",
        order: null,
        item: null,
        errorCode: "invalid_attachment",
      };
    }
    for (const id of rawAttachments) {
      if (!EVIDENCE_ID_RE.test(id)) {
        return {
          ok: false,
          outcome: "rejected",
          order: null,
          item: null,
          errorCode: "invalid_attachment",
        };
      }
    }
    normalizedAttachments = [...new Set(rawAttachments)].sort();
  }

  const payloadHash = await computeIntentPayloadHash(input.customerId, line);

  // Fast idempotent replay path: an existing intent is ALWAYS readable/replayable
  // by its owner even if their notification channel was later revoked.
  const existing = await loadIntentByKey(db, input.customerId, input.intentKey);
  if (existing !== null) {
    if (existing.order.intentPayloadHash === payloadHash) {
      return {
        ok: true,
        outcome: "replayed",
        order: existing.order,
        item: existing.item,
        errorCode: null,
      };
    }
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      errorCode: "intent_conflict",
    };
  }

  if (await pauseActive(db, ["new_orders"])) {
    return { ok: false, outcome: "rejected", order: null, item: null, errorCode: "paused" };
  }

  // Fresh submission gate 1: account must be active (not pending deletion / deleted).
  const activityGuard = await assertCustomerCanStartNewActivity(db, input.customerId);
  if (!activityGuard.allowed) {
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      errorCode: activityGuard.reason,
    };
  }

  // Fresh submission gate 2: active verified off-site notification channel.
  const readiness = await checkNotificationReadiness(db, input.customerId);
  const connected = readiness.ready && readiness.activeBinding !== null;
  if (!connected && line.kind !== "custom_inquiry") {
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      errorCode: "reachability_required",
    };
  }

  if (
    input.expectedNotificationRevision !== undefined &&
    readiness.bindingRevision !== input.expectedNotificationRevision
  ) {
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      errorCode: "stale_notification_channel",
    };
  }

  // Fresh submission gate 3: resolve authoritative catalog offer for china_catalog.
  let catalogSnapshot: CatalogOfferSnapshotRow | null = null;
  let unitPriceTjsMinor: number | null = null;
  let lineTotalTjsMinor: number | null = null;
  let bundleVersion: number | null = null;

  if (line.kind === "china_catalog") {
    catalogSnapshot = await db
      .prepare(
        `SELECT p.id AS product_id,
                p.status AS product_status,
                p.title_tj AS title_tj,
                p.title_ru AS title_ru,
                s.id AS sku_id,
                s.status AS sku_status,
                s.variant_key AS variant_key,
                o.id AS offer_id,
                o.status AS offer_status,
                o.price_tjs_minor AS price_tjs_minor,
                o.availability_state AS availability_state
         FROM offers o
         JOIN skus s ON s.id = o.sku_id
         JOIN products p ON p.id = s.product_id
         WHERE o.sku_id = ? AND o.channel = 'china'`,
      )
      .bind(line.skuId)
      .first<CatalogOfferSnapshotRow>();

    if (
      catalogSnapshot === null ||
      catalogSnapshot.product_status !== "PUBLISHED" ||
      catalogSnapshot.sku_status !== "ACTIVE" ||
      catalogSnapshot.offer_status !== "PUBLISHED" ||
      catalogSnapshot.availability_state === "out_of_stock" ||
      catalogSnapshot.price_tjs_minor === null
    ) {
      return {
        ok: false,
        outcome: "rejected",
        order: null,
        item: null,
        errorCode: "offer_not_orderable",
      };
    }

    unitPriceTjsMinor = catalogSnapshot.price_tjs_minor;
    lineTotalTjsMinor = unitPriceTjsMinor * line.quantity;
    bundleVersion = line.bundleVersion ?? null;
  }

  const orderId = newOpaqueId("ord");
  const orderItemId = newOpaqueId("oi");
  const eventId = newOpaqueId("ome");
  const orderRef = newOrderRef(now);
  const nowIso = now.toISOString();
  const contractModel: ContractModel =
    line.kind === "china_catalog" ? "salam_forward" : "wakalah_agency";
  const initialOrderStatus: OrderStatus =
    line.kind === "china_catalog" ? "quote_pending" : "inquiry_submitted";
  const initialProcurementState: ProcurementState =
    line.kind === "china_catalog" ? "not_started" : "sourcing";
  const guardedCustomerWrite = input.credentialId !== undefined && line.kind === "custom_inquiry";
  const operationKey = guardedCustomerWrite
    ? `intent:${await digestToken(JSON.stringify([input.customerId, input.intentKey]))}`
    : `intent:${input.intentKey}`.slice(0, 128);
  // Without a channel the order names the chat it waits for: one pending row per
  // customer that nothing can be sent to.
  const activeBinding = readiness.activeBinding;
  const bindingId = activeBinding?.id ?? `nb_wait_${(await digestToken(input.customerId)).slice(0, 40)}`;
  const bindingRevision = activeBinding === null ? 1 : readiness.bindingRevision;

  // No fresh order may bind an expired, quarantined, foreign or unrelated
  // attachment. This predicate is part of the winning order INSERT, not a
  // time-of-check-only preflight. A matching durable retry above can still
  // read its historical receipt after the reference photo is removed.
  const validReferences = `NOT EXISTS (
    SELECT 1 FROM json_each(?) ref WHERE NOT EXISTS (
      SELECT 1 FROM evidence_objects e WHERE e.id = ref.value
        AND e.owner_kind='customer' AND e.owner_ref=? AND e.custom_reference_intent_key=?
        AND e.custom_reference_expires_at > ?
        AND NOT ${quarantinedSql("evidence", "e.id")}
    )
  )`;
  const referenceParams = [JSON.stringify(normalizedAttachments), input.customerId, input.intentKey, nowIso] as const;
  if (normalizedAttachments.length && !(await db.prepare(`SELECT 1 WHERE ${validReferences}`).bind(...referenceParams).first())) {
    return { ok: false, outcome: "rejected", order: null, item: null, errorCode: "invalid_attachment" };
  }

  const afterSnapshot = JSON.stringify({
    orderKind: line.kind,
    contractModel,
    originHost: input.originHost,
    quantity: line.quantity,
    skuId: line.kind === "china_catalog" ? line.skuId : null,
    quotedTotalTjsMinor: lineTotalTjsMinor,
  });

  try {
    const waiting = activeBinding !== null ? [] : [db.prepare(
      `INSERT OR IGNORE INTO customer_notification_bindings
         (id, customer_id, channel, destination_key, evidence_kind, evidence_ref, evidence_hash, created_at, updated_at)
       VALUES (?, ?, 'telegram', 'not_connected_yet', 'telegram_private_chat', 'not_connected_yet', ?, ?, ?)`,
    ).bind(bindingId, input.customerId, "0".repeat(64), nowIso, nowIso)];
    const results = (await db.batch([
      ...waiting,
      // 1. Guarded insert: commits ONLY if customer is still active AND the
      //    exact verified notification binding + revision, when the order
      //    has one, still hold at commit.
      db
        .prepare(
          `INSERT INTO orders (
             id, order_ref, customer_id, intent_key, intent_payload_hash,
             order_kind, contract_model, origin_host,
             notification_binding_id, notification_binding_revision,
             order_status, payment_state, procurement_state, logistics_state,
             currency, quoted_total_tjs_minor, active_quote_revision,
             consent_revision, created_at, updated_at, revision, last_operation_key
           )
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_started', ?, 'not_started',
                  'TJS', ?, 0, 0, ?, ?, 1, ?
           WHERE EXISTS (
             SELECT 1
             FROM customers c
             WHERE c.id = ?
               AND c.status = 'active'
               ${activeBinding === null ? "" : `AND EXISTS (
                 SELECT 1 FROM customer_notification_guard g
                 JOIN customer_notification_bindings b ON b.id = g.active_binding_id
                 WHERE g.customer_id = c.id AND g.active_binding_id = ? AND g.binding_revision = ?
                   AND b.customer_id = c.id AND b.status = 'active' AND b.verified_at IS NOT NULL)`}
               AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'new_orders' AND active = 1)
               AND (? IS NULL OR (c.acknowledged_at IS NOT NULL AND EXISTS (
                 SELECT 1 FROM auth_credentials ac
                 WHERE ac.id = ? AND ac.principal_kind = 'customer' AND ac.principal_ref = c.id
                   AND ac.revoked_at IS NULL AND ac.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                   AND NOT ${quarantinedSql("credential", "ac.id")}
               )))
           ) ${normalizedAttachments.length > 0 ? `AND ${validReferences}` : ""}`,
        )
        .bind(
          orderId,
          orderRef,
          input.customerId,
          input.intentKey,
          payloadHash,
          line.kind,
          contractModel,
          input.originHost,
          bindingId,
          bindingRevision,
          initialOrderStatus,
          initialProcurementState,
          lineTotalTjsMinor,
          nowIso,
          nowIso,
          operationKey,
          input.customerId,
          ...(activeBinding === null ? [] : [bindingId, bindingRevision]),
          input.credentialId ?? null,
          input.credentialId ?? null,
          ...(normalizedAttachments.length > 0 ? referenceParams : []),
        ),
      // 2. Single line item: inserted ONLY if step 1 inserted the parent order.
      db
        .prepare(
          `INSERT INTO order_items (
             id, order_id, customer_id, line_no, item_kind,
             product_id, sku_id, offer_id, bundle_version,
             variant_key_snapshot, title_tj_snapshot, title_ru_snapshot,
             quantity, unit_price_tjs_minor, line_total_tjs_minor, currency,
             inquiry_description, inquiry_source_url, inquiry_preferences,
             attachment_evidence_ids, created_at
           )
           SELECT ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TJS', ?, ?, ?, ?, ?
           WHERE EXISTS (
             SELECT 1 FROM orders WHERE id = ? AND customer_id = ?
           )`,
        )
        .bind(
          orderItemId,
          orderId,
          input.customerId,
          line.kind,
          catalogSnapshot?.product_id ?? null,
          catalogSnapshot?.sku_id ?? null,
          catalogSnapshot?.offer_id ?? null,
          bundleVersion,
          catalogSnapshot?.variant_key ?? null,
          catalogSnapshot?.title_tj ?? null,
          catalogSnapshot?.title_ru ?? null,
          line.quantity,
          unitPriceTjsMinor,
          lineTotalTjsMinor,
          line.kind === "custom_inquiry" ? line.description.trim() : null,
          line.kind === "custom_inquiry" ? normalizeOptionalText(line.sourceUrl, 1000) : null,
          line.kind === "custom_inquiry" ? normalizeOptionalText(line.preferences, 1000) : null,
          JSON.stringify(normalizedAttachments),
          nowIso,
          orderId,
          input.customerId,
        ),
      // 3. Append-only material event (S07.02c): inserted ONLY if step 1 won.
      db
        .prepare(
          `INSERT INTO order_material_events (
             id, order_id, order_item_id, event_type, actor_type, actor_id,
             reason, before_json, after_json, evidence_ref, operation_key, created_at
           )
           SELECT ?, ?, ?, 'order_intent_created', 'customer', ?, ?, NULL, ?, NULL, ?, ?
           WHERE EXISTS (
             SELECT 1 FROM orders WHERE id = ? AND customer_id = ?
           )`,
        )
        .bind(
          eventId,
          orderId,
          orderItemId,
          input.customerId,
          `submitted_via_${input.originHost}`,
          afterSnapshot,
          operationKey,
          nowIso,
          orderId,
          input.customerId,
        ),
      // HTTP customer creates use the same operation journal/revision contract
      // as guardedCreate, in this batch so the account/reachability guard wins
      // before any dependent row. Internal fixture/domain callers are unchanged.
      ...(guardedCustomerWrite ? [
        db.prepare(
          `INSERT INTO operation_journal
             (operation_key, actor, action, payload_hash, resource_type, resource_id,
              expected_revision, result_revision)
           SELECT ?, ?, 'order.submit_custom_request', ?, 'orders', ?, 0, 1
           WHERE EXISTS (SELECT 1 FROM orders WHERE id = ? AND last_operation_key = ?)`,
        ).bind(operationKey, `customer:${input.customerId}`, payloadHash, orderId, orderId, operationKey),
        db.prepare(
          `INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome, detail)
           SELECT ?, 'order.submit_custom_request', 'order', ?, 'applied', '{}'
           WHERE EXISTS (SELECT 1 FROM orders WHERE id = ? AND last_operation_key = ?)`,
        ).bind(`customer:${input.customerId}`, orderId, orderId, operationKey),
        db.prepare(
          `INSERT INTO outbox_events (operation_key, event_type, resource_type, resource_id, payload)
           SELECT ?, ?, 'order', ?, '{}' WHERE EXISTS (
             SELECT 1 FROM operation_journal WHERE operation_key = ? AND resource_id = ?
           )`,
        ).bind(operationKey, CUSTOM_SOURCING_EVENT, orderId, operationKey, orderId),
      ] : []),
    ])).slice(waiting.length);

    if (results[0]?.meta.changes !== 1) {
      // A guard changed before commit; the dependent inserts wrote nothing.
      const paused = await pauseActive(db, ["new_orders"]);
      return {
        ok: false,
        outcome: "rejected",
        order: null,
        item: null,
        errorCode: paused ? "paused" : input.credentialId !== undefined ? "session_changed" : "stale_notification_channel",
      };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE constraint failed")) {
      const winner = await loadIntentByKey(db, input.customerId, input.intentKey);
      if (winner !== null) {
        if (winner.order.intentPayloadHash === payloadHash) {
          return {
            ok: true,
            outcome: "replayed",
            order: winner.order,
            item: winner.item,
            errorCode: null,
          };
        }
        return {
          ok: false,
          outcome: "rejected",
          order: null,
          item: null,
          errorCode: "intent_conflict",
        };
      }
    }
    throw err;
  }

  const created = await loadIntentByKey(db, input.customerId, input.intentKey);
  if (created === null) {
    throw new Error("Order intent committed but could not be reloaded");
  }

  return {
    ok: true,
    outcome: "created",
    order: created.order,
    item: created.item,
    errorCode: null,
  };
}

/**
 * Owner-scoped read of an existing order/inquiry intent.
 * NEVER gated by notification reachability: a stale or revoked channel blocks
 * fresh submissions only, never access to existing orders, receipts, or refunds.
 */
export async function getOrderIntentForCustomer(
  db: D1Database,
  customerId: string,
  orderId: string,
): Promise<OrderIntentBundle | null> {
  const access = await canAccessRestrictedService(db, customerId);
  if (!access.allowed) return null;

  const orderRow = await db
    .prepare(
      `SELECT id, order_ref, customer_id, intent_key, intent_payload_hash,
              order_kind, contract_model, origin_host, notification_binding_id,
              notification_binding_revision, order_status, payment_state,
              procurement_state, logistics_state, currency, quoted_total_tjs_minor,
              active_quote_revision, consent_revision, created_at, updated_at,
              revision, last_operation_key
       FROM orders
       WHERE id = ? AND customer_id = ?`,
    )
    .bind(orderId, customerId)
    .first<OrderRow>();

  if (orderRow === null) return null;

  const itemRows = await db
    .prepare(
      `SELECT id, order_id, customer_id, line_no, item_kind, product_id, sku_id,
              offer_id, bundle_version, variant_key_snapshot, title_tj_snapshot,
              title_ru_snapshot, quantity, unit_price_tjs_minor, line_total_tjs_minor,
              currency, inquiry_description, inquiry_source_url, inquiry_preferences,
              attachment_evidence_ids, created_at
       FROM order_items
       WHERE order_id = ? AND customer_id = ?
       ORDER BY line_no ASC`,
    )
    .bind(orderId, customerId)
    .all<OrderItemRow>();

  return {
    order: mapOrder(orderRow),
    items: itemRows.results.map(mapOrderItem),
  };
}

/**
 * Lists all order/inquiry intents owned by customerId (active or restricted).
 * Never gated by notification reachability.
 */
export async function listOrderIntentsForCustomer(
  db: D1Database,
  customerId: string,
  options?: { limit?: number },
): Promise<OrderIntentBundle[]> {
  const access = await canAccessRestrictedService(db, customerId);
  if (!access.allowed) return [];

  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
  const orderRows = await db
    .prepare(
      `SELECT id, order_ref, customer_id, intent_key, intent_payload_hash,
              order_kind, contract_model, origin_host, notification_binding_id,
              notification_binding_revision, order_status, payment_state,
              procurement_state, logistics_state, currency, quoted_total_tjs_minor,
              active_quote_revision, consent_revision, created_at, updated_at,
              revision, last_operation_key
       FROM orders
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .bind(customerId, limit)
    .all<OrderRow>();

  const bundles: OrderIntentBundle[] = [];
  for (const row of orderRows.results) {
    const itemRows = await db
      .prepare(
        `SELECT id, order_id, customer_id, line_no, item_kind, product_id, sku_id,
                offer_id, bundle_version, variant_key_snapshot, title_tj_snapshot,
                title_ru_snapshot, quantity, unit_price_tjs_minor, line_total_tjs_minor,
                currency, inquiry_description, inquiry_source_url, inquiry_preferences,
                attachment_evidence_ids, created_at
         FROM order_items
         WHERE order_id = ? AND customer_id = ?
         ORDER BY line_no ASC`,
      )
      .bind(row.id, customerId)
      .all<OrderItemRow>();
    bundles.push({
      order: mapOrder(row),
      items: itemRows.results.map(mapOrderItem),
    });
  }
  return bundles;
}

/**
 * Owner-scoped material audit events for an existing order.
 */
export async function listOrderMaterialEventsForCustomer(
  db: D1Database,
  customerId: string,
  orderId: string,
): Promise<OrderMaterialEventRecord[]> {
  const existing = await getOrderIntentForCustomer(db, customerId, orderId);
  if (existing === null) return [];

  const rows = await db
    .prepare(
      `SELECT id, order_id, order_item_id, event_type, actor_type, actor_id,
              reason, before_json, after_json, evidence_ref, operation_key, created_at
       FROM order_material_events
       WHERE order_id = ?
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(orderId)
    .all<MaterialEventRow>();

  return rows.results.map(mapMaterialEvent);
}
