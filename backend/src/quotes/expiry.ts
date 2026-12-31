// Step 9.4: Quote expiry deadline, ON/OFF auto-renewal, concurrent worker guard,
// and unresolved-funds hold (PLAN S07.02d, S07.02e).
//
// - Seller-configured deadline is fixed at issue (default 24h); customer
//   acceptance NEVER resets or extends `expires_at`.
// - Under auto_renew = ON (default), an eligible expired unpaid quote creates
//   at most one new revision on the same order — even when two renewal workers
//   race concurrently (enforced by UNIQUE(order_id, quote_revision) +
//   UNIQUE(order_id, operation_key)).
// - Under auto_renew = OFF, expiry marks the quote expired and waits for manual
//   continuation without creating a new version.
// - Late or unresolved actual funds immediately stop renewal and place the
//   quote in `held_unresolved_funds`.
import { quoteNoticeSource } from "../notifications/sources";
import { prefixedHexId } from "../lib/ids";
import { quarantinedSql } from "../recovery/gates";
import type { QuoteVersionRecord, QuoteVersionStatus } from "./issue";

export interface AcceptQuoteInput {
  orderId: string;
  quoteId: string;
  customerId: string;
  operationKey: string;
  now?: Date;
}

export type AcceptQuoteResult =
  | { ok: true; outcome: "accepted" | "replayed"; quote: QuoteVersionRecord }
  | { ok: false; outcome: "not_found" | "forbidden" | "expired" | "invalid_state"; error: string };

export interface SetQuoteAutoRenewInput {
  orderId: string;
  quoteId: string;
  autoRenew: boolean;
  actorId: string;
  operationKey: string;
  now?: Date;
}

export type SetQuoteAutoRenewResult =
  | { ok: true; quote: QuoteVersionRecord }
  | { ok: false; outcome: "not_found" | "invalid_state"; error: string };

export interface ProcessExpiredQuoteInput {
  orderId: string;
  quoteId: string;
  workerId: string;
  // Set true when late/uncertain payment evidence or bank funds exist for this order.
  hasUnresolvedFunds?: boolean;
  now?: Date;
}

export type ProcessExpiredQuoteResult =
  | { ok: true; outcome: "not_expired"; quote: QuoteVersionRecord }
  | {
      ok: true;
      outcome: "renewed" | "already_renewed";
      expiredQuoteId: string;
      renewedQuote: QuoteVersionRecord;
    }
  | { ok: true; outcome: "expired_awaiting_manual"; quote: QuoteVersionRecord }
  | { ok: true; outcome: "held_unresolved_funds"; quote: QuoteVersionRecord }
  | { ok: false; outcome: "not_found" | "invalid_state"; error: string };

interface QuoteVersionRow {
  id: string;
  order_id: string;
  draft_id: string | null;
  quote_revision: number;
  supersedes_quote_id: string | null;
  channel: "china_catalog" | "custom_inquiry";
  contract_model: "salam_forward" | "wakalah_agency";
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

interface OrderRow {
  id: string;
  customer_id: string;
  active_quote_revision: number;
  payment_state: string;
  order_status: string;
}

const FUNDS_HOLD_PAYMENT_STATES = new Set([
  "pending_verification",
  "partially_paid",
  "verified_paid",
  "refund_pending",
  "exception",
]);

const randomId = (prefix: "qtv" | "ome") => prefixedHexId(prefix, 12);

// A copied ref is not proof. Only an exact registered supplier artifact can
// pass this necessary guard. Its upload time is not an observation or a new
// verification; no provider freshness or checkout authority is created here.
function hasRecordedRenewalSourceProof(quote: "q" | "quote_versions"): string {
  return `EXISTS (SELECT 1 FROM evidence_objects e WHERE e.id = ${quote}.source_evidence_ref
    AND NOT ${quarantinedSql("evidence", "e.id")}
    AND ((${quote}.channel = 'china_catalog' AND e.owner_kind IN ('owner', 'agent')
           AND e.kind IN ('listing_capture', 'supplier_document'))
      OR (${quote}.channel = 'custom_inquiry' AND e.kind = 'supplier_document' AND e.owner_kind = 'owner'
        AND ((${quote}.issued_by_actor_type = 'owner' AND e.owner_ref = ${quote}.issued_by_actor_id)
          OR (${quote}.issued_by_actor_type = 'system' AND EXISTS (SELECT 1 FROM quote_versions approved
            WHERE approved.order_id = ${quote}.order_id AND approved.quote_revision < ${quote}.quote_revision
              AND approved.source_evidence_ref = e.id AND approved.issued_by_actor_type = 'owner'
              AND approved.issued_by_actor_id = e.owner_ref AND approved.source_unit_cost_minor = ${quote}.source_unit_cost_minor
              AND approved.source_currency = ${quote}.source_currency AND approved.quantity = ${quote}.quantity))))))`;
}

function mapQuoteRow(row: QuoteVersionRow): QuoteVersionRecord {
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

export async function acceptQuoteVersion(
  db: D1Database,
  input: AcceptQuoteInput,
): Promise<AcceptQuoteResult> {
  const order = await db
    .prepare(
      `SELECT id, customer_id, active_quote_revision, payment_state, order_status
       FROM orders
       WHERE id = ?`,
    )
    .bind(input.orderId)
    .first<OrderRow>();
  if (order === null) {
    return { ok: false, outcome: "not_found", error: "Order not found" };
  }
  if (order.customer_id !== input.customerId) {
    return { ok: false, outcome: "forbidden", error: "Order belongs to another customer" };
  }

  const quote = await db
    .prepare("SELECT * FROM quote_versions WHERE id = ? AND order_id = ?")
    .bind(input.quoteId, input.orderId)
    .first<QuoteVersionRow>();
  if (quote === null) {
    return { ok: false, outcome: "not_found", error: "Quote version not found" };
  }

  if (quote.status === "accepted") {
    return { ok: true, outcome: "replayed", quote: mapQuoteRow(quote) };
  }
  if (quote.status !== "issued" || quote.quote_revision !== order.active_quote_revision) {
    return { ok: false, outcome: "invalid_state", error: "Quote is not active for acceptance" };
  }

  const nowIso = (input.now ?? new Date()).toISOString();
  if (nowIso >= quote.expires_at) {
    return { ok: false, outcome: "expired", error: "Quote deadline has already passed" };
  }

  const eventId = randomId("ome");

  // One compare-and-set changes consent. Every dependent follows its
  // winning journal marker, so retries cannot advance consent after another
  // acceptance or a concurrent quote supersession. The deadline never moves.
  const updates = await db.batch([
    db.prepare(
      `UPDATE orders
       SET order_status = 'awaiting_payment', payment_state = 'awaiting_payment',
           consent_revision = consent_revision + 1, updated_at = ?,
           revision = revision + 1, last_operation_key = ?
       WHERE id = ? AND customer_id = ? AND active_quote_revision = ?
         AND order_status = 'quote_ready' AND payment_state = 'not_started'
         AND EXISTS (SELECT 1 FROM quote_versions
           WHERE id = ? AND order_id = orders.id AND status = 'issued' AND expires_at > ?)`,
    ).bind(nowIso, input.operationKey, order.id, input.customerId, quote.quote_revision, quote.id, nowIso),
    db.prepare(
      `UPDATE quote_versions SET status = 'accepted', accepted_at = ?
       WHERE id = ? AND status = 'issued'
         AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND customer_id = ?
           AND active_quote_revision = ? AND last_operation_key = ? AND order_status = 'awaiting_payment')`,
    ).bind(nowIso, quote.id, order.id, input.customerId, quote.quote_revision, input.operationKey),
    db.prepare(
      `INSERT OR IGNORE INTO order_material_events (
         id, order_id, event_type, actor_type, actor_id, reason, after_json, evidence_ref, operation_key, created_at
       ) SELECT ?, ?, 'quote_accepted', 'customer', ?, 'Customer accepted quote', ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM orders o JOIN quote_versions q ON q.order_id = o.id
         WHERE o.id = ? AND o.customer_id = ? AND o.active_quote_revision = ? AND o.last_operation_key = ?
           AND q.id = ? AND q.status = 'accepted')`,
    ).bind(eventId, order.id, input.customerId, JSON.stringify({
      quote_id: quote.id, quote_revision: quote.quote_revision, accepted_at: nowIso, expires_at: quote.expires_at,
    }), quote.source_evidence_ref, input.operationKey, nowIso,
      order.id, input.customerId, quote.quote_revision, input.operationKey, quote.id),
  ]);

  const updated = await db
    .prepare("SELECT * FROM quote_versions WHERE id = ?")
    .bind(quote.id)
    .first<QuoteVersionRow>();
  if (updated === null) {
    return { ok: false, outcome: "not_found", error: "Accepted quote missing" };
  }
  if (updated.status !== "accepted") {
    return { ok: false, outcome: "invalid_state", error: "Quote is no longer available for acceptance" };
  }
  return { ok: true, outcome: updates[0]?.meta.changes === 1 ? "accepted" : "replayed", quote: mapQuoteRow(updated) };
}

export async function setQuoteAutoRenew(
  db: D1Database,
  input: SetQuoteAutoRenewInput,
): Promise<SetQuoteAutoRenewResult> {
  const quote = await db
    .prepare("SELECT * FROM quote_versions WHERE id = ? AND order_id = ?")
    .bind(input.quoteId, input.orderId)
    .first<QuoteVersionRow>();
  if (quote === null) {
    return { ok: false, outcome: "not_found", error: "Quote version not found" };
  }
  if (quote.status !== "issued" && quote.status !== "accepted") {
    return { ok: false, outcome: "invalid_state", error: "Only active quotes can change auto_renew" };
  }

  const nowIso = (input.now ?? new Date()).toISOString();
  const eventId = randomId("ome");
  const effect = JSON.stringify({ quote_id: quote.id, auto_renew: input.autoRenew });

  // The current quote and the unique operation must win in the same batch.
  // In particular, replaying an older ON cannot overwrite a later owner OFF.
  const [eventWrite, quoteWrite] = await db.batch([
    db.prepare(
      `INSERT INTO order_material_events (
         id, order_id, event_type, actor_type, actor_id, reason, after_json, operation_key, created_at
       ) SELECT ?, q.order_id, 'quote_auto_renew_updated', 'owner', ?, ?, ?, ?, ?
       FROM quote_versions q JOIN orders o ON o.id = q.order_id AND o.active_quote_revision = q.quote_revision
       WHERE q.id = ? AND q.order_id = ? AND q.status = ?
         AND o.order_status IN ('quote_ready', 'awaiting_payment')
       ON CONFLICT(order_id, operation_key) DO NOTHING`,
    ).bind(eventId, input.actorId, input.autoRenew ? "Enabled quote auto-renewal" : "Disabled quote auto-renewal",
      effect, input.operationKey, nowIso, quote.id, input.orderId, quote.status),
    db.prepare(
      `UPDATE quote_versions SET auto_renew = ?
       WHERE id = ? AND order_id = ? AND status = ?
         AND EXISTS (SELECT 1 FROM order_material_events e WHERE e.id = ? AND e.order_id = quote_versions.order_id)`,
    ).bind(input.autoRenew ? 1 : 0, quote.id, input.orderId, quote.status, eventId),
  ]);

  if (eventWrite?.meta.changes !== 1) {
    const prior = await db.prepare(
      "SELECT event_type, actor_type, actor_id, after_json FROM order_material_events WHERE order_id = ? AND operation_key = ?",
    ).bind(input.orderId, input.operationKey).first<{
      event_type: string; actor_type: string; actor_id: string; after_json: string | null;
    }>();
    if (prior === null) {
      return { ok: false, outcome: "invalid_state", error: "Quote is not current on an open order" };
    }
    if (prior.event_type !== "quote_auto_renew_updated" || prior.actor_type !== "owner" ||
        prior.actor_id !== input.actorId || prior.after_json !== effect) {
      return { ok: false, outcome: "invalid_state", error: "Operation key already used for a different quote change" };
    }
  } else if (quoteWrite?.meta.changes !== 1) {
    return { ok: false, outcome: "invalid_state", error: "Quote or order changed during renewal update" };
  }

  const updated = await db
    .prepare("SELECT * FROM quote_versions WHERE id = ? AND order_id = ?")
    .bind(quote.id, input.orderId)
    .first<QuoteVersionRow>();
  if (updated === null) {
    return { ok: false, outcome: "not_found", error: "Updated quote missing" };
  }
  return { ok: true, quote: mapQuoteRow(updated) };
}

export async function processExpiredQuote(
  db: D1Database,
  input: ProcessExpiredQuoteInput,
): Promise<ProcessExpiredQuoteResult> {
  const order = await db
    .prepare(
      `SELECT id, customer_id, active_quote_revision, payment_state, order_status
       FROM orders
       WHERE id = ?`,
    )
    .bind(input.orderId)
    .first<OrderRow>();
  if (order === null) {
    return { ok: false, outcome: "not_found", error: "Order not found" };
  }

  if (order.order_status === "completed" || order.order_status === "cancelled") {
    return { ok: false, outcome: "invalid_state", error: "Closed order cannot process quote expiry" };
  }

  const quote = await db
    .prepare("SELECT * FROM quote_versions WHERE id = ? AND order_id = ?")
    .bind(input.quoteId, input.orderId)
    .first<QuoteVersionRow>();
  if (quote === null) {
    return { ok: false, outcome: "not_found", error: "Quote version not found" };
  }

  const renewalOpKey = `renew_expired_${quote.id}`;

  // Replays can describe only an existing renewal that is still the active
  // revision of an open order, not a closed or subsequently superseded offer.
  const readCurrentRenewal = () => db.prepare(
    `SELECT q.* FROM quote_versions q JOIN orders o ON o.id = q.order_id
     WHERE o.id = ? AND q.operation_key = ? AND o.active_quote_revision = q.quote_revision
       AND o.order_status IN ('quote_ready', 'awaiting_payment')
       AND q.status IN ('issued', 'accepted') AND ${hasRecordedRenewalSourceProof("q")}`,
  ).bind(order.id, renewalOpKey).first<QuoteVersionRow>();
  const alreadyRenewed = (renewed: QuoteVersionRow): ProcessExpiredQuoteResult => ({
    ok: true, outcome: "already_renewed", expiredQuoteId: quote.id, renewedQuote: mapQuoteRow(renewed),
  });
  const existingRenewal = await readCurrentRenewal();
  if (existingRenewal !== null) return alreadyRenewed(existingRenewal);

  if (quote.status === "held_unresolved_funds") {
    return { ok: true, outcome: "held_unresolved_funds", quote: mapQuoteRow(quote) };
  }
  if (quote.status === "expired") {
    return { ok: true, outcome: "expired_awaiting_manual", quote: mapQuoteRow(quote) };
  }
  if (quote.status !== "issued" && quote.status !== "accepted") {
    return { ok: false, outcome: "invalid_state", error: `Quote status is ${quote.status}` };
  }
  if (quote.quote_revision !== order.active_quote_revision ||
      (order.order_status !== "quote_ready" && order.order_status !== "awaiting_payment")) {
    return { ok: false, outcome: "invalid_state", error: "Quote is not current on an open order" };
  }

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  if (nowIso < quote.expires_at) {
    return { ok: true, outcome: "not_expired", quote: mapQuoteRow(quote) };
  }

  // First statement of each D1 batch is the compare-and-set. Recheck
  // the currently active revision, lifecycle and payment snapshot before
  // changing either the quote or order. Every later write follows that winner.
  const canExpire = `id = ? AND status IN ('issued', 'accepted') AND expires_at <= ?
    AND EXISTS (SELECT 1 FROM orders o WHERE o.id = quote_versions.order_id
      AND o.active_quote_revision = quote_versions.quote_revision
      AND o.order_status = ? AND o.payment_state = ?)`;
  const expiryArgs = [quote.id, nowIso, order.order_status, order.payment_state] as const;
  const stateChanged = { ok: false, outcome: "invalid_state", error: "Quote or order changed during expiry" } as const;
  const blockedRenewal = async (): Promise<ProcessExpiredQuoteResult> => {
    const winner = await readCurrentRenewal();
    if (winner !== null) return alreadyRenewed(winner);
    const proof = await db.prepare(`SELECT 1 FROM quote_versions q WHERE q.id = ? AND q.order_id = ?
      AND ${hasRecordedRenewalSourceProof("q")}`).bind(quote.id, order.id).first();
    return proof === null ? { ok: false, outcome: "invalid_state", error: "Verified source evidence unavailable for renewal" } : stateChanged;
  };

  // Late or unresolved actual funds MUST stop renewal and hold the quote.
  const customFunds = quote.channel === "custom_inquiry" && await db.prepare(`
    SELECT 1 AS ok FROM payment_instructions i JOIN payable_intentions p ON p.id = i.intention_id
    WHERE i.custom_quote_id = ? AND p.funds_certainty IN ('uncertain', 'actual_received')
  `).bind(quote.id).first();
  const unresolvedFunds =
    input.hasUnresolvedFunds === true || FUNDS_HOLD_PAYMENT_STATES.has(order.payment_state) || Boolean(customFunds);

  if (unresolvedFunds) {
    const holdOpKey = `hold_expired_${quote.id}`;
    await db.batch([
      db
        .prepare(
          `UPDATE quote_versions
           SET status = 'held_unresolved_funds'
           WHERE ${canExpire}`,
        )
        .bind(...expiryArgs),
      db
        .prepare(
          `UPDATE orders
           SET order_status = 'exception',
               procurement_state = 'quote_expired',
               updated_at = ?,
               revision = revision + 1,
               last_operation_key = ?
           WHERE id = ? AND changes() = 1`,
        )
        .bind(nowIso, holdOpKey, order.id),
      db
        .prepare(
          `INSERT OR IGNORE INTO order_material_events (
             id, order_id, event_type, actor_type, actor_id, reason,
             after_json, operation_key, created_at
           ) SELECT ?, ?, 'quote_held_unresolved_funds', 'system', ?, 'Late or unresolved funds stopped renewal', ?, ?, ? WHERE changes() = 1`,
        )
        .bind(
          randomId("ome"),
          order.id,
          input.workerId,
          JSON.stringify({ quote_id: quote.id, payment_state: order.payment_state }),
          holdOpKey,
          nowIso,
        ),
    ]);

    const held = await db
      .prepare("SELECT * FROM quote_versions WHERE id = ?")
      .bind(quote.id)
      .first<QuoteVersionRow>();
    if (held === null) {
      return { ok: false, outcome: "not_found", error: "Held quote missing" };
    }
    if (held.status !== "held_unresolved_funds") return stateChanged;
    return { ok: true, outcome: "held_unresolved_funds", quote: mapQuoteRow(held) };
  }

  // Auto-renew OFF -> mark expired and wait for manual continuation.
  if (quote.auto_renew === 0) {
    const expireOpKey = `expire_manual_${quote.id}`;
    try {
      await db.batch([
      db
        .prepare(
          `UPDATE quote_versions
           SET status = 'expired'
           WHERE ${canExpire} AND auto_renew = 0`,
        )
        .bind(...expiryArgs),
      db
        .prepare(
          `UPDATE orders
           SET order_status = 'expired',
               procurement_state = 'quote_expired',
               updated_at = ?,
               revision = revision + 1,
               last_operation_key = ?
           WHERE id = ? AND changes() = 1`,
        )
        .bind(nowIso, expireOpKey, order.id),
      db
        .prepare(
          `INSERT OR IGNORE INTO order_material_events (
             id, order_id, event_type, actor_type, actor_id, reason,
             after_json, operation_key, created_at
           ) SELECT ?, ?, 'quote_expired_manual_wait', 'system', ?, 'Expired with auto_renew OFF', ?, ?, ? WHERE changes() = 1`,
        )
        .bind(
          randomId("ome"),
          order.id,
          input.workerId,
          JSON.stringify({ quote_id: quote.id, expires_at: quote.expires_at }),
          expireOpKey,
          nowIso,
        ),
      ]);
    } catch (error) {
      if (error instanceof Error && error.message.includes("custom_quote_funds_hold")) {
        return processExpiredQuote(db, { ...input, hasUnresolvedFunds: true });
      }
      throw error;
    }

    const expired = await db
      .prepare("SELECT * FROM quote_versions WHERE id = ?")
      .bind(quote.id)
      .first<QuoteVersionRow>();
    if (expired === null) {
      return { ok: false, outcome: "not_found", error: "Expired quote missing" };
    }
    if (expired.status !== "expired") return stateChanged;
    const winner = await readCurrentRenewal();
    return winner === null
      ? { ok: true, outcome: "expired_awaiting_manual", quote: mapQuoteRow(expired) }
      : alreadyRenewed(winner);
  }

  // Auto-renew ON -> atomically expire current revision and issue at most one
  // successor revision under deterministic `renewalOpKey`.
  const nextRevision = quote.quote_revision + 1;
  const renewedId = randomId("qtv");
  const nextExpiresAtIso = new Date(
    now.getTime() + quote.expiry_hours * 3600 * 1000,
  ).toISOString();

  try {
    await db.batch([
      db
        .prepare(
          `UPDATE quote_versions
           SET status = 'expired'
           WHERE ${canExpire} AND auto_renew = 1 AND source_evidence_ref = ?
             AND ${hasRecordedRenewalSourceProof("quote_versions")}`,
        )
        .bind(...expiryArgs, quote.source_evidence_ref),
      db
        .prepare(
          `INSERT INTO quote_versions (
             id, order_id, draft_id, quote_revision, supersedes_quote_id,
             channel, contract_model, sku_id, quantity, source_id,
             source_evidence_ref, source_unit_cost_minor, source_currency,
             shipping_estimate_tjs_minor, service_fee_tjs_minor, quoted_total_tjs_minor,
             currency, status, expiry_hours, auto_renew, issued_at, expires_at,
             issued_by_actor_type, issued_by_actor_id, material_change_reason, operation_key
           ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TJS', 'issued', ?, 1, ?, ?, 'system', ?, 'Auto-renewed after expiry', ?
           WHERE changes() = 1`,
        )
        .bind(
          renewedId,
          order.id,
          quote.draft_id,
          nextRevision,
          quote.id,
          quote.channel,
          quote.contract_model,
          quote.sku_id,
          quote.quantity,
          quote.source_id,
          quote.source_evidence_ref,
          quote.source_unit_cost_minor,
          quote.source_currency,
          quote.shipping_estimate_tjs_minor,
          quote.service_fee_tjs_minor,
          quote.quoted_total_tjs_minor,
          quote.expiry_hours,
          nowIso,
          nextExpiresAtIso,
          input.workerId,
          renewalOpKey,
        ),
      db
        .prepare(
          `UPDATE orders
           SET active_quote_revision = ?,
               order_status = 'quote_ready',
               procurement_state = 'quote_ready',
               payment_state = 'not_started',
               updated_at = ?,
               revision = revision + 1,
               last_operation_key = ?
           WHERE id = ? AND changes() = 1`,
        )
        .bind(nextRevision, nowIso, renewalOpKey, order.id),
      db
        .prepare(
          `INSERT INTO order_material_events (
             id, order_id, event_type, actor_type, actor_id, reason,
             before_json, after_json, evidence_ref, operation_key, created_at
           ) SELECT ?, ?, 'quote_auto_renewed', 'system', ?, 'Auto-renewed expired unpaid quote', ?, ?, ?, ?, ? WHERE changes() = 1`,
        )
        .bind(
          randomId("ome"),
          order.id,
          input.workerId,
          JSON.stringify({ expired_quote_id: quote.id, quote_revision: quote.quote_revision }),
          JSON.stringify({
            renewed_quote_id: renewedId,
            quote_revision: nextRevision,
            expires_at: nextExpiresAtIso,
          }),
          quote.source_evidence_ref,
          renewalOpKey,
          nowIso,
        ),
      ...await quoteNoticeSource(db, renewedId, input.workerId, nowIso),
    ]);

    const renewed = await readCurrentRenewal();
    if (renewed === null) return blockedRenewal();
    if (renewed.id !== renewedId) return alreadyRenewed(renewed);
    return {
      ok: true,
      outcome: "renewed",
      expiredQuoteId: quote.id,
      renewedQuote: mapQuoteRow(renewed),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes("custom_quote_funds_hold")) {
      return processExpiredQuote(db, { ...input, hasUnresolvedFunds: true });
    }
    // A competing legitimate worker may have committed the current successor.
    return blockedRenewal();
  }
}

export interface ProcessDueExpiredQuotesSummary {
  readonly checked: number;
  readonly expired: number;
  readonly renewed: number;
  readonly held: number;
}

/**
 * Scheduled batch turn (Task 9.4): processes due unpaid quote expirations
 * on open orders using the exact atomic CAS, funds-hold, and auto-renew
 * guards of `processExpiredQuote`. Bounded to 50 quotes per tick.
 */
export async function processDueExpiredQuotes(
  db: D1Database,
  now: Date = new Date(),
  workerId = "cron:quote-expiry",
): Promise<ProcessDueExpiredQuotesSummary> {
  const nowIso = now.toISOString();
  const due = await db
    .prepare(
      `SELECT o.id AS order_id, q.id AS quote_id
       FROM orders o
       JOIN quote_versions q
         ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
       WHERE o.order_status IN ('quote_ready', 'awaiting_payment')
         AND q.status IN ('issued', 'accepted')
         AND julianday(q.expires_at) <= julianday(?)
       ORDER BY q.expires_at ASC, q.id ASC
       LIMIT 50`,
    )
    .bind(nowIso)
    .all<{ order_id: string; quote_id: string }>();

  let expired = 0;
  let renewed = 0;
  let held = 0;
  for (const row of due.results) {
    const res = await processExpiredQuote(db, {
      orderId: row.order_id,
      quoteId: row.quote_id,
      workerId,
      now,
    });
    if (!res.ok) continue;
    if (res.outcome === "expired_awaiting_manual") expired += 1;
    else if (res.outcome === "renewed") renewed += 1;
    else if (res.outcome === "held_unresolved_funds") held += 1;
  }
  return { checked: due.results.length, expired, renewed, held };
}
