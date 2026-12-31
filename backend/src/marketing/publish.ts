// Step 16.3: Automatic gated publishing using existing agent_jobs, outbox_events,
// dispatch_deliveries, and authorized Zernio receipts (PLAN L709-714, L760;
// spec marketing-recommendations S12.02a).
//
// Invariants:
// - Revalidates exact advertised text price, stock (with offer adaptation when
//   no price is claimed), media rights,
//   policy, pause, and scope immediately before each destination dispatch.
// - One confirmed and one unknown channel NEVER cause duplicate publication.
// - Pausing (`shop_pauses.id = 'automation'`) blocks BOTH scheduled dispatch
//   AND direct agent external writes while preserving resumable drafts.
// - No live network post can ever fire from tests: live adapters are refused
//   unless `allowLiveNetwork: true` is explicitly granted by release policy.
import { ROUTINE_SCOPE } from "@hsk-ai-shop/shared";
import type { Principal } from "../auth/policy";
import { hasFreshOfferObservation } from "../catalog/offers";
import type { ZernioSettings } from "../env";
import { advertisedTextPrice } from "./advertised-price";
import { prefixedHexId, randomHex } from "../lib/ids";
import { createJob } from "../jobs";
import {
  DEFAULT_BATCH,
  deliveryKey,
  runDispatch,
  type Channel,
  type Delivery,
  type DispatchSummary,
  type LookupOutcome,
  type Sender,
  type SendOutcome,
} from "../outbox/dispatch";
import {
  containsPersonalizedIdentifier,
  isTransactionalBotIdentity,
  type MarketingMaterialRow,
  type SocialDestinationRow,
} from "./materials";
import { createZernioPublishAdapter } from "./zernio-adapter";

export const MARKETING_PUBLISH_EVENT = "marketing.publish_requested";

export type PublicationState =
  | "QUEUED"
  | "DISPATCHING"
  | "PUBLISHED"
  | "UNKNOWN"
  | "BLOCKED"
  | "HELD"
  | "CANCELLED";

export type PublishGateBlockerCode =
  | "automation_paused"
  | "scope_denied"
  | "material_not_ready"
  | "missing_media_rights"
  | "unapproved_destination"
  | "missing_share_consent"
  | "personalized_share_identifier"
  | "public_link_paused"
  | "offer_out_of_stock"
  | "offer_price_changed"
  | "offer_price_unverified"
  | "live_publish_disabled"
  | "provider_unknown";

export interface ZernioPublishRequest {
  readonly operationKey: string;
  readonly publicationId: string;
  readonly materialId: string;
  readonly destinationId: string;
  readonly channel: "instagram" | "telegram";
  readonly externalAccountRef: string;
  readonly handle: string;
  readonly locale: "tg" | "ru";
  readonly headline: string;
  readonly bodyCopy: string;
  readonly mediaRefs: readonly string[];
  readonly activeOfferId: string | null;
  readonly scheduledFor: string | null;
}

export type ZernioPublishResult =
  | { readonly status: "confirmed"; readonly receiptRef: string; readonly externalPostId: string; readonly externalPostUrl?: string }
  | { readonly status: "unknown"; readonly code: string }
  | { readonly status: "retryable"; readonly code: string }
  | { readonly status: "rejected"; readonly code: string };

export type ZernioLookupResult =
  | { readonly status: "confirmed"; readonly receiptRef: string; readonly externalPostId: string; readonly externalPostUrl?: string }
  | { readonly status: "not_found" }
  | { readonly status: "unknown" };

export interface ZernioPublishAdapter {
  readonly isLiveNetwork: boolean;
  publish(req: ZernioPublishRequest, signal: AbortSignal): Promise<ZernioPublishResult>;
  lookupByOperationKey(
    operationKey: string,
    externalAccountRef: string,
    signal: AbortSignal,
  ): Promise<ZernioLookupResult>;
}

export interface MarketingPublicationRow {
  readonly id: string;
  readonly material_id: string;
  readonly destination_id: string;
  readonly job_id: string | null;
  readonly outbox_event_id: number | null;
  readonly delivery_id: string | null;
  readonly channel: "instagram" | "telegram";
  readonly provider: "zernio" | "telegram_channel";
  readonly state: PublicationState;
  readonly active_offer_id: string | null;
  readonly blocker_code: string | null;
  readonly zernio_receipt_ref: string | null;
  readonly external_post_id: string | null;
  readonly external_post_url: string | null;
  readonly scheduled_for: string | null;
  readonly published_at: string | null;
  readonly last_revalidated_at: string | null;
  readonly reconciled_at: string | null;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly revision: number;
  readonly last_operation_key: string;
}

export interface MarketingPublicationView {
  readonly id: string;
  readonly materialId: string;
  readonly destinationId: string;
  readonly jobId: string | null;
  readonly outboxEventId: number | null;
  readonly deliveryId: string | null;
  readonly channel: "instagram" | "telegram";
  readonly provider: "zernio" | "telegram_channel";
  readonly state: PublicationState;
  readonly activeOfferId: string | null;
  readonly blockerCode: string | null;
  readonly zernioReceiptRef: string | null;
  readonly externalPostId: string | null;
  readonly externalPostUrl: string | null;
  readonly scheduledFor: string | null;
  readonly publishedAt: string | null;
  readonly lastRevalidatedAt: string | null;
  readonly reconciledAt: string | null;
  readonly resumable: boolean;
  readonly revision: number;
}

export interface RevalidationOutcome {
  readonly allowed: boolean;
  readonly blockerCode: PublishGateBlockerCode | null;
  readonly activeOfferId: string | null;
  readonly adaptedFromOfferId: string | null;
}

export interface QueuePublicationInput {
  readonly materialId: string;
  readonly destinationIds: readonly string[];
  readonly scheduledFor?: string | null;
  readonly operationKey?: string;
  readonly jobOperationKey?: string;
  readonly allowRoutineScope?: boolean;
  readonly now?: Date;
}

export type QueuePublicationResult =
  | {
      readonly outcome: "queued";
      readonly jobId: string;
      readonly outboxEventId: number;
      readonly publications: readonly MarketingPublicationView[];
    }
  | { readonly outcome: "blocked"; readonly blockerCode: PublishGateBlockerCode; readonly publications: readonly MarketingPublicationView[] }
  | { readonly outcome: "forbidden" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "invalid_request" };

export interface DispatchMarketingOptions {
  readonly adapter: ZernioPublishAdapter;
  readonly allowLiveNetwork?: boolean;
  readonly now?: Date;
  readonly batch?: number;
  readonly sendTimeoutMs?: number;
  readonly stuckAfterMs?: number;
}

export interface DispatchMarketingResult {
  readonly outcome: "completed" | "forbidden";
  readonly summary?: DispatchSummary;
  readonly publications: readonly MarketingPublicationView[];
}

export interface OwnerContinuationInput {
  readonly publicationId: string;
  readonly action: "reconcile_confirmed" | "resume_held" | "cancel";
  readonly zernioReceiptRef?: string;
  readonly externalPostId?: string;
  readonly externalPostUrl?: string | null;
  readonly now?: Date;
}

export type OwnerContinuationResult =
  | { readonly outcome: "updated"; readonly publication: MarketingPublicationView }
  | { readonly outcome: "already_published"; readonly publication: MarketingPublicationView }
  | { readonly outcome: "blocked"; readonly blockerCode: PublishGateBlockerCode; readonly publication: MarketingPublicationView }
  | { readonly outcome: "forbidden" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "invalid_request" };

const RECEIPT_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

const newPubId = () => prefixedHexId("mpub", 10);
const newOpKey = (prefix: string) => prefixedHexId(prefix, 12);

function actorRef(principal: Principal): string {
  return `${principal.kind}:${principal.ref}`;
}

export function canPublishMarketing(principal: Principal, allowRoutineScope = false): boolean {
  if (principal.kind === "owner") return true;
  if (principal.kind === "agent" || principal.kind === "service") {
    if (principal.scopes.includes("marketing.publish") || principal.scopes.includes("owner")) return true;
    if (allowRoutineScope && principal.kind === "agent" && principal.scopes.includes(ROUTINE_SCOPE)) return true;
  }
  return false;
}

export async function isAutomationPaused(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare("SELECT active FROM shop_pauses WHERE id = 'automation'")
    .first<{ active: number }>();
  return row?.active === 1;
}

function toPublicationView(row: MarketingPublicationRow): MarketingPublicationView {
  return {
    id: row.id,
    materialId: row.material_id,
    destinationId: row.destination_id,
    jobId: row.job_id,
    outboxEventId: row.outbox_event_id,
    deliveryId: row.delivery_id,
    channel: row.channel,
    provider: row.provider,
    state: row.state,
    activeOfferId: row.active_offer_id,
    blockerCode: row.blocker_code,
    zernioReceiptRef: row.zernio_receipt_ref,
    externalPostId: row.external_post_id,
    externalPostUrl: row.external_post_url,
    scheduledFor: row.scheduled_for,
    publishedAt: row.published_at,
    lastRevalidatedAt: row.last_revalidated_at,
    reconciledAt: row.reconciled_at,
    resumable: row.state === "HELD" || row.state === "UNKNOWN" || row.state === "BLOCKED",
    revision: row.revision,
  };
}

interface OfferRow {
  readonly id: string;
  readonly sku_id: string;
  readonly status: string;
  readonly availability_state: string;
  readonly available_qty: number | null;
  readonly expires_at: string | null;
}

function isOfferEligible(offer: OfferRow, nowIso: string): boolean {
  if (offer.status !== "PUBLISHED") return false;
  if (offer.availability_state !== "in_stock") return false;
  if (offer.available_qty !== null && offer.available_qty <= 0) return false;
  if (offer.expires_at !== null && offer.expires_at <= nowIso) return false;
  return true;
}

// No price may be inferred from a different SKU, another seller/channel or
// a fallback row. The check uses the same stored observation window as the
// storefront; price-free copy keeps the existing stock fallback.
async function advertisedPriceBlocker(
  db: D1Database,
  material: MarketingMaterialRow,
  activeOfferId: string | null,
  nowIso: string,
): Promise<"offer_price_changed" | "offer_price_unverified" | null> {
  const claim = advertisedTextPrice(material.headline, material.body_copy);
  if (claim.kind === "none") return null;
  if (claim.kind === "unverified" || activeOfferId === null) return "offer_price_unverified";
  const offer = await db.prepare(
    'SELECT o.price_tjs_minor, o.observed_at, o.expires_at FROM material_products b ' +
    'JOIN offers o ON o.id=b.offer_id AND o.id=?2 ' +
    "JOIN skus s ON s.id=o.sku_id AND s.product_id=b.product_id AND s.status='ACTIVE' " +
    "JOIN products p ON p.id=s.product_id AND p.status='PUBLISHED' " +
    "WHERE b.material_id=?1 AND (b.sku_id IS NULL OR s.id=b.sku_id) AND o.status='PUBLISHED' " +
    "AND o.availability_state='in_stock' AND (o.available_qty IS NULL OR o.available_qty>0) " +
    'AND (SELECT COUNT(*) FROM material_products WHERE material_id=?1)=1',
  ).bind(material.id, activeOfferId).first<{
    price_tjs_minor: number | null; observed_at: string | null; expires_at: string | null;
  }>();
  if (!offer || offer.price_tjs_minor === null || !Number.isSafeInteger(offer.price_tjs_minor) ||
      offer.price_tjs_minor <= 0 || !hasFreshOfferObservation(offer.observed_at, offer.expires_at, nowIso)) {
    return "offer_price_unverified";
  }
  return claim.minor === offer.price_tjs_minor ? null : "offer_price_changed";
}

/**
 * Revalidates pause, scope, destination, creative rights, voluntary-share policy,
 * public link status, product/offer stock and exact advertised text price.
 */
export async function revalidatePublicationGate(
  db: D1Database,
  principal: Principal,
  materialId: string,
  destinationId: string,
  now: Date = new Date(),
  allowRoutineScope = false,
): Promise<RevalidationOutcome> {
  const nowIso = now.toISOString();

  if (!canPublishMarketing(principal, allowRoutineScope)) {
    return { allowed: false, blockerCode: "scope_denied", activeOfferId: null, adaptedFromOfferId: null };
  }

  if (await isAutomationPaused(db)) {
    return { allowed: false, blockerCode: "automation_paused", activeOfferId: null, adaptedFromOfferId: null };
  }

  const material = await db
    .prepare("SELECT * FROM marketing_materials WHERE id = ?")
    .bind(materialId)
    .first<MarketingMaterialRow>();
  if (!material || (material.state !== "READY" && material.state !== "PUBLISHED") || material.blocker_code !== null) {
    return { allowed: false, blockerCode: "material_not_ready", activeOfferId: null, adaptedFromOfferId: null };
  }

  const dest = await db
    .prepare("SELECT * FROM social_destinations WHERE id = ?")
    .bind(destinationId)
    .first<SocialDestinationRow>();
  if (
    !dest ||
    dest.enabled !== 1 ||
    dest.capability_state !== "VERIFIED" ||
    dest.channel_role !== "organic_marketing" ||
    (dest.platform !== "instagram" && dest.platform !== "telegram") ||
    isTransactionalBotIdentity(dest.handle, dest.external_account_ref)
  ) {
    return { allowed: false, blockerCode: "unapproved_destination", activeOfferId: null, adaptedFromOfferId: null };
  }

  // Voluntary share privacy & consent revalidation
  if (material.is_voluntary_share === 1) {
    if (containsPersonalizedIdentifier(material.headline) || containsPersonalizedIdentifier(material.body_copy)) {
      return {
        allowed: false,
        blockerCode: "personalized_share_identifier",
        activeOfferId: null,
        adaptedFromOfferId: null,
      };
    }
    if (material.includes_customer_story === 1 && !material.share_consent_evidence_ref) {
      return {
        allowed: false,
        blockerCode: "missing_share_consent",
        activeOfferId: null,
        adaptedFromOfferId: null,
      };
    }
  }

  // Media rights revalidation
  let mediaRefs: string[];
  try {
    mediaRefs = JSON.parse(material.media_refs) as string[];
  } catch {
    mediaRefs = [];
  }
  for (const mediaId of mediaRefs) {
    const media = await db
      .prepare("SELECT rights_state, accuracy_state, status FROM sku_media WHERE id = ?")
      .bind(mediaId)
      .first<{ rights_state: string; accuracy_state: string; status: string }>();
    const valid =
      media !== null &&
      media.status === "APPROVED" &&
      media.accuracy_state === "APPROVED" &&
      (media.rights_state === "VERIFIED_OWNED" || media.rights_state === "VERIFIED_SUPPLIER_LICENSE");
    if (!valid) {
      return { allowed: false, blockerCode: "missing_media_rights", activeOfferId: null, adaptedFromOfferId: null };
    }
  }

  // Tracked public link revalidation
  if (material.public_link_id !== null) {
    const link = await db
      .prepare("SELECT state FROM public_links WHERE id = ?")
      .bind(material.public_link_id)
      .first<{ state: string }>();
    if (!link || link.state !== "ACTIVE") {
      return { allowed: false, blockerCode: "public_link_paused", activeOfferId: null, adaptedFromOfferId: null };
    }
  }

  // Stock & offer revalidation with eligible fallback adaptation (S12.02a)
  const bindings = await db
    .prepare("SELECT product_id, sku_id, offer_id FROM material_products WHERE material_id = ? ORDER BY product_id ASC")
    .bind(materialId)
    .all<{ product_id: string; sku_id: string | null; offer_id: string | null }>();

  let resolvedOfferId: string | null = null;
  let adaptedFromOfferId: string | null = null;

  for (const b of bindings.results) {
    const prod = await db
      .prepare("SELECT status FROM products WHERE id = ?")
      .bind(b.product_id)
      .first<{ status: string }>();
    if (!prod || prod.status !== "PUBLISHED") {
      return { allowed: false, blockerCode: "offer_out_of_stock", activeOfferId: null, adaptedFromOfferId: null };
    }

    if (b.offer_id !== null) {
      const boundOffer = await db
        .prepare("SELECT id, sku_id, status, availability_state, available_qty, expires_at FROM offers WHERE id = ?")
        .bind(b.offer_id)
        .first<OfferRow>();
      if (boundOffer && isOfferEligible(boundOffer, nowIso)) {
        resolvedOfferId ??= boundOffer.id;
        continue;
      }
      // Primary offer is unavailable/out-of-stock -> look for an independently eligible offer on the same product
      const candidates = await db
        .prepare(
          `SELECT o.id, o.sku_id, o.status, o.availability_state, o.available_qty, o.expires_at
           FROM offers o
           JOIN skus s ON s.id = o.sku_id
           WHERE s.product_id = ? AND s.status = 'ACTIVE' AND o.status = 'PUBLISHED' AND o.availability_state = 'in_stock'
           ORDER BY o.id ASC`,
        )
        .bind(b.product_id)
        .all<OfferRow>();
      const fallback = candidates.results.find((c) => isOfferEligible(c, nowIso));
      if (!fallback) {
        return { allowed: false, blockerCode: "offer_out_of_stock", activeOfferId: null, adaptedFromOfferId: null };
      }
      resolvedOfferId ??= fallback.id;
      adaptedFromOfferId ??= b.offer_id;
    } else {
      // Product bound without a fixed offer_id: verify at least one active eligible offer exists if any offers exist for the product
      const allOffers = await db
        .prepare(
          `SELECT o.id, o.sku_id, o.status, o.availability_state, o.available_qty, o.expires_at
           FROM offers o
           JOIN skus s ON s.id = o.sku_id
           WHERE s.product_id = ? AND s.status = 'ACTIVE'
           ORDER BY o.id ASC`,
        )
        .bind(b.product_id)
        .all<OfferRow>();
      if (allOffers.results.length > 0) {
        const eligible = allOffers.results.find((c) => isOfferEligible(c, nowIso));
        if (!eligible) {
          return { allowed: false, blockerCode: "offer_out_of_stock", activeOfferId: null, adaptedFromOfferId: null };
        }
        resolvedOfferId ??= eligible.id;
      }
    }
  }

  const priceBlocker = await advertisedPriceBlocker(db, material, resolvedOfferId, nowIso);
  if (priceBlocker) return { allowed: false, blockerCode: priceBlocker, activeOfferId: null, adaptedFromOfferId: null };
  return {
    allowed: true,
    blockerCode: null,
    activeOfferId: resolvedOfferId,
    adaptedFromOfferId,
  };
}

/**
 * Direct-write guard for agent-accessible Zernio/external publishing paths (S12.02a).
 * Ensures no agent with independent Zernio credentials can bypass Shop pause or scope.
 */
export async function guardAgentExternalPublish(
  db: D1Database,
  principal: Principal,
  input: {
    readonly materialId: string;
    readonly destinationId: string;
    readonly adapter: ZernioPublishAdapter;
    readonly allowLiveNetwork?: boolean;
    readonly now?: Date;
  },
): Promise<RevalidationOutcome> {
  if (input.adapter.isLiveNetwork && input.allowLiveNetwork !== true) {
    return { allowed: false, blockerCode: "live_publish_disabled", activeOfferId: null, adaptedFromOfferId: null };
  }
  return revalidatePublicationGate(db, principal, input.materialId, input.destinationId, input.now ?? new Date());
}

/**
 * Creates one durable agent_job, one outbox_event (`marketing.publish_requested`),
 * and one marketing_publications row per requested destination.
 * Routine eligible posts need no owner approval.
 */
export async function queueMarketingPublication(
  db: D1Database,
  principal: Principal,
  input: QueuePublicationInput,
): Promise<QueuePublicationResult> {
  const allowRoutine = input.allowRoutineScope === true;
  if (!canPublishMarketing(principal, allowRoutine)) return { outcome: "forbidden" };

  const uniqueDestIds = [...new Set(input.destinationIds)];
  if (uniqueDestIds.length === 0 || uniqueDestIds.length > 10) {
    return { outcome: "invalid_request" };
  }

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const material = await db
    .prepare("SELECT * FROM marketing_materials WHERE id = ?")
    .bind(input.materialId)
    .first<MarketingMaterialRow>();
  if (!material) return { outcome: "not_found" };

  // Validate all requested destinations up front
  const destRows: SocialDestinationRow[] = [];
  const gateResults = new Map<string, RevalidationOutcome>();

  for (const destId of uniqueDestIds) {
    const dest = await db
      .prepare("SELECT * FROM social_destinations WHERE id = ?")
      .bind(destId)
      .first<SocialDestinationRow>();
    if (!dest) return { outcome: "not_found" };
    destRows.push(dest);

    const gate = await revalidatePublicationGate(db, principal, material.id, dest.id, now, allowRoutine);
    gateResults.set(dest.id, gate);
  }

  // If pause or material-wide blocker hit, return blocked without queuing external dispatch
  const firstBlocker = [...gateResults.values()].find((g) => !g.allowed);
  if (firstBlocker && firstBlocker.blockerCode !== null) {
    const existing = await listPublicationsForMaterial(db, material.id);
    return {
      outcome: "blocked",
      blockerCode: firstBlocker.blockerCode,
      publications: existing,
    };
  }

  const opKey = input.operationKey ?? newOpKey("op_mpub");
  const jobOpKey = input.jobOperationKey ?? newOpKey("op_mjob");

  // 1. Create one durable job in existing agent_jobs
  const businessKey = `marketing_publish:${material.id}:v${material.version}:${[...uniqueDestIds].sort().join("-")}`.slice(0, 128);
  const jobScope =
    allowRoutine && principal.kind === "agent" && !principal.scopes.includes("marketing.publish")
      ? ROUTINE_SCOPE
      : "marketing.publish";
  const jobRes = await createJob(db, principal, {
    key: jobOpKey,
    kind: "marketing_publish",
    targetKind: "marketing_material",
    targetRef: material.id,
    businessKey,
    runner: "agent",
    agentScope: jobScope,
    priority: "marketing",
    now,
  });

  if (jobRes.outcome !== "applied" && jobRes.outcome !== "replayed") {
    if (jobRes.outcome === "paused") {
      const existing = await listPublicationsForMaterial(db, material.id);
      return { outcome: "blocked", blockerCode: "automation_paused", publications: existing };
    }
    return { outcome: "forbidden" };
  }

  const jobId = jobRes.job.id;

  // 2. Record operation_journal + outbox_events row (`marketing.publish_requested`)
  const outboxPayload = JSON.stringify({
    material_version: material.version,
    destination_count: uniqueDestIds.length,
  });

  await db
    .prepare(
      `INSERT OR IGNORE INTO operation_journal (
        operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision, created_at
      ) VALUES (?, ?, 'marketing.publish_queue', ?, 'marketing_material', ?, 0, 1, ?)`,
    )
    .bind(opKey, actorRef(principal), randomHex(32), material.id, nowIso)
    .run();

  const existingEvent = await db
    .prepare("SELECT id FROM outbox_events WHERE operation_key = ? AND event_type = 'marketing.publish_requested'")
    .bind(opKey)
    .first<{ id: number }>();

  let outboxEventId: number;
  if (existingEvent) {
    outboxEventId = existingEvent.id;
  } else {
    const inserted = await db
      .prepare(
        `INSERT INTO outbox_events (operation_key, event_type, resource_type, resource_id, payload, created_at)
         VALUES (?, 'marketing.publish_requested', 'marketing_material', ?, ?, ?)
         RETURNING id`,
      )
      .bind(opKey, material.id, outboxPayload, nowIso)
      .first<{ id: number }>();
    if (!inserted) return { outcome: "invalid_request" };
    outboxEventId = inserted.id;
  }

  // 3. Insert one durable publication record per (material_id, destination_id)
  const stmts: D1PreparedStatement[] = [];
  for (const dest of destRows) {
    const gate = gateResults.get(dest.id);
    const channel: "instagram" | "telegram" = dest.platform === "instagram" ? "instagram" : "telegram";
    const provider: "zernio" | "telegram_channel" = dest.provider === "telegram_channel" ? "telegram_channel" : "zernio";
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO marketing_publications (
            id, material_id, destination_id, job_id, outbox_event_id, channel, provider,
            state, active_offer_id, scheduled_for, last_revalidated_at,
            created_by, created_at, updated_at, revision, last_operation_key
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?, ?, 1, ?)`,
        )
        .bind(
          newPubId(),
          material.id,
          dest.id,
          jobId,
          outboxEventId,
          channel,
          provider,
          gate?.activeOfferId ?? null,
          input.scheduledFor ?? null,
          nowIso,
          actorRef(principal),
          nowIso,
          nowIso,
          opKey,
        ),
    );
  }
  await db.batch(stmts);

  const publications = await listPublicationsForMaterial(db, material.id);
  return {
    outcome: "queued",
    jobId,
    outboxEventId,
    publications,
  };
}

function createGuardedZernioSender(
  db: D1Database,
  principal: Principal,
  adapter: ZernioPublishAdapter,
  allowLiveNetwork: boolean,
  now: Date,
): Sender {
  const nowIso = now.toISOString();

  return {
    async send(delivery: Delivery, signal: AbortSignal): Promise<SendOutcome> {
      if (adapter.isLiveNetwork && !allowLiveNetwork) {
        return { status: "failed", code: "live_publish_disabled" };
      }

      const pub = await db
        .prepare("SELECT * FROM marketing_publications WHERE material_id = ? AND destination_id = ?")
        .bind(delivery.resource_id, delivery.recipient)
        .first<MarketingPublicationRow>();
      if (!pub) return { status: "failed", code: "publication_missing" };

      // Hard dedupe guard: never re-send a publication that is already confirmed PUBLISHED
      if (pub.state === "PUBLISHED" && pub.zernio_receipt_ref !== null) {
        return { status: "sent", receipt: pub.zernio_receipt_ref };
      }

      const hold = async (blocker: PublishGateBlockerCode): Promise<SendOutcome> => {
        await db
          .prepare(
            `UPDATE marketing_publications
             SET state = 'HELD', blocker_code = ?, delivery_id = ?, last_revalidated_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND state <> 'PUBLISHED'`,
          )
          .bind(blocker, delivery.id, nowIso, nowIso, pub.id)
          .run();
        return { status: "failed", code: blocker };
      };
      // Final just-in-time revalidation immediately before external call.
      const gate = await revalidatePublicationGate(db, principal, pub.material_id, pub.destination_id, now);
      if (!gate.allowed) return hold(gate.blockerCode ?? "material_not_ready");

      const material = await db
        .prepare("SELECT * FROM marketing_materials WHERE id = ?")
        .bind(pub.material_id)
        .first<MarketingMaterialRow>();
      const dest = await db
        .prepare("SELECT * FROM social_destinations WHERE id = ?")
        .bind(pub.destination_id)
        .first<SocialDestinationRow>();
      if (!material || !dest) return { status: "failed", code: "publication_missing" };

      let mediaRefs: string[];
      try {
        mediaRefs = JSON.parse(material.media_refs) as string[];
      } catch {
        mediaRefs = [];
      }

      // Mark DISPATCHING + persist any stock-adapted active_offer_id
      await db
        .prepare(
          `UPDATE marketing_publications
           SET state = 'DISPATCHING', delivery_id = ?, active_offer_id = ?, blocker_code = NULL,
               last_revalidated_at = ?, updated_at = ?, revision = revision + 1
           WHERE id = ? AND state IN ('QUEUED', 'HELD', 'DISPATCHING')`,
        )
        .bind(delivery.id, gate.activeOfferId, nowIso, nowIso, pub.id)
        .run();

      // Validate the exact text being sent as well as the gate's earlier read.
      // A material reread or an offer change between those reads cannot reuse a stale price.
      const priceBlocker = await advertisedPriceBlocker(db, material, gate.activeOfferId, nowIso);
      if (priceBlocker) return hold(priceBlocker);

      const res = await adapter.publish(
        {
          operationKey: delivery.operation_key,
          publicationId: pub.id,
          materialId: material.id,
          destinationId: dest.id,
          channel: pub.channel,
          externalAccountRef: dest.external_account_ref,
          handle: dest.handle,
          locale: material.locale,
          headline: material.headline,
          bodyCopy: material.body_copy,
          mediaRefs,
          activeOfferId: gate.activeOfferId,
          scheduledFor: pub.scheduled_for,
        },
        signal,
      );

      if (res.status === "confirmed") {
        if (!RECEIPT_RE.test(res.receiptRef)) {
          await db
            .prepare(
              `UPDATE marketing_publications
               SET state = 'UNKNOWN', blocker_code = 'bad_receipt', updated_at = ?, revision = revision + 1
               WHERE id = ? AND state <> 'PUBLISHED'`,
            )
            .bind(nowIso, pub.id)
            .run();
          return { status: "sent", receipt: "" };
        }
        await db.batch([
          db
            .prepare(
              `UPDATE marketing_publications
               SET state = 'PUBLISHED', zernio_receipt_ref = ?, external_post_id = ?, external_post_url = ?,
                   published_at = ?, blocker_code = NULL, updated_at = ?, revision = revision + 1
               WHERE id = ?`,
            )
            .bind(
              res.receiptRef,
              res.externalPostId,
              res.externalPostUrl ?? null,
              nowIso,
              nowIso,
              pub.id,
            ),
          db
            .prepare(
              `UPDATE marketing_materials
               SET state = 'PUBLISHED', updated_at = ?, revision = revision + 1
               WHERE id = ? AND state = 'READY'`,
            )
            .bind(nowIso, pub.material_id),
        ]);
        return { status: "sent", receipt: res.receiptRef };
      }

      if (res.status === "unknown") {
        await db
          .prepare(
            `UPDATE marketing_publications
             SET state = 'UNKNOWN', blocker_code = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND state <> 'PUBLISHED'`,
          )
          .bind(res.code || "provider_unknown", nowIso, pub.id)
          .run();
        // Returning an invalid receipt forces outbox/dispatch.ts to transition
        // dispatch_deliveries to UNKNOWN without blind retries.
        return { status: "sent", receipt: "" };
      }

      if (res.status === "retryable") {
        await db
          .prepare(
            `UPDATE marketing_publications
             SET state = 'HELD', blocker_code = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND state <> 'PUBLISHED'`,
          )
          .bind(res.code || "retryable_error", nowIso, pub.id)
          .run();
        return { status: "retryable", code: res.code };
      }

      await db
        .prepare(
          `UPDATE marketing_publications
           SET state = 'BLOCKED', blocker_code = ?, updated_at = ?, revision = revision + 1
           WHERE id = ? AND state <> 'PUBLISHED'`,
        )
        .bind(res.code || "provider_rejected", nowIso, pub.id)
        .run();
      return { status: "failed", code: res.code };
    },

    async lookup(delivery: Delivery, signal: AbortSignal): Promise<LookupOutcome> {
      if (adapter.isLiveNetwork && !allowLiveNetwork) {
        return { status: "unknown" };
      }
      const pub = await db
        .prepare("SELECT * FROM marketing_publications WHERE material_id = ? AND destination_id = ?")
        .bind(delivery.resource_id, delivery.recipient)
        .first<MarketingPublicationRow>();
      if (!pub) return { status: "unknown" };

      if (pub.state === "PUBLISHED" && pub.zernio_receipt_ref !== null) {
        return { status: "sent", receipt: pub.zernio_receipt_ref };
      }

      const dest = await db
        .prepare("SELECT external_account_ref FROM social_destinations WHERE id = ?")
        .bind(pub.destination_id)
        .first<{ external_account_ref: string }>();
      if (!dest) return { status: "unknown" };

      const ans = await adapter.lookupByOperationKey(delivery.operation_key, dest.external_account_ref, signal);
      if (ans.status === "confirmed" && RECEIPT_RE.test(ans.receiptRef)) {
        await db.batch([
          db
            .prepare(
              `UPDATE marketing_publications
               SET state = 'PUBLISHED', zernio_receipt_ref = ?, external_post_id = ?, external_post_url = ?,
                   published_at = COALESCE(published_at, ?), reconciled_at = ?, blocker_code = NULL,
                   updated_at = ?, revision = revision + 1
               WHERE id = ?`,
            )
            .bind(
              ans.receiptRef,
              ans.externalPostId,
              ans.externalPostUrl ?? null,
              nowIso,
              nowIso,
              nowIso,
              pub.id,
            ),
          db
            .prepare(
              `UPDATE marketing_materials
               SET state = 'PUBLISHED', updated_at = ?, revision = revision + 1
               WHERE id = ? AND state = 'READY'`,
            )
            .bind(nowIso, pub.material_id),
        ]);
        return { status: "sent", receipt: ans.receiptRef };
      }
      if (ans.status === "not_found") {
        await db
          .prepare(
            `UPDATE marketing_publications
             SET state = 'QUEUED', reconciled_at = ?, blocker_code = NULL, updated_at = ?, revision = revision + 1
             WHERE id = ? AND state = 'UNKNOWN'`,
          )
          .bind(nowIso, nowIso, pub.id)
          .run();
        return { status: "not_sent" };
      }
      return { status: "unknown" };
    },
  };
}

// Plans ONLY `marketing.publish_requested` outbox events into per-destination
// deliveries, preserving each publication's `scheduled_for` time and leaving
// customer Telegram notices and other event families untouched.
async function planMarketingDeliveries(db: D1Database, now: Date, limit: number): Promise<number> {
  const nowIso = now.toISOString();
  const events = await db
    .prepare(
      "SELECT id FROM outbox_events WHERE planned_at IS NULL AND event_type = ? ORDER BY id LIMIT ?",
    )
    .bind(MARKETING_PUBLISH_EVENT, limit)
    .all<{ id: number }>();

  let planned = 0;
  for (const event of events.results) {
    const pubs = await db
      .prepare(
        "SELECT destination_id, channel, scheduled_for FROM marketing_publications WHERE outbox_event_id = ? AND state <> 'CANCELLED' ORDER BY destination_id ASC",
      )
      .bind(event.id)
      .all<{ destination_id: string; channel: Channel; scheduled_for: string | null }>();

    const statements: D1PreparedStatement[] = [];
    for (const p of pubs.results) {
      const nextAttemptAt =
        p.scheduled_for !== null && p.scheduled_for > nowIso ? p.scheduled_for : nowIso;
      statements.push(
        db
          .prepare(
            "INSERT OR IGNORE INTO dispatch_deliveries (id, event_id, recipient, channel, operation_key, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .bind(
            prefixedHexId("dl", 16),
            event.id,
            p.destination_id,
            p.channel,
            await deliveryKey(event.id, { recipient: p.destination_id, channel: p.channel }),
            nextAttemptAt,
            nowIso,
            nowIso,
          ),
      );
    }
    statements.push(
      db
        .prepare("UPDATE outbox_events SET planned_at = ? WHERE id = ? AND planned_at IS NULL")
        .bind(nowIso, event.id),
    );
    await db.batch(statements);
    planned += 1;
  }
  return planned;
}

/**
 * Runs the existing outbox dispatch engine (`runDispatch`) strictly scoped to
 * `marketing.publish_requested` events:
 * 1. Plans only `marketing.publish_requested` outbox events (honoring `scheduled_for`).
 * 2. Reconciles UNKNOWN marketing deliveries via Zernio lookupByOperationKey (never blind resend).
 * 3. Revalidates stock, price, policy, pause, and scope immediately before each destination send.
 */
export async function dispatchMarketingPublications(
  db: D1Database,
  principal: Principal,
  opts: DispatchMarketingOptions,
): Promise<DispatchMarketingResult> {
  if (!canPublishMarketing(principal)) {
    return { outcome: "forbidden", publications: [] };
  }
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const batch = opts.batch ?? DEFAULT_BATCH;
  const allowLiveNetwork = opts.allowLiveNetwork === true;
  const sender = createGuardedZernioSender(db, principal, opts.adapter, allowLiveNetwork, now);

  const planned = await planMarketingDeliveries(db, now, batch);

  const runSummary = await runDispatch(db, {
    senders: {
      instagram: sender,
      telegram: sender,
    },
    existingEventTypes: [MARKETING_PUBLISH_EVENT],
    eligible: async (delivery) => {
      if (delivery.event_type !== MARKETING_PUBLISH_EVENT) return false;
      const pub = await db
        .prepare("SELECT id, state FROM marketing_publications WHERE material_id = ? AND destination_id = ?")
        .bind(delivery.resource_id, delivery.recipient)
        .first<{ id: string; state: PublicationState }>();
      if (!pub || pub.state === "PUBLISHED" || pub.state === "CANCELLED") {
        return false;
      }
      const gate = await revalidatePublicationGate(db, principal, delivery.resource_id, delivery.recipient, now);
      if (!gate.allowed) {
        await db
          .prepare(
            `UPDATE marketing_publications
             SET state = 'HELD', blocker_code = ?, delivery_id = ?, last_revalidated_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND state NOT IN ('PUBLISHED', 'CANCELLED')`,
          )
          .bind(gate.blockerCode ?? "material_not_ready", delivery.id, nowIso, nowIso, pub.id)
          .run();
        return false;
      }
      if (gate.adaptedFromOfferId !== null && gate.activeOfferId !== null) {
        await db
          .prepare(
            `UPDATE marketing_publications
             SET active_offer_id = ?, last_revalidated_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ?`,
          )
          .bind(gate.activeOfferId, nowIso, nowIso, pub.id)
          .run();
      }
      return true;
    },
    now,
    batch,
    ...(opts.sendTimeoutMs !== undefined ? { sendTimeoutMs: opts.sendTimeoutMs } : {}),
    ...(opts.stuckAfterMs !== undefined ? { stuckAfterMs: opts.stuckAfterMs } : {}),
  });

  const rows = await db
    .prepare("SELECT * FROM marketing_publications ORDER BY created_at DESC, id ASC")
    .all<MarketingPublicationRow>();

  return {
    outcome: "completed",
    summary: { ...runSummary, planned },
    publications: rows.results.map(toPublicationView),
  };
}

const SCHEDULED_MARKETING_PRINCIPAL: Principal = {
  kind: "service",
  ref: "shop-scheduled-marketing",
  credentialId: "system_scheduled_marketing",
  expiresAt: "2999-12-31T23:59:59.000Z",
  scopes: ["marketing.publish"],
};

/**
 * Scheduled Worker entrypoint (panel plan, task 4.3). Only runs when the owner
 * enabled `marketing.posts` and configured `SHOP_ZERNIO_API_KEY`.
 */
export function dispatchScheduledMarketingPublications(
  db: D1Database,
  settings: ZernioSettings,
  origin: string,
  opts: { fetch?: typeof fetch; now?: Date; batch?: number } = {},
): Promise<DispatchMarketingResult> {
  const now = opts.now ?? new Date();
  const adapter = createZernioPublishAdapter(settings, origin, opts.fetch, () => now);
  return dispatchMarketingPublications(db, SCHEDULED_MARKETING_PRINCIPAL, {
    adapter,
    allowLiveNetwork: true,
    now,
    ...(opts.batch !== undefined ? { batch: opts.batch } : {}),
  });
}

export async function listPublicationsForMaterial(
  db: D1Database,
  materialId: string,
): Promise<readonly MarketingPublicationView[]> {
  const rows = await db
    .prepare("SELECT * FROM marketing_publications WHERE material_id = ? ORDER BY channel ASC, destination_id ASC")
    .bind(materialId)
    .all<MarketingPublicationRow>();
  return rows.results.map(toPublicationView);
}

/**
 * Partial owner continuation (S12.02a): lets the owner settle an UNKNOWN channel
 * with a verified external receipt, resume a HELD channel after unpausing/restocking,
 * or cancel only an unfinished channel without ever duplicating confirmed channels.
 */
export async function continuePublicationByOwner(
  db: D1Database,
  principal: Principal,
  input: OwnerContinuationInput,
): Promise<OwnerContinuationResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const pub = await db
    .prepare("SELECT * FROM marketing_publications WHERE id = ?")
    .bind(input.publicationId)
    .first<MarketingPublicationRow>();
  if (!pub) return { outcome: "not_found" };

  // Confirmed publications are immutable — never duplicated or overwritten
  if (pub.state === "PUBLISHED") {
    return { outcome: "already_published", publication: toPublicationView(pub) };
  }

  if (input.action === "reconcile_confirmed") {
    if (
      !input.zernioReceiptRef ||
      !RECEIPT_RE.test(input.zernioReceiptRef) ||
      !input.externalPostId ||
      input.externalPostId.length > 128
    ) {
      return { outcome: "invalid_request" };
    }
    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `UPDATE marketing_publications
           SET state = 'PUBLISHED', zernio_receipt_ref = ?, external_post_id = ?, external_post_url = ?,
               published_at = COALESCE(published_at, ?), reconciled_at = ?, blocker_code = NULL,
               updated_at = ?, revision = revision + 1
           WHERE id = ? AND state <> 'PUBLISHED'`,
        )
        .bind(
          input.zernioReceiptRef,
          input.externalPostId,
          input.externalPostUrl ?? null,
          nowIso,
          nowIso,
          nowIso,
          pub.id,
        ),
      db
        .prepare(
          `UPDATE marketing_materials
           SET state = 'PUBLISHED', updated_at = ?, revision = revision + 1
           WHERE id = ? AND state = 'READY'`,
        )
        .bind(nowIso, pub.material_id),
    ];
    if (pub.delivery_id !== null) {
      stmts.push(
        db
          .prepare(
            `UPDATE dispatch_deliveries
             SET state = 'SENT', provider_receipt_ref = ?, sent_at = COALESCE(sent_at, ?),
                 last_error_code = NULL, claim_token = NULL, sending_since = NULL,
                 updated_at = ?, revision = revision + 1
             WHERE id = ? AND state <> 'SENT'`,
          )
          .bind(input.zernioReceiptRef, nowIso, nowIso, pub.delivery_id),
      );
    }
    await db.batch(stmts);
  } else if (input.action === "resume_held") {
    const gate = await revalidatePublicationGate(db, principal, pub.material_id, pub.destination_id, now);
    if (!gate.allowed) {
      return {
        outcome: "blocked",
        blockerCode: gate.blockerCode ?? "material_not_ready",
        publication: toPublicationView(pub),
      };
    }
    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `UPDATE marketing_publications
           SET state = 'QUEUED', active_offer_id = ?, blocker_code = NULL,
               last_revalidated_at = ?, updated_at = ?, revision = revision + 1
           WHERE id = ? AND state IN ('HELD', 'BLOCKED')`,
        )
        .bind(gate.activeOfferId, nowIso, nowIso, pub.id),
    ];
    if (pub.delivery_id !== null) {
      stmts.push(
        db
          .prepare(
            `UPDATE dispatch_deliveries
             SET state = 'PENDING', next_attempt_at = ?, last_error_code = NULL,
                 updated_at = ?, revision = revision + 1
             WHERE id = ? AND state IN ('SUPPRESSED', 'FAILED')`,
          )
          .bind(nowIso, nowIso, pub.delivery_id),
      );
    }
    await db.batch(stmts);
  } else {
    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `UPDATE marketing_publications
           SET state = 'CANCELLED', updated_at = ?, revision = revision + 1
           WHERE id = ? AND state <> 'PUBLISHED'`,
        )
        .bind(nowIso, pub.id),
    ];
    if (pub.delivery_id !== null) {
      stmts.push(
        db
          .prepare(
            `UPDATE dispatch_deliveries
             SET state = 'SUPPRESSED', last_error_code = 'owner_cancelled',
                 updated_at = ?, revision = revision + 1
             WHERE id = ? AND state NOT IN ('SENT', 'SUPPRESSED')`,
          )
          .bind(nowIso, pub.delivery_id),
      );
    }
    await db.batch(stmts);
  }

  const updated = await db
    .prepare("SELECT * FROM marketing_publications WHERE id = ?")
    .bind(pub.id)
    .first<MarketingPublicationRow>();
  if (!updated) return { outcome: "not_found" };
  return { outcome: "updated", publication: toPublicationView(updated) };
}
