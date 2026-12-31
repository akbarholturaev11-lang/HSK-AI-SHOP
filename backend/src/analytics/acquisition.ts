// Verified visit-to-order acquisition binding (Tasks 16.4 & 16.8, docs/CONTENT_OUTCOMES.md).
// Connects a genuine authenticated order to an active first-party public link
// (created at or before order time) without storing raw IP/PII or affecting
// order acceptance, pricing, or checkout state.
import { digestToken } from "../auth/credentials";
import { recordCanonicalEvent, type EconomicsDirection } from "./events";

export interface BindOrderAcquisitionInput {
  readonly orderId: string;
  readonly orderRef: string;
  readonly linkSlug: string;
  readonly linkEventId?: string | null;
  readonly direction?: EconomicsDirection;
  readonly observedAt?: string;
}

export type BindOrderAcquisitionResult =
  | {
      readonly outcome: "bound" | "already_bound";
      readonly bindingId: string;
      readonly publicLinkId: string;
      readonly campaignRef: string | null;
    }
  | { readonly outcome: "ignored"; readonly reason: string };

interface ActiveLinkRow {
  id: string;
  revision: number;
  source: string | null;
  medium: string | null;
  campaign_ref: string | null;
  created_at: string;
}

export async function bindOrderAcquisition(
  db: D1Database,
  input: BindOrderAcquisitionInput,
): Promise<BindOrderAcquisitionResult> {
  const slug = input.linkSlug.trim().toLowerCase();
  if (!/^[a-z0-9-]{3,48}$/.test(slug)) {
    return { outcome: "ignored", reason: "invalid_slug" };
  }
  const boundAt = input.observedAt ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(boundAt))) {
    return { outcome: "ignored", reason: "invalid_timestamp" };
  }

  const existing = await db
    .prepare("SELECT id, public_link_id, campaign_ref FROM order_acquisition_bindings WHERE order_id = ?")
    .bind(input.orderId)
    .first<{ id: string; public_link_id: string; campaign_ref: string | null }>();
  if (existing !== null) {
    return {
      outcome: "already_bound",
      bindingId: existing.id,
      publicLinkId: existing.public_link_id,
      campaignRef: existing.campaign_ref,
    };
  }

  const link = await db
    .prepare(
      `SELECT id, revision, source, medium, campaign_ref, created_at
       FROM public_links
       WHERE slug = ? AND state = 'ACTIVE' AND julianday(created_at) <= julianday(?)
       LIMIT 1`,
    )
    .bind(slug, boundAt)
    .first<ActiveLinkRow>();
  if (link === null) {
    return { outcome: "ignored", reason: "link_not_eligible" };
  }

  let verifiedEventId: string | null = null;
  if (input.linkEventId && /^ple_[A-Za-z0-9_-]{6,60}$/.test(input.linkEventId)) {
    const ev = await db
      .prepare(
        `SELECT id FROM public_link_events
         WHERE id = ? AND link_id = ? AND event_kind IN ('qr_scan', 'short_visit')
           AND julianday(observed_at) <= julianday(?)
         LIMIT 1`,
      )
      .bind(input.linkEventId, link.id, boundAt)
      .first<{ id: string }>();
    verifiedEventId = ev?.id ?? null;
  }

  const id = `oab_${(await digestToken(`oab:${input.orderId}`)).slice(0, 22)}`;
  const inserted = await db
    .prepare(
      `INSERT OR IGNORE INTO order_acquisition_bindings
         (id, order_id, order_ref, public_link_id, public_link_revision,
          public_link_event_id, source, medium, campaign_ref, bound_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.orderId,
      input.orderRef,
      link.id,
      link.revision,
      verifiedEventId,
      link.source,
      link.medium,
      link.campaign_ref,
      boundAt,
    )
    .run();

  const bindingId = inserted.meta.changes > 0
    ? id
    : ((await db
        .prepare("SELECT id FROM order_acquisition_bindings WHERE order_id = ?")
        .bind(input.orderId)
        .first<{ id: string }>())?.id ?? id);

  // Record canonical request_created fact bound to this verified link & order.
  await recordCanonicalEvent(db, {
    eventKind: "request_created",
    cohortDomain: "shop_commerce",
    surface: "web",
    direction: input.direction ?? "china_agency",
    dedupeScope: "first_entry",
    dedupeKey: `order-acq:${input.orderId}`,
    orderRef: input.orderRef,
    publicLinkId: link.id,
    sourceRef: link.source,
    campaignRef: link.campaign_ref,
    observedAt: boundAt,
  }).catch(() => undefined);

  return {
    outcome: inserted.meta.changes > 0 ? "bound" : "already_bound",
    bindingId,
    publicLinkId: link.id,
    campaignRef: link.campaign_ref,
  };
}
