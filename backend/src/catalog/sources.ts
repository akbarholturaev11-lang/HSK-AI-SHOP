// Step 4.2. Supplier sources on exact variants, and material revisions
// (PLAN S06.01b, S06.01d; migration 0010_catalog_sources.sql).
//
//   - A SKU may have several independent supplier listings. Each keeps its
//     own identity, link, origin, terms and evidence time. Attaching checks
//     the listing's exact variant against the SKU: a different pack or a
//     conflicting attribute is refused and nothing is written, so a pack is
//     never substituted silently and no duplicate SKU is made.
//   - A material change (link, origin, price, currency, MOQ, availability,
//     quantity, weight, dimensions, quality notes, verification or status)
//     writes an immutable catalog_revisions row with actor, time, reason,
//     changed fields, before and after values and evidence. A poll that finds
//     the same terms only refreshes observed_at, expires_at and the evidence
//     reference; it writes no material revision.
//   - Restore copies an older revision's terms into a new revision. The
//     restored source is unverified until a fresh observation confirms it,
//     so an old price cannot go live while the listing has moved on. Older
//     revision rows never change.
// Every write goes through the operations layer with an operation key, and
// each function checks the policy itself.
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import { journalEntry, type DependentInsert, type SqlValue } from "../db";
import { assertEvidenceUsable } from "../evidence/store";
import { runCreate, runUpdate } from "../operations";
import { normalizeVariant, type CatalogDenial, type VariantAttributes } from "./index";

export const AVAILABILITY = ["unknown", "in_stock", "out_of_stock"] as const;
export type Availability = (typeof AVAILABILITY)[number];

export const PRICE_BASIS = ["normal_payable", "listing_minimum", "discounted_only", "reference_unverified"] as const;
export type SourcePriceBasis = (typeof PRICE_BASIS)[number];

export const SOURCE_LIMITS = {
  refLength: 128,
  urlLength: 2048,
  regionLength: 64,
  notesLength: 500,
  reasonLength: 200,
  // Freshness threshold is OPEN for G1; these are the defaults until then.
  defaultTtlMs: 72 * 60 * 60 * 1000,
  maxTtlMs: 30 * 24 * 60 * 60 * 1000,
  clockSkewMs: 5 * 60 * 1000,
} as const;

// Columns whose change is a material revision. Everything else on the row is
// identity (never changes), freshness (observed_at, expires_at, evidence_ref),
// or transient promo state (temporary_coupon_price_minor, S06.04a).
export const MATERIAL_COLUMNS = [
  "verified_url",
  "origin_country",
  "origin_region",
  "verification_state",
  "status",
  "source_price_minor",
  "price_basis",
  "currency",
  "moq",
  "availability_state",
  "source_qty",
  "weight_g",
  "dimensions",
  "quality_notes",
] as const;
type MaterialColumn = (typeof MATERIAL_COLUMNS)[number];
type Material = Record<MaterialColumn, SqlValue>;

const PROVIDER = /^[a-z0-9-]{2,32}$/;
const COUNTRY = /^[A-Z]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
// True when a string holds a control character (U+0000–U+001F, U+007F).
const hasControl = (v: string) => [...v].some((ch) => { const c = ch.charCodeAt(0); return c < 0x20 || c === 0x7f; });
const ID = { sku: /^sku_[A-Za-z0-9_-]{22}$/, source: /^src_[A-Za-z0-9_-]{22}$/ };
const EVIDENCE_KINDS = ["listing_capture", "supplier_document"] as const;

const iso = (d: Date) => d.toISOString();

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
const newSourceId = () => `src_${base64url(crypto.getRandomValues(new Uint8Array(16)))}`;

export type SourceDenial = CatalogDenial | "variant_mismatch" | "source_taken" | "stale_observation";
type Denied = { outcome: SourceDenial; id?: string };

function lost(outcome: string): Denied {
  if (outcome === "revoked" || outcome === "paused" || outcome === "key_reused" || outcome === "conflict") return { outcome };
  return { outcome: "conflict" };
}

function allowed(principal: Principal, action: string, fields: readonly string[], key: string, expectedRevision: number | undefined, now: Date) {
  return authorize(
    principal,
    { action, resource: { type: "source" }, fields, operationKey: key, ...(expectedRevision === undefined ? {} : { expectedRevision }) },
    now,
  );
}

// ------------------------------------------------------------------ terms

export interface Dimensions {
  l_mm: number;
  w_mm: number;
  h_mm: number;
}

// The listing's terms as observed. Anything not given is unknown (null),
// never zero.
export interface SourceTerms {
  verifiedUrl: string;
  originCountry: string;
  originRegion?: string | null;
  priceMinor?: number | null;
  priceBasis?: SourcePriceBasis;
  // Transient coupon/promo price seen alongside the normal price. Stored for
  // visibility only: never used for costing and never bumps material_revision.
  temporaryCouponPriceMinor?: number | null;
  currency?: string | null;
  moq?: number | null;
  availability?: Availability;
  qty?: number | null;
  weightG?: number | null;
  dimensions?: Dimensions | null;
  qualityNotes?: string | null;
}

const positive = (v: number | null | undefined, min = 1) => v === undefined || v === null || (Number.isSafeInteger(v) && v >= min);
const shortText = (v: string | null | undefined, max: number) => v === undefined || v === null || (v.trim().length > 0 && v.length <= max && !hasControl(v));

function httpsUrl(raw: string): string | null {
  if (raw.length > SOURCE_LIMITS.urlLength) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username !== "" || u.password !== "" || u.hostname === "") return null;
    return u.toString();
  } catch {
    return null;
  }
}

// Server-built material values, or null when a term is invalid.
function materialTerms(t: SourceTerms): Omit<Material, "verification_state" | "status"> | null {
  const url = httpsUrl(t.verifiedUrl);
  const availability = t.availability ?? "unknown";
  const priceBasis = t.priceBasis ?? "normal_payable";
  const qty = t.qty ?? null;
  const dims = t.dimensions ?? null;
  if (
    url === null ||
    !COUNTRY.test(t.originCountry) ||
    !shortText(t.originRegion, SOURCE_LIMITS.regionLength) ||
    !positive(t.priceMinor) ||
    !(PRICE_BASIS as readonly string[]).includes(priceBasis) ||
    !positive(t.temporaryCouponPriceMinor) ||
    !(t.currency === undefined || t.currency === null || CURRENCY.test(t.currency)) ||
    ((t.priceMinor ?? null) !== null && (t.currency ?? null) === null) ||
    !positive(t.moq) ||
    !(AVAILABILITY as readonly string[]).includes(availability) ||
    !positive(qty, 0) ||
    (availability === "unknown" && qty !== null) ||
    (availability === "out_of_stock" && qty !== null && qty !== 0) ||
    !positive(t.weightG) ||
    !(dims === null || [dims.l_mm, dims.w_mm, dims.h_mm].every((v) => Number.isSafeInteger(v) && v > 0)) ||
    !shortText(t.qualityNotes, SOURCE_LIMITS.notesLength)
  ) {
    return null;
  }
  return {
    verified_url: url,
    origin_country: t.originCountry,
    origin_region: t.originRegion?.trim() ?? null,
    source_price_minor: t.priceMinor ?? null,
    price_basis: priceBasis,
    currency: t.currency ?? null,
    moq: t.moq ?? null,
    availability_state: availability,
    source_qty: qty,
    weight_g: t.weightG ?? null,
    dimensions: dims === null ? null : JSON.stringify({ l_mm: dims.l_mm, w_mm: dims.w_mm, h_mm: dims.h_mm }),
    quality_notes: t.qualityNotes?.trim() ?? null,
  };
}

// When and from what evidence the terms were seen.
export interface Observation {
  evidenceRef: string;
  observedAt: Date;
  expiresAt?: Date;
}

function observationTimes(o: Observation, now: Date): { observedAt: string; expiresAt: string } | null {
  const seen = o.observedAt.getTime();
  const expires = o.expiresAt?.getTime() ?? seen + SOURCE_LIMITS.defaultTtlMs;
  if (!Number.isFinite(seen) || !Number.isFinite(expires)) return null;
  if (seen > now.getTime() + SOURCE_LIMITS.clockSkewMs) return null;
  if (expires <= seen || expires - seen > SOURCE_LIMITS.maxTtlMs || expires <= now.getTime()) return null;
  return { observedAt: iso(new Date(seen)), expiresAt: iso(new Date(expires)) };
}

function pick(row: Record<string, unknown>): Material {
  const out = {} as Material;
  for (const c of MATERIAL_COLUMNS) out[c] = (row[c] ?? null) as SqlValue;
  return out;
}

const changedColumns = (before: Material, after: Material) => MATERIAL_COLUMNS.filter((c) => before[c] !== after[c]);

interface RevisionRow {
  sourceId: string;
  materialRevision: number;
  rowRevision: number;
  kind: "create" | "change" | "restore" | "retire";
  changed: readonly string[];
  before: Material | null;
  after: Material;
  restoredFrom?: number;
  reason?: string | null;
  evidenceRef?: string | null;
  actor: string;
  key: string;
  now: Date;
}

function revisionRow(r: RevisionRow): DependentInsert {
  return {
    table: "catalog_revisions",
    values: {
      entity_type: "source",
      entity_id: r.sourceId,
      material_revision: r.materialRevision,
      row_revision: r.rowRevision,
      kind: r.kind,
      changed_fields: JSON.stringify(r.changed),
      before_values: r.before === null ? null : JSON.stringify(r.before),
      after_values: JSON.stringify(r.after),
      restored_from: r.restoredFrom ?? null,
      reason: r.reason ?? null,
      evidence_ref: r.evidenceRef ?? null,
      actor: r.actor,
      operation_key: r.key,
      created_at: iso(r.now),
    },
  };
}

interface SourceRow extends Record<string, unknown> {
  id: string;
  sku_id: string;
  variant_key: string;
  status: string;
  verification_state: string;
  observed_at: string | null;
  material_revision: number;
  revision: number;
}

async function loadSource(db: D1Database, id: string): Promise<SourceRow | null> {
  if (!ID.source.test(id)) return null;
  return db.prepare("SELECT * FROM supplier_sources WHERE id = ?").bind(id).first<SourceRow>();
}

// ------------------------------------------------------------------ attach

export interface AttachInput {
  key: string;
  skuId: string;
  provider: string;
  listingRef: string;
  exactVariantRef: string;
  // The listing's own variant, checked against the SKU.
  packQty: number;
  attributes: VariantAttributes;
  terms: SourceTerms;
  // Without an observation the source is attached unverified.
  observation?: Observation;
  now?: Date;
}

export type AttachResult = { outcome: "applied" | "replayed"; sourceId: string } | Denied;

const ATTACH_FIELDS = ["sku_id", "provider", "listing_ref", "exact_variant_ref", "attributes", "pack_qty", "terms", "evidence_ref", "observed_at", "expires_at"];

const ref = (v: string) => {
  const s = v.trim();
  return s.length > 0 && s.length <= SOURCE_LIMITS.refLength && !hasControl(s) ? s : null;
};

export async function attachSource(db: D1Database, principal: Principal, input: AttachInput): Promise<AttachResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "source.attach", ATTACH_FIELDS, input.key, undefined, now);
  if (!decision.allow) return { outcome: decision.code };
  const provider = input.provider.trim().toLowerCase();
  const listingRef = ref(input.listingRef);
  const variantRef = ref(input.exactVariantRef);
  const variant = normalizeVariant(input.attributes, input.packQty);
  const terms = materialTerms(input.terms);
  const times = input.observation === undefined ? null : observationTimes(input.observation, now);
  if (!PROVIDER.test(provider) || listingRef === null || variantRef === null || !variant.ok || terms === null || !ID.sku.test(input.skuId)) {
    return { outcome: "invalid_request" };
  }
  if (input.observation !== undefined && (times === null || !(await assertEvidenceUsable(db, principal, input.observation.evidenceRef, EVIDENCE_KINDS)))) {
    return { outcome: "invalid_request" };
  }
  const sku = await db.prepare("SELECT id, variant_key, status FROM skus WHERE id = ?").bind(input.skuId).first<{ id: string; variant_key: string; status: string }>();
  if (sku === null) return { outcome: "not_found" };
  const actor = actorLabel(principal);
  const evidenceRef = input.observation?.evidenceRef ?? null;
  const couponMinor = input.terms.temporaryCouponPriceMinor ?? null;
  const hash = await payloadHash("source.attach", sku.id, {
    provider,
    listing_ref: listingRef,
    exact_variant_ref: variantRef,
    variant_key: variant.key,
    terms,
    temporary_coupon_price_minor: couponMinor,
    evidence_ref: evidenceRef,
    observed_at: times?.observedAt ?? null,
    expires_at: times?.expiresAt ?? null,
  });
  const taken = async (): Promise<Denied> => {
    const row = await db
      .prepare("SELECT id, sku_id FROM supplier_sources WHERE provider = ? AND listing_ref = ? AND exact_variant_ref = ?")
      .bind(provider, listingRef, variantRef)
      .first<{ id: string; sku_id: string }>();
    if (row === null) return { outcome: "conflict" };
    return row.sku_id === sku.id ? { outcome: "duplicate", id: row.id } : { outcome: "source_taken" };
  };
  if ((await journalEntry(db, input.key)) === null) {
    if (sku.status !== "ACTIVE") return { outcome: "invalid_request" };
    // S06.01b: a listing for another pack or variant never joins this SKU.
    if (variant.key !== sku.variant_key) return { outcome: "variant_mismatch" };
    const existing = await taken();
    if (existing.outcome !== "conflict") return existing;
  }
  const after: Material = { ...terms, verification_state: times === null ? "UNVERIFIED" : "VERIFIED", status: "ACTIVE" };
  const id = newSourceId();
  try {
    const r = await runCreate(db, {
      table: "supplier_sources",
      id,
      operation: { key: input.key, actor, action: "source.attach", payloadHash: hash },
      credentialId: principal.credentialId,
      pauseScopes: pauseScopesFor(decision.rule, principal),
      values: {
        sku_id: sku.id,
        provider,
        listing_ref: listingRef,
        exact_variant_ref: variantRef,
        variant_key: sku.variant_key,
        ...after,
        temporary_coupon_price_minor: couponMinor,
        evidence_ref: evidenceRef,
        observed_at: times?.observedAt ?? null,
        expires_at: times?.expiresAt ?? null,
        material_revision: 1,
        created_by: actor,
        created_at: iso(now),
        updated_at: iso(now),
      },
      resourceType: "source",
      audit: { verified: times === null ? 0 : 1 },
      rows: [
        revisionRow({ sourceId: id, materialRevision: 1, rowRevision: 1, kind: "create", changed: MATERIAL_COLUMNS, before: null, after, evidenceRef, actor, key: input.key, now }),
      ],
    });
    return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, sourceId: r.id } : lost(r.outcome);
  } catch (err) {
    if (!/UNIQUE constraint failed: supplier_sources\./.test(String(err))) throw err;
    return taken();
  }
}

// ------------------------------------------------------------------ observe

export interface ObserveInput {
  key: string;
  sourceId: string;
  expectedRevision: number;
  // The listing's variant as seen now; it must still match the SKU exactly.
  packQty: number;
  attributes: VariantAttributes;
  // The full terms as seen now. A term left out is now unknown.
  terms: SourceTerms;
  observation: Observation;
  now?: Date;
}

export type ObserveResult =
  | { outcome: "applied" | "replayed"; revision: number; materialRevision: number; changed: number }
  | Denied;

const OBSERVE_FIELDS = ["attributes", "pack_qty", "terms", "evidence_ref", "observed_at", "expires_at"];

interface StoredObservation {
  material_revision: number;
  changed: number;
}

function readStored(raw: string | undefined): StoredObservation | null {
  if (raw === undefined) return null;
  const v = JSON.parse(raw) as Partial<StoredObservation>;
  return typeof v.material_revision === "number" && typeof v.changed === "number" ? { material_revision: v.material_revision, changed: v.changed } : null;
}

// Records a fresh look at a source. The same terms refresh freshness only;
// changed terms write one material revision.
export async function observeSource(db: D1Database, principal: Principal, input: ObserveInput): Promise<ObserveResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "source.observe", OBSERVE_FIELDS, input.key, input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code };
  const variant = normalizeVariant(input.attributes, input.packQty);
  const terms = materialTerms(input.terms);
  const times = observationTimes(input.observation, now);
  if (!variant.ok || terms === null || times === null) return { outcome: "invalid_request" };
  if (!(await assertEvidenceUsable(db, principal, input.observation.evidenceRef, EVIDENCE_KINDS))) return { outcome: "invalid_request" };
  const source = await loadSource(db, input.sourceId);
  if (source === null) return { outcome: "not_found" };
  const couponMinor = input.terms.temporaryCouponPriceMinor ?? null;
  const hash = await payloadHash("source.observe", source.id, {
    expected_revision: input.expectedRevision,
    variant_key: variant.key,
    terms,
    temporary_coupon_price_minor: couponMinor,
    evidence_ref: input.observation.evidenceRef,
    observed_at: times.observedAt,
    expires_at: times.expiresAt,
  });
  const before = pick(source);
  const after: Material = { ...terms, verification_state: "VERIFIED", status: "ACTIVE" };
  const changed = changedColumns(before, after);
  if ((await journalEntry(db, input.key)) === null) {
    if (source.revision !== input.expectedRevision) return { outcome: "conflict" };
    if (source.status !== "ACTIVE") return { outcome: "invalid_request" };
    if (variant.key !== source.variant_key) return { outcome: "variant_mismatch" };
    // An older look never overwrites a newer one.
    if (source.observed_at !== null && times.observedAt < source.observed_at) return { outcome: "stale_observation" };
  }
  const materialRevision = changed.length > 0 ? source.material_revision + 1 : source.material_revision;
  const actor = actorLabel(principal);
  const r = await runUpdate(db, {
    table: "supplier_sources",
    id: source.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "source.observe", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    conditions: [{ column: "status", op: "=", value: "ACTIVE" }],
    set: {
      ...(changed.length > 0 ? { ...after, material_revision: materialRevision } : {}),
      temporary_coupon_price_minor: couponMinor,
      evidence_ref: input.observation.evidenceRef,
      observed_at: times.observedAt,
      expires_at: times.expiresAt,
      updated_at: iso(now),
    },
    resourceType: "source",
    audit: { changed: changed.length },
    result: { material_revision: materialRevision, changed: changed.length },
    rows:
      changed.length > 0
        ? [
            revisionRow({
              sourceId: source.id,
              materialRevision,
              rowRevision: input.expectedRevision + 1,
              kind: "change",
              changed,
              before,
              after,
              evidenceRef: input.observation.evidenceRef,
              actor,
              key: input.key,
              now,
            }),
          ]
        : [],
  });
  if (r.outcome !== "applied" && r.outcome !== "replayed") return lost(r.outcome);
  const stored = readStored(r.result);
  return { outcome: r.outcome, revision: r.revision, materialRevision: stored?.material_revision ?? materialRevision, changed: stored?.changed ?? changed.length };
}

// ------------------------------------------------------------------ retire and restore

export interface RetireInput {
  key: string;
  sourceId: string;
  expectedRevision: number;
  reason: string;
  now?: Date;
}

export type RevisionResult = { outcome: "applied" | "replayed"; revision: number } | Denied;

// Takes a source out of use, e.g. when the listing's pack changed. The owner
// or an agent with catalog.prepare may retire; only the owner restores.
export async function retireSource(db: D1Database, principal: Principal, input: RetireInput): Promise<RevisionResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "source.retire", ["reason"], input.key, input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code };
  if (!shortText(input.reason, SOURCE_LIMITS.reasonLength)) return { outcome: "invalid_request" };
  const reason = input.reason.trim();
  const source = await loadSource(db, input.sourceId);
  if (source === null) return { outcome: "not_found" };
  const hash = await payloadHash("source.retire", source.id, { expected_revision: input.expectedRevision, reason });
  if ((await journalEntry(db, input.key)) === null) {
    if (source.revision !== input.expectedRevision) return { outcome: "conflict" };
    if (source.status !== "ACTIVE") return { outcome: "invalid_request" };
  }
  const before = pick(source);
  const after: Material = { ...before, status: "RETIRED" };
  const actor = actorLabel(principal);
  const r = await runUpdate(db, {
    table: "supplier_sources",
    id: source.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "source.retire", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    conditions: [{ column: "status", op: "=", value: "ACTIVE" }],
    set: { status: "RETIRED", material_revision: source.material_revision + 1, updated_at: iso(now) },
    resourceType: "source",
    audit: {},
    rows: [
      revisionRow({
        sourceId: source.id,
        materialRevision: source.material_revision + 1,
        rowRevision: input.expectedRevision + 1,
        kind: "retire",
        changed: ["status"],
        before,
        after,
        reason,
        actor,
        key: input.key,
        now,
      }),
    ],
  });
  return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, revision: r.revision } : lost(r.outcome);
}

export interface RestoreInput {
  key: string;
  sourceId: string;
  expectedRevision: number;
  // The material revision whose terms come back.
  toMaterialRevision: number;
  reason: string;
  now?: Date;
}

// Owner only. Copies an older revision's terms into a new revision. The
// source comes back unverified: it is not usable until a fresh observation
// with matching variant and current evidence confirms it.
export async function restoreSourceRevision(db: D1Database, principal: Principal, input: RestoreInput): Promise<RevisionResult> {
  const now = input.now ?? new Date();
  const decision = allowed(principal, "source.restore", ["material_revision", "reason"], input.key, input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code };
  if (!shortText(input.reason, SOURCE_LIMITS.reasonLength) || !Number.isSafeInteger(input.toMaterialRevision) || input.toMaterialRevision < 1) {
    return { outcome: "invalid_request" };
  }
  const reason = input.reason.trim();
  const source = await loadSource(db, input.sourceId);
  if (source === null) return { outcome: "not_found" };
  const target = await db
    .prepare("SELECT after_values FROM catalog_revisions WHERE entity_type = 'source' AND entity_id = ? AND material_revision = ?")
    .bind(source.id, input.toMaterialRevision)
    .first<{ after_values: string }>();
  const hash = await payloadHash("source.restore", source.id, { expected_revision: input.expectedRevision, to: input.toMaterialRevision, reason });
  const before = pick(source);
  const after: Material = target === null ? before : { ...pick(JSON.parse(target.after_values) as Record<string, unknown>), verification_state: "UNVERIFIED" };
  const changed = changedColumns(before, after);
  if ((await journalEntry(db, input.key)) === null) {
    if (target === null || input.toMaterialRevision >= source.material_revision) return { outcome: "invalid_request" };
    if (source.revision !== input.expectedRevision) return { outcome: "conflict" };
    if (changed.length === 0) return { outcome: "invalid_request" };
  }
  const actor = actorLabel(principal);
  const r = await runUpdate(db, {
    table: "supplier_sources",
    id: source.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "source.restore", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    set: { ...after, material_revision: source.material_revision + 1, updated_at: iso(now) },
    resourceType: "source",
    audit: { to_revision: input.toMaterialRevision },
    rows: [
      revisionRow({
        sourceId: source.id,
        materialRevision: source.material_revision + 1,
        rowRevision: input.expectedRevision + 1,
        kind: "restore",
        changed,
        before,
        after,
        restoredFrom: input.toMaterialRevision,
        reason,
        actor,
        key: input.key,
        now,
      }),
    ],
  });
  return r.outcome === "applied" || r.outcome === "replayed" ? { outcome: r.outcome, revision: r.revision } : lost(r.outcome);
}

// ------------------------------------------------------------------ reads

export interface SourceView {
  id: string;
  skuId: string;
  provider: string;
  listingRef: string;
  exactVariantRef: string;
  status: string;
  verificationState: string;
  priceMinor: number | null;
  currency: string | null;
  moq: number | null;
  availability: Availability;
  qty: number | null;
  observedAt: string | null;
  expiresAt: string | null;
  materialRevision: number;
  revision: number;
  monitorIntervalHours: 12 | 24 | null;
  // Verified, active and not yet expired. A stale source is never "current".
  usable: boolean;
}

// Internal read for the catalog service; routes that expose it check access.
export async function listSources(db: D1Database, skuId: string, now: Date = new Date()): Promise<SourceView[]> {
  const rows = (await db.prepare("SELECT * FROM supplier_sources WHERE sku_id = ? ORDER BY created_at, id").bind(skuId).all<Record<string, unknown>>()).results;
  return rows.map((r) => sourceView(r, now));
}

export function sourceView(r: Record<string, unknown>, now: Date): SourceView {
  const expiresAt = (r.expires_at as string | null) ?? null;
  return {
    id: String(r.id),
    skuId: String(r.sku_id),
    provider: String(r.provider),
    listingRef: String(r.listing_ref),
    exactVariantRef: String(r.exact_variant_ref),
    status: String(r.status),
    verificationState: String(r.verification_state),
    priceMinor: (r.source_price_minor as number | null) ?? null,
    currency: (r.currency as string | null) ?? null,
    moq: (r.moq as number | null) ?? null,
    availability: r.availability_state as Availability,
    qty: (r.source_qty as number | null) ?? null,
    observedAt: (r.observed_at as string | null) ?? null,
    expiresAt,
    materialRevision: Number(r.material_revision),
    revision: Number(r.revision),
    monitorIntervalHours: r.monitor_interval_hours === 12 || r.monitor_interval_hours === 24 ? r.monitor_interval_hours : null,
    usable: r.status === "ACTIVE" && r.verification_state === "VERIFIED" && expiresAt !== null && expiresAt > iso(now),
  };
}

// One source with the link and exact variant a fresh look must match. Routes
// that expose it check access.
export async function readSource(db: D1Database, id: string, now: Date = new Date()) {
  const source = await loadSource(db, id);
  if (source === null) return null;
  const sku = await db.prepare("SELECT product_id, pack_qty, variant_attributes FROM skus WHERE id = ?").bind(source.sku_id)
    .first<{ product_id: string; pack_qty: number; variant_attributes: string }>();
  if (sku === null) return null;
  return {
    id: source.id,
    sku_id: source.sku_id,
    product_id: sku.product_id,
    provider: String(source.provider),
    listing_ref: String(source.listing_ref),
    exact_variant_ref: String(source.exact_variant_ref),
    pack_qty: sku.pack_qty,
    attributes: JSON.parse(sku.variant_attributes) as Record<string, string>,
    status: source.status,
    verification_state: source.verification_state,
    terms: termsView(source),
    observed_at: source.observed_at,
    expires_at: (source.expires_at as string | null) ?? null,
    usable: source.status === "ACTIVE" && source.verification_state === "VERIFIED" && source.expires_at !== null && String(source.expires_at) > iso(now),
    monitor_interval_hours: (source.monitor_interval_hours as number | null) ?? null,
    revision: source.revision,
  };
}

// The same names a source observation takes, so it can be sent back edited.
function termsView(row: SourceRow) {
  const value = (column: string) => (row[column] as string | number | null) ?? null;
  return {
    verified_url: value("verified_url"),
    origin_country: value("origin_country"),
    origin_region: value("origin_region"),
    price_minor: value("source_price_minor"),
    price_basis: value("price_basis"),
    temporary_coupon_price_minor: value("temporary_coupon_price_minor"),
    currency: value("currency"),
    moq: value("moq"),
    availability: value("availability_state"),
    qty: value("source_qty"),
    weight_g: value("weight_g"),
    dimensions: row.dimensions === null || row.dimensions === undefined ? null : JSON.parse(String(row.dimensions)) as Dimensions,
    quality_notes: value("quality_notes"),
  };
}

export interface RevisionView {
  materialRevision: number;
  kind: string;
  changed: string[];
  before: Record<string, SqlValue> | null;
  after: Record<string, SqlValue>;
  restoredFrom: number | null;
  reason: string | null;
  actor: string;
  createdAt: string;
}

export async function sourceHistory(db: D1Database, sourceId: string): Promise<RevisionView[]> {
  const rows = (
    await db
      .prepare("SELECT * FROM catalog_revisions WHERE entity_type = 'source' AND entity_id = ? ORDER BY material_revision")
      .bind(sourceId)
      .all<Record<string, unknown>>()
  ).results;
  return rows.map((r) => ({
    materialRevision: Number(r.material_revision),
    kind: String(r.kind),
    changed: JSON.parse(String(r.changed_fields)) as string[],
    before: r.before_values === null ? null : (JSON.parse(String(r.before_values)) as Record<string, SqlValue>),
    after: JSON.parse(String(r.after_values)) as Record<string, SqlValue>,
    restoredFrom: (r.restored_from as number | null) ?? null,
    reason: (r.reason as string | null) ?? null,
    actor: String(r.actor),
    createdAt: String(r.created_at),
  }));
}
