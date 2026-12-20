// Step 9.3: A03.2 Verified quote draft & issuance service
// (PLAN S01.03, S01.04, S07.02c).
//
// - Owner or agent can save/update a partial quote draft for an order.
// - Owner can resume and complete the exact same partial draft after runner loss.
// - Unsupported or unverified inputs stay in `pending_evidence` and block issue.
// - Only owner (or system renewal in 9.4) can issue an immutable quote version.
// - Material change creates a new quote_revision without spending or mutating
//   payment_state, and records an append-only order_material_events entry.
import { quoteNoticeSource } from "../notifications/sources";
import { prefixedHexId } from "../lib/ids";
import { evaluateSalamQuote, type EvaluateSalamQuoteInput, type QuoteBlocked } from "../pricing/quote";
import { selectVerifiedSourceCost } from "../pricing/source";

export type QuoteChannel = "china_catalog" | "custom_inquiry";
export type QuoteContractModel = "salam_forward" | "wakalah_agency";
export type QuoteDraftStatus = "draft" | "pending_evidence" | "issued" | "discarded";
export type QuoteVersionStatus =
  | "issued"
  | "accepted"
  | "expired"
  | "superseded"
  | "held_unresolved_funds";

export type QuotePendingReason =
  | "unverified_cost"
  | "missing_evidence"
  | "missing_quoted_total"
  | "halal_ineligible"
  | "unsupported_input";

export interface QuoteDraftRecord {
  id: string;
  orderId: string;
  jobId: string | null;
  channel: QuoteChannel;
  contractModel: QuoteContractModel;
  skuId: string | null;
  quantity: number;
  sourceId: string | null;
  sourceEvidenceRef: string | null;
  sourceUnitCostMinor: number | null;
  sourceCurrency: string | null;
  costVerified: boolean;
  halalEligible: boolean;
  shippingEstimateTjsMinor: number | null;
  serviceFeeTjsMinor: number | null;
  quotedTotalTjsMinor: number | null;
  expiryHours: number;
  autoRenew: boolean;
  status: QuoteDraftStatus;
  pendingReasons: QuotePendingReason[];
  ownerNotes: string | null;
  updatedByActorType: "owner" | "agent" | "system";
  updatedByActorId: string;
  revision: number;
  lastOperationKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteVersionRecord {
  id: string;
  orderId: string;
  draftId: string | null;
  quoteRevision: number;
  supersedesQuoteId: string | null;
  channel: QuoteChannel;
  contractModel: QuoteContractModel;
  skuId: string | null;
  quantity: number;
  sourceId: string | null;
  sourceEvidenceRef: string;
  sourceUnitCostMinor: number;
  sourceCurrency: string;
  shippingEstimateTjsMinor: number;
  serviceFeeTjsMinor: number;
  quotedTotalTjsMinor: number;
  currency: "TJS";
  status: QuoteVersionStatus;
  expiryHours: number;
  autoRenew: boolean;
  issuedAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  issuedByActorType: "owner" | "system";
  issuedByActorId: string;
  materialChangeReason: string | null;
  operationKey: string;
}

export interface SaveQuoteDraftInput {
  orderId: string;
  draftId?: string;
  jobId?: string | null;
  actorType: "owner" | "agent" | "system";
  actorId: string;
  operationKey: string;
  sourceId?: string | null;
  sourceEvidenceRef?: string | null;
  sourceUnitCostMinor?: number | null;
  sourceCurrency?: string | null;
  costVerified?: boolean;
  halalEligible?: boolean;
  shippingEstimateTjsMinor?: number | null;
  serviceFeeTjsMinor?: number | null;
  quotedTotalTjsMinor?: number | null;
  expiryHours?: number;
  autoRenew?: boolean;
  ownerNotes?: string | null;
  now?: Date;
}

export type SaveQuoteDraftResult =
  | { ok: true; outcome: "saved"; draft: QuoteDraftRecord }
  | { ok: false; outcome: "order_not_found" | "draft_not_found" | "invalid_request"; error: string };

export interface IssueQuoteVersionInput {
  orderId: string;
  draftId?: string;
  actorType: "owner" | "agent" | "system";
  actorId: string;
  operationKey: string;
  // Optional overrides merged onto the draft before verification.
  sourceId?: string | null;
  sourceEvidenceRef?: string | null;
  sourceUnitCostMinor?: number | null;
  sourceCurrency?: string | null;
  costVerified?: boolean;
  halalEligible?: boolean;
  shippingEstimateTjsMinor?: number | null;
  serviceFeeTjsMinor?: number | null;
  quotedTotalTjsMinor?: number | null;
  expiryHours?: number;
  autoRenew?: boolean;
  materialChangeReason?: string | null;
  // When true on a SKU-bound order, cross-checks verified non-discounted
  // catalog source cost via Step 5.3 selectVerifiedSourceCost.
  verifyCatalogSource?: boolean;
  now?: Date;
}

export type IssueQuoteVersionResult =
  | {
      ok: true;
      outcome: "issued" | "replayed";
      quote: QuoteVersionRecord;
      draft: QuoteDraftRecord | null;
    }
  | {
      ok: false;
      outcome: "pending_evidence";
      pendingReasons: QuotePendingReason[];
      draft: QuoteDraftRecord;
    }
  | {
      ok: false;
      outcome: "forbidden_actor" | "order_not_found" | "draft_not_found" | "invalid_request";
      error: string;
    };

interface OrderHeaderRow {
  id: string;
  order_kind: QuoteChannel;
  contract_model: QuoteContractModel;
  active_quote_revision: number;
  quoted_total_tjs_minor: number | null;
  order_status: string;
  revision: number;
}

interface OrderItemRow {
  id: string;
  sku_id: string | null;
  quantity: number;
}

interface QuoteDraftDbRow {
  id: string;
  order_id: string;
  job_id: string | null;
  channel: QuoteChannel;
  contract_model: QuoteContractModel;
  sku_id: string | null;
  quantity: number;
  source_id: string | null;
  source_evidence_ref: string | null;
  source_unit_cost_minor: number | null;
  source_currency: string | null;
  cost_verified: number;
  halal_eligible: number;
  shipping_estimate_tjs_minor: number | null;
  service_fee_tjs_minor: number | null;
  quoted_total_tjs_minor: number | null;
  expiry_hours: number;
  auto_renew: number;
  status: QuoteDraftStatus;
  pending_reasons_json: string;
  owner_notes: string | null;
  updated_by_actor_type: "owner" | "agent" | "system";
  updated_by_actor_id: string;
  revision: number;
  last_operation_key: string;
  created_at: string;
  updated_at: string;
}

interface QuoteVersionDbRow {
  id: string;
  order_id: string;
  draft_id: string | null;
  quote_revision: number;
  supersedes_quote_id: string | null;
  channel: QuoteChannel;
  contract_model: QuoteContractModel;
  sku_id: string | null;
  quantity: number;
  source_id: string | null;
  source_evidence_ref: string;
  source_unit_cost_minor: number;
  source_currency: string;
  shipping_estimate_tjs_minor: number;
  service_fee_tjs_minor: number;
  quoted_total_tjs_minor: number;
  currency: "TJS";
  status: QuoteVersionStatus;
  expiry_hours: number;
  auto_renew: number;
  issued_at: string;
  expires_at: string;
  accepted_at: string | null;
  issued_by_actor_type: "owner" | "system";
  issued_by_actor_id: string;
  material_change_reason: string | null;
  operation_key: string;
}

const CURRENCY_RE = /^[A-Z]{3}$/;
const OP_KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;

const randomId = (prefix: "qdr" | "qtv" | "ome") => prefixedHexId(prefix, 12);

function mapDraft(row: QuoteDraftDbRow): QuoteDraftRecord {
  let pendingReasons: QuotePendingReason[] = [];
  try {
    const parsed: unknown = JSON.parse(row.pending_reasons_json);
    if (Array.isArray(parsed)) {
      pendingReasons = parsed as QuotePendingReason[];
    }
  } catch {
    pendingReasons = [];
  }
  return {
    id: row.id,
    orderId: row.order_id,
    jobId: row.job_id,
    channel: row.channel,
    contractModel: row.contract_model,
    skuId: row.sku_id,
    quantity: row.quantity,
    sourceId: row.source_id,
    sourceEvidenceRef: row.source_evidence_ref,
    sourceUnitCostMinor: row.source_unit_cost_minor,
    sourceCurrency: row.source_currency,
    costVerified: row.cost_verified === 1,
    halalEligible: row.halal_eligible === 1,
    shippingEstimateTjsMinor: row.shipping_estimate_tjs_minor,
    serviceFeeTjsMinor: row.service_fee_tjs_minor,
    quotedTotalTjsMinor: row.quoted_total_tjs_minor,
    expiryHours: row.expiry_hours,
    autoRenew: row.auto_renew === 1,
    status: row.status,
    pendingReasons,
    ownerNotes: row.owner_notes,
    updatedByActorType: row.updated_by_actor_type,
    updatedByActorId: row.updated_by_actor_id,
    revision: row.revision,
    lastOperationKey: row.last_operation_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapVersion(row: QuoteVersionDbRow): QuoteVersionRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    draftId: row.draft_id,
    quoteRevision: row.quote_revision,
    supersedesQuoteId: row.supersedes_quote_id,
    channel: row.channel,
    contractModel: row.contract_model,
    skuId: row.sku_id,
    quantity: row.quantity,
    sourceId: row.source_id,
    sourceEvidenceRef: row.source_evidence_ref,
    sourceUnitCostMinor: row.source_unit_cost_minor,
    sourceCurrency: row.source_currency,
    shippingEstimateTjsMinor: row.shipping_estimate_tjs_minor,
    serviceFeeTjsMinor: row.service_fee_tjs_minor,
    quotedTotalTjsMinor: row.quoted_total_tjs_minor,
    currency: row.currency,
    status: row.status,
    expiryHours: row.expiry_hours,
    autoRenew: row.auto_renew === 1,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    issuedByActorType: row.issued_by_actor_type,
    issuedByActorId: row.issued_by_actor_id,
    materialChangeReason: row.material_change_reason,
    operationKey: row.operation_key,
  };
}

function evaluatePendingReasons(fields: {
  sourceEvidenceRef: string | null;
  sourceUnitCostMinor: number | null;
  sourceCurrency: string | null;
  costVerified: boolean;
  halalEligible: boolean;
  quotedTotalTjsMinor: number | null;
  shippingEstimateTjsMinor: number | null;
  serviceFeeTjsMinor: number | null;
}): QuotePendingReason[] {
  const reasons: QuotePendingReason[] = [];
  if (
    !fields.costVerified ||
    fields.sourceUnitCostMinor === null ||
    !Number.isSafeInteger(fields.sourceUnitCostMinor) ||
    fields.sourceUnitCostMinor < 0 ||
    fields.sourceCurrency === null ||
    !CURRENCY_RE.test(fields.sourceCurrency)
  ) {
    reasons.push("unverified_cost");
  }
  if (fields.sourceEvidenceRef === null || fields.sourceEvidenceRef.trim().length === 0) {
    reasons.push("missing_evidence");
  }
  if (
    fields.quotedTotalTjsMinor === null ||
    !Number.isSafeInteger(fields.quotedTotalTjsMinor) ||
    fields.quotedTotalTjsMinor < 0
  ) {
    reasons.push("missing_quoted_total");
  }
  if (!fields.halalEligible) {
    reasons.push("halal_ineligible");
  }
  if (
    (fields.shippingEstimateTjsMinor !== null &&
      (!Number.isSafeInteger(fields.shippingEstimateTjsMinor) ||
        fields.shippingEstimateTjsMinor < 0)) ||
    (fields.serviceFeeTjsMinor !== null &&
      (!Number.isSafeInteger(fields.serviceFeeTjsMinor) || fields.serviceFeeTjsMinor < 0))
  ) {
    reasons.push("unsupported_input");
  }
  return reasons;
}

async function loadOrderAndItem(
  db: D1Database,
  orderId: string,
): Promise<{ order: OrderHeaderRow; item: OrderItemRow } | null> {
  const order = await db
    .prepare(
      `SELECT id, order_kind, contract_model, active_quote_revision,
              quoted_total_tjs_minor, order_status, revision
       FROM orders
       WHERE id = ?`,
    )
    .bind(orderId)
    .first<OrderHeaderRow>();
  if (order === null) return null;

  const item = await db
    .prepare(
      `SELECT id, sku_id, quantity
       FROM order_items
       WHERE order_id = ?
       ORDER BY line_no ASC
       LIMIT 1`,
    )
    .bind(orderId)
    .first<OrderItemRow>();
  if (item === null) return null;

  return { order, item };
}

export async function getQuoteDraftForOrder(
  db: D1Database,
  orderId: string,
  draftId?: string,
): Promise<QuoteDraftRecord | null> {
  const row =
    draftId !== undefined
      ? await db
          .prepare("SELECT * FROM quote_drafts WHERE id = ? AND order_id = ?")
          .bind(draftId, orderId)
          .first<QuoteDraftDbRow>()
      : await db
          .prepare(
            `SELECT * FROM quote_drafts
             WHERE order_id = ? AND status IN ('draft', 'pending_evidence')
             ORDER BY updated_at DESC, id DESC
             LIMIT 1`,
          )
          .bind(orderId)
          .first<QuoteDraftDbRow>();
  return row === null ? null : mapDraft(row);
}

export async function listQuoteVersionsForOrder(
  db: D1Database,
  orderId: string,
): Promise<QuoteVersionRecord[]> {
  const res = await db
    .prepare(
      `SELECT * FROM quote_versions
       WHERE order_id = ?
       ORDER BY quote_revision DESC`,
    )
    .bind(orderId)
    .all<QuoteVersionDbRow>();
  return res.results.map(mapVersion);
}

export async function saveQuoteDraft(
  db: D1Database,
  input: SaveQuoteDraftInput,
): Promise<SaveQuoteDraftResult> {
  if (!OP_KEY_RE.test(input.operationKey) || input.actorId.trim().length === 0) {
    return { ok: false, outcome: "invalid_request", error: "Invalid operationKey or actorId" };
  }

  const expiryHours = input.expiryHours ?? 24;
  if (!Number.isInteger(expiryHours) || expiryHours < 1 || expiryHours > 720) {
    return { ok: false, outcome: "invalid_request", error: "expiryHours must be between 1 and 720" };
  }

  const loaded = await loadOrderAndItem(db, input.orderId);
  if (loaded === null) {
    return { ok: false, outcome: "order_not_found", error: "Order not found" };
  }

  const nowIso = (input.now ?? new Date()).toISOString();
  const existing =
    input.draftId !== undefined
      ? await db
          .prepare("SELECT * FROM quote_drafts WHERE id = ? AND order_id = ?")
          .bind(input.draftId, input.orderId)
          .first<QuoteDraftDbRow>()
      : await db
          .prepare(
            `SELECT * FROM quote_drafts
             WHERE order_id = ? AND status IN ('draft', 'pending_evidence')
             ORDER BY updated_at DESC, id DESC
             LIMIT 1`,
          )
          .bind(input.orderId)
          .first<QuoteDraftDbRow>();

  if (input.draftId !== undefined && existing === null) {
    return { ok: false, outcome: "draft_not_found", error: "Draft not found for order" };
  }

  const merged = {
    jobId: input.jobId !== undefined ? input.jobId : (existing?.job_id ?? null),
    sourceId: input.sourceId !== undefined ? input.sourceId : (existing?.source_id ?? null),
    sourceEvidenceRef:
      input.sourceEvidenceRef !== undefined
        ? input.sourceEvidenceRef === null
          ? null
          : input.sourceEvidenceRef.trim() || null
        : (existing?.source_evidence_ref ?? null),
    sourceUnitCostMinor:
      input.sourceUnitCostMinor !== undefined
        ? input.sourceUnitCostMinor
        : (existing?.source_unit_cost_minor ?? null),
    sourceCurrency:
      input.sourceCurrency !== undefined
        ? input.sourceCurrency === null
          ? null
          : input.sourceCurrency.trim().toUpperCase()
        : (existing?.source_currency ?? null),
    costVerified:
      input.costVerified !== undefined
        ? input.costVerified
        : existing !== null
          ? existing.cost_verified === 1
          : false,
    halalEligible:
      input.halalEligible !== undefined
        ? input.halalEligible
        : existing !== null
          ? existing.halal_eligible === 1
          : true,
    shippingEstimateTjsMinor:
      input.shippingEstimateTjsMinor !== undefined
        ? input.shippingEstimateTjsMinor
        : (existing?.shipping_estimate_tjs_minor ?? null),
    serviceFeeTjsMinor:
      input.serviceFeeTjsMinor !== undefined
        ? input.serviceFeeTjsMinor
        : (existing?.service_fee_tjs_minor ?? null),
    quotedTotalTjsMinor:
      input.quotedTotalTjsMinor !== undefined
        ? input.quotedTotalTjsMinor
        : (existing?.quoted_total_tjs_minor ?? null),
    expiryHours:
      input.expiryHours !== undefined ? input.expiryHours : (existing?.expiry_hours ?? 24),
    autoRenew:
      input.autoRenew !== undefined
        ? input.autoRenew
        : existing !== null
          ? existing.auto_renew === 1
          : true,
    ownerNotes:
      input.ownerNotes !== undefined ? input.ownerNotes : (existing?.owner_notes ?? null),
  };

  const pendingReasons = evaluatePendingReasons(merged);
  const status: QuoteDraftStatus = pendingReasons.length > 0 ? "pending_evidence" : "draft";

  if (existing === null) {
    const draftId = randomId("qdr");
    await db
      .prepare(
        `INSERT INTO quote_drafts (
           id, order_id, job_id, channel, contract_model, sku_id, quantity,
           source_id, source_evidence_ref, source_unit_cost_minor, source_currency,
           cost_verified, halal_eligible, shipping_estimate_tjs_minor, service_fee_tjs_minor,
           quoted_total_tjs_minor, expiry_hours, auto_renew, status, pending_reasons_json,
           owner_notes, updated_by_actor_type, updated_by_actor_id, revision,
           last_operation_key, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(
        draftId,
        loaded.order.id,
        merged.jobId,
        loaded.order.order_kind,
        loaded.order.contract_model,
        loaded.item.sku_id,
        loaded.item.quantity,
        merged.sourceId,
        merged.sourceEvidenceRef,
        merged.sourceUnitCostMinor,
        merged.sourceCurrency,
        merged.costVerified ? 1 : 0,
        merged.halalEligible ? 1 : 0,
        merged.shippingEstimateTjsMinor,
        merged.serviceFeeTjsMinor,
        merged.quotedTotalTjsMinor,
        merged.expiryHours,
        merged.autoRenew ? 1 : 0,
        status,
        JSON.stringify(pendingReasons),
        merged.ownerNotes,
        input.actorType,
        input.actorId,
        input.operationKey,
        nowIso,
        nowIso,
      )
      .run();

    const created = await db
      .prepare("SELECT * FROM quote_drafts WHERE id = ?")
      .bind(draftId)
      .first<QuoteDraftDbRow>();
    if (created === null) {
      return { ok: false, outcome: "invalid_request", error: "Failed to persist quote draft" };
    }
    return { ok: true, outcome: "saved", draft: mapDraft(created) };
  }

  await db
    .prepare(
      `UPDATE quote_drafts
       SET job_id = ?,
           source_id = ?,
           source_evidence_ref = ?,
           source_unit_cost_minor = ?,
           source_currency = ?,
           cost_verified = ?,
           halal_eligible = ?,
           shipping_estimate_tjs_minor = ?,
           service_fee_tjs_minor = ?,
           quoted_total_tjs_minor = ?,
           expiry_hours = ?,
           auto_renew = ?,
           status = ?,
           pending_reasons_json = ?,
           owner_notes = ?,
           updated_by_actor_type = ?,
           updated_by_actor_id = ?,
           revision = revision + 1,
           last_operation_key = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      merged.jobId,
      merged.sourceId,
      merged.sourceEvidenceRef,
      merged.sourceUnitCostMinor,
      merged.sourceCurrency,
      merged.costVerified ? 1 : 0,
      merged.halalEligible ? 1 : 0,
      merged.shippingEstimateTjsMinor,
      merged.serviceFeeTjsMinor,
      merged.quotedTotalTjsMinor,
      merged.expiryHours,
      merged.autoRenew ? 1 : 0,
      status,
      JSON.stringify(pendingReasons),
      merged.ownerNotes,
      input.actorType,
      input.actorId,
      input.operationKey,
      nowIso,
      existing.id,
    )
    .run();

  const updated = await db
    .prepare("SELECT * FROM quote_drafts WHERE id = ?")
    .bind(existing.id)
    .first<QuoteDraftDbRow>();
  if (updated === null) {
    return { ok: false, outcome: "draft_not_found", error: "Draft disappeared during update" };
  }
  return { ok: true, outcome: "saved", draft: mapDraft(updated) };
}

export async function issueQuoteVersion(
  db: D1Database,
  input: IssueQuoteVersionInput,
): Promise<IssueQuoteVersionResult> {
  if (!OP_KEY_RE.test(input.operationKey) || input.actorId.trim().length === 0) {
    return { ok: false, outcome: "invalid_request", error: "Invalid operationKey or actorId" };
  }

  // Idempotent replay check on (order_id, operation_key).
  const replayed = await db
    .prepare("SELECT * FROM quote_versions WHERE order_id = ? AND operation_key = ?")
    .bind(input.orderId, input.operationKey)
    .first<QuoteVersionDbRow>();
  if (replayed !== null) {
    const draft =
      replayed.draft_id !== null
        ? await getQuoteDraftForOrder(db, input.orderId, replayed.draft_id)
        : null;
    return { ok: true, outcome: "replayed", quote: mapVersion(replayed), draft };
  }

  const loaded = await loadOrderAndItem(db, input.orderId);
  if (loaded === null) {
    return { ok: false, outcome: "order_not_found", error: "Order not found" };
  }

  // Agents may issue quotes only for verified catalog-backed SKU orders
  // (verifyCatalogSource: true); custom inquiries remain owner-only.
  if (
    input.actorType === "agent" &&
    (loaded.order.order_kind !== "china_catalog" ||
      loaded.item.sku_id === null ||
      input.verifyCatalogSource !== true)
  ) {
    return {
      ok: false,
      outcome: "forbidden_actor",
      error: "Agent runners can only issue quotes for verified catalog-backed SKU orders",
    };
  }

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  // Save/merge into the existing partial draft (or create one) so partial work
  // is never lost even if verification blocks issue.
  const draftRes = await saveQuoteDraft(db, {
    orderId: input.orderId,
    ...(input.draftId !== undefined ? { draftId: input.draftId } : {}),
    actorType: input.actorType,
    actorId: input.actorId,
    operationKey: input.operationKey,
    ...(input.sourceId !== undefined ? { sourceId: input.sourceId } : {}),
    ...(input.sourceEvidenceRef !== undefined
      ? { sourceEvidenceRef: input.sourceEvidenceRef }
      : {}),
    ...(input.sourceUnitCostMinor !== undefined
      ? { sourceUnitCostMinor: input.sourceUnitCostMinor }
      : {}),
    ...(input.sourceCurrency !== undefined ? { sourceCurrency: input.sourceCurrency } : {}),
    ...(input.costVerified !== undefined ? { costVerified: input.costVerified } : {}),
    ...(input.halalEligible !== undefined ? { halalEligible: input.halalEligible } : {}),
    ...(input.shippingEstimateTjsMinor !== undefined
      ? { shippingEstimateTjsMinor: input.shippingEstimateTjsMinor }
      : {}),
    ...(input.serviceFeeTjsMinor !== undefined
      ? { serviceFeeTjsMinor: input.serviceFeeTjsMinor }
      : {}),
    ...(input.quotedTotalTjsMinor !== undefined
      ? { quotedTotalTjsMinor: input.quotedTotalTjsMinor }
      : {}),
    ...(input.expiryHours !== undefined ? { expiryHours: input.expiryHours } : {}),
    ...(input.autoRenew !== undefined ? { autoRenew: input.autoRenew } : {}),
    now,
  });

  if (!draftRes.ok) {
    return draftRes;
  }

  let draft = draftRes.draft;
  const reasons = [...draft.pendingReasons];

  // Optional Step 5.3 catalog source cost verification when requested on a SKU order.
  if (input.verifyCatalogSource && loaded.item.sku_id !== null) {
    const costCheck = await selectVerifiedSourceCost(db, {
      skuId: loaded.item.sku_id,
      quantity: loaded.item.quantity,
      ...(draft.sourceCurrency !== null ? { currency: draft.sourceCurrency } : {}),
      now,
    });
    if (costCheck.outcome !== "ok" || costCheck.selection.status !== "verified") {
      if (!reasons.includes("unverified_cost")) {
        reasons.push("unverified_cost");
      }
      await db
        .prepare(
          `UPDATE quote_drafts
           SET cost_verified = 0, status = 'pending_evidence',
               pending_reasons_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .bind(JSON.stringify(reasons), nowIso, draft.id)
        .run();
      const refreshed = await getQuoteDraftForOrder(db, input.orderId, draft.id);
      if (refreshed !== null) draft = refreshed;
      return { ok: false, outcome: "pending_evidence", pendingReasons: reasons, draft };
    }
  }

  if (
    reasons.length > 0 ||
    draft.sourceEvidenceRef === null ||
    draft.sourceUnitCostMinor === null ||
    draft.sourceCurrency === null ||
    draft.quotedTotalTjsMinor === null
  ) {
    return { ok: false, outcome: "pending_evidence", pendingReasons: reasons, draft };
  }

  const priorQuote = await db
    .prepare(
      `SELECT id, quote_revision, quoted_total_tjs_minor
       FROM quote_versions
       WHERE order_id = ? AND status IN ('issued', 'accepted')
       ORDER BY quote_revision DESC
       LIMIT 1`,
    )
    .bind(loaded.order.id)
    .first<{ id: string; quote_revision: number; quoted_total_tjs_minor: number }>();

  const nextRevision = loaded.order.active_quote_revision + 1;
  const quoteId = randomId("qtv");
  const eventId = randomId("ome");
  const expiresAtIso = new Date(now.getTime() + draft.expiryHours * 3600 * 1000).toISOString();
  const shippingMinor = draft.shippingEstimateTjsMinor ?? 0;
  const serviceFeeMinor = draft.serviceFeeTjsMinor ?? 0;
  const changeReason =
    input.materialChangeReason !== undefined && input.materialChangeReason !== null
      ? input.materialChangeReason.trim() || null
      : null;

  const statements: D1PreparedStatement[] = [];

  if (priorQuote !== null) {
    statements.push(
      db
        .prepare("UPDATE quote_versions SET status = 'superseded' WHERE id = ?")
        .bind(priorQuote.id),
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO quote_versions (
           id, order_id, draft_id, quote_revision, supersedes_quote_id,
           channel, contract_model, sku_id, quantity, source_id,
           source_evidence_ref, source_unit_cost_minor, source_currency,
           shipping_estimate_tjs_minor, service_fee_tjs_minor, quoted_total_tjs_minor,
           currency, status, expiry_hours, auto_renew, issued_at, expires_at,
           issued_by_actor_type, issued_by_actor_id, material_change_reason, operation_key
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TJS', 'issued', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        quoteId,
        loaded.order.id,
        draft.id,
        nextRevision,
        priorQuote?.id ?? null,
        loaded.order.order_kind,
        loaded.order.contract_model,
        loaded.item.sku_id,
        loaded.item.quantity,
        draft.sourceId,
        draft.sourceEvidenceRef,
        draft.sourceUnitCostMinor,
        draft.sourceCurrency,
        shippingMinor,
        serviceFeeMinor,
        draft.quotedTotalTjsMinor,
        draft.expiryHours,
        draft.autoRenew ? 1 : 0,
        nowIso,
        expiresAtIso,
        input.actorType === "agent" ? "system" : input.actorType,
        input.actorId,
        changeReason,
        input.operationKey,
      ),
  );

  statements.push(
    db
      .prepare(
        `UPDATE quote_drafts
         SET status = 'issued', pending_reasons_json = '[]', updated_at = ?
         WHERE id = ?`,
      )
      .bind(nowIso, draft.id),
  );

  // Material update to order quote state only — never mutates payment_state or triggers spend.
  statements.push(
    db
      .prepare(
        `UPDATE orders
         SET active_quote_revision = ?,
             quoted_total_tjs_minor = ?,
             order_status = 'quote_ready',
             procurement_state = 'quote_ready',
             updated_at = ?,
             revision = revision + 1,
             last_operation_key = ?
         WHERE id = ?`,
      )
      .bind(
        nextRevision,
        draft.quotedTotalTjsMinor,
        nowIso,
        input.operationKey,
        loaded.order.id,
      ),
  );

  statements.push(
    db
      .prepare(
        `INSERT INTO order_material_events (
           id, order_id, order_item_id, event_type, actor_type, actor_id,
           reason, before_json, after_json, evidence_ref, operation_key, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        eventId,
        loaded.order.id,
        loaded.item.id,
        priorQuote !== null ? "quote_reissued" : "quote_issued",
        input.actorType,
        input.actorId,
        changeReason ?? (priorQuote !== null ? "Material quote revision" : "Initial verified quote"),
        JSON.stringify({
          active_quote_revision: loaded.order.active_quote_revision,
          quoted_total_tjs_minor: loaded.order.quoted_total_tjs_minor,
        }),
        JSON.stringify({
          quote_id: quoteId,
          quote_revision: nextRevision,
          quoted_total_tjs_minor: draft.quotedTotalTjsMinor,
          expires_at: expiresAtIso,
          auto_renew: draft.autoRenew,
        }),
        draft.sourceEvidenceRef,
        input.operationKey,
        nowIso,
      ),
  );

  statements.push(...await quoteNoticeSource(db, quoteId, input.actorId, nowIso));
  await db.batch(statements);

  const inserted = await db
    .prepare("SELECT * FROM quote_versions WHERE id = ?")
    .bind(quoteId)
    .first<QuoteVersionDbRow>();
  const finalDraft = await getQuoteDraftForOrder(db, input.orderId, draft.id);

  if (inserted === null) {
    return { ok: false, outcome: "invalid_request", error: "Failed to load issued quote" };
  }

  return {
    ok: true,
    outcome: "issued",
    quote: mapVersion(inserted),
    draft: finalDraft,
  };
}

export interface IssueSalamEvaluatedQuoteInput {
  orderId: string;
  draftId?: string;
  actorType: "owner" | "agent" | "system";
  actorId: string;
  operationKey: string;
  sourceEvidenceRef: string;
  sourceId?: string | null;
  evaluation: EvaluateSalamQuoteInput;
  expiryHours?: number;
  autoRenew?: boolean;
  materialChangeReason?: string | null;
  now?: Date;
}

export type IssueSalamEvaluatedQuoteResult =
  | IssueQuoteVersionResult
  | { ok: false; outcome: "pricing_blocked"; blocked: QuoteBlocked };

/**
 * Single bridged entry point: evaluates Salam pricing (verified source cost,
 * route freight, FX, margin floor, and owner capacity via `pricing/quote.ts`)
 * and immediately issues the immutable versioned quote (`quotes/issue.ts`).
 */
export async function issueQuoteFromSalamEvaluation(
  db: D1Database,
  input: IssueSalamEvaluatedQuoteInput,
): Promise<IssueSalamEvaluatedQuoteResult> {
  const evaluated = await evaluateSalamQuote(db, {
    ...input.evaluation,
    ...(input.now !== undefined && input.evaluation.now === undefined ? { now: input.now } : {}),
  });
  if (evaluated.outcome === "invalid_request") {
    return { ok: false, outcome: "invalid_request", error: evaluated.message };
  }
  if (evaluated.outcome === "blocked") {
    return { ok: false, outcome: "pricing_blocked", blocked: evaluated };
  }

  const unitCostMinor = Math.ceil(
    evaluated.breakdown.source_cost_original_minor / input.evaluation.quantity,
  );

  return issueQuoteVersion(db, {
    orderId: input.orderId,
    ...(input.draftId !== undefined ? { draftId: input.draftId } : {}),
    actorType: input.actorType,
    actorId: input.actorId,
    operationKey: input.operationKey,
    ...(input.sourceId !== undefined ? { sourceId: input.sourceId } : {}),
    sourceEvidenceRef: input.sourceEvidenceRef,
    sourceUnitCostMinor: unitCostMinor,
    sourceCurrency: evaluated.breakdown.source_cost_currency,
    costVerified: true,
    shippingEstimateTjsMinor: evaluated.breakdown.mandatory_freight_tjs_minor,
    serviceFeeTjsMinor: evaluated.breakdown.packaging_tjs_minor + evaluated.breakdown.fees_tjs_minor,
    quotedTotalTjsMinor: evaluated.fixed_delivered_total_tjs_minor,
    ...(input.expiryHours !== undefined ? { expiryHours: input.expiryHours } : {}),
    ...(input.autoRenew !== undefined ? { autoRenew: input.autoRenew } : {}),
    ...(input.materialChangeReason !== undefined
      ? { materialChangeReason: input.materialChangeReason }
      : {}),
    verifyCatalogSource: input.evaluation.skuId !== undefined,
    ...(input.now !== undefined ? { now: input.now } : {}),
  });
}
