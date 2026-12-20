// A03.2 operator decisions on unaccepted offers. Never cancel a formed,
// funded, possibly funded, or physically started obligation from this route.
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { digestToken } from "../auth/credentials";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { prefixedHexId } from "../lib/ids";
import { quarantinedSql } from "../recovery/gates";

const ACTION = "order.decide_quote";
const GROUP = "orders";
const nowSql = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1);
const reasons = z.enum(["source_unavailable", "terms_unverified", "unsupported_item"]);
const ownerQuoteDecisionBody = z.object({
  expected_order_revision: revision.min(1), expected_quote_revision: revision,
  decision: z.enum(["hold", "reject"]), reason_code: reasons,
}).strict().refine((value) => value.decision !== "reject" || value.reason_code !== "terms_unverified");

const liveOwner = `EXISTS (SELECT 1 FROM auth_credentials a JOIN operators s ON s.id = a.principal_ref
  WHERE a.id = ? AND a.principal_ref = ? AND a.principal_kind = 'owner' AND a.via = 'direct' AND s.status = 'active'
    AND a.revoked_at IS NULL AND julianday(a.expires_at) > julianday('now') AND NOT ${quarantinedSql("credential", "a.id")})`;
const unformed = `o.order_status IN ('inquiry_submitted', 'quote_pending', 'quote_ready', 'expired')
  AND o.payment_state = 'not_started' AND o.consent_revision = 0 AND o.logistics_state = 'not_started'
  AND o.procurement_state IN ('not_started', 'sourcing', 'quote_ready', 'quote_expired')
  AND NOT EXISTS (SELECT 1 FROM quote_versions q WHERE q.order_id = o.id AND q.accepted_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM payment_instructions p WHERE p.order_ref = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM payable_intentions p WHERE p.reference_id = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM procurement_preparation_tasks p WHERE p.order_ref = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM cargo_parcels p WHERE p.order_ref = o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM return_cases p WHERE p.order_ref = o.order_ref)
  AND (o.active_quote_revision = 0 OR EXISTS (SELECT 1 FROM quote_versions q WHERE q.order_id = o.id
    AND q.quote_revision = o.active_quote_revision AND q.status IN ('issued', 'expired', 'superseded')))`;
const latestDecision = `(SELECT ev.event_type FROM order_material_events ev WHERE ev.order_id = o.id
  AND ev.event_type IN ('quote_held_by_owner', 'quote_rejected_by_owner', 'quote_issued', 'quote_reissued')
  ORDER BY ev.created_at DESC, ev.rowid DESC LIMIT 1)`;
const currentSql = `SELECT o.id, o.revision, o.active_quote_revision AS quote_revision, o.order_status,
  (${unformed}) AS can_decide, ${latestDecision} AS last_event
  FROM orders o WHERE o.order_ref = ? AND o.order_kind = 'custom_inquiry' AND o.contract_model = 'wakalah_agency'
    AND ${liveOwner}`;
interface Current {
  id: string; revision: number; quote_revision: number; order_status: string; can_decide: 0 | 1; last_event: string | null;
}
const isDirect = (p: Principal) => p.kind === "owner" && p.via !== "bridge";
function state(eventType: string | null) {
  if (eventType === "quote_held_by_owner") return "held" as const;
  if (eventType === "quote_rejected_by_owner") return "rejected" as const;
  return null;
}

export async function readOwnerQuoteDecision(db: D1Database, principal: Principal, ref: string) {
  if (!isDirect(principal)) return null;
  const row = await db.prepare(currentSql).bind(ref, principal.credentialId, principal.ref).first<Current>();
  if (!row) return null;
  const status = state(row.last_event);
  return {
    order_revision: row.revision, quote_revision: row.quote_revision, state: status,
    can_hold: row.can_decide === 1 && !(row.order_status === "quote_pending" && status === "held"),
    can_reject: row.can_decide === 1,
    can_edit_draft: row.can_decide === 1 && (row.order_status === "inquiry_submitted" || row.order_status === "quote_pending"),
  };
}

export async function decideOwnerQuote(db: D1Database, principal: Principal, ref: string, key: string, raw: unknown) {
  const parsed = ownerQuoteDecisionBody.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" } as const;
  if (!isDirect(principal)) return { outcome: "forbidden" } as const;
  const v = parsed.data;
  const auth = authorize(principal, { action: ACTION, resource: { type: "order" }, operationKey: key, expectedRevision: v.expected_order_revision });
  if (!auth.allow) return { outcome: auth.code } as const;
  const order = await db.prepare(currentSql).bind(ref, principal.credentialId, principal.ref).first<Current>();
  if (!order) return { outcome: "not_found" } as const;
  const actor = actorLabel(principal);
  const hash = await digestToken(JSON.stringify([ACTION, actor, ref, v]));
  const resultState = v.decision === "hold" ? "held" : "rejected";
  const replay = async () => {
    const old = await journalEntry(db, key);
    if (!old) return null;
    if (old.actor !== actor || old.action !== ACTION || old.payload_hash !== hash || old.resource_type !== GROUP ||
        old.resource_id !== order.id || old.expected_revision !== v.expected_order_revision) return { outcome: "operation_key_reused" } as const;
    return { outcome: "replayed", revision: old.result_revision, state: resultState } as const;
  };
  const prior = await replay();
  if (prior) return prior;
  if (order.revision !== v.expected_order_revision || order.quote_revision !== v.expected_quote_revision) return { outcome: "revision_conflict" } as const;
  if (order.can_decide !== 1 || (v.decision === "hold" && order.order_status === "quote_pending" && state(order.last_event) === "held")) {
    return { outcome: "state_conflict" } as const;
  }
  const next = order.revision + 1;
  const nextStatus = v.decision === "hold" ? "quote_pending" : "cancelled";
  const eventType = v.decision === "hold" ? "quote_held_by_owner" : "quote_rejected_by_owner";
  const eventId = prefixedHexId("ome");
  const won = `EXISTS (SELECT 1 FROM order_material_events WHERE id = ? AND order_id = ? AND operation_key = ?)`;
  const results = await db.batch([
    db.prepare(`UPDATE orders AS o SET order_status = ?, procurement_state = ?, quoted_total_tjs_minor = NULL,
      revision = ?, last_operation_key = ?, updated_at = ${nowSql}
      WHERE o.id = ? AND o.revision = ? AND o.active_quote_revision = ? AND (${unformed}) AND ${liveOwner}
        AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`)
      .bind(nextStatus, v.decision === "hold" ? "sourcing" : "not_started", next, key,
        order.id, v.expected_order_revision, v.expected_quote_revision, principal.credentialId, principal.ref, key),
    // This freshly allocated event is the transaction marker for later
    // writes. A concurrent same-key loser may observe the winning order
    // revision but can never borrow its marker (or its draft authority).
    db.prepare(`INSERT INTO order_material_events (id, order_id, event_type, actor_type, actor_id, reason, before_json, after_json,
        operation_key, created_at) SELECT ?, ?, ?, 'owner', ?, ?, ?, ?, ?, ${nowSql} WHERE changes() = 1`)
      .bind(eventId, order.id, eventType, principal.ref, v.reason_code, JSON.stringify({ status: order.order_status }),
        JSON.stringify({ status: nextStatus, withdrawn_quote_revision: order.quote_revision || null }), key),
    // `superseded` is our existing non-payable/withdrawn quote state. The
    // material event distinguishes a hold or rejection from a replacement.
    db.prepare(`UPDATE quote_versions SET status = 'superseded', auto_renew = 0 WHERE order_id = ? AND quote_revision = ?
      AND status IN ('issued', 'expired') AND accepted_at IS NULL AND ${won}`)
      .bind(order.id, order.quote_revision, eventId, order.id, key),
    ...(v.decision === "reject" ? [db.prepare(`UPDATE quote_drafts SET status = 'discarded', updated_at = ${nowSql},
        updated_by_actor_type = 'owner', updated_by_actor_id = ?, revision = revision + 1, last_operation_key = ?
        WHERE order_id = ? AND status IN ('draft', 'pending_evidence') AND ${won}`)
        .bind(principal.ref, key, order.id, eventId, order.id, key)] : []),
    db.prepare(`INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM order_material_events WHERE id = ? AND order_id = ? AND operation_key = ?)`)
      .bind(key, actor, ACTION, hash, GROUP, order.id, order.revision, next, eventId, order.id, key),
    db.prepare(`INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome)
      SELECT ?, ?, 'order', ?, 'applied' WHERE changes() = 1`).bind(actor, ACTION, order.id),
  ]);
  if (results[0]?.meta.changes === 1) return { outcome: "applied", revision: next, state: resultState } as const;
  return await replay() ?? { outcome: "revision_conflict" } as const;
}
