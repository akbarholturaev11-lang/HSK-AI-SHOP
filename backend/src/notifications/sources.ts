// Registry of actual commerce commits that can produce a customer notice.
// Candidates are stored in the existing transactional outbox. A draft,
// unverified provider response, or attempted operation is not a notice.
import { digestToken } from "../auth/credentials";

export const SHOP_CUSTOMER_NOTICE_SOURCE = "shop.customer_notice_candidate" as const;
export type CustomerNoticeSource =
  | "quote_ready" | "funds_confirmed" | "purchased" | "parcel_dispatched"
  | "delivery_delayed" | "ready_for_pickup" | "refund_completed";

export function customerNoticeSource(kind: CustomerNoticeSource) {
  return { type: SHOP_CUSTOMER_NOTICE_SOURCE, payload: { kind } };
}

// Quote issuance predates the guarded write helper. Append its outbox source
// to the existing D1 batch, not in a best-effort post-commit callback.
// A guarded issuance that did not win creates neither a journal row nor a notice.
export async function quoteNoticeSource(
  db: D1Database, quoteId: string, actor: string, createdAt: string,
): Promise<D1PreparedStatement[]> {
  const operationKey = `notice.quote.${quoteId}`;
  const payload = JSON.stringify({ kind: "quote_ready" });
  return [
    db.prepare(`INSERT INTO operation_journal
      (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision, created_at)
      SELECT ?, ?, ?, ?, 'quote_versions', ?, 0, 1, ?
      WHERE EXISTS (SELECT 1 FROM quote_versions WHERE id = ?)`)
      .bind(operationKey, actor, SHOP_CUSTOMER_NOTICE_SOURCE, await digestToken(payload), quoteId, createdAt, quoteId),
    db.prepare(`INSERT INTO outbox_events
      (operation_key, event_type, resource_type, resource_id, payload, created_at)
      SELECT ?, ?, 'quote_versions', ?, ?, ?
      WHERE changes() = 1`)
      .bind(operationKey, SHOP_CUSTOMER_NOTICE_SOURCE, quoteId, payload, createdAt),
  ];
}
