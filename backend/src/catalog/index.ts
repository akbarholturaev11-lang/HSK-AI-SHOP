// Step 4.1. Canonical catalog: Product, exact SKU and independent channel
// Offer (PLAN S01.02, S06.01a, S06.01e; migration 0009_catalog.sql).
//
//   - A SKU is one exact variant and pack. Its identity is variant_key: the
//     pack quantity plus the sorted, normalized variant attributes. Two
//     sources for the same exact pack resolve to the one SKU; a different
//     pack is a different SKU.
//   - Matching is the simple check S06.01e asks for, not a matching engine:
//     an exact key or barcode reuses the SKU; a clear conflict on a shared
//     attribute or on the pack makes a genuine new variant; anything that
//     could be either (missing pack, missing attribute, a barcode that points
//     elsewhere) is ambiguous. Ambiguous intake writes nothing and returns the
//     candidates, so the caller keeps its draft (an agent job blocks with
//     code "ambiguous_match") until the owner settles it.
//   - Public listing is limited to educational goods in an active category of
//     the authorized taxonomy. A Custom exception item (scope "custom") is
//     never published.
// Every write goes through the operations layer with an operation key, and
// each function checks the policy itself, so a later route cannot skip it.
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import { journalEntry, type DependentInsert } from "../db";
import { runCreate, runUpdate } from "../operations";
import { listingTextProblems } from "./listing-text";

export const CHANNELS = ["laklak", "china"] as const;
export type Channel = (typeof CHANNELS)[number];
export const PRODUCT_SCOPES = ["educational", "custom"] as const;
export type ProductScope = (typeof PRODUCT_SCOPES)[number];

export const CATALOG_LIMITS = {
  attributes: 8,
  valueLength: 64,
  categories: 8,
  tags: 20,
  tagLength: 32,
  maxPack: 10000,
} as const;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CATEGORY_SLUG = /^[a-z][a-z0-9-]{1,47}$/;
const ATTRIBUTE = /^[a-z][a-z0-9_]{0,31}$/;
const BARCODE = /^[0-9]{8,14}$/;
const ID = { product: /^prd_[A-Za-z0-9_-]{22}$/, sku: /^sku_[A-Za-z0-9_-]{22}$/ };

const iso = (d: Date) => d.toISOString();

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
const newId = (prefix: "prd" | "sku" | "ofr") => `${prefix}_${base64url(crypto.getRandomValues(new Uint8Array(16)))}`;

// ------------------------------------------------------------------ variant identity

export type VariantAttributes = Readonly<Record<string, string>>;

export type Variant = { ok: true; key: string; attributes: Record<string, string> } | { ok: false };

// Normalizes one value: Unicode NFKC, trimmed, inner whitespace collapsed,
// lower case. "A5 ", "ａ５" and "a5" are the same value.
export function normalizeValue(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeVariant(attributes: VariantAttributes, packQty: number): Variant {
  if (!Number.isSafeInteger(packQty) || packQty < 1 || packQty > CATALOG_LIMITS.maxPack) return { ok: false };
  const entries = Object.entries(attributes);
  if (entries.length > CATALOG_LIMITS.attributes) return { ok: false };
  const out: Record<string, string> = {};
  for (const [name, raw] of entries) {
    if (!ATTRIBUTE.test(name) || name === "pack" || typeof raw !== "string") return { ok: false };
    const value = normalizeValue(raw);
    if (value.length === 0 || value.length > CATALOG_LIMITS.valueLength) return { ok: false };
    out[name] = value;
  }
  const names = Object.keys(out).sort();
  const sorted = Object.fromEntries(names.map((n) => [n, out[n] as string]));
  // Values are percent-encoded, so a value can never forge a separator.
  const key = [`pack=${packQty}`, ...names.map((n) => `${n}=${encodeURIComponent(out[n] as string)}`)].join("|");
  return { ok: true, key, attributes: sorted };
}

interface SkuRow {
  id: string;
  product_id: string;
  variant_key: string;
  variant_attributes: string;
  pack_qty: number;
  barcode: string | null;
  status: string;
}

export type SkuMatch =
  | { match: "exact"; skuId: string }
  | { match: "none" }
  | { match: "ambiguous"; reason: "pack_unknown" | "attributes_incomplete" | "barcode_conflict" | "retired_variant"; candidates: string[] };

export interface MatchInput {
  productId: string;
  attributes: VariantAttributes;
  // null when the source does not show the pack quantity.
  packQty: number | null;
  barcode?: string | null;
}

// Compatible: no shared attribute disagrees and the pack is equal or unknown.
function compatible(sku: SkuRow, attributes: Record<string, string>, packQty: number | null): boolean {
  if (packQty !== null && sku.pack_qty !== packQty) return false;
  const have = JSON.parse(sku.variant_attributes) as Record<string, string>;
  return Object.entries(attributes).every(([k, v]) => !(k in have) || have[k] === v);
}

export async function matchSku(db: D1Database, input: MatchInput): Promise<SkuMatch | { match: "invalid" }> {
  if (!ID.product.test(input.productId)) return { match: "invalid" };
  if (input.barcode != null && !BARCODE.test(input.barcode)) return { match: "invalid" };
  // Normalize attributes with a placeholder pack when the pack is unknown.
  const variant = normalizeVariant(input.attributes, input.packQty ?? 1);
  if (!variant.ok) return { match: "invalid" };
  const rows = await db
    .prepare("SELECT id, product_id, variant_key, variant_attributes, pack_qty, barcode, status FROM skus WHERE product_id = ?")
    .bind(input.productId)
    .all<SkuRow>();
  const skus = rows.results.filter((s) => s.status === "ACTIVE");

  if (input.barcode != null) {
    const owner = await db
      .prepare("SELECT id, product_id, variant_key, variant_attributes, pack_qty, barcode, status FROM skus WHERE barcode = ?")
      .bind(input.barcode)
      .first<SkuRow>();
    if (owner !== null) {
      const same = owner.product_id === input.productId && input.packQty !== null && owner.variant_key === variant.key;
      return same && owner.status === "ACTIVE" ? { match: "exact", skuId: owner.id }
        : { match: "ambiguous", reason: same ? "retired_variant" : "barcode_conflict", candidates: [owner.id] };
    }
  }

  if (input.packQty !== null) {
    const retired = rows.results.find((s) => s.status !== "ACTIVE" && s.variant_key === variant.key);
    if (retired) return { match: "ambiguous", reason: "retired_variant", candidates: [retired.id] };
    const exact = skus.find((s) => s.variant_key === variant.key);
    if (exact !== undefined) {
      // The same key under another barcode is conflicting evidence.
      if (input.barcode != null && exact.barcode !== null && exact.barcode !== input.barcode) {
        return { match: "ambiguous", reason: "barcode_conflict", candidates: [exact.id] };
      }
      return { match: "exact", skuId: exact.id };
    }
  }
  const candidates = skus.filter((s) => compatible(s, variant.attributes, input.packQty)).map((s) => s.id);
  if (input.packQty === null) return { match: "ambiguous", reason: "pack_unknown", candidates };
  if (candidates.length > 0) return { match: "ambiguous", reason: "attributes_incomplete", candidates };
  return { match: "none" };
}

// ------------------------------------------------------------------ shared write plumbing

export type CatalogDenial =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "invalid_request"
  | "paused"
  | "revoked"
  | "key_reused"
  | "conflict"
  | "duplicate"
  | "not_publishable";

type Denied = { outcome: CatalogDenial; id?: string };

function allowed(principal: Principal, action: string, type: "product" | "sku" | "offer", fields: readonly string[], key: string, expectedRevision?: number, now: Date = new Date()) {
  return authorize(principal, {
    action,
    resource: { type },
    fields,
    operationKey: key,
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
  }, now);
}

function lost(outcome: string): Denied {
  if (outcome === "revoked" || outcome === "paused" || outcome === "key_reused" || outcome === "conflict") return { outcome };
  return { outcome: "conflict" };
}

async function activeCategories(db: D1Database, slugs: readonly string[]): Promise<string[] | null> {
  const unique = [...new Set(slugs)];
  if (unique.length > CATALOG_LIMITS.categories || unique.some((s) => !CATEGORY_SLUG.test(s))) return null;
  const ids: string[] = [];
  for (const slug of unique.sort()) {
    const row = await db.prepare("SELECT id FROM categories WHERE slug = ? AND status = 'ACTIVE'").bind(slug).first<{ id: string }>();
    if (row === null) return null;
    ids.push(row.id);
  }
  return ids;
}

function normalTags(tags: readonly string[]): string[] | null {
  const out = [...new Set(tags.map((t) => normalizeValue(t).replace(/^#/, "")))];
  if (out.length > CATALOG_LIMITS.tags || out.some((t) => t.length === 0 || t.length > CATALOG_LIMITS.tagLength || /[\s#]/.test(t))) return null;
  return out.sort();
}

// The history row that rebuilds product_categories (migration 0009).
function categorySet(productId: string, revision: number, categoryIds: string, actor: string, now: Date): DependentInsert {
  return {
    table: "product_category_sets",
    values: { product_id: productId, product_revision: revision, category_ids: categoryIds, set_by: actor, set_at: iso(now) },
  };
}

const text = (v: string | undefined, max: number) => v === undefined || (v.trim().length > 0 && v.length <= max);

// ------------------------------------------------------------------ products

export interface ProductInput {
  key: string;
  slug: string;
  titleTj: string;
  titleRu: string;
  descriptionTj?: string;
  descriptionRu?: string;
  scope: ProductScope;
  categories: readonly string[];
  tags?: readonly string[];
  now?: Date;
}

export type ProductResult = { outcome: "applied" | "replayed"; productId: string } | Denied;

const PRODUCT_FIELDS = (i: ProductInput) =>
  ["slug", "title_tj", "title_ru", "scope", "categories", ...(i.descriptionTj === undefined ? [] : ["description_tj"]), ...(i.descriptionRu === undefined ? [] : ["description_ru"]), ...(i.tags === undefined ? [] : ["tags"])];

// Creates a draft product. The owner or an agent with catalog.prepare may do
// this after checking the catalog (S06.01e); only the owner publishes.
export async function createProduct(db: D1Database, principal: Principal, input: ProductInput): Promise<ProductResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "product.create", "product", PRODUCT_FIELDS(input), input.key, undefined, now);
  if (!decision.allow) return { outcome: decision.code };
  const tags = normalTags(input.tags ?? []);
  const categoryIds = await activeCategories(db, input.categories);
  if (
    !SLUG.test(input.slug) ||
    input.slug.length > 80 ||
    !text(input.titleTj, 160) ||
    !text(input.titleRu, 160) ||
    !text(input.descriptionTj, 4000) ||
    !text(input.descriptionRu, 4000) ||
    !(PRODUCT_SCOPES as readonly string[]).includes(input.scope) ||
    tags === null ||
    categoryIds === null ||
    // An educational product sits in at least one public category; a Custom
    // exception item sits in none.
    (input.scope === "educational") !== (categoryIds.length > 0)
  ) {
    return { outcome: "invalid_request" };
  }
  const body = {
    slug: input.slug,
    title_tj: input.titleTj.trim(),
    title_ru: input.titleRu.trim(),
    description_tj: input.descriptionTj?.trim() ?? null,
    description_ru: input.descriptionRu?.trim() ?? null,
    scope: input.scope,
    category_ids: JSON.stringify(categoryIds),
    tags: JSON.stringify(tags),
  };
  const hash = await payloadHash("product.create", "-", body);
  const id = newId("prd");
  const actor = actorLabel(principal);
  const operation = { key: input.key, actor, action: "product.create", payloadHash: hash };
  const writeDraft = async (): Promise<ProductResult> => {
    const r = await runCreate(db, {
      table: "products",
      id,
      operation,
      credentialId: principal.credentialId,
      pauseScopes: pauseScopesFor(decision.rule, principal),
      values: { ...body, status: "DRAFT", created_by: actor, created_at: iso(now), updated_at: iso(now) },
      resourceType: "product",
      audit: { scope: input.scope },
      rows: [categorySet(id, 1, body.category_ids, actor, now)],
    });
    return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, productId: r.id } : lost(r.outcome);
  };
  try {
    return await writeDraft();
  } catch (err) {
    if (/UNIQUE constraint failed: products\.slug/.test(String(err))) {
      // The product row is inserted before the journal row in the same batch.
      // An identical concurrent retry can therefore hit slug uniqueness first.
      // Let the same guard resolve the committed journal (actor/action/body), not the slug.
      if ((await journalEntry(db, input.key)) !== null) return writeDraft();
      const taken = await db.prepare("SELECT id FROM products WHERE slug = ?").bind(input.slug).first<{ id: string }>();
      return { outcome: "duplicate", ...(taken ? { id: taken.id } : {}) };
    }
    throw err;
  }
}

interface ProductRow {
  id: string;
  scope: ProductScope;
  status: string;
  category_ids: string;
  revision: number;
}

async function loadProduct(db: D1Database, id: string): Promise<ProductRow | null> {
  if (!ID.product.test(id)) return null;
  return db.prepare("SELECT id, scope, status, category_ids, revision FROM products WHERE id = ?").bind(id).first<ProductRow>();
}

export type UpdateResult = { outcome: "applied" | "replayed"; revision: number } | Denied;

export interface CategoriesInput {
  key: string;
  productId: string;
  expectedRevision: number;
  categories: readonly string[];
  now?: Date;
}

// Owner only. A published product keeps at least one active category.
export async function setProductCategories(db: D1Database, principal: Principal, input: CategoriesInput): Promise<UpdateResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "product.set_categories", "product", ["categories"], input.key, input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code };
  const product = await loadProduct(db, input.productId);
  if (product === null) return { outcome: "not_found" };
  const ids = await activeCategories(db, input.categories);
  if (ids === null || (product.scope === "custom" && ids.length > 0)) return { outcome: "invalid_request" };
  const hash = await payloadHash("product.set_categories", product.id, { category_ids: ids, expected_revision: input.expectedRevision });
  if (product.scope === "educational" && ids.length === 0 && product.status === "PUBLISHED") {
    const prior = await journalEntry(db, input.key);
    if (prior === null) return { outcome: "not_publishable" };
  }
  const r = await runUpdate(db, {
    table: "products",
    id: product.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor: actorLabel(principal), action: "product.set_categories", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    ...(ids.length === 0 ? { conditions: [{ column: "status", op: "<>" as const, value: "PUBLISHED" }] } : {}),
    set: { category_ids: JSON.stringify(ids), updated_at: iso(now) },
    resourceType: "product",
    audit: { count: ids.length },
    rows: [categorySet(product.id, input.expectedRevision + 1, JSON.stringify(ids), actorLabel(principal), now)],
  });
  return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, revision: r.revision } : lost(r.outcome);
}

export interface EditTextInput {
  key: string;
  productId: string;
  expectedRevision: number;
  titleTj: string;
  titleRu: string;
  descriptionTj: string | null;
  descriptionRu: string | null;
  categories: readonly string[];
  // Left out: the tags stay as they are.
  tags?: readonly string[];
  now?: Date;
}

// The owner or an agent with the routine-work right; the previous text stays
// in catalog_revisions. The slug and the public address stay as they are. A published
// product must still pass the text rules it was published under.
export async function editProductText(db: D1Database, principal: Principal, input: EditTextInput): Promise<UpdateResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "product.edit_text", "product",
    ["title_tj", "title_ru", "description_tj", "description_ru", "categories", ...(input.tags === undefined ? [] : ["tags"])],
    input.key, input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code };
  if (!ID.product.test(input.productId)) return { outcome: "not_found" };
  const product = await db
    .prepare("SELECT id, scope, status, tags, title_tj, title_ru, description_tj, description_ru, category_ids FROM products WHERE id = ?")
    .bind(input.productId)
    .first<{ id: string; scope: ProductScope; status: string; tags: string } & Record<"title_tj" | "title_ru" | "category_ids", string>
      & Record<"description_tj" | "description_ru", string | null>>();
  if (product === null) return { outcome: "not_found" };
  const ids = await activeCategories(db, input.categories);
  const tags = input.tags === undefined ? (JSON.parse(product.tags) as string[]) : normalTags(input.tags);
  if (ids === null || ids.length === 0 || tags === null || product.scope !== "educational" || !text(input.titleTj, 160) || !text(input.titleRu, 160) ||
      !text(input.descriptionTj ?? undefined, 4000) || !text(input.descriptionRu ?? undefined, 4000)) return { outcome: "invalid_request" };
  const before = {
    title_tj: product.title_tj, title_ru: product.title_ru,
    description_tj: product.description_tj, description_ru: product.description_ru, category_ids: product.category_ids,
    ...(input.tags === undefined ? {} : { tags: product.tags }),
  };
  const after: typeof before = {
    title_tj: input.titleTj.trim(), title_ru: input.titleRu.trim(),
    description_tj: input.descriptionTj?.trim() ?? null, description_ru: input.descriptionRu?.trim() ?? null,
    category_ids: JSON.stringify(ids),
    ...(input.tags === undefined ? {} : { tags: JSON.stringify(tags) }),
  };
  const hash = await payloadHash("product.edit_text", product.id, { ...after, expected_revision: input.expectedRevision });
  if (product.status === "PUBLISHED" && (await journalEntry(db, input.key)) === null && listingTextProblems({
    titleTj: after.title_tj, titleRu: after.title_ru, descriptionTj: after.description_tj, descriptionRu: after.description_ru,
    extra: tags,
  }).length > 0) return { outcome: "not_publishable" };
  const changed = (Object.keys(after) as (keyof typeof after)[]).filter((name) => before[name] !== after[name]);
  const actor = actorLabel(principal);
  const revision = input.expectedRevision + 1;
  const last = await db
    .prepare("SELECT COALESCE(MAX(material_revision), 0) AS n FROM catalog_revisions WHERE entity_type = 'product' AND entity_id = ?")
    .bind(product.id)
    .first<{ n: number }>();
  const r = await runUpdate(db, {
    table: "products",
    id: product.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "product.edit_text", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    // The text was checked against this status.
    conditions: [{ column: "status", op: "=", value: product.status }],
    set: { ...after, updated_at: iso(now) },
    resourceType: "product",
    audit: { changed: changed.length },
    rows: [
      ...(changed.includes("category_ids") ? [categorySet(product.id, revision, after.category_ids, actor, now)] : []),
      ...(changed.length === 0 ? [] : [{
        table: "catalog_revisions",
        values: {
          entity_type: "product", entity_id: product.id, material_revision: (last?.n ?? 0) + 1, row_revision: revision, kind: "change",
          changed_fields: JSON.stringify(changed), before_values: JSON.stringify(before), after_values: JSON.stringify(after),
          restored_from: null, reason: null, evidence_ref: null, actor, operation_key: input.key, created_at: iso(now),
        },
      }]),
    ],
  });
  return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, revision: r.revision } : lost(r.outcome);
}

export interface PublishInput {
  key: string;
  productId: string;
  expectedRevision: number;
  now?: Date;
}

// Why a product cannot be listed publicly, or null when it can.
export async function publishProblem(db: D1Database, productId: string): Promise<"not_found" | "custom_scope" | "no_category" | "no_sku" | null> {
  const product = await loadProduct(db, productId);
  if (product === null) return "not_found";
  if (product.scope !== "educational") return "custom_scope";
  const category = await db
    .prepare("SELECT 1 AS x FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ? AND c.status = 'ACTIVE' LIMIT 1")
    .bind(productId)
    .first();
  if (category === null) return "no_category";
  const sku = await db.prepare("SELECT 1 AS x FROM skus WHERE product_id = ? AND status = 'ACTIVE' LIMIT 1").bind(productId).first();
  if (sku === null) return "no_sku";
  return null;
}

async function setStatus(db: D1Database, principal: Principal, input: PublishInput, action: "product.publish" | "product.unpublish"): Promise<UpdateResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, action, "product", [], input.key, input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code };
  const product = await loadProduct(db, input.productId);
  if (product === null) return { outcome: "not_found" };
  const hash = await payloadHash(action, product.id, { expected_revision: input.expectedRevision });
  const fresh = (await journalEntry(db, input.key)) === null;
  if (action === "product.publish" && fresh && (await publishProblem(db, product.id)) !== null) return { outcome: "not_publishable" };
  const r = await runUpdate(db, {
    table: "products",
    id: product.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor: actorLabel(principal), action, payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    conditions: action === "product.publish" ? [{ column: "scope", op: "=", value: "educational" }] : [],
    set: { status: action === "product.publish" ? "PUBLISHED" : "UNPUBLISHED", updated_at: iso(now) },
    resourceType: "product",
    audit: {},
  });
  return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, revision: r.revision } : lost(r.outcome);
}

export const publishProduct = (db: D1Database, principal: Principal, input: PublishInput) => setStatus(db, principal, input, "product.publish");
export const unpublishProduct = (db: D1Database, principal: Principal, input: PublishInput) => setStatus(db, principal, input, "product.unpublish");

// ------------------------------------------------------------------ SKUs

export interface SkuInput {
  key: string;
  productId: string;
  attributes: VariantAttributes;
  packQty: number | null;
  barcode?: string;
  weightG?: number;
  now?: Date;
}

export type SkuResult =
  | { outcome: "matched"; skuId: string }
  | { outcome: "created" | "replayed"; skuId: string }
  | { outcome: "needs_review"; reason: "pack_unknown" | "attributes_incomplete" | "barcode_conflict" | "retired_variant"; candidates: string[] }
  | Denied;

const SKU_FIELDS = (i: SkuInput) => ["product_id", "attributes", "pack_qty", ...(i.barcode === undefined ? [] : ["barcode"]), ...(i.weightG === undefined ? [] : ["weight_g"])];

// Resolves a source's exact variant to a SKU: reuses an exact match, creates
// a genuine new variant, or returns the candidates for review and writes
// nothing (S06.01e). A retry with the same key returns the first answer.
export async function resolveSku(db: D1Database, principal: Principal, input: SkuInput): Promise<SkuResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "sku.resolve", "sku", SKU_FIELDS(input), input.key, undefined, now);
  if (!decision.allow) return { outcome: decision.code };
  if (input.weightG !== undefined && !(Number.isSafeInteger(input.weightG) && input.weightG >= 1 && input.weightG <= 100000)) {
    return { outcome: "invalid_request" };
  }
  const product = await loadProduct(db, input.productId);
  if (product === null) return { outcome: "not_found" };
  const actor = actorLabel(principal);
  const variant = normalizeVariant(input.attributes, input.packQty ?? 1);
  if (!variant.ok) return { outcome: "invalid_request" };
  const body = { product_id: product.id, variant_key: input.packQty === null ? null : variant.key, barcode: input.barcode ?? null, weight_g: input.weightG ?? null };
  const hash = await payloadHash("sku.resolve", product.id, body);
  const operation = { key: input.key, actor, action: "sku.resolve", payloadHash: hash };

  const prior = await journalEntry(db, input.key);
  if (prior !== null) {
    const same = prior.actor === actor && prior.action === "sku.resolve" && prior.payload_hash === hash && prior.resource_type === "skus";
    return same ? { outcome: "replayed", skuId: prior.resource_id } : { outcome: "key_reused" };
  }
  const match = await matchSku(db, { productId: product.id, attributes: input.attributes, packQty: input.packQty, barcode: input.barcode ?? null });
  if (match.match === "invalid") return { outcome: "invalid_request" };
  if (match.match === "exact") return { outcome: "matched", skuId: match.skuId };
  if (match.match === "ambiguous") return { outcome: "needs_review", reason: match.reason, candidates: match.candidates };
  if (input.packQty === null) return { outcome: "needs_review", reason: "pack_unknown", candidates: [] };

  try {
    const r = await runCreate(db, {
      table: "skus",
      id: newId("sku"),
      operation,
      credentialId: principal.credentialId,
      pauseScopes: pauseScopesFor(decision.rule, principal),
      values: {
        product_id: product.id,
        variant_key: variant.key,
        variant_attributes: JSON.stringify(variant.attributes),
        pack_qty: input.packQty,
        barcode: input.barcode ?? null,
        weight_g: input.weightG ?? null,
        status: "ACTIVE",
        created_by: actor,
        created_at: iso(now),
        updated_at: iso(now),
      },
      resourceType: "sku",
      audit: { pack_qty: input.packQty },
    });
    if (r.outcome === "applied") return { outcome: "created", skuId: r.id };
    if (r.outcome === "replayed") return { outcome: "replayed", skuId: r.id };
    return lost(r.outcome);
  } catch (err) {
    // Another source created the same exact variant first: reuse it.
    if (!/UNIQUE constraint failed: skus\./.test(String(err))) throw err;
    const again = await matchSku(db, { productId: product.id, attributes: input.attributes, packQty: input.packQty, barcode: input.barcode ?? null });
    if (again.match === "exact") return { outcome: "matched", skuId: again.skuId };
    if (again.match === "ambiguous") return { outcome: "needs_review", reason: again.reason, candidates: again.candidates };
    throw err;
  }
}

// Saves what buyers read in place of a variant's attribute values, null for
// the values themselves. The exact variant (its key, attributes and pack) is
// what orders and supplier sources point to and never changes here.
export async function editSkuNames(db: D1Database, principal: Principal, input: {
  key: string; skuId: string; expectedRevision: number; names: string | null; now?: Date;
}): Promise<UpdateResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "sku.edit_names", "sku", ["names"], input.key, input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code };
  const r = await runUpdate(db, {
    table: "skus",
    id: input.skuId,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor: actorLabel(principal), action: "sku.edit_names", payloadHash: await payloadHash("sku.edit_names", input.skuId, { names: input.names }) },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    conditions: [{ column: "status", op: "=", value: "ACTIVE" }],
    set: { variant_names: input.names, updated_at: iso(now) },
    resourceType: "sku",
    audit: { named: input.names === null ? 0 : 1 },
  });
  return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, revision: r.revision } : lost(r.outcome);
}

// ------------------------------------------------------------------ offers

export interface OfferInput {
  key: string;
  skuId: string;
  channel: Channel;
  now?: Date;
}

export type OfferResult = { outcome: "applied" | "replayed"; offerId: string } | Denied;

// Opens the SKU's offer on one channel as a draft with unknown price and
// availability. One offer per SKU and channel; channels never share facts.
export async function createOffer(db: D1Database, principal: Principal, input: OfferInput): Promise<OfferResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "offer.create", "offer", ["sku_id", "channel"], input.key, undefined, now);
  if (!decision.allow) return { outcome: decision.code };
  if (!(CHANNELS as readonly string[]).includes(input.channel) || !ID.sku.test(input.skuId)) return { outcome: "invalid_request" };
  const sku = await db.prepare("SELECT id, status FROM skus WHERE id = ?").bind(input.skuId).first<{ id: string; status: string }>();
  if (sku === null) return { outcome: "not_found" };
  const actor = actorLabel(principal);
  const hash = await payloadHash("offer.create", sku.id, { channel: input.channel });
  if ((await journalEntry(db, input.key)) === null) {
    if (sku.status !== "ACTIVE") return { outcome: "invalid_request" };
    const existing = await db.prepare("SELECT id FROM offers WHERE sku_id = ? AND channel = ?").bind(sku.id, input.channel).first<{ id: string }>();
    if (existing !== null) return { outcome: "duplicate", id: existing.id };
  }
  try {
    const r = await runCreate(db, {
      table: "offers",
      id: newId("ofr"),
      operation: { key: input.key, actor, action: "offer.create", payloadHash: hash },
      credentialId: principal.credentialId,
      pauseScopes: pauseScopesFor(decision.rule, principal),
      values: { sku_id: sku.id, channel: input.channel, status: "DRAFT", availability_state: "unknown", created_by: actor, created_at: iso(now), updated_at: iso(now) },
      resourceType: "offer",
      audit: { channel: input.channel },
    });
    return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, offerId: r.id } : lost(r.outcome);
  } catch (err) {
    if (!/UNIQUE constraint failed: offers\./.test(String(err))) throw err;
    const existing = await db.prepare("SELECT id FROM offers WHERE sku_id = ? AND channel = ?").bind(sku.id, input.channel).first<{ id: string }>();
    return { outcome: "duplicate", ...(existing ? { id: existing.id } : {}) };
  }
}
