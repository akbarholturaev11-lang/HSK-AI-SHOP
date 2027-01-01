// Step 5.4. Scoped autonomous website publication eligibility & execution
// (PLAN S06.03a, S06.03b, S01.03, S01.04).
//
//   - Validates localized TJ/RU claims, lawful/halal goods eligibility,
//     approved SKU media rights & accuracy, explicit channel constraints
//     (read-only LakLak projection vs verified China source cost), live
//     availability & freshness, optional value enhancer boundaries, and
//     reviewed price/margin policy BEFORE any website publication write.
//   - Injects a fail-closed price policy checker by default until the real
//     margin policy module (step 6.1) is wired: an unreviewed or missing
//     margin policy always blocks publication.
//   - Never writes to LakLak or any external marketplace and never spends
//     funds. Website publication persists first with a stable canonical URL
//     (`/p/<slug>`), and optional social dispatch runs as an isolated outcome
//     so a social failure never duplicates the product/offer or reports false
//     social success.
import type {
  OfferEnhancer,
  PublicationBlocker,
  VerifiedSourceCost,
} from "@hsk-ai-shop/shared";
import { payloadHash } from "../auth/operator";
import { auditInsert } from "../audit";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import { journalEntry, type Condition, type DependentInsert, type DependentUpdate } from "../db";
import { createJob } from "../jobs";
import { listPublicSkuMedia } from "../media";
import { runUpdate, storedResult, type UpdateCommand } from "../operations";
import { getCurrentFinanceSettings } from "../finance/capacity";
import { selectVerifiedSourceCost } from "../pricing/source";
import type { CatalogDenial, Channel } from "./index";
import { hasFreshOfferObservation, isDirectLaklakProductUrl } from "./offers";
import { listingTextProblems } from "./listing-text";

const OFFER_ID = /^ofr_[A-Za-z0-9_-]{22}$/;

// ------------------------------------------------------------------ fail-closed price policy

export type PricePolicyRejectReason =
  | "price_policy_unwired"
  | "missing_margin_policy"
  | "below_min_margin"
  | "missing_source_cost"
  | "invalid_price";

export interface PricePolicyInput {
  offerId: string;
  skuId: string;
  channel: Channel;
  priceTjsMinor: number;
  verifiedSourceCost: VerifiedSourceCost | null;
  now: Date;
}

export type PricePolicyDecision =
  | { ok: true; policyRevision: number; contributionMarginBps: number | null }
  | { ok: false; reason: PricePolicyRejectReason };

export type PricePolicyChecker = (
  input: PricePolicyInput,
) => PricePolicyDecision | Promise<PricePolicyDecision>;

// Default fail-closed price check when no reviewed D1 policy checker is injected.
export const FAIL_CLOSED_PRICE_POLICY: PricePolicyChecker = () => ({
  ok: false,
  reason: "price_policy_unwired",
});

// The selected release exposes the verified external LakLak price as read-only.
// A target margin is not an observed margin. China public pricing remains
// closed until publication can select a canonical, verified landed-cost basis
// (route, freight, taxes/fees, etc.); a supplier price + FX is not enough.
export function createD1PricePolicy(db: D1Database): PricePolicyChecker {
  return async (input: PricePolicyInput): Promise<PricePolicyDecision> => {
    const settings = await getCurrentFinanceSettings(db);
    if (settings.version < 1) return { ok: false, reason: "missing_margin_policy" };
    if (!Number.isSafeInteger(input.priceTjsMinor) || input.priceTjsMinor < 1) {
      return { ok: false, reason: "invalid_price" };
    }
    // Goods from China are bought for the customer (S01.03, owner decision
    // 2026-12-29): the website shows about what they cost, the fee and the
    // exact sum come before payment. There is no resale margin to check.
    if (input.channel === "china" && input.verifiedSourceCost === null) return { ok: false, reason: "missing_source_cost" };
    return { ok: true, policyRevision: settings.version, contributionMarginBps: null };
  };
}

// ------------------------------------------------------------------ evaluation

interface OfferJoinRow {
  offer_id: string;
  offer_status: string;
  offer_channel: Channel;
  offer_price_tjs_minor: number | null;
  offer_availability_state: string;
  offer_available_qty: number | null;
  offer_observed_at: string | null;
  offer_expires_at: string | null;
  offer_destination_ref: string | null;
  offer_revision: number;
  sku_id: string;
  sku_status: string;
  sku_revision: number;
  product_id: string;
  product_slug: string;
  product_title_tj: string;
  product_title_ru: string;
  product_description_tj: string | null;
  product_description_ru: string | null;
  product_scope: string;
  product_tags: string;
  product_status: string;
  product_revision: number;
}

export async function loadOfferContext(db: D1Database, offerId: string): Promise<OfferJoinRow | null> {
  if (!OFFER_ID.test(offerId)) return null;
  return db
    .prepare(
      `SELECT o.id AS offer_id,
              o.status AS offer_status,
              o.channel AS offer_channel,
              o.price_tjs_minor AS offer_price_tjs_minor,
              o.availability_state AS offer_availability_state,
              o.available_qty AS offer_available_qty,
              o.observed_at AS offer_observed_at,
              o.expires_at AS offer_expires_at,
              o.destination_ref AS offer_destination_ref,
              o.revision AS offer_revision,
              s.id AS sku_id,
              s.status AS sku_status,
              s.revision AS sku_revision,
              p.id AS product_id,
              p.slug AS product_slug,
              p.title_tj AS product_title_tj,
              p.title_ru AS product_title_ru,
              p.description_tj AS product_description_tj,
              p.description_ru AS product_description_ru,
              p.scope AS product_scope,
              p.tags AS product_tags,
              p.status AS product_status,
              p.revision AS product_revision
       FROM offers o
       JOIN skus s ON s.id = o.sku_id
       JOIN products p ON p.id = s.product_id
       WHERE o.id = ?`,
    )
    .bind(offerId)
    .first<OfferJoinRow>();
}

export interface EvaluatePublicationInput {
  offerId: string;
  enhancer?: OfferEnhancer;
  pricePolicy?: PricePolicyChecker;
  now?: Date;
}

export interface PublicationEvaluation {
  eligible: boolean;
  offerId: string;
  skuId: string;
  productId: string;
  channel: Channel;
  canonicalUrl: string;
  blockers: PublicationBlocker[];
  policyRevision: number | null;
  contributionMarginBps: number | null;
  publicMediaCount: number;
  verifiedSourceCost: VerifiedSourceCost | null;
}

export async function evaluateWebsitePublication(
  db: D1Database,
  input: EvaluatePublicationInput,
): Promise<{ outcome: "ok"; evaluation: PublicationEvaluation; row: OfferJoinRow } | { outcome: "not_found" }> {
  const row = await loadOfferContext(db, input.offerId);
  if (row === null) return { outcome: "not_found" };

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const blockers = new Set<PublicationBlocker>();

  // 1. Scope & active public category (S01.02).
  if (row.product_scope !== "educational") blockers.add("custom_scope");
  const activeCat = await db
    .prepare(
      "SELECT 1 AS x FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ? AND c.status = 'ACTIVE' LIMIT 1",
    )
    .bind(row.product_id)
    .first();
  if (activeCat === null) blockers.add("no_active_category");

  // 2. Lawful/halal goods and localized TJ/RU copy & claims (S01.03, S06.03a, S06.03b).
  for (const problem of listingTextProblems({
    titleTj: row.product_title_tj, titleRu: row.product_title_ru,
    descriptionTj: row.product_description_tj, descriptionRu: row.product_description_ru,
    extra: [input.enhancer?.title_tj, input.enhancer?.title_ru, ...(JSON.parse(row.product_tags) as string[])],
  })) blockers.add(problem);

  // 3. SKU active & channel constraints.
  if (row.sku_status !== "ACTIVE") blockers.add("sku_retired");
  if (row.offer_channel !== "laklak" && row.offer_channel !== "china") {
    blockers.add("invalid_channel");
  }
  if (row.offer_channel === "laklak" && !isDirectLaklakProductUrl(row.offer_destination_ref)) {
    blockers.add("missing_channel_destination");
  }

  // 4. Availability, freshness and price presence.
  if (row.offer_availability_state !== "in_stock" || row.offer_available_qty === 0) {
    blockers.add("not_available");
  }
  if (!hasFreshOfferObservation(row.offer_observed_at, row.offer_expires_at, nowIso)) {
    blockers.add("stale_availability");
  }
  if (row.offer_price_tjs_minor === null || row.offer_price_tjs_minor < 1) {
    blockers.add("missing_price");
  }

  // 5. Verified SKU media rights & approved square 1:1 WebP (S06.05a).
  const publicMedia = await listPublicSkuMedia(db, row.sku_id);
  if (publicMedia.length === 0) {
    blockers.add("missing_or_revoked_media_rights");
  }

  // 6. Verified non-discounted source cost (required for China channel; checked for costing).
  const costResult = row.offer_channel === "china" ? await selectVerifiedSourceCost(db, {
    skuId: row.sku_id,
    quantity: 1,
    now,
  }) : null;
  const verifiedSourceCost =
    costResult?.outcome === "ok" && costResult.selection.status === "verified"
      ? costResult.selection.selected
      : null;
  if (row.offer_channel === "china" && verifiedSourceCost === null) {
    blockers.add("missing_verified_source_cost");
  }

  // 7. Optional offer value enhancer boundaries (S06.03b).
  const enhancer = input.enhancer;
  if (enhancer !== undefined && enhancer.kind !== "none") {
    if (enhancer.requires_paid_entitlement === true || enhancer.requires_new_physical_spend === true) {
      blockers.add("enhancer_requires_owner_authority");
    }
    if (enhancer.verified_rights !== true || enhancer.verified_access !== true) {
      blockers.add("enhancer_unverified");
    }
  }

  // 8. Reviewed price / margin policy check (fail-closed by default).
  const checker = input.pricePolicy ?? FAIL_CLOSED_PRICE_POLICY;
  let policyRevision: number | null = null;
  let contributionMarginBps: number | null = null;
  if (row.offer_price_tjs_minor !== null && row.offer_price_tjs_minor >= 1) {
    const decision = await checker({
      offerId: row.offer_id,
      skuId: row.sku_id,
      channel: row.offer_channel,
      priceTjsMinor: row.offer_price_tjs_minor,
      verifiedSourceCost,
      now,
    });
    if (decision.ok) {
      policyRevision = decision.policyRevision;
      contributionMarginBps = decision.contributionMarginBps;
    } else {
      blockers.add(decision.reason);
    }
  } else {
    // Still invoke fail-closed policy when price is missing? No — missing_price already blocks,
    // and if the policy is unwired we surface that blocker too for clarity.
    const decision = await checker({
      offerId: row.offer_id,
      skuId: row.sku_id,
      channel: row.offer_channel,
      priceTjsMinor: 0,
      verifiedSourceCost,
      now,
    });
    if (!decision.ok && decision.reason === "price_policy_unwired") {
      blockers.add("price_policy_unwired");
    }
  }

  const blockerList = [...blockers];
  return {
    outcome: "ok",
    row,
    evaluation: {
      eligible: blockerList.length === 0,
      offerId: row.offer_id,
      skuId: row.sku_id,
      productId: row.product_id,
      channel: row.offer_channel,
      canonicalUrl: `/p/${row.product_slug}`,
      blockers: blockerList,
      policyRevision,
      contributionMarginBps,
      publicMediaCount: publicMedia.length,
      verifiedSourceCost,
    },
  };
}

// ------------------------------------------------------------------ agents: daily number and the owner's word

// O4, 2026-12-28. More than this waits for the next day; the owner has no limit.
export const AGENT_DAILY_PUBLICATIONS = 20;
// Owner decision 2026-12-29: the same number the other way, counted apart.
export const AGENT_DAILY_TAKE_OFFS = 20;
export const somoni = (minor: number) => `${(minor / 100).toFixed(2).replace(".", ",")} сомони`;
export const priceJumpKey = (offerId: string) => `price_jump:${offerId}`;
export const takenOffKey = (offerId: string) => `taken_off:${offerId}`;
export const productRecordPath = (productId: string) => `/admin/products?record=${productId}`;

// A notice for the owner, written together with the fact it tells about.
export function ownerNotice(n: {
  id: string; dedupeKey: string; category: "report_digest" | "source_degraded"; severity: "routine" | "material";
  title: string; summary: string; productId: string; actor: string; needsOwner: boolean; at: string;
}): DependentInsert {
  return {
    table: "owner_alerts",
    values: {
      id: n.id, dedupe_key: n.dedupeKey, category: n.category, severity: n.severity, channel: "telegram",
      title: n.title.slice(0, 200), summary: n.summary, canonical_action_path: productRecordPath(n.productId),
      // News that asks for nothing is filed as settled, so it never counts as waiting.
      state: n.needsOwner ? "OPEN" : "RESOLVED",
      resolved_by: n.needsOwner ? null : n.actor, resolved_at: n.needsOwner ? null : n.at,
      cooldown_until: n.at, delivery_status: "PENDING", created_at: n.at, updated_at: n.at,
    },
  };
}

// The Shop's day starts at midnight in Dushanbe (UTC+5, no daylight saving).
type DayCount = "pub" | "off";
const dayPrefix = (kind: DayCount, now: Date) => `alt_${kind}${new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "")}_`;
// The notice id is the day's number, so two agents can never share one: the
// whole write of the slower one is undone and tried with the next number.
export const dayNoticeId = (kind: DayCount, now: Date, number: number) => `${dayPrefix(kind, now)}${String(number).padStart(2, "0")}`;
export const dayNumberTaken = (err: unknown) => /UNIQUE constraint failed: owner_alerts\.id/.test(String(err));
export async function countToday(db: D1Database, kind: DayCount, now: Date): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS n FROM owner_alerts WHERE id GLOB ?").bind(`${dayPrefix(kind, now)}*`).first<{ n: number }>();
  return row?.n ?? 0;
}

// ------------------------------------------------------------------ website publication execution

export type SocialDispatchStatus = "not_dispatched" | "queued" | "failed_isolated";

export type SocialDispatcher = (input: {
  offerId: string;
  productId: string;
  canonicalUrl: string;
  key: string;
  now: Date;
}) => Promise<{ ok: true; jobId: string } | { ok: false; reason: string }>;

export interface PublishWebsiteOfferInput {
  key: string;
  offerId: string;
  expectedRevision: number;
  expectedProductRevision?: number;
  expectedSkuRevision?: number;
  dryRun?: boolean;
  dispatchSocial?: boolean;
  enhancer?: OfferEnhancer;
  pricePolicy?: PricePolicyChecker;
  socialDispatcher?: SocialDispatcher;
  now?: Date;
}

export interface PublishedOfferReceipt {
  offer_id: string;
  product_id: string;
  channel: Channel;
  canonical_url: string;
  offer_revision: number;
  product_revision: number;
  website_published: true;
  policy_revision: number;
  contribution_margin_bps: number | null;
  social_status: SocialDispatchStatus;
  social_job_id: string | null;
}

export type PublishWebsiteOfferResult =
  | { outcome: "published" | "replayed"; receipt: PublishedOfferReceipt }
  | { outcome: "dry_run"; evaluation: PublicationEvaluation }
  | { outcome: "blocked"; evaluation: PublicationEvaluation }
  | { outcome: CatalogDenial };

function lost(outcome: string): { outcome: CatalogDenial } {
  if (outcome === "revoked" || outcome === "paused" || outcome === "key_reused" || outcome === "conflict") {
    return { outcome };
  }
  return { outcome: "conflict" };
}

// Publishes one validated eligible website offer once in isolation (idempotent
// via operation key + revision guard). Never writes to LakLak or spends funds.
// Social dispatch (if requested) runs independently so a social failure never
// rolls back or duplicates the website publication.
export async function publishWebsiteOffer(
  db: D1Database,
  principal: Principal,
  input: PublishWebsiteOfferInput,
): Promise<PublishWebsiteOfferResult> {
  const now = input.now ?? new Date();
  const fields: string[] = [];
  if (input.dryRun !== undefined) fields.push("dry_run");
  if (input.dispatchSocial !== undefined) fields.push("dispatch_social");
  if (input.enhancer !== undefined) fields.push("enhancer");

  const decision = authorize(
    principal,
    {
      action: "offer.publish_website",
      resource: { type: "offer" },
      fields,
      operationKey: input.key,
      expectedRevision: input.expectedRevision,
    },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };

  const evalRes = await evaluateWebsitePublication(db, {
    offerId: input.offerId,
    ...(input.enhancer === undefined ? {} : { enhancer: input.enhancer }),
    ...(input.pricePolicy === undefined ? {} : { pricePolicy: input.pricePolicy }),
    now,
  });
  if (evalRes.outcome === "not_found") return { outcome: "not_found" };

  // What was taken off the website goes back only by the owner's hand, whether
  // the owner removed it or a sharp price change did.
  const goesLive = evalRes.row.offer_status !== "PUBLISHED";
  let today = 0;
  if (principal.kind === "agent" && goesLive) {
    today = await countToday(db, "pub", now);
    const held: PublicationBlocker[] = [
      ...(evalRes.row.offer_status === "UNPUBLISHED" || evalRes.row.product_status === "UNPUBLISHED" ? ["removed_by_owner" as const] : []),
      ...(today >= AGENT_DAILY_PUBLICATIONS ? ["daily_limit" as const] : []),
    ];
    if (held.length > 0) {
      evalRes.evaluation.blockers.push(...held);
      evalRes.evaluation.eligible = false;
    }
  }

  const staleReview = (input.expectedProductRevision !== undefined && evalRes.row.product_revision !== input.expectedProductRevision)
    || (input.expectedSkuRevision !== undefined && evalRes.row.sku_revision !== input.expectedSkuRevision);
  if (input.dryRun === true) {
    if (staleReview || evalRes.row.offer_revision !== input.expectedRevision) return { outcome: "conflict" };
    return { outcome: "dry_run", evaluation: evalRes.evaluation };
  }

  const actor = actorLabel(principal);
  const hash = await payloadHash("offer.publish_website", evalRes.row.offer_id, {
    expected_revision: input.expectedRevision,
    ...(input.expectedProductRevision === undefined ? {} : { expected_product_revision: input.expectedProductRevision }),
    ...(input.expectedSkuRevision === undefined ? {} : { expected_sku_revision: input.expectedSkuRevision }),
    dispatch_social: input.dispatchSocial ?? false,
    enhancer: input.enhancer ?? null,
  });

  // Check for idempotent replay before re-evaluating blockers, so retrying a
  // previously succeeded publish returns its first receipt cleanly.
  const prior = await journalEntry(db, input.key);
  if (prior !== null) {
    const same =
      prior.actor === actor &&
      prior.action === "offer.publish_website" &&
      prior.payload_hash === hash &&
      prior.resource_type === "offers" &&
      prior.resource_id === evalRes.row.offer_id;
    if (!same || prior.result === null) return { outcome: "key_reused" };
    return { outcome: "replayed", receipt: JSON.parse(prior.result) as PublishedOfferReceipt };
  }

  if (staleReview) return { outcome: "conflict" };
  if (!evalRes.evaluation.eligible) {
    return { outcome: "blocked", evaluation: evalRes.evaluation };
  }
  if (evalRes.row.offer_revision !== input.expectedRevision) {
    return { outcome: "conflict" };
  }

  const policyRevision = evalRes.evaluation.policyRevision as number;
  const marginBps = evalRes.evaluation.contributionMarginBps;
  const nowIso = now.toISOString();

  // Product visibility and offer visibility commit as one fact. The exact
  // product checked by preflight must still match at the offer CAS; if the
  // offer loses, no dependent product status, audit or journal is written.
  const productChanged = evalRes.row.product_status !== "PUBLISHED";
  const productRevision = evalRes.row.product_revision + (productChanged ? 1 : 0);
  const productCondition: Condition[] = [
    { column: "id", op: "=", value: evalRes.row.product_id },
    { column: "revision", op: "=", value: evalRes.row.product_revision },
    { column: "scope", op: "=", value: "educational" },
    { column: "status", op: "=", value: evalRes.row.product_status },
  ];
  const baseReceipt: PublishedOfferReceipt = {
    offer_id: evalRes.row.offer_id,
    product_id: evalRes.row.product_id,
    channel: evalRes.row.offer_channel,
    canonical_url: evalRes.evaluation.canonicalUrl,
    offer_revision: input.expectedRevision + 1,
    product_revision: productRevision,
    website_published: true,
    policy_revision: policyRevision,
    contribution_margin_bps: marginBps,
    social_status: "not_dispatched",
    social_job_id: null,
  };

  const requireExisting: NonNullable<UpdateCommand["requireExisting"]> = [
    { table: "products", where: productCondition },
    ...(input.expectedSkuRevision === undefined ? [] : [{
      table: "skus" as const, where: [
        { column: "id", op: "=" as const, value: evalRes.row.sku_id },
        { column: "product_id", op: "=" as const, value: evalRes.row.product_id },
        { column: "revision", op: "=" as const, value: input.expectedSkuRevision },
        { column: "status", op: "=" as const, value: "ACTIVE" },
      ],
    }]),
  ];
  const notice = (number: number) => ownerNotice({
    id: dayNoticeId("pub", now, number), dedupeKey: `published:${evalRes.row.offer_id}`,
    category: "report_digest", severity: "routine", title: `Сайтга чиқди: ${evalRes.row.product_title_ru}`,
    summary: `${evalRes.row.offer_channel === "china" ? "Тахминий нарх" : "Нарх"}: ${somoni(evalRes.row.offer_price_tjs_minor ?? 0)}.${marginBps === null ? "" : ` Фойда: ${(marginBps / 100).toFixed(0)}%.`} Олиб ташлаш: товарни очиб, «Сотувдан олиб, ўзгартириш»ни босинг.`,
    productId: evalRes.row.product_id, actor, needsOwner: false, at: nowIso,
  });
  const updates: DependentUpdate[] = [
    ...(productChanged ? [{
      table: "products", where: productCondition,
      set: { status: "PUBLISHED", revision: productRevision, last_operation_key: input.key, updated_at: nowIso },
    }] : []),
    // The owner put it back, so no notice about its leaving waits any more.
    ...(principal.kind === "owner" ? [priceJumpKey, takenOffKey].map((noticeKey) => ({
      table: "owner_alerts", where: [{ column: "dedupe_key", op: "=" as const, value: noticeKey(evalRes.row.offer_id) }, { column: "state", op: "<>" as const, value: "RESOLVED" }],
      set: { state: "RESOLVED", resolved_by: actor, resolved_at: nowIso, updated_at: nowIso },
    })) : []),
  ];
  const write = (rows: readonly DependentInsert[]) => runUpdate(db, {
    table: "offers",
    id: evalRes.row.offer_id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "offer.publish_website", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    requireExisting,
    conditions: [{ column: "sku_id", op: "=", value: evalRes.row.sku_id }],
    set: { status: "PUBLISHED", updated_at: nowIso },
    updates,
    rows: [
      ...(productChanged ? [auditInsert({ actor, action: "product.publish", resourceType: "product",
        resourceId: evalRes.row.product_id, outcome: "applied" })] : []),
      ...rows,
    ],
    resourceType: "offer",
    audit: { channel: evalRes.row.offer_channel, ...(marginBps === null ? {} : { margin_bps: marginBps }) },
    result: baseReceipt,
  });
  let offerUpdate;
  for (let number = today + 1; ; number++) {
    try {
      offerUpdate = await write(principal.kind === "agent" && goesLive ? [notice(number)] : []);
      break;
    } catch (err) {
      if (!dayNumberTaken(err)) throw err;
      if (number >= AGENT_DAILY_PUBLICATIONS) {
        return { outcome: "blocked", evaluation: { ...evalRes.evaluation, eligible: false, blockers: ["daily_limit"] } };
      }
    }
  }

  if (offerUpdate.outcome === "replayed") {
    const first = storedResult(offerUpdate, (v) => v as PublishedOfferReceipt);
    return { outcome: "replayed", receipt: first ?? baseReceipt };
  }
  if (offerUpdate.outcome !== "applied") {
    return lost(offerUpdate.outcome);
  }

  // 3. Optional isolated social dispatch (S06.03a acceptance): website publish
  //    already succeeded with stable canonical URL; a social failure never
  //    reverts or duplicates the website offer.
  let socialStatus: SocialDispatchStatus = "not_dispatched";
  let socialJobId: string | null = null;
  if (input.dispatchSocial === true) {
    const socialKey = `${input.key}_soc`.slice(0, 128);
    try {
      if (input.socialDispatcher !== undefined) {
        const res = await input.socialDispatcher({
          offerId: evalRes.row.offer_id,
          productId: evalRes.row.product_id,
          canonicalUrl: evalRes.evaluation.canonicalUrl,
          key: socialKey,
          now,
        });
        if (res.ok) {
          socialStatus = "queued";
          socialJobId = res.jobId;
        } else {
          socialStatus = "failed_isolated";
        }
      } else {
        const job = await createJob(db, principal, {
          key: socialKey,
          kind: "marketing.social_post",
          targetKind: "offer",
          targetRef: evalRes.row.offer_id,
          businessKey: `social:${evalRes.row.offer_id}:${evalRes.row.product_slug}`.slice(0, 128),
          runner: "agent",
          agentScope: "marketing.post",
          priority: "marketing",
          now,
        });
        if (job.outcome === "applied" || job.outcome === "replayed") {
          socialStatus = "queued";
          socialJobId = job.job.id;
        } else if (job.outcome === "duplicate" && job.jobId !== undefined) {
          socialStatus = "queued";
          socialJobId = job.jobId;
        } else {
          socialStatus = "failed_isolated";
        }
      }
    } catch {
      socialStatus = "failed_isolated";
    }
  }

  return {
    outcome: "published",
    receipt: {
      ...baseReceipt,
      offer_revision: offerUpdate.revision,
      social_status: socialStatus,
      social_job_id: socialJobId,
    },
  };
}
