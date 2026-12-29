// Drain only committed order-notice source events; no purchase, refund,
// provider action, fabricated state, backfill, or second scheduler.
import { WORKERS_LOCKED_SQL } from "../recovery/gates";
import { emitCommittedCustomerNotification, type CustomerNotificationEventType, type LocalizedNotificationCopy } from "./events";
import { SHOP_CUSTOMER_NOTICE_SOURCE, type CustomerNoticeSource } from "./sources";

type SourceRow = { id: number; operation_key: string; resource_id: string; payload: string; created_at: string };
type OrderTarget = { customer_id: string; order_ref: string };
type ReadTarget = { type: CustomerNotificationEventType; sql: string; key: "resource_id" | "operation_key"; parcelOnly?: true };
const TARGETS: Record<CustomerNoticeSource, ReadTarget> = {
  quote_ready: {
    type: "quote.ready", key: "resource_id",
    sql: `FROM quote_versions q JOIN orders o ON o.id = q.order_id AND o.active_quote_revision = q.quote_revision
      WHERE q.id = ? AND q.status = 'issued' AND q.expires_at > ? AND o.order_status = 'quote_ready'`,
  },
  funds_confirmed: {
    type: "funds.confirmed", key: "operation_key",
    sql: `FROM payment_receipt_commits c
      JOIN bank_reconciliation_transactions t ON t.id = c.bank_tx_id AND t.applied_to_intent_minor > 0 AND t.shortfall_minor = 0 AND t.is_late = 0
      JOIN payment_instructions p ON p.id = c.instruction_id
      JOIN payable_intentions i ON i.id = p.intention_id AND i.reference_id = p.order_ref
      JOIN orders o ON o.order_ref = p.order_ref
      WHERE c.last_operation_key = ? AND p.payment_state = 'verified_paid'`,
  },
  purchased: {
    type: "order.purchased", key: "resource_id",
    sql: `FROM procurement_purchase_attempts p JOIN procurement_preparation_tasks t ON t.id = p.task_id
      JOIN orders o ON o.order_ref = t.order_ref
      WHERE p.id = ? AND p.status = 'confirmed_purchased' AND p.evidence_ref IS NOT NULL`,
  },
  parcel_dispatched: {
    type: "order.dispatched", key: "resource_id", parcelOnly: true,
    sql: `FROM cargo_parcels p JOIN orders o ON o.order_ref = p.order_ref
      JOIN order_items i ON i.order_id = o.id AND i.id = p.item_ref
      WHERE p.id = ? AND p.dispatched_at IS NOT NULL AND p.custody_state <> 'held_disputed'`,
  },
  delivery_delayed: {
    type: "order.delayed", key: "resource_id",
    sql: `FROM cargo_parcels p JOIN orders o ON o.order_ref = p.order_ref
      JOIN order_items i ON i.order_id = o.id AND i.id = p.item_ref
      WHERE p.id = ? AND p.dispatched_at IS NOT NULL AND p.eta_at IS NOT NULL
        AND p.arrived_at IS NULL AND p.custody_state <> 'held_disputed'`,
  },
  ready_for_pickup: {
    type: "order.ready_for_pickup", key: "resource_id",
    sql: `FROM warehouse_releases p JOIN orders o ON o.order_ref = p.order_ref AND o.customer_id = p.authorized_customer_ref
      JOIN order_items i ON i.order_id = o.id AND i.id = p.item_ref
      WHERE p.id = ? AND p.status = 'ready_for_pickup' AND p.handover_mode = 'self_pickup'
        AND (NOT EXISTS(SELECT 1 FROM reviewed_warehouse_pickup m0 WHERE m0.release_id=p.id)
          OR EXISTS(SELECT 1 FROM supported_reviewed_pickup_releases m WHERE m.release_id=p.id))`,
  },
  refund_completed: {
    type: "refund.completed", key: "resource_id",
    sql: `FROM orders o JOIN (
        SELECT r.id, k.order_ref, r.customer_id FROM refund_intents r JOIN return_cases k ON k.id = r.case_id AND k.authorized_customer_ref = r.customer_id
          WHERE r.status = 'verified_refund' AND r.transfer_evidence_ref IS NOT NULL AND r.verified_at IS NOT NULL
        UNION ALL SELECT b.id, b.order_ref, NULL FROM buyer_paybacks b
      ) paid ON paid.order_ref = o.order_ref AND o.customer_id = COALESCE(paid.customer_id, o.customer_id)
      WHERE paid.id = ?`,
  },
};

const PARCEL_COPY: LocalizedNotificationCopy = {
  titleTj: "Бастаи фармоиш фиристода шуд",
  bodyTj: "Яке аз бастаҳои фармоиш ба интиқол супорида шуд. Тафсилотро дар мағоза бинед.",
  titleRu: "Посылка по заказу отправлена",
  bodyRu: "Одна из посылок заказа передана в доставку. Подробности в магазине.",
};

export async function projectCommittedShopOrderNotices(db: D1Database, now: Date, notBefore: string) {
  const sources = await db.prepare(
    `SELECT id, operation_key, resource_id, payload, created_at FROM outbox_events
     WHERE event_type = ? AND planned_at IS NULL AND created_at >= ? AND NOT ${WORKERS_LOCKED_SQL} ORDER BY id LIMIT 25`,
  ).bind(SHOP_CUSTOMER_NOTICE_SOURCE, notBefore).all<SourceRow>();
  let projected = 0;
  let withheld = 0;
  for (const source of sources.results) {
    const { kind } = JSON.parse(source.payload) as { kind?: unknown };
    const config = typeof kind === "string" && Object.hasOwn(TARGETS, kind) ? TARGETS[kind as CustomerNoticeSource] : undefined;
    const recipient = config ? await db.prepare(`SELECT o.customer_id, o.order_ref ${config.sql}`)
      .bind(source[config.key], ...(kind === "quote_ready" ? [now.toISOString()] : []))
      .first<OrderTarget>() : null;
    if (recipient && config) {
      const notice = await emitCommittedCustomerNotification(db, {
        operationKey: `notice.projected.${source.id}`, actor: "system", customerId: recipient.customer_id,
        eventType: config.type, resourceType: "order", resourceId: recipient.order_ref,
        targetRoute: `/orders/${recipient.order_ref}`, bindingVerifiedBy: source.created_at,
        ...(config.parcelOnly ? { copy: PARCEL_COPY } : {}),
      }, new Date(source.created_at));
      if (notice.ok) projected++;
      else withheld++;
    } else withheld++;
    await db.prepare(`UPDATE outbox_events SET planned_at = ? WHERE id = ? AND planned_at IS NULL`)
      .bind(now.toISOString(), source.id).run();
  }
  return { projected, withheld };
}
