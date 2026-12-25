// Step 5.1. A02.3 verified owner intake (PLAN S06.02a, S06.06).
//
// Rules enforced here:
//   - Explicit channel selection (laklak or china) is mandatory; channel is
//     never silently inferred from a URL or photo.
//   - Approved source domains are validated deterministically. The server
//     never scrapes, fetches external URLs, or auto-purchases.
//   - Reuses existing catalog search (products/skus/offers), durable agent
//     jobs (kind = "catalog.intake", target_kind = "intake"), private evidence
//     references (evidence_objects), exact SKU resolution (resolveSku), draft
//     offer creation (createOffer), and supplier source verification
//     (attachSource).
//   - Repeated submissions for the same source/variant update or flag the
//     same live job rather than creating duplicate drafts or SKUs; conflicting
//     channel selection flags channel_mismatch without mixing stock authority.
//   - Discounted listing floors or unverified reference prices hold costing
//     (blocker_code = "unsupported_costing") and request non-discounted
//     evidence; missing China supplier evidence returns copyable Chinese
//     search keywords so the owner can return a link or screenshot to complete
//     the same job.
import type {
  AvailabilityState,
  CatalogChannel,
  IntakeDraft,
  IntakeMissingField,
  IntakePriceBasis,
  IntakeSearchProduct,
} from "@hsk-ai-shop/shared";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { createOffer, matchSku, resolveSku, type CatalogDenial } from "../catalog";
import { attachSource } from "../catalog/sources";
import { digestToken } from "../auth/credentials";
import { journalEntry } from "../db";
import { assertEvidenceUsable } from "../evidence/store";
import {
  blockJob,
  claimJob,
  completeJob,
  createJob,
  expireLeases,
  loadJob,
  saveCheckpoint,
  takeOver,
  unblockJob,
  type JobRow,
  type JobState,
  type OutputInput,
} from "../jobs";

export const INTAKE_JOB_KIND = "catalog.intake";
const INTAKE_TARGET_KIND = "intake";
const EVIDENCE_KINDS = ["listing_capture", "supplier_document"] as const;
const PACK_MISMATCH = "pack_mismatch";
const JOB_ID = /^job_[A-Za-z0-9_-]{22}$/;
const PRODUCT_ID = /^prd_[A-Za-z0-9_-]{22}$/;

// Approved source domain suffixes per channel (matches apex + mobile/regional
// subdomains such as m.1688.com, m.tb.cn, h5.m.taobao.com, item.m.jd.com).
// RFC 2606 .example hosts are included for deterministic local verification.
const APPROVED_DOMAIN_SUFFIXES: ReadonlyArray<{
  suffix: string;
  channel: CatalogChannel;
  provider: string;
}> = [
  { suffix: "laklak.tj", channel: "laklak", provider: "laklak" },
  { suffix: "laklak.example", channel: "laklak", provider: "laklak" },
  { suffix: "1688.com", channel: "china", provider: "1688" },
  { suffix: "1688.example", channel: "china", provider: "1688" },
  { suffix: "supplier.example", channel: "china", provider: "1688" },
  { suffix: "taobao.com", channel: "china", provider: "taobao" },
  { suffix: "tb.cn", channel: "china", provider: "taobao" },
  { suffix: "tmall.com", channel: "china", provider: "tmall" },
  { suffix: "jd.com", channel: "china", provider: "jd" },
  { suffix: "jd.hk", channel: "china", provider: "jd" },
  { suffix: "pinduoduo.com", channel: "china", provider: "pinduoduo" },
  { suffix: "yangkeduo.com", channel: "china", provider: "pinduoduo" },
];

function matchApprovedDomain(host: string): { channel: CatalogChannel; provider: string } | undefined {
  for (const entry of APPROVED_DOMAIN_SUFFIXES) {
    if (host === entry.suffix || host.endsWith(`.${entry.suffix}`)) {
      return { channel: entry.channel, provider: entry.provider };
    }
  }
  return undefined;
}

const CATEGORY_KEYWORDS: Record<string, readonly string[]> = {
  writing: ["汉字字帖 田字格 练习本", "中文写字本"],
  memorization: ["HSK 汉语词汇卡片", "汉字闪卡"],
  books: ["HSK 标准教程 汉语教材", "中文学习书籍"],
  sets: ["汉语学习套装", "HSK 学习礼盒"],
};

export interface IntakeCheckpoint {
  channel: CatalogChannel | null;
  product_id: string | null;
  sku_id: string | null;
  offer_id: string | null;
  source_id: string | null;
  query: string | null;
  source_url: string | null;
  provider: string | null;
  listing_ref: string | null;
  exact_variant_ref: string | null;
  pack_qty: number | null;
  attributes: Record<string, string>;
  barcode: string | null;
  price_minor: number | null;
  currency: string | null;
  price_basis: IntakePriceBasis | null;
  cargo_cost_minor: number | null;
  availability_state: AvailabilityState;
  available_qty: number | null;
  evidence_ids: string[];
  missing_fields: IntakeMissingField[];
  chinese_keywords: string[];
  mismatch_warning: string | null;
  candidate_product_ids: string[];
  candidate_sku_ids: string[];
  observed_at: string | null;
}

export type IntakeDenial = CatalogDenial | "invalid_state";

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// One reference per operation key, so a retry after a lost answer finds the
// same job instead of failing on a new reference.
async function intakeRef(key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`intake:${key}`)));
  return `int_${base64url(digest.slice(0, 12))}`;
}

async function subKey(key: string, tag: string): Promise<string> {
  const direct = `${key}_${tag}`;
  if (direct.length <= 128) return direct;
  const h = (await digestToken(key)).slice(0, 32);
  return `in_${h}_${tag}`;
}

type DomainCheck =
  | { ok: true; url: string; domainChannel: CatalogChannel; inferredProvider: string }
  | { ok: false; reason: "invalid_url" | "unapproved_domain" };

export function validateApprovedUrl(raw: string): DomainCheck {
  if (raw.length === 0 || raw.length > 2048) return { ok: false, reason: "invalid_url" };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (u.protocol !== "https:" || u.username !== "" || u.password !== "" || u.hostname === "") {
    return { ok: false, reason: "invalid_url" };
  }
  const host = u.hostname.toLowerCase();
  const entry = matchApprovedDomain(host);
  if (entry === undefined) return { ok: false, reason: "unapproved_domain" };
  return { ok: true, url: u.toString(), domainChannel: entry.channel, inferredProvider: entry.provider };
}

function emptyCheckpoint(): IntakeCheckpoint {
  return {
    channel: null,
    product_id: null,
    sku_id: null,
    offer_id: null,
    source_id: null,
    query: null,
    source_url: null,
    provider: null,
    listing_ref: null,
    exact_variant_ref: null,
    pack_qty: null,
    attributes: {},
    barcode: null,
    price_minor: null,
    currency: null,
    price_basis: null,
    cargo_cost_minor: null,
    availability_state: "unknown",
    available_qty: null,
    evidence_ids: [],
    missing_fields: [],
    chinese_keywords: [],
    mismatch_warning: null,
    candidate_product_ids: [],
    candidate_sku_ids: [],
    observed_at: null,
  };
}

function parseCheckpoint(raw: string): IntakeCheckpoint {
  const base = emptyCheckpoint();
  try {
    const parsed = JSON.parse(raw) as Partial<IntakeCheckpoint>;
    return {
      ...base,
      ...parsed,
      attributes: parsed.attributes && typeof parsed.attributes === "object" ? parsed.attributes : {},
      evidence_ids: Array.isArray(parsed.evidence_ids) ? parsed.evidence_ids : [],
      missing_fields: Array.isArray(parsed.missing_fields) ? parsed.missing_fields : [],
      chinese_keywords: Array.isArray(parsed.chinese_keywords) ? parsed.chinese_keywords : [],
      candidate_product_ids: Array.isArray(parsed.candidate_product_ids) ? parsed.candidate_product_ids : [],
      candidate_sku_ids: Array.isArray(parsed.candidate_sku_ids) ? parsed.candidate_sku_ids : [],
    };
  } catch {
    return base;
  }
}

function toDraft(row: JobRow, cp: IntakeCheckpoint): IntakeDraft {
  return {
    job_id: row.id,
    state: row.state as JobState,
    revision: row.revision,
    channel: cp.channel,
    product_id: cp.product_id,
    sku_id: cp.sku_id,
    offer_id: cp.offer_id,
    source_id: cp.source_id,
    source_url: cp.source_url,
    provider: cp.provider,
    listing_ref: cp.listing_ref,
    exact_variant_ref: cp.exact_variant_ref,
    pack_qty: cp.pack_qty,
    attributes: cp.attributes,
    price_minor: cp.price_minor,
    currency: cp.currency,
    price_basis: cp.price_basis,
    cargo_cost_minor: cp.cargo_cost_minor,
    availability_state: cp.availability_state,
    available_qty: cp.available_qty,
    evidence_ids: cp.evidence_ids,
    missing_fields: cp.missing_fields,
    chinese_keywords: cp.chinese_keywords,
    blocker_code: row.blocker_code,
    mismatch_warning: cp.mismatch_warning,
    candidate_product_ids: cp.candidate_product_ids,
    candidate_sku_ids: cp.candidate_sku_ids,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function buildChineseKeywords(db: D1Database, cp: IntakeCheckpoint): Promise<string[]> {
  if (cp.channel !== "china") return [];
  const needSupplierHelp =
    cp.missing_fields.includes("source_url") ||
    cp.missing_fields.includes("evidence") ||
    cp.missing_fields.includes("non_discounted_price") ||
    cp.missing_fields.includes("source_identity");
  if (!needSupplierHelp) return [];

  const keywords = new Set<string>();
  if (cp.product_id !== null) {
    const prod = await db
      .prepare("SELECT title_tj, title_ru, tags FROM products WHERE id = ?")
      .bind(cp.product_id)
      .first<{ title_tj: string; title_ru: string; tags: string }>();
    const cats = (
      await db
        .prepare(
          "SELECT c.slug FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ? AND c.status = 'ACTIVE'",
        )
        .bind(cp.product_id)
        .all<{ slug: string }>()
    ).results;
    for (const c of cats) {
      for (const kw of CATEGORY_KEYWORDS[c.slug] ?? []) keywords.add(kw);
    }
    const combined = `${prod?.title_tj ?? ""} ${prod?.title_ru ?? ""} ${cp.query ?? ""}`;
    const hskMatch = combined.match(/HSK\s*[1-6]/gi);
    if (hskMatch !== null) {
      for (const m of hskMatch) keywords.add(`${m.toUpperCase().replace(/\s+/g, "")} 汉语学习`);
    }
  } else if (cp.query !== null) {
    const hskMatch = cp.query.match(/HSK\s*[1-6]/gi);
    if (hskMatch !== null) {
      for (const m of hskMatch) keywords.add(`${m.toUpperCase().replace(/\s+/g, "")} 汉语学习`);
    }
    if (/[\u4e00-\u9fff]/.test(cp.query)) keywords.add(cp.query.trim());
  }

  if (cp.pack_qty !== null) keywords.add(`${cp.pack_qty}本装 汉语学习`);
  for (const val of Object.values(cp.attributes)) {
    if (/[\u4e00-\u9fff]/.test(val) || /^[a-z0-9]{1,8}$/i.test(val)) keywords.add(`汉语 ${val}`);
  }
  if (keywords.size === 0) keywords.add("汉语学习 HSK 练习本 词卡");
  return [...keywords].slice(0, 6);
}

// ------------------------------------------------------------------ A02.3 catalog search

export type SearchIntakeResult =
  | { outcome: "ok"; products: IntakeSearchProduct[] }
  | { outcome: "unauthorized" | "forbidden" | "invalid_request" | "paused" };

export async function searchIntakeProducts(
  db: D1Database,
  principal: Principal,
  query: string | undefined,
  now: Date = new Date(),
): Promise<SearchIntakeResult> {
  const decision = authorize(principal, { action: "intake.read", resource: { type: "job" } }, now);
  if (!decision.allow) return { outcome: decision.code === "not_found" ? "forbidden" : decision.code };
  const q = (query ?? "").trim().toLowerCase();
  if (q.length > 160) return { outcome: "invalid_request" };

  const rows = (
    await db
      .prepare("SELECT id, slug, title_tj, title_ru, scope, status, tags FROM products ORDER BY updated_at DESC, id LIMIT 100")
      .all<{
        id: string;
        slug: string;
        title_tj: string;
        title_ru: string;
        scope: "educational" | "custom";
        status: "DRAFT" | "PUBLISHED" | "UNPUBLISHED";
        tags: string;
      }>()
  ).results;

  const matched =
    q.length === 0
      ? rows.slice(0, 20)
      : rows
          .filter((r) => `${r.slug} ${r.title_tj} ${r.title_ru} ${r.tags}`.toLowerCase().includes(q))
          .slice(0, 20);

  const out: IntakeSearchProduct[] = [];
  for (const p of matched) {
    const skuRows = (
      await db
        .prepare("SELECT id, variant_key, pack_qty FROM skus WHERE product_id = ? AND status = 'ACTIVE' ORDER BY pack_qty, variant_key")
        .bind(p.id)
        .all<{ id: string; variant_key: string; pack_qty: number }>()
    ).results;
    const skus: IntakeSearchProduct["skus"] = [];
    for (const s of skuRows) {
      const offerRows = (
        await db
          .prepare("SELECT channel FROM offers WHERE sku_id = ? ORDER BY channel")
          .bind(s.id)
          .all<{ channel: CatalogChannel }>()
      ).results;
      skus.push({
        id: s.id,
        variant_key: s.variant_key,
        pack_qty: s.pack_qty,
        channels: offerRows.map((o) => o.channel),
      });
    }
    out.push({
      id: p.id,
      slug: p.slug,
      title_tj: p.title_tj,
      title_ru: p.title_ru,
      scope: p.scope,
      status: p.status,
      skus,
    });
  }
  return { outcome: "ok", products: out };
}

// ------------------------------------------------------------------ list & read intake drafts

export type ListIntakeResult =
  | { outcome: "ok"; drafts: IntakeDraft[] }
  | { outcome: "unauthorized" | "forbidden" | "invalid_request" | "paused" };

export async function listIntakeDrafts(
  db: D1Database,
  principal: Principal,
  now: Date = new Date(),
): Promise<ListIntakeResult> {
  const decision = authorize(principal, { action: "intake.read", resource: { type: "job" } }, now);
  if (!decision.allow) return { outcome: decision.code === "not_found" ? "forbidden" : decision.code };
  const rows = (
    await db
      .prepare("SELECT * FROM agent_jobs WHERE kind = ? ORDER BY updated_at DESC, id LIMIT 50")
      .bind(INTAKE_JOB_KIND)
      .all<JobRow>()
  ).results;
  return { outcome: "ok", drafts: rows.map((r) => toDraft(r, parseCheckpoint(r.checkpoint))) };
}

export type GetIntakeResult =
  | { outcome: "ok"; draft: IntakeDraft }
  | { outcome: "unauthorized" | "forbidden" | "not_found" | "invalid_request" | "paused" };

export async function getIntakeDraft(
  db: D1Database,
  principal: Principal,
  jobId: string,
  now: Date = new Date(),
): Promise<GetIntakeResult> {
  const decision = authorize(principal, { action: "intake.read", resource: { type: "job" } }, now);
  if (!decision.allow) return { outcome: decision.code };
  if (!JOB_ID.test(jobId)) return { outcome: "not_found" };
  const row = await loadJob(db, jobId);
  if (row === null || row.kind !== INTAKE_JOB_KIND) return { outcome: "not_found" };
  return { outcome: "ok", draft: toDraft(row, parseCheckpoint(row.checkpoint)) };
}

// ------------------------------------------------------------------ submit & resume intake

export interface IntakeFieldsInput {
  channel?: CatalogChannel | null | undefined;
  productId?: string | null | undefined;
  query?: string | undefined;
  sourceUrl?: string | null | undefined;
  provider?: string | null | undefined;
  listingRef?: string | null | undefined;
  exactVariantRef?: string | null | undefined;
  packQty?: number | null | undefined;
  attributes?: Record<string, string> | undefined;
  barcode?: string | null | undefined;
  priceMinor?: number | null | undefined;
  currency?: string | null | undefined;
  priceBasis?: IntakePriceBasis | null | undefined;
  cargoCostMinor?: number | null | undefined;
  availabilityState?: AvailabilityState | undefined;
  availableQty?: number | null | undefined;
  evidenceIds?: readonly string[] | undefined;
  observedAt?: string | undefined;
}

export interface SubmitIntakeInput extends IntakeFieldsInput {
  key: string;
  now?: Date | undefined;
}

export interface ResumeIntakeInput extends IntakeFieldsInput {
  key: string;
  jobId: string;
  expectedRevision: number;
  now?: Date | undefined;
}

export type IntakeMutationResult =
  | { outcome: "created" | "updated" | "replayed"; draft: IntakeDraft }
  | { outcome: IntakeDenial };

function presentFields(i: IntakeFieldsInput): string[] {
  const f: string[] = [];
  if (i.channel !== undefined) f.push("channel");
  if (i.productId !== undefined) f.push("product_id");
  if (i.query !== undefined) f.push("query");
  if (i.sourceUrl !== undefined) f.push("source_url");
  if (i.provider !== undefined) f.push("provider");
  if (i.listingRef !== undefined) f.push("listing_ref");
  if (i.exactVariantRef !== undefined) f.push("exact_variant_ref");
  if (i.packQty !== undefined) f.push("pack_qty");
  if (i.attributes !== undefined) f.push("attributes");
  if (i.barcode !== undefined) f.push("barcode");
  if (i.priceMinor !== undefined) f.push("price_minor");
  if (i.currency !== undefined) f.push("currency");
  if (i.priceBasis !== undefined) f.push("price_basis");
  if (i.cargoCostMinor !== undefined) f.push("cargo_cost_minor");
  if (i.availabilityState !== undefined) f.push("availability_state");
  if (i.availableQty !== undefined) f.push("available_qty");
  if (i.evidenceIds !== undefined) f.push("evidence_ids");
  if (i.observedAt !== undefined) f.push("observed_at");
  return f;
}

async function findMatchingLiveJob(
  db: D1Database,
  sourceUrl: string | null,
  provider: string | null,
  listingRef: string | null,
  exactVariantRef: string | null,
): Promise<JobRow | null> {
  if (sourceUrl === null && !(provider !== null && listingRef !== null && exactVariantRef !== null)) return null;
  const rows = (
    await db
      .prepare(
        "SELECT * FROM agent_jobs WHERE kind = ? AND state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED') ORDER BY updated_at DESC",
      )
      .bind(INTAKE_JOB_KIND)
      .all<JobRow>()
  ).results;
  for (const row of rows) {
    const cp = parseCheckpoint(row.checkpoint);
    if (sourceUrl !== null && cp.source_url !== null && cp.source_url === sourceUrl) return row;
    if (
      provider !== null &&
      listingRef !== null &&
      exactVariantRef !== null &&
      cp.provider === provider &&
      cp.listing_ref === listingRef &&
      cp.exact_variant_ref === exactVariantRef
    ) {
      return row;
    }
  }
  return null;
}

function mergeCheckpoint(base: IntakeCheckpoint, input: IntakeFieldsInput, domainCheck: DomainCheck | null): IntakeCheckpoint {
  const mergedEvidence = [...new Set([...base.evidence_ids, ...(input.evidenceIds ?? [])])];
  const nextAvail = input.availabilityState ?? base.availability_state;
  const nextQty =
    input.availableQty !== undefined
      ? input.availableQty
      : nextAvail === "unknown"
        ? null
        : base.available_qty;
  const nextUrl =
    input.sourceUrl === undefined
      ? base.source_url
      : input.sourceUrl === null
        ? null
        : domainCheck?.ok
          ? domainCheck.url
          : input.sourceUrl.trim();
  const nextProvider =
    input.provider !== undefined
      ? input.provider?.trim().toLowerCase() ?? null
      : base.provider ?? (domainCheck?.ok ? domainCheck.inferredProvider : null);

  return {
    ...base,
    channel: input.channel === undefined ? base.channel : input.channel,
    product_id: input.productId === undefined ? base.product_id : input.productId,
    query: input.query === undefined ? base.query : input.query.trim(),
    source_url: nextUrl,
    provider: nextProvider,
    listing_ref: input.listingRef === undefined ? base.listing_ref : input.listingRef?.trim() ?? null,
    exact_variant_ref: input.exactVariantRef === undefined ? base.exact_variant_ref : input.exactVariantRef?.trim() ?? null,
    pack_qty: input.packQty === undefined ? base.pack_qty : input.packQty,
    attributes: input.attributes === undefined ? base.attributes : { ...base.attributes, ...input.attributes },
    barcode: input.barcode === undefined ? base.barcode : input.barcode,
    price_minor: input.priceMinor === undefined ? base.price_minor : input.priceMinor,
    currency: input.currency === undefined ? base.currency : input.currency,
    price_basis: input.priceBasis === undefined ? base.price_basis : input.priceBasis,
    cargo_cost_minor: input.cargoCostMinor === undefined ? base.cargo_cost_minor : input.cargoCostMinor,
    availability_state: nextAvail,
    available_qty: nextQty,
    evidence_ids: mergedEvidence,
    observed_at: input.observedAt === undefined ? base.observed_at : input.observedAt,
    mismatch_warning: null,
  };
}

// The same key and the same facts again, after a lost answer: the draft as it
// is now, with nothing written twice. Other facts under that key are refused.
async function repeated(
  db: D1Database,
  principal: Principal,
  input: IntakeFieldsInput & { key: string },
  domainCheck: DomainCheck | null,
  jobId?: string,
): Promise<IntakeMutationResult | null> {
  const prior = await journalEntry(db, await subKey(input.key, "cp"));
  if (prior === null) return null;
  const row = prior.actor === actorLabel(principal) && (jobId === undefined || prior.resource_id === jobId) ? await loadJob(db, prior.resource_id) : null;
  if (row === null || row.kind !== INTAKE_JOB_KIND) return { outcome: "key_reused" };
  const saved = parseCheckpoint(row.checkpoint);
  const again = mergeCheckpoint({ ...saved }, input, domainCheck);
  const same = JSON.stringify({ ...again, mismatch_warning: null }) === JSON.stringify({ ...saved, mismatch_warning: null });
  // Facts held for a pack or channel review were never written to the draft.
  return same || saved.mismatch_warning !== null ? { outcome: "replayed", draft: toDraft(row, saved) } : { outcome: "key_reused" };
}

function changesKnownPack(base: IntakeCheckpoint, input: IntakeFieldsInput): boolean {
  return base.pack_qty !== null && typeof input.packQty === "number" && input.packQty !== base.pack_qty;
}

function holdPackReview(base: IntakeCheckpoint): IntakeCheckpoint {
  // Do not mix the disputed submission's product, source or evidence with the prior draft.
  return { ...base, mismatch_warning: PACK_MISMATCH };
}

interface Evaluation {
  checkpoint: IntakeCheckpoint;
  blocker: string | null;
  ready: boolean;
}

async function evaluateIntake(
  db: D1Database,
  principal: Principal,
  cp: IntakeCheckpoint,
  priorChannelMismatch: boolean,
  now: Date,
): Promise<Evaluation> {
  const missing: IntakeMissingField[] = [];
  const packMismatch = cp.mismatch_warning === PACK_MISMATCH;
  let blocker: string | null = null;
  let mismatchWarning: string | null = packMismatch ? PACK_MISMATCH : priorChannelMismatch ? "channel_mismatch" : null;
  let candidateProducts = cp.candidate_product_ids;
  let candidateSkus = cp.candidate_sku_ids;

  if (cp.source_url !== null) {
    const domainCheck = validateApprovedUrl(cp.source_url);
    if (!domainCheck.ok) {
      blocker = "unapproved_domain";
    } else if (cp.channel !== null && domainCheck.domainChannel !== cp.channel) {
      if (!packMismatch) mismatchWarning = "channel_mismatch";
      blocker = "channel_mismatch";
    }
  }

  if (priorChannelMismatch) {
    blocker = "channel_mismatch";
  }

  if (cp.channel === null) {
    missing.push("channel");
    blocker ??= "missing_channel";
  }

  if (cp.product_id === null) {
    missing.push("product");
    if (cp.query !== null) {
      const search = await searchIntakeProducts(db, principal, cp.query, now);
      if (search.outcome === "ok") candidateProducts = search.products.map((p) => p.id);
    }
    blocker ??= "missing_product";
  } else {
    const match = await matchSku(db, {
      productId: cp.product_id,
      attributes: cp.attributes,
      packQty: cp.pack_qty,
      barcode: cp.barcode,
    });
    if (match.match === "ambiguous") {
      missing.push("pack_qty");
      candidateSkus = match.candidates;
      blocker ??= "ambiguous_pack";
    } else if (cp.pack_qty === null) {
      missing.push("pack_qty");
      blocker ??= "ambiguous_pack";
    } else {
      candidateSkus = [];
    }
  }

  if (packMismatch) {
    if (!missing.includes("pack_qty")) missing.push("pack_qty");
    blocker ??= "ambiguous_pack";
  }

  if (cp.price_basis === "discounted_floor" || cp.price_basis === "reference_unverified") {
    missing.push("non_discounted_price");
    blocker ??= "unsupported_costing";
  } else if (cp.price_minor === null || cp.price_basis !== "normal_payable") {
    missing.push("non_discounted_price");
  }

  if (cp.evidence_ids.length === 0) {
    missing.push("evidence");
    blocker ??= "missing_evidence";
  }

  if (cp.currency === null) missing.push("currency");
  if (cp.availability_state === "unknown") missing.push("availability");

  if (cp.channel === "china") {
    if (cp.source_url === null) missing.push("source_url");
    if (cp.provider === null || cp.listing_ref === null || cp.exact_variant_ref === null) {
      missing.push("source_identity");
    }
    if (cp.cargo_cost_minor === null) missing.push("cargo_cost");
  }

  if (blocker === null && missing.length > 0) {
    blocker = missing.includes("evidence") ? "missing_evidence" : "missing_fields";
  }

  const nextCp: IntakeCheckpoint = {
    ...cp,
    missing_fields: missing,
    mismatch_warning: mismatchWarning,
    candidate_product_ids: candidateProducts,
    candidate_sku_ids: candidateSkus,
  };
  nextCp.chinese_keywords = await buildChineseKeywords(db, nextCp);

  return {
    checkpoint: nextCp,
    blocker,
    ready: blocker === null && missing.length === 0,
  };
}

async function applyIntakeTransition(
  db: D1Database,
  principal: Principal,
  row: JobRow,
  key: string,
  evalResult: Evaluation,
  now: Date,
): Promise<{ ok: true; draft: IntakeDraft } | { ok: false; outcome: IntakeDenial }> {
  let current = row;
  const heldByCaller =
    current.state === "RUNNING" &&
    current.lease_owner_kind === principal.kind &&
    current.lease_owner_ref === principal.ref;
  if (!heldByCaller) {
    if (principal.kind === "owner") {
      const took = await takeOver(db, principal, {
        key: await subKey(key, "to"),
        jobId: current.id,
        expectedRevision: current.revision,
        now,
      });
      if (took.outcome !== "applied" && took.outcome !== "replayed") {
        return { ok: false, outcome: took.outcome === "conflict" ? "conflict" : "invalid_state" };
      }
    } else if (principal.kind === "agent") {
      if (current.state === "RUNNING" && current.lease_until !== null && current.lease_until <= now.toISOString()) {
        await expireLeases(db, now);
        const freed = await loadJob(db, current.id);
        if (freed === null) return { ok: false, outcome: "not_found" };
        current = freed;
      }
      if (current.state === "BLOCKED") {
        const unblocked = await unblockJob(db, principal, {
          key: await subKey(key, "ub"),
          jobId: current.id,
          expectedRevision: current.revision,
          now,
        });
        if (unblocked.outcome !== "applied" && unblocked.outcome !== "replayed") {
          return { ok: false, outcome: unblocked.outcome === "conflict" ? "conflict" : "invalid_state" };
        }
      }
      // This draft, not whatever else waits in the queue.
      const claimed = await claimJob(db, principal, { key: await subKey(key, "cl"), jobId: current.id, now });
      if (claimed.outcome !== "applied" && claimed.outcome !== "replayed") {
        return { ok: false, outcome: claimed.outcome === "paused" ? "paused" : "invalid_state" };
      }
    } else {
      return { ok: false, outcome: "forbidden" };
    }
    const reloaded = await loadJob(db, current.id);
    if (reloaded === null) return { ok: false, outcome: "not_found" };
    current = reloaded;
  }

  let cp = evalResult.checkpoint;

  const resolvedChannel = cp.channel;
  const resolvedProductId = cp.product_id;
  const resolvedPackQty = cp.pack_qty;
  if (evalResult.ready && resolvedChannel !== null && resolvedProductId !== null && resolvedPackQty !== null) {
    // 1. Resolve exact SKU (reuses existing exact match or creates one).
    const skuRes = await resolveSku(db, principal, {
      key: await subKey(key, "sk"),
      productId: resolvedProductId,
      attributes: cp.attributes,
      packQty: resolvedPackQty,
      ...(cp.barcode === null ? {} : { barcode: cp.barcode }),
      now,
    });
    if (skuRes.outcome === "needs_review") {
      cp = {
        ...cp,
        candidate_sku_ids: skuRes.candidates,
        missing_fields: [...new Set([...cp.missing_fields, "pack_qty" as const])],
      };
      evalResult = { checkpoint: cp, blocker: "ambiguous_pack", ready: false };
    } else if (skuRes.outcome === "matched" || skuRes.outcome === "created" || skuRes.outcome === "replayed") {
      cp = { ...cp, sku_id: skuRes.skuId };

      // 2. Ensure channel offer exists as DRAFT (never auto-publishes, never mutates LakLak stock).
      const offerRes = await createOffer(db, principal, {
        key: await subKey(key, "of"),
        skuId: skuRes.skuId,
        channel: resolvedChannel,
        now,
      });
      if (offerRes.outcome === "applied" || offerRes.outcome === "replayed") {
        cp = { ...cp, offer_id: offerRes.offerId };
      } else if (offerRes.outcome === "duplicate" && offerRes.id !== undefined) {
        cp = { ...cp, offer_id: offerRes.id };
      } else {
        return { ok: false, outcome: offerRes.outcome };
      }

      // 3. For China channel with approved source identity & evidence, attach verified supplier_source.
      if (
        resolvedChannel === "china" &&
        cp.source_url !== null &&
        cp.provider !== null &&
        cp.listing_ref !== null &&
        cp.exact_variant_ref !== null &&
        cp.evidence_ids[0] !== undefined
      ) {
        const observedDate = cp.observed_at !== null && Number.isFinite(Date.parse(cp.observed_at)) ? new Date(cp.observed_at) : now;
        const srcRes = await attachSource(db, principal, {
          key: await subKey(key, "sr"),
          skuId: skuRes.skuId,
          provider: cp.provider,
          listingRef: cp.listing_ref,
          exactVariantRef: cp.exact_variant_ref,
          packQty: resolvedPackQty,
          attributes: cp.attributes,
          terms: {
            verifiedUrl: cp.source_url,
            originCountry: "CN",
            priceMinor: cp.price_minor,
            currency: cp.currency,
            availability: cp.availability_state,
            qty: cp.available_qty,
          },
          observation: {
            evidenceRef: cp.evidence_ids[0],
            observedAt: observedDate,
          },
          now,
        });
        if (srcRes.outcome === "applied" || srcRes.outcome === "replayed") {
          cp = { ...cp, source_id: srcRes.sourceId };
        } else if (srcRes.outcome === "duplicate" && srcRes.id !== undefined) {
          cp = { ...cp, source_id: srcRes.id };
        } else if (srcRes.outcome === "variant_mismatch" || srcRes.outcome === "source_taken") {
          evalResult = { checkpoint: cp, blocker: "ambiguous_pack", ready: false };
        }
      }
    } else {
      return { ok: false, outcome: skuRes.outcome };
    }
  }

  const outputs: OutputInput[] = [
    {
      name: "intake_draft",
      value: {
        channel: cp.channel,
        product_id: cp.product_id,
        sku_id: cp.sku_id,
        offer_id: cp.offer_id,
        source_id: cp.source_id,
        price_minor: cp.price_minor,
        currency: cp.currency,
        price_basis: cp.price_basis,
        cargo_cost_minor: cp.cargo_cost_minor,
        missing_fields: cp.missing_fields,
      },
      basis: evalResult.ready ? "verified" : "unverified",
      ...(cp.evidence_ids[0] === undefined ? {} : { evidenceId: cp.evidence_ids[0] }),
    },
    // Every further photo is linked too, so the next holder can open it.
    ...cp.evidence_ids.slice(1, 16).map((id, i): OutputInput => ({ name: `intake_evidence_${String(i + 2)}`, value: id, basis: "unverified", evidenceId: id })),
  ];

  const saved = await saveCheckpoint(db, principal, {
    key: await subKey(key, "cp"),
    jobId: current.id,
    generation: current.lease_generation,
    expectedRevision: current.revision,
    checkpoint: cp as unknown as Record<string, unknown>,
    nextAction: evalResult.ready ? "intake.done" : "intake.owner_continue",
    outputs,
    policy: {},
    now,
  });
  if (saved.outcome !== "applied" && saved.outcome !== "replayed") {
    return { ok: false, outcome: saved.outcome === "conflict" ? "conflict" : "invalid_request" };
  }
  const afterCp = await loadJob(db, current.id);
  if (afterCp === null) return { ok: false, outcome: "not_found" };

  if (evalResult.ready) {
    const done = await completeJob(db, principal, {
      key: await subKey(key, "ok"),
      jobId: afterCp.id,
      generation: afterCp.lease_generation,
      expectedRevision: afterCp.revision,
      ...(cp.offer_id === null ? {} : { resultRef: cp.offer_id }),
      policy: {},
      now,
    });
    if (done.outcome !== "applied" && done.outcome !== "replayed") {
      return { ok: false, outcome: done.outcome === "conflict" ? "conflict" : "invalid_state" };
    }
  } else {
    const blocked = await blockJob(db, principal, {
      key: await subKey(key, "bl"),
      jobId: afterCp.id,
      generation: afterCp.lease_generation,
      expectedRevision: afterCp.revision,
      code: evalResult.blocker ?? "missing_fields",
      now,
    });
    if (blocked.outcome !== "applied" && blocked.outcome !== "replayed") {
      return { ok: false, outcome: blocked.outcome === "conflict" ? "conflict" : "invalid_state" };
    }
  }

  const finalRow = await loadJob(db, current.id);
  if (finalRow === null) return { ok: false, outcome: "not_found" };
  return { ok: true, draft: toDraft(finalRow, parseCheckpoint(finalRow.checkpoint)) };
}

async function validateInputs(
  db: D1Database,
  principal: Principal,
  input: IntakeFieldsInput,
): Promise<{ ok: true; domainCheck: DomainCheck | null } | { ok: false; outcome: IntakeDenial }> {
  if (input.productId !== undefined && input.productId !== null) {
    if (!PRODUCT_ID.test(input.productId)) return { ok: false, outcome: "invalid_request" };
    const exists = await db.prepare("SELECT 1 AS x FROM products WHERE id = ?").bind(input.productId).first();
    if (exists === null) return { ok: false, outcome: "not_found" };
  }
  if (input.observedAt !== undefined && !Number.isFinite(Date.parse(input.observedAt))) {
    return { ok: false, outcome: "invalid_request" };
  }
  if (input.availabilityState === "unknown" && input.availableQty !== undefined && input.availableQty !== null) {
    return { ok: false, outcome: "invalid_request" };
  }
  if (input.availabilityState === "out_of_stock" && input.availableQty !== undefined && input.availableQty !== null && input.availableQty !== 0) {
    return { ok: false, outcome: "invalid_request" };
  }
  for (const evId of input.evidenceIds ?? []) {
    if (!(await assertEvidenceUsable(db, principal, evId, EVIDENCE_KINDS))) {
      return { ok: false, outcome: "invalid_request" };
    }
  }
  let domainCheck: DomainCheck | null = null;
  if (input.sourceUrl !== undefined && input.sourceUrl !== null) {
    domainCheck = validateApprovedUrl(input.sourceUrl);
    if (!domainCheck.ok && domainCheck.reason === "invalid_url") {
      return { ok: false, outcome: "invalid_request" };
    }
  }
  return { ok: true, domainCheck };
}

export async function submitIntake(
  db: D1Database,
  principal: Principal,
  input: SubmitIntakeInput,
): Promise<IntakeMutationResult> {
  const now = input.now ?? new Date();
  const decision = authorize(
    principal,
    { action: "intake.submit", resource: { type: "job" }, fields: presentFields(input), operationKey: input.key },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };

  const hasPhotoOrLink = (input.evidenceIds?.length ?? 0) > 0 || (input.sourceUrl !== undefined && input.sourceUrl !== null);
  if (!hasPhotoOrLink && input.productId === undefined && input.query === undefined) {
    return { outcome: "invalid_request" };
  }

  const valid = await validateInputs(db, principal, input);
  if (!valid.ok) return { outcome: valid.outcome };
  const before = await repeated(db, principal, input, valid.domainCheck);
  if (before !== null) return before;

  const normalizedUrl =
    input.sourceUrl === undefined || input.sourceUrl === null
      ? null
      : valid.domainCheck?.ok
        ? valid.domainCheck.url
        : input.sourceUrl.trim();
  const normProvider = input.provider?.trim().toLowerCase() ?? (valid.domainCheck?.ok ? valid.domainCheck.inferredProvider : null);
  const normListing = input.listingRef?.trim() ?? null;
  const normVariant = input.exactVariantRef?.trim() ?? null;

  // S06.06 repeated submission check: update or flag the existing live draft.
  const existing = await findMatchingLiveJob(db, normalizedUrl, normProvider, normListing, normVariant);
  if (existing !== null) {
    const prevCp = parseCheckpoint(existing.checkpoint);
    const channelConflict =
      prevCp.channel !== null &&
      input.channel !== undefined &&
      input.channel !== null &&
      input.channel !== prevCp.channel;

    const packConflict = prevCp.mismatch_warning === PACK_MISMATCH || changesKnownPack(prevCp, input);
    const merged = packConflict
      ? holdPackReview(prevCp)
      : channelConflict
        ? {
            ...prevCp,
            evidence_ids: [...new Set([...prevCp.evidence_ids, ...(input.evidenceIds ?? [])])],
            mismatch_warning: "channel_mismatch",
          }
        : mergeCheckpoint(prevCp, input, valid.domainCheck);

    const evalResult = await evaluateIntake(db, principal, merged, channelConflict, now);
    const res = await applyIntakeTransition(db, principal, existing, input.key, evalResult, now);
    if (!res.ok) return { outcome: res.outcome };
    return { outcome: "updated", draft: res.draft };
  }

  const targetRef = await intakeRef(input.key);
  const created = await createJob(db, principal, {
    key: await subKey(input.key, "jc"),
    kind: INTAKE_JOB_KIND,
    targetKind: INTAKE_TARGET_KIND,
    targetRef,
    businessKey: `intake:${await subKey(input.key, "bk")}`,
    runner: "agent",
    agentScope: "catalog.prepare",
    priority: "intake",
    now,
  });
  if (created.outcome !== "applied" && created.outcome !== "replayed") {
    return { outcome: created.outcome === "key_reused" ? "key_reused" : "conflict" };
  }
  const jobRow = await loadJob(db, created.job.id);
  if (jobRow === null) return { outcome: "not_found" };
  if (created.outcome === "replayed") {
    return { outcome: "replayed", draft: toDraft(jobRow, parseCheckpoint(jobRow.checkpoint)) };
  }

  const merged = mergeCheckpoint(emptyCheckpoint(), input, valid.domainCheck);
  const evalResult = await evaluateIntake(db, principal, merged, false, now);
  const res = await applyIntakeTransition(db, principal, jobRow, input.key, evalResult, now);
  if (!res.ok) return { outcome: res.outcome };
  return { outcome: "created", draft: res.draft };
}

export async function resumeIntake(
  db: D1Database,
  principal: Principal,
  input: ResumeIntakeInput,
): Promise<IntakeMutationResult> {
  const now = input.now ?? new Date();
  const decision = authorize(
    principal,
    {
      action: "intake.resume",
      resource: { type: "job" },
      fields: presentFields(input),
      operationKey: input.key,
      expectedRevision: input.expectedRevision,
    },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };
  if (!JOB_ID.test(input.jobId)) return { outcome: "not_found" };

  const row = await loadJob(db, input.jobId);
  if (row === null || row.kind !== INTAKE_JOB_KIND) return { outcome: "not_found" };
  const valid = await validateInputs(db, principal, input);
  if (!valid.ok) return { outcome: valid.outcome };
  const before = await repeated(db, principal, input, valid.domainCheck, row.id);
  if (before !== null) return before;
  if (row.state === "SUCCEEDED" || row.state === "CANCELLED") return { outcome: "invalid_state" };
  if (row.revision !== input.expectedRevision) return { outcome: "conflict" };

  const prevCp = parseCheckpoint(row.checkpoint);
  const packChanged = changesKnownPack(prevCp, input);
  const packReview = prevCp.mismatch_warning === PACK_MISMATCH || (packChanged && prevCp.evidence_ids.length > 0);
  let merged: IntakeCheckpoint;
  if (!packReview) {
    merged = mergeCheckpoint(prevCp, input, valid.domainCheck);
  } else {
    const newEvidence = (input.evidenceIds ?? []).filter((id) => !prevCp.evidence_ids.includes(id));
    const exactVariantProvided = typeof input.exactVariantRef === "string" && input.exactVariantRef.trim() !== "";
    const chinaSource = (input.channel === undefined ? prevCp.channel : input.channel) === "china";
    const confirmsPack = principal.kind === "owner" && typeof input.packQty === "number" &&
      (!packChanged || (newEvidence.length > 0 && (!chinaSource || exactVariantProvided)));
    if (!confirmsPack) {
      merged = holdPackReview(prevCp);
    } else {
      const confirmedBase = packChanged ? {
        ...prevCp,
        // These observations described the old pack. Require a fresh costing/stock basis.
        sku_id: null, offer_id: null, source_id: null, barcode: null,
        price_minor: null, currency: null, price_basis: null, cargo_cost_minor: null,
        availability_state: "unknown" as const, available_qty: null, observed_at: null,
        // The supplier source cites the evidence selected for the corrected pack first.
        evidence_ids: [...newEvidence, ...prevCp.evidence_ids],
      } : prevCp;
      merged = mergeCheckpoint(confirmedBase, input, valid.domainCheck);
    }
  }
  const evalResult = await evaluateIntake(db, principal, merged, false, now);
  const res = await applyIntakeTransition(db, principal, row, input.key, evalResult, now);
  if (!res.ok) return { outcome: res.outcome };
  return { outcome: "updated", draft: res.draft };
}
