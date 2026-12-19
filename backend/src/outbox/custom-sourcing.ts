// Single durable manual continuation for Custom sourcing (S07.02a–c, S06.07).
// This prepares an internal job only. There is no scheduler or provider call.
import type { Principal } from "../auth/policy";
import { createJob } from "../jobs";
import { WORKERS_LOCKED_SQL } from "../recovery/gates";

export const CUSTOM_SOURCING_EVENT = "order.custom_sourcing_requested";
const CUSTOM_SOURCING_KIND = "order.source_custom";

export async function prepareCustomSourcing(
  db: D1Database,
  principal: Principal,
  orderRef: string,
  operationKey: string,
  now = new Date(),
) {
  if (principal.kind !== "owner") return { outcome: "forbidden" } as const;
  const guard = await db.prepare(`SELECT ${WORKERS_LOCKED_SQL} AS locked`).first<{ locked: number }>();
  if (guard?.locked !== 0) return { outcome: "conflict" } as const;
  const pending = await db.prepare(
    `SELECT o.id AS order_id, e.id AS event_id, e.planned_at
      FROM orders o JOIN outbox_events e ON e.resource_id = o.id
       AND e.resource_type = 'order' AND e.event_type = ?
      WHERE o.order_ref = ? AND o.order_kind = 'custom_inquiry'
        AND o.order_status IN ('inquiry_submitted', 'quote_pending')`,
  ).bind(CUSTOM_SOURCING_EVENT, orderRef).first<{ order_id: string; event_id: number; planned_at: string | null }>();
  if (pending === null) return { outcome: "not_found" } as const;
  const key = `custom-source:${pending.order_id}`;
  const existing = () => db.prepare(
    `SELECT id FROM agent_jobs WHERE business_key = ? AND kind = ? AND target_kind = 'order' AND target_ref = ?`,
  ).bind(key, CUSTOM_SOURCING_KIND, pending.order_id).first<{ id: string }>();
  let prepared = await existing();
  if (prepared === null) {
    const created = await createJob(db, principal, {
      key: operationKey, kind: CUSTOM_SOURCING_KIND, targetKind: "order", targetRef: pending.order_id,
      businessKey: key, runner: "service", priority: "intake", now,
    });
    if (created.outcome !== "applied" && created.outcome !== "replayed" && created.outcome !== "duplicate") {
      return { outcome: "conflict" } as const;
    }
    // Verify the result against the canonical order-bound business key.
    prepared = await existing();
    if (prepared === null) return { outcome: "conflict" } as const;
  }
  // Crash after create but before ack reuses the same job on the next attempt.
  await db.prepare(
    "UPDATE outbox_events SET planned_at = ? WHERE id = ? AND event_type = ? AND planned_at IS NULL",
  ).bind(now.toISOString(), pending.event_id, CUSTOM_SOURCING_EVENT).run();
  return { outcome: "prepared" } as const;
}
