// Step 4.6. Owner catalog read models (A02.1 product list, A02.2 product &
// offer detail) and revision-guarded offer editor built on the same domain
// services (PLAN S06.01a, S11.02a).
//
// Rules enforced here:
//   - Independent offers per SKU and channel (laklak, china): editing one
//     channel never changes the other channel or any other SKU.
//   - Stale edits are detected via expectedRevision in runUpdate: a conflict
//     writes zero rows to offers, catalog_revisions, or audit_events.
//   - Pending evidence (supplier_sources, evidence_objects, open agent_jobs)
//     is preserved untouched by offer edits and surfaced in A02.1/A02.2.
//   - No stock mutation on LakLak: LakLak owns its stock and checkout; the
//     Shop only records observed/verified offer state locally in D1.
//   - Material offer changes append an immutable catalog_revisions row in the
//     same atomic batch as the offer update.
import type {
  AdminOffer,
  AdminPendingJob,
  AdminProductDetail,
  AdminProductSummary,
  AdminSku,
  AdminSourceSummary,
  AvailabilityState,
  CatalogChannel,
  CatalogStatus,
} from "@hsk-ai-shop/shared";
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import { journalEntry, type DependentInsert, type SqlValue } from "../db";
import { runUpdate, storedResult } from "../operations";
import type { CatalogDenial } from "./index";
import { listSources } from "./sources";

const ID = {
  product: /^prd_[A-Za-z0-9_-]{22}$/,
  offer: /^ofr_[A-Za-z0-9_-]{22}$/,
};

export const OFFER_MATERIAL_COLUMNS = [
  "status",
  "price_tjs_minor",
  "availability_state",
  "available_qty",
  "observed_at",
  "expires_at",
  "eta_min_days",
  "eta_max_days",
  "destination_ref",
] as const;
type OfferMaterialColumn = (typeof OFFER_MATERIAL_COLUMNS)[number];
export type OfferMaterial = Record<OfferMaterialColumn, SqlValue>;

const iso = (d: Date) => d.toISOString();

function isFresh(observedAt: string | null, expiresAt: string | null, nowIso: string): boolean {
  return observedAt !== null && expiresAt !== null && observedAt <= nowIso && expiresAt > nowIso;
}

function httpsUrl(raw: string): string | null {
  if (raw.length > 2048) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username !== "" || u.password !== "" || u.hostname === "") return null;
    return u.toString();
  } catch {
    return null;
  }
}

function isoTimestamp(raw: string): string | null {
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

interface OfferRow extends Record<string, unknown> {
  id: string;
  sku_id: string;
  channel: CatalogChannel;
  status: CatalogStatus;
  price_tjs_minor: number | null;
  availability_state: AvailabilityState;
  available_qty: number | null;
  observed_at: string | null;
  expires_at: string | null;
  eta_min_days: number | null;
  eta_max_days: number | null;
  destination_ref: string | null;
  revision: number;
  updated_at: string;
}

function toAdminOffer(row: OfferRow, nowIso: string): AdminOffer {
  return {
    id: row.id,
    sku_id: row.sku_id,
    channel: row.channel,
    status: row.status,
    price_tjs_minor: row.price_tjs_minor,
    availability_state: row.availability_state,
    available_qty: row.available_qty,
    observed_at: row.observed_at,
    expires_at: row.expires_at,
    fresh: isFresh(row.observed_at, row.expires_at, nowIso),
    eta_min_days: row.eta_min_days,
    eta_max_days: row.eta_max_days,
    destination_ref: row.destination_ref,
    revision: row.revision,
    updated_at: row.updated_at,
  };
}

function pickOfferMaterial(row: OfferRow): OfferMaterial {
  const out = {} as OfferMaterial;
  for (const col of OFFER_MATERIAL_COLUMNS) out[col] = (row[col] ?? null) as SqlValue;
  return out;
}

// The append-only history row of one offer change.
export async function offerRevision(db: D1Database, r: {
  offerId: string; rowRevision: number; changed: readonly string[]; before: OfferMaterial; after: OfferMaterial;
  reason: string | null; evidenceRef: string | null; actor: string; key: string; at: string;
}): Promise<DependentInsert> {
  const last = await db
    .prepare("SELECT COALESCE(MAX(material_revision), 0) AS n FROM catalog_revisions WHERE entity_type = 'offer' AND entity_id = ?")
    .bind(r.offerId)
    .first<{ n: number }>();
  return {
    table: "catalog_revisions",
    values: {
      entity_type: "offer",
      entity_id: r.offerId,
      material_revision: (last?.n ?? 0) + 1,
      row_revision: r.rowRevision,
      kind: "change",
      changed_fields: JSON.stringify(r.changed),
      before_values: JSON.stringify(r.before),
      after_values: JSON.stringify(r.after),
      restored_from: null,
      reason: r.reason,
      evidence_ref: r.evidenceRef,
      actor: r.actor,
      operation_key: r.key,
      created_at: r.at,
    },
  };
}

// ------------------------------------------------------------------ A02.1 product list

export type ListProductsResult =
  | { outcome: "ok"; products: AdminProductSummary[] }
  | { outcome: "unauthorized" | "forbidden" | "invalid_request" | "paused" };

export async function listAdminProducts(
  db: D1Database,
  principal: Principal,
  now: Date = new Date(),
): Promise<ListProductsResult> {
  const decision = authorize(principal, { action: "product.read", resource: { type: "product" } }, now);
  if (!decision.allow) return { outcome: decision.code === "not_found" ? "forbidden" : decision.code };
  const nowIso = iso(now);

  const products = (
    await db
      .prepare(
        "SELECT id, slug, title_tj, title_ru, scope, status, revision, updated_at FROM products ORDER BY updated_at DESC, id",
      )
      .all<{
        id: string;
        slug: string;
        title_tj: string;
        title_ru: string;
        scope: "educational" | "custom";
        status: CatalogStatus;
        revision: number;
        updated_at: string;
      }>()
  ).results;

  const out: AdminProductSummary[] = [];
  for (const p of products) {
    const categories = (
      await db
        .prepare(
          "SELECT c.slug FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ? AND c.status = 'ACTIVE' ORDER BY c.sort_order, c.slug",
        )
        .bind(p.id)
        .all<{ slug: string }>()
    ).results.map((r) => r.slug);

    const skus = (
      await db.prepare("SELECT id, variant_key FROM skus WHERE product_id = ? ORDER BY id").bind(p.id).all<{ id: string; variant_key: string }>()
    ).results;
    const skuIds = skus.map((s) => s.id);

    let offerCount = 0;
    let publishedOfferCount = 0;
    let staleOfferCount = 0;
    let pendingSources = 0;
    const targetRefs = new Set<string>([p.id]);

    for (const skuId of skuIds) {
      targetRefs.add(skuId);
      const offers = (
        await db
          .prepare("SELECT id, status, observed_at, expires_at FROM offers WHERE sku_id = ?")
          .bind(skuId)
          .all<{ id: string; status: CatalogStatus; observed_at: string | null; expires_at: string | null }>()
      ).results;
      for (const o of offers) {
        targetRefs.add(o.id);
        offerCount += 1;
        if (o.status === "PUBLISHED") publishedOfferCount += 1;
        if (!isFresh(o.observed_at, o.expires_at, nowIso)) staleOfferCount += 1;
      }
      const unverified = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM supplier_sources WHERE sku_id = ? AND status = 'ACTIVE' AND (verification_state <> 'VERIFIED' OR expires_at IS NULL OR expires_at <= ?)",
        )
        .bind(skuId, nowIso)
        .first<{ n: number }>();
      pendingSources += unverified?.n ?? 0;
    }

    const refs = [...targetRefs];
    const openJobs = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM agent_jobs WHERE state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED') AND target_ref IN (${refs.map(() => "?").join(", ")})`,
      )
      .bind(...refs)
      .first<{ n: number }>();

    out.push({
      id: p.id,
      slug: p.slug,
      title_tj: p.title_tj,
      title_ru: p.title_ru,
      scope: p.scope,
      status: p.status,
      categories,
      revision: p.revision,
      updated_at: p.updated_at,
      sku_count: skuIds.length,
      variant_keys: skus.map((sku) => sku.variant_key),
      offer_count: offerCount,
      published_offer_count: publishedOfferCount,
      stale_offer_count: staleOfferCount,
      pending_evidence_count: pendingSources + (openJobs?.n ?? 0),
    });
  }

  return { outcome: "ok", products: out };
}

// ------------------------------------------------------------------ A02.2 product detail

export type GetProductResult =
  | { outcome: "ok"; product: AdminProductDetail }
  | { outcome: "unauthorized" | "forbidden" | "not_found" | "invalid_request" | "paused" };

export async function getAdminProduct(
  db: D1Database,
  principal: Principal,
  productId: string,
  now: Date = new Date(),
): Promise<GetProductResult> {
  const decision = authorize(principal, { action: "product.read", resource: { type: "product" } }, now);
  if (!decision.allow) return { outcome: decision.code };
  if (!ID.product.test(productId)) return { outcome: "not_found" };
  const nowIso = iso(now);

  const product = await db
    .prepare(
      "SELECT id, slug, title_tj, title_ru, description_tj, description_ru, scope, tags, status, revision, updated_at FROM products WHERE id = ?",
    )
    .bind(productId)
    .first<{
      id: string;
      slug: string;
      title_tj: string;
      title_ru: string;
      description_tj: string | null;
      description_ru: string | null;
      scope: "educational" | "custom";
      tags: string;
      status: CatalogStatus;
      revision: number;
      updated_at: string;
    }>();
  if (product === null) return { outcome: "not_found" };

  const categories = (
    await db
      .prepare(
        "SELECT c.slug FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ? AND c.status = 'ACTIVE' ORDER BY c.sort_order, c.slug",
      )
      .bind(product.id)
      .all<{ slug: string }>()
  ).results.map((r) => r.slug);

  const skuRows = (
    await db
      .prepare(
        "SELECT id, variant_key, variant_attributes, pack_qty, barcode, weight_g, status, revision FROM skus WHERE product_id = ? ORDER BY pack_qty, variant_key",
      )
      .bind(product.id)
      .all<{
        id: string;
        variant_key: string;
        variant_attributes: string;
        pack_qty: number;
        barcode: string | null;
        weight_g: number | null;
        status: "ACTIVE" | "RETIRED";
        revision: number;
      }>()
  ).results;

  const targetRefs = new Set<string>([product.id]);
  const skus: AdminSku[] = [];
  for (const s of skuRows) {
    targetRefs.add(s.id);
    const offerRows = (
      await db
        .prepare(
          "SELECT id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, observed_at, expires_at, eta_min_days, eta_max_days, destination_ref, revision, updated_at FROM offers WHERE sku_id = ? ORDER BY channel",
        )
        .bind(s.id)
        .all<OfferRow>()
    ).results;
    for (const o of offerRows) targetRefs.add(o.id);

    const sources: AdminSourceSummary[] = (await listSources(db, s.id, now)).map((src) => ({
      id: src.id,
      provider: src.provider,
      listing_ref: src.listingRef,
      exact_variant_ref: src.exactVariantRef,
      status: src.status,
      verification_state: src.verificationState,
      price_minor: src.priceMinor,
      currency: src.currency,
      availability: src.availability,
      qty: src.qty,
      observed_at: src.observedAt,
      expires_at: src.expiresAt,
      usable: src.usable,
      revision: src.revision,
    }));

    skus.push({
      id: s.id,
      variant_key: s.variant_key,
      attributes: JSON.parse(s.variant_attributes) as Record<string, string>,
      pack_qty: s.pack_qty,
      barcode: s.barcode,
      weight_g: s.weight_g,
      status: s.status,
      revision: s.revision,
      offers: offerRows.map((o) => toAdminOffer(o, nowIso)),
      sources,
    });
  }

  const refs = [...targetRefs];
  const pendingJobs = (
    await db
      .prepare(
        `SELECT id, kind, state, target_kind, target_ref, blocker_code FROM agent_jobs WHERE state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED') AND target_ref IN (${refs.map(() => "?").join(", ")}) ORDER BY priority, created_at`,
      )
      .bind(...refs)
      .all<AdminPendingJob>()
  ).results;

  return {
    outcome: "ok",
    product: {
      id: product.id,
      slug: product.slug,
      title_tj: product.title_tj,
      title_ru: product.title_ru,
      description_tj: product.description_tj,
      description_ru: product.description_ru,
      scope: product.scope,
      status: product.status,
      categories,
      tags: JSON.parse(product.tags) as string[],
      revision: product.revision,
      updated_at: product.updated_at,
      skus,
      pending_jobs: pendingJobs,
    },
  };
}

// ------------------------------------------------------------------ A02.2 offer editor

export interface EditOfferInput {
  key: string;
  offerId: string;
  expectedRevision: number;
  status?: CatalogStatus | undefined;
  priceTjsMinor?: number | null | undefined;
  availabilityState?: AvailabilityState | undefined;
  availableQty?: number | null | undefined;
  observedAt?: string | null | undefined;
  expiresAt?: string | null | undefined;
  etaMinDays?: number | null | undefined;
  etaMaxDays?: number | null | undefined;
  destinationRef?: string | null | undefined;
  reason?: string | undefined;
  now?: Date | undefined;
}

export type EditOfferResult =
  | { outcome: "applied" | "replayed"; offer: AdminOffer }
  | { outcome: CatalogDenial };

function editFields(i: EditOfferInput): string[] {
  const fields: string[] = [];
  if (i.status !== undefined) fields.push("status");
  if (i.priceTjsMinor !== undefined) fields.push("price_tjs_minor");
  if (i.availabilityState !== undefined) fields.push("availability_state");
  if (i.availableQty !== undefined) fields.push("available_qty");
  if (i.observedAt !== undefined) fields.push("observed_at");
  if (i.expiresAt !== undefined) fields.push("expires_at");
  if (i.etaMinDays !== undefined) fields.push("eta_min_days");
  if (i.etaMaxDays !== undefined) fields.push("eta_max_days");
  if (i.destinationRef !== undefined) fields.push("destination_ref");
  if (i.reason !== undefined) fields.push("reason");
  return fields;
}

export async function editOffer(
  db: D1Database,
  principal: Principal,
  input: EditOfferInput,
): Promise<EditOfferResult> {
  const now = input.now ?? new Date();
  const nowIso = iso(now);
  const decision = authorize(
    principal,
    {
      action: "offer.edit",
      resource: { type: "offer" },
      fields: editFields(input),
      operationKey: input.key,
      expectedRevision: input.expectedRevision,
    },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };
  if (!ID.offer.test(input.offerId)) return { outcome: "not_found" };

  const offer = await db
    .prepare(
      "SELECT id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, observed_at, expires_at, eta_min_days, eta_max_days, destination_ref, revision, updated_at FROM offers WHERE id = ?",
    )
    .bind(input.offerId)
    .first<OfferRow>();
  if (offer === null) return { outcome: "not_found" };

  const nextStatus = input.status ?? offer.status;
  const nextPrice = input.priceTjsMinor === undefined ? offer.price_tjs_minor : input.priceTjsMinor;
  const nextAvail = input.availabilityState ?? offer.availability_state;
  const nextQty = input.availableQty === undefined ? offer.available_qty : input.availableQty;
  const nextObserved =
    input.observedAt === undefined
      ? offer.observed_at
      : input.observedAt === null
        ? null
        : isoTimestamp(input.observedAt);
  const nextExpires =
    input.expiresAt === undefined
      ? offer.expires_at
      : input.expiresAt === null
        ? null
        : isoTimestamp(input.expiresAt);
  const nextEtaMin = input.etaMinDays === undefined ? offer.eta_min_days : input.etaMinDays;
  const nextEtaMax = input.etaMaxDays === undefined ? offer.eta_max_days : input.etaMaxDays;
  const nextDest =
    input.destinationRef === undefined
      ? offer.destination_ref
      : input.destinationRef === null
        ? null
        : httpsUrl(input.destinationRef);
  const reason = input.reason?.trim() ?? null;

  // Validate invariants before touching D1.
  if (
    (input.observedAt !== undefined && input.observedAt !== null && nextObserved === null) ||
    (input.expiresAt !== undefined && input.expiresAt !== null && nextExpires === null) ||
    (nextObserved !== null && nextExpires !== null && nextExpires <= nextObserved) ||
    (input.destinationRef !== undefined && input.destinationRef !== null && nextDest === null) ||
    (offer.channel !== "laklak" && nextDest !== null) ||
    (nextPrice !== null && (!Number.isSafeInteger(nextPrice) || nextPrice < 1 || nextPrice > 100_000_000)) ||
    (nextQty !== null && (!Number.isSafeInteger(nextQty) || nextQty < 0)) ||
    (nextAvail === "unknown" && nextQty !== null) ||
    (nextAvail === "out_of_stock" && nextQty !== null && nextQty !== 0) ||
    (nextEtaMin !== null && (!Number.isSafeInteger(nextEtaMin) || nextEtaMin < 0 || nextEtaMin > 365)) ||
    (nextEtaMax !== null && (!Number.isSafeInteger(nextEtaMax) || nextEtaMax < 0 || nextEtaMax > 365)) ||
    (nextEtaMin !== null && nextEtaMax !== null && nextEtaMin > nextEtaMax) ||
    (reason !== null && (reason.length === 0 || reason.length > 200))
  ) {
    return { outcome: "invalid_request" };
  }

  const before = pickOfferMaterial(offer);
  const after: OfferMaterial = {
    status: nextStatus,
    price_tjs_minor: nextPrice,
    availability_state: nextAvail,
    available_qty: nextQty,
    observed_at: nextObserved,
    expires_at: nextExpires,
    eta_min_days: nextEtaMin,
    eta_max_days: nextEtaMax,
    destination_ref: nextDest,
  };
  const changed = OFFER_MATERIAL_COLUMNS.filter((c) => before[c] !== after[c]);

  const hash = await payloadHash("offer.edit", offer.id, {
    expected_revision: input.expectedRevision,
    status: input.status,
    price_tjs_minor: input.priceTjsMinor,
    availability_state: input.availabilityState,
    available_qty: input.availableQty,
    observed_at: input.observedAt,
    expires_at: input.expiresAt,
    eta_min_days: input.etaMinDays,
    eta_max_days: input.etaMaxDays,
    destination_ref: input.destinationRef,
    reason,
  });

  const prior = await journalEntry(db, input.key);
  if (prior === null) {
    if (nextStatus === "PUBLISHED") {
      const parent = await db
        .prepare("SELECT p.scope FROM skus s JOIN products p ON p.id = s.product_id WHERE s.id = ?")
        .bind(offer.sku_id)
        .first<{ scope: string }>();
      if (parent === null || parent.scope !== "educational") return { outcome: "not_publishable" };
    }
    if (offer.revision !== input.expectedRevision) return { outcome: "conflict" };
  }

  const nextRevision = input.expectedRevision + 1;
  const actor = actorLabel(principal);
  const rows: DependentInsert[] = [];
  if (changed.length > 0) {
    rows.push(await offerRevision(db, {
      offerId: offer.id, rowRevision: nextRevision, changed, before, after, reason, evidenceRef: null, actor, key: input.key, at: nowIso,
    }));
  }

  const updatedView: AdminOffer = {
    id: offer.id,
    sku_id: offer.sku_id,
    channel: offer.channel,
    status: nextStatus,
    price_tjs_minor: nextPrice,
    availability_state: nextAvail,
    available_qty: nextQty,
    observed_at: nextObserved,
    expires_at: nextExpires,
    fresh: isFresh(nextObserved, nextExpires, nowIso),
    eta_min_days: nextEtaMin,
    eta_max_days: nextEtaMax,
    destination_ref: nextDest,
    revision: nextRevision,
    updated_at: nowIso,
  };

  const r = await runUpdate(db, {
    table: "offers",
    id: offer.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "offer.edit", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    set: { ...after, updated_at: nowIso },
    resourceType: "offer",
    audit: { channel: offer.channel, changed: changed.length },
    result: updatedView,
    rows,
  });

  if (r.outcome === "applied" || r.outcome === "replayed") {
    const saved = storedResult(r, (v) => v as AdminOffer);
    return { outcome: r.outcome, offer: saved ?? updatedView };
  }
  if (r.outcome === "revoked" || r.outcome === "paused" || r.outcome === "key_reused" || r.outcome === "conflict") {
    return { outcome: r.outcome };
  }
  return { outcome: "conflict" };
}
