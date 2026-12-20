// A03.2: operator's private workspace only. This writer never changes the
// order, its active quote, customer terms, payment instructions or outbox.
import { z } from "zod";
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { prefixedHexId } from "../lib/ids";
import { quarantinedSql } from "../recovery/gates";

const ACTION = "order.save_quote_draft";
const TABLE = "quote_drafts";
const nowSql = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const minor = z.number().int().min(0).max(100_000_000).nullable();
const revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const ownerQuoteDraftBody = z.object({
  expected_order_revision: revision.min(1),
  expected_draft_revision: revision,
  shipping_estimate_minor: minor,
  service_fee_minor: minor,
  tentative_total_minor: minor,
  expiry_hours: z.number().int().min(1).max(720),
}).strict();
type Body = z.infer<typeof ownerQuoteDraftBody>;
export interface OwnerQuoteDraft {
  order_revision: number;
  draft_revision: number;
  shipping_estimate_minor: number | null;
  service_fee_minor: number | null;
  tentative_total_minor: number | null;
  expiry_hours: number;
}
interface Current extends OwnerQuoteDraft {
  order_id: string;
  quantity: number;
  draft_id: string | null;
  cost_verified: number | null;
  source_evidence_ref: string | null;
  source_unit_cost_minor: number | null;
  source_currency: string | null;
  halal_eligible: number | null;
}

const allowedOrder = `o.order_ref = ? AND o.order_kind = 'custom_inquiry' AND o.contract_model = 'wakalah_agency'
  AND o.order_status IN ('inquiry_submitted', 'quote_pending') AND o.payment_state = 'not_started'
  AND o.consent_revision = 0
  AND (o.active_quote_revision = 0 OR (o.order_status = 'quote_pending' AND EXISTS (SELECT 1 FROM quote_versions q
    WHERE q.order_id = o.id AND q.quote_revision = o.active_quote_revision AND q.status = 'superseded' AND q.accepted_at IS NULL)
    AND EXISTS (SELECT 1 FROM order_material_events e WHERE e.order_id = o.id AND e.event_type = 'quote_held_by_owner'
      AND json_extract(e.after_json, '$.withdrawn_quote_revision') = o.active_quote_revision)))
  AND NOT EXISTS (SELECT 1 FROM quote_versions q WHERE q.order_id = o.id AND q.accepted_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM payment_instructions p WHERE p.order_ref = o.order_ref)`;
const liveSession = `EXISTS (SELECT 1 FROM auth_credentials a JOIN operators p ON p.id = a.principal_ref
  WHERE a.id = ? AND a.principal_ref = ? AND a.principal_kind = 'owner' AND a.via = 'direct'
  AND p.status = 'active' AND a.revoked_at IS NULL AND julianday(a.expires_at) > julianday('now')
  AND NOT ${quarantinedSql("credential", "a.id")})`;
const openDraft = "status IN ('draft', 'pending_evidence')";
const currentSql = `SELECT o.id AS order_id, i.quantity, o.revision AS order_revision,
  d.id AS draft_id, COALESCE(d.revision, 0) AS draft_revision,
  d.shipping_estimate_tjs_minor AS shipping_estimate_minor,
  d.service_fee_tjs_minor AS service_fee_minor, d.quoted_total_tjs_minor AS tentative_total_minor,
  COALESCE(d.expiry_hours, 24) AS expiry_hours, d.cost_verified, d.source_evidence_ref,
  d.source_unit_cost_minor, d.source_currency, d.halal_eligible
  FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
  LEFT JOIN quote_drafts d ON d.id = (SELECT id FROM quote_drafts WHERE order_id = o.id AND ${openDraft}
    ORDER BY updated_at DESC, id DESC LIMIT 1)
  WHERE ${allowedOrder} AND ${liveSession}`;
const commitGate = `EXISTS (SELECT 1 FROM orders o WHERE ${allowedOrder} AND o.id = ? AND o.revision = ?)
  AND ${liveSession} AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'new_orders' AND active = 1)
  AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`;

function direct(principal: Principal) {
  return principal.kind === "owner" && principal.via !== "bridge";
}

export async function readOwnerQuoteDraft(db: D1Database, principal: Principal, ref: string): Promise<OwnerQuoteDraft | null> {
  if (!direct(principal)) return null;
  const row = await db.prepare(currentSql).bind(ref, principal.credentialId, principal.ref).first<Current>();
  if (row === null) return null;
  return {
    order_revision: row.order_revision, draft_revision: row.draft_revision,
    shipping_estimate_minor: row.shipping_estimate_minor, service_fee_minor: row.service_fee_minor,
    tentative_total_minor: row.tentative_total_minor, expiry_hours: row.expiry_hours,
  };
}

function pendingReasons(row: Current, body: Body) {
  // The card can record estimates, not promote draft cost/source/eligibility.
  return JSON.stringify([
    ...(row.cost_verified !== 1 || row.source_unit_cost_minor === null || row.source_currency === null ? ["unverified_cost"] : []),
    ...(row.source_evidence_ref ? [] : ["missing_evidence"]),
    ...(body.tentative_total_minor === null ? ["missing_quoted_total"] : []),
    ...(row.halal_eligible !== 1 ? ["halal_ineligible"] : []),
  ]);
}

export async function saveOwnerQuoteDraft(db: D1Database, principal: Principal, ref: string, key: string, raw: unknown) {
  const body = ownerQuoteDraftBody.safeParse(raw);
  if (!body.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" } as const;
  if (!direct(principal)) return { outcome: "forbidden" } as const;
  const v = body.data;
  const auth = authorize(principal, { action: ACTION, resource: { type: "order" }, operationKey: key, expectedRevision: v.expected_order_revision });
  if (!auth.allow) return { outcome: auth.code } as const;
  const actor = actorLabel(principal);
  const hash = await digestToken(JSON.stringify([ACTION, actor, ref, v]));
  const saved = async () => {
    const prior = await journalEntry(db, key);
    if (!prior) return null;
    if (prior.actor !== actor || prior.action !== ACTION || prior.payload_hash !== hash ||
        prior.resource_type !== TABLE || prior.expected_revision !== v.expected_draft_revision) return { outcome: "operation_key_reused" } as const;
    return { outcome: "replayed", revision: prior.result_revision } as const;
  };
  const order = await db.prepare(currentSql).bind(ref, principal.credentialId, principal.ref).first<Current>();
  if (!order) return { outcome: "not_found" } as const;
  const prior = await saved();
  if (prior) return prior;
  if (order.order_revision !== v.expected_order_revision || order.draft_revision !== v.expected_draft_revision) {
    return { outcome: "revision_conflict" } as const;
  }

  const id = order.draft_id ?? prefixedHexId("qdr");
  const next = v.expected_draft_revision + 1;
  const gate = [ref, order.order_id, v.expected_order_revision, principal.credentialId, principal.ref, key];
  const values = [v.shipping_estimate_minor, v.service_fee_minor, v.tentative_total_minor, v.expiry_hours, pendingReasons(order, v)];
  const apply = order.draft_id === null
    ? db.prepare(`INSERT INTO quote_drafts (
       id, order_id, channel, contract_model, quantity, shipping_estimate_tjs_minor, service_fee_tjs_minor,
       quoted_total_tjs_minor, expiry_hours, pending_reasons_json, cost_verified, halal_eligible, auto_renew, status,
       updated_by_actor_type, updated_by_actor_id, revision, last_operation_key, created_at, updated_at
     ) SELECT ?, ?, 'custom_inquiry', 'wakalah_agency', ?, ?, ?, ?, ?, ?, 0, 0, 0,
        'pending_evidence', 'owner', ?, 1, ?, ${nowSql}, ${nowSql}
      WHERE ${commitGate} AND NOT EXISTS (SELECT 1 FROM quote_drafts WHERE order_id = ? AND ${openDraft})`)
      .bind(id, order.order_id, order.quantity, ...values, principal.ref, key, ...gate, order.order_id)
    : db.prepare(`UPDATE quote_drafts SET shipping_estimate_tjs_minor = ?, service_fee_tjs_minor = ?,
         quoted_total_tjs_minor = ?, expiry_hours = ?, pending_reasons_json = ?, status = 'pending_evidence',
         updated_by_actor_type = 'owner', updated_by_actor_id = ?, revision = ?, last_operation_key = ?, updated_at = ${nowSql}
      WHERE id = ? AND order_id = ? AND revision = ? AND ${openDraft} AND ${commitGate}
        AND id = (SELECT id FROM quote_drafts WHERE order_id = ? AND ${openDraft}
         ORDER BY updated_at DESC, id DESC LIMIT 1)`)
      .bind(...values, principal.ref, next, key, id, order.order_id, v.expected_draft_revision, ...gate, order.order_id);
  const won = "EXISTS (SELECT 1 FROM quote_drafts WHERE id = ? AND revision = ? AND last_operation_key = ?)";

  const results = await db.batch([
    apply,
    db.prepare(`INSERT INTO operation_journal
      (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${won} AND NOT EXISTS
        (SELECT 1 FROM operation_journal WHERE operation_key = ?)`)
      .bind(key, actor, ACTION, hash, TABLE, id, v.expected_draft_revision, next, id, next, key, key),
    db.prepare(`INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome)
      SELECT ?, ?, 'quote_draft', ?, 'applied' WHERE changes() = 1 AND ${won}`)
      .bind(actor, ACTION, id, id, next, key),
  ]);
  if (results[0]?.meta.changes === 1) return { outcome: "saved", revision: next } as const;
  return await saved() ?? { outcome: "revision_conflict" } as const;
}
