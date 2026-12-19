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
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { createJob } from "../jobs";
import { listPublicSkuMedia } from "../media";
import { runUpdate, storedResult } from "../operations";
import { getCurrentFinanceSettings } from "../finance/capacity";
import {
  computeMarginBps,
  convertToTjsMinor,
  getLatestVerifiedFxRate,
  type QuoteCurrency,
} from "../pricing/quote";
import { selectVerifiedSourceCost } from "../pricing/source";
import type { CatalogDenial, Channel } from "./index";

const OFFER_ID = /^ofr_[A-Za-z0-9_-]{22}$/;
const SUPPORTED_FX_CURRENCIES = new Set<string>(["TJS", "CNY", "USD"]);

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
  | { ok: true; policyRevision: number; contributionMarginBps: number }
  | { ok: false; reason: PricePolicyRejectReason };

export type PricePolicyChecker = (
  input: PricePolicyInput,
) => PricePolicyDecision | Promise<PricePolicyDecision>;

// Default fail-closed price check when no reviewed D1 policy checker is injected.
export const FAIL_CLOSED_PRICE_POLICY: PricePolicyChecker = () => ({
  ok: false,
  reason: "price_policy_unwired",
});

// Real D1-backed margin policy checker wired into owner HTTP publish routes.
// Fails closed when no reviewed finance_settings_versions row exists, when
// China source cost or verified FX is missing/expired, or when contribution
// margin falls below min_margin_bps.
export function createD1PricePolicy(db: D1Database): PricePolicyChecker {
  return async (input: PricePolicyInput): Promise<PricePolicyDecision> => {
    const settings = await getCurrentFinanceSettings(db);
    if (settings.version < 1) {
      return { ok: false, reason: "missing_margin_policy" };
    }
    if (!Number.isSafeInteger(input.priceTjsMinor) || input.priceTjsMinor < 1) {
      return { ok: false, reason: "invalid_price" };
    }

    if (input.verifiedSourceCost !== null) {
      const currency = input.verifiedSourceCost.currency;
      if (!SUPPORTED_FX_CURRENCIES.has(currency)) {
        return { ok: false, reason: "missing_source_cost" };
      }
      const fx = await getLatestVerifiedFxRate(db, currency as QuoteCurrency, input.now);
      if (fx === null) {
        return { ok: false, reason: "missing_source_cost" };
      }
      const costTjsMinor = convertToTjsMinor(input.verifiedSourceCost.total_cost_minor, fx.rate_micros);
      const contributionMarginBps = computeMarginBps(input.priceTjsMinor, costTjsMinor);
      if (contributionMarginBps < settings.min_margin_bps) {
        return { ok: false, reason: "below_min_margin" };
      }
      return { ok: true, policyRevision: settings.version, contributionMarginBps };
    }

    if (input.channel === "china") {
      return { ok: false, reason: "missing_source_cost" };
    }

    // Read-only LakLak listing projection with reviewed margin policy active.
    return {
      ok: true,
      policyRevision: settings.version,
      contributionMarginBps: settings.target_margin_bps,
    };
  };
}

// ------------------------------------------------------------------ deterministic claim & halal checks

// Prohibited / non-halal / unlawful categories (S01.03). Screened across
// localized titles, descriptions and tags.
const PROHIBITED_GOODS_PATTERNS: readonly RegExp[] = [
  /\b(alcohol|vodka|whisky|whiskey|wine|beer|liquor)\b/i,
  /(алкогол|водк|виск|вино|пиво|спиртн|шароб|арақ)/iu,
  /\b(pork|bacon|ham|lard)\b/i,
  /(свинин|бекон|сало|гӯшти хук)/iu,
  /\b(tobacco|cigarette|vape|nicotine|hookah)\b/i,
  /(табак|сигарет|вейп|никотин|кальян|тамоку|сигор)/iu,
  /\b(gambling|casino|lottery|betting)\b/i,
  /(казино|азартн|лотере|қимор)/iu,
  /\b(weapon|firearm|ammunition|knife\s+combat)\b/i,
  /(оружи|боеприпас|силоҳ)/iu,
  /\b(counterfeit|replica|fake\s+brand|pirated)\b/i,
  /(подделк|реплик|контрафакт|қалбакӣ)/iu,
];

// Unsupported outcome promises, fabricated urgency, fake discounts, or
// unauthorized free-PRO entitlement claims (S01.03, S06.03b).
const UNSUPPORTED_CLAIM_PATTERNS: readonly RegExp[] = [
  /(100%\s*(guarantee|pass|result)|guaranteed\s+hsk)/i,
  /(гарантия\s+(сдачи|100%|результата)|100%\s*гарант)/iu,
  /(кафолати\s*100%|100%\s*кафолат|ҳатман\s+месупоред)/iu,
  /(free\s+pro|бесплатн\w*\s+pro|pro\s+ройгон|ройгон\s+pro)/iu,
  /(only\s+today|last\s+chance|только\s+сегодня|танҳо\s+имрӯз)/iu,
  /(fake\s+discount|фиктивн\w*\s+скидк)/iu,
];

function containsAny(texts: readonly (string | null | undefined)[], patterns: readonly RegExp[]): boolean {
  const joined = texts.filter((t): t is string => typeof t === "string" && t.trim().length > 0).join("\n");
  if (joined.length === 0) return false;
  return patterns.some((re) => re.test(joined));
}

function isHttpsUrl(raw: string | null): boolean {
  if (raw === null || raw.trim().length === 0 || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.username === "" && u.password === "" && u.hostname !== "";
  } catch {
    return false;
  }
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

async function loadOfferContext(db: D1Database, offerId: string): Promise<OfferJoinRow | null> {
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
  const tags = JSON.parse(row.product_tags) as string[];
  const allTexts = [
    row.product_title_tj,
    row.product_title_ru,
    row.product_description_tj,
    row.product_description_ru,
    input.enhancer?.title_tj,
    input.enhancer?.title_ru,
    ...tags,
  ];
  if (containsAny(allTexts, PROHIBITED_GOODS_PATTERNS)) {
    blockers.add("prohibited_or_unlawful_goods");
  }
  if (
    row.product_title_tj.trim().length === 0 ||
    row.product_title_ru.trim().length === 0 ||
    row.product_description_tj === null ||
    row.product_description_tj.trim().length === 0 ||
    row.product_description_ru === null ||
    row.product_description_ru.trim().length === 0
  ) {
    blockers.add("missing_localized_copy");
  }
  if (containsAny(allTexts, UNSUPPORTED_CLAIM_PATTERNS)) {
    blockers.add("unsupported_claim");
  }

  // 3. SKU active & channel constraints.
  if (row.sku_status !== "ACTIVE") blockers.add("sku_retired");
  if (row.offer_channel !== "laklak" && row.offer_channel !== "china") {
    blockers.add("invalid_channel");
  }
  if (row.offer_channel === "laklak" && !isHttpsUrl(row.offer_destination_ref)) {
    blockers.add("missing_channel_destination");
  }

  // 4. Availability, freshness and price presence.
  if (row.offer_availability_state !== "in_stock") {
    blockers.add("not_available");
  }
  if (
    row.offer_observed_at === null ||
    row.offer_expires_at === null ||
    row.offer_expires_at <= nowIso
  ) {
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
  const costResult = await selectVerifiedSourceCost(db, {
    skuId: row.sku_id,
    quantity: 1,
    now,
  });
  const verifiedSourceCost =
    costResult.outcome === "ok" && costResult.selection.status === "verified"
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
  contribution_margin_bps: number;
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

  if (input.dryRun === true) {
    return { outcome: "dry_run", evaluation: evalRes.evaluation };
  }

  const actor = actorLabel(principal);
  const hash = await payloadHash("offer.publish_website", evalRes.row.offer_id, {
    expected_revision: input.expectedRevision,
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

  if (!evalRes.evaluation.eligible) {
    return { outcome: "blocked", evaluation: evalRes.evaluation };
  }
  if (evalRes.row.offer_revision !== input.expectedRevision) {
    return { outcome: "conflict" };
  }

  const policyRevision = evalRes.evaluation.policyRevision as number;
  const marginBps = evalRes.evaluation.contributionMarginBps as number;
  const nowIso = now.toISOString();

  // 1. Ensure parent product is PUBLISHED (idempotent derived key).
  let productRevision = evalRes.row.product_revision;
  if (evalRes.row.product_status !== "PUBLISHED") {
    const prdKey = `${input.key}_prd`.slice(0, 128);
    const prdHash = await payloadHash("product.publish", evalRes.row.product_id, {
      expected_revision: evalRes.row.product_revision,
    });
    const prdUpdate = await runUpdate(db, {
      table: "products",
      id: evalRes.row.product_id,
      expectedRevision: evalRes.row.product_revision,
      operation: { key: prdKey, actor, action: "product.publish", payloadHash: prdHash },
      credentialId: principal.credentialId,
      pauseScopes: pauseScopesFor(decision.rule, principal),
      conditions: [{ column: "scope", op: "=", value: "educational" }],
      set: { status: "PUBLISHED", updated_at: nowIso },
      resourceType: "product",
      audit: {},
    });
    if (prdUpdate.outcome !== "applied" && prdUpdate.outcome !== "replayed") {
      return lost(prdUpdate.outcome);
    }
    productRevision = prdUpdate.revision;
  }

  // 2. Publish website offer once under revision guard + operation key.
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

  const offerUpdate = await runUpdate(db, {
    table: "offers",
    id: evalRes.row.offer_id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "offer.publish_website", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    set: { status: "PUBLISHED", updated_at: nowIso },
    resourceType: "offer",
    audit: { channel: evalRes.row.offer_channel, margin_bps: marginBps },
    result: baseReceipt,
  });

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
