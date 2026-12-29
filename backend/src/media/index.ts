// Step 5.2. SKU media provenance, rights and approved square 1:1 WebP
// derivatives (PLAN S06.05a).
//
// Rules enforced here:
//   - Every SKU media asset binds an immutable original image in
//     evidence_objects (image/png, image/jpeg, image/webp) plus an optional
//     versioned supplier_sources association (source_id + material_revision).
//   - Duplicate bindings for the same (sku_id, evidence_id) are refused so
//     image counts cannot be inflated and fake copies cannot be added.
//   - Optimized square 1:1 WebP generation and localized TJ/RU alt text
//     publication happen ONLY when rights are verified (VERIFIED_OWNED or
//     VERIFIED_SUPPLIER_LICENSE) AND accuracy_state is APPROVED with no
//     accuracy_blocker.
//   - An unlicensed (UNKNOWN / DENIED) or mismatched image (color_mismatch,
//     accessory_added, qty_mismatch, spec_mismatch, ai_altered_content) is
//     BLOCKED from public rendering and any prior derived WebP is removed,
//     while the original evidence_objects row and R2 evidence object remain
//     completely intact.
import {
  skuMediaSchema,
  type MediaAccuracyBlocker,
  type MediaAccuracyState,
  type MediaRightsState,
  type MediaStatus,
  type PublicSkuMedia,
  type SkuMedia,
} from "@hsk-ai-shop/shared";
import { actorLabel, authorize, pauseScopesFor, POLICY, type Principal } from "../auth/policy";
import { digestToken } from "../auth/credentials";
import { pauseActive, priorCreate } from "../db";
import { loadEvidence, canReadEvidence } from "../evidence/store";
import { runCreate, runUpdate, storedResult } from "../operations";
import { quarantinedSql } from "../recovery/gates";
import { publicSquareSide } from "./webp";

const TABLE = "sku_media";
// Where an agent said the photo comes from.
export const PHOTO_FROM = { owner: "from: owner", supplier: "from: supplier" } as const;
// Owner, 2026-12-29: no photo waits for a hand approval. A seller's photo of the
// goods the Shop sells is shown on the owner's standing word, not on a licence
// somebody checked; the note keeps the two apart.
const ON_OWNERS_WORD = `${PHOTO_FROM.supplier}; owner's standing word of 2026-12-29`;
const SKU_ID = /^sku_[A-Za-z0-9_-]{22}$/;
const EVIDENCE_ID = /^ev_[A-Za-z0-9_-]{22}$/;
const SOURCE_ID = /^src_[A-Za-z0-9_-]{22}$/;
const MEDIA_ID = /^med_[A-Za-z0-9_-]{22}$/;

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const VERIFIED_RIGHTS = new Set<MediaRightsState>(["VERIFIED_OWNED", "VERIFIED_SUPPLIER_LICENSE"]);

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

const random = (n: number) => base64url(crypto.getRandomValues(new Uint8Array(n)));

interface SkuMediaRow {
  id: string;
  sku_id: string;
  evidence_id: string;
  source_id: string | null;
  source_material_revision: number | null;
  rights_state: MediaRightsState;
  rights_note: string | null;
  accuracy_state: MediaAccuracyState;
  accuracy_blocker: MediaAccuracyBlocker | null;
  status: MediaStatus;
  exact_color: string | null;
  alt_tj: string | null;
  alt_ru: string | null;
  webp_object_key: string | null;
  webp_width: number | null;
  webp_height: number | null;
  webp_byte_size: number | null;
  webp_sha256: string | null;
  preserved_rgb: string | null;
  sort_order: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  revision: number;
}

function isPublicRenderable(r: SkuMediaRow): boolean {
  return (
    r.status === "APPROVED" &&
    VERIFIED_RIGHTS.has(r.rights_state) &&
    r.accuracy_state === "APPROVED" &&
    r.accuracy_blocker === null &&
    r.alt_tj !== null &&
    r.alt_ru !== null &&
    r.webp_object_key !== null &&
    r.webp_width !== null &&
    r.webp_height !== null &&
    r.webp_width === r.webp_height &&
    r.webp_byte_size !== null &&
    r.webp_sha256 !== null
  );
}

function toSkuMedia(r: SkuMediaRow): SkuMedia {
  return {
    id: r.id,
    sku_id: r.sku_id,
    evidence_id: r.evidence_id,
    source_id: r.source_id,
    source_material_revision: r.source_material_revision,
    rights_state: r.rights_state,
    rights_note: r.rights_note,
    accuracy_state: r.accuracy_state,
    accuracy_blocker: r.accuracy_blocker,
    status: r.status,
    exact_color: r.exact_color,
    alt_tj: r.alt_tj,
    alt_ru: r.alt_ru,
    webp_width: r.webp_width,
    webp_height: r.webp_height,
    webp_byte_size: r.webp_byte_size,
    webp_sha256: r.webp_sha256,
    preserved_rgb: r.preserved_rgb,
    public_renderable: isPublicRenderable(r),
    sort_order: r.sort_order,
    revision: r.revision,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export type MediaDenial =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "invalid_request"
  | "paused"
  | "revoked"
  | "key_reused"
  | "conflict"
  | "duplicate";

// ------------------------------------------------------------------ bind original evidence to SKU

export interface BindSkuMediaInput {
  key: string;
  skuId: string;
  evidenceId: string;
  sourceId?: string | undefined;
  rightsState?: MediaRightsState | undefined;
  rightsNote?: string | undefined;
  exactColor?: string | undefined;
  altTj?: string | undefined;
  altRu?: string | undefined;
  sortOrder?: number | undefined;
  now?: Date | undefined;
}

export type BindSkuMediaResult =
  | { outcome: "applied" | "replayed"; media: SkuMedia }
  | { outcome: MediaDenial; id?: string };

export async function bindSkuMedia(
  db: D1Database,
  principal: Principal,
  input: BindSkuMediaInput,
): Promise<BindSkuMediaResult> {
  const now = input.now ?? new Date();
  const fields: string[] = ["sku_id", "evidence_id"];
  if (input.sourceId !== undefined) fields.push("source_id");
  if (input.rightsState !== undefined) fields.push("rights_state");
  if (input.rightsNote !== undefined) fields.push("rights_note");
  if (input.exactColor !== undefined) fields.push("exact_color");
  if (input.altTj !== undefined) fields.push("alt_tj");
  if (input.altRu !== undefined) fields.push("alt_ru");
  if (input.sortOrder !== undefined) fields.push("sort_order");

  const decision = authorize(
    principal,
    { action: "media.bind", resource: { type: "media" }, fields, operationKey: input.key },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };

  if (!SKU_ID.test(input.skuId) || !EVIDENCE_ID.test(input.evidenceId)) {
    return { outcome: "invalid_request" };
  }
  if (input.sourceId !== undefined && !SOURCE_ID.test(input.sourceId)) {
    return { outcome: "invalid_request" };
  }

  const rightsState: MediaRightsState = input.rightsState ?? "UNKNOWN";
  const sortOrder = input.sortOrder ?? 0;
  const operation = {
    key: input.key,
    actor: actorLabel(principal),
    action: "media.bind",
    payloadHash: await digestToken(
      JSON.stringify([
        "media.bind",
        input.skuId,
        input.evidenceId,
        input.sourceId ?? null,
        rightsState,
        input.rightsNote ?? null,
        input.exactColor ?? null,
        input.altTj ?? null,
        input.altRu ?? null,
        sortOrder,
      ]),
    ),
  };

  const replay = (r: { result?: string }): BindSkuMediaResult => {
    const media = storedResult(r, (v) => skuMediaSchema.parse(v));
    if (media === null) throw new Error("media.bind stored no result");
    return { outcome: "replayed", media };
  };

  const prior = await priorCreate(db, TABLE, operation);
  if (prior?.outcome === "replayed") return replay(prior);
  if (prior?.outcome === "key_reused") return prior;

  const pauses = pauseScopesFor(POLICY["media.bind"], principal);
  if (await pauseActive(db, pauses)) return { outcome: "paused" };

  // Verify SKU exists and is active.
  const sku = await db.prepare("SELECT id, status FROM skus WHERE id = ?").bind(input.skuId).first<{ id: string; status: string }>();
  if (sku === null) return { outcome: "not_found" };
  if (sku.status !== "ACTIVE") return { outcome: "invalid_request" };

  // Verify evidence exists, is visible to caller, and is an image (not PDF).
  const ev = await loadEvidence(db, input.evidenceId);
  if (ev === null || !(await canReadEvidence(db, ev, principal)) || !IMAGE_TYPES.has(ev.content_type)) {
    return { outcome: "invalid_request" };
  }

  // Optional versioned supplier_sources association.
  let sourceMaterialRevision: number | null = null;
  if (input.sourceId !== undefined) {
    const src = await db
      .prepare("SELECT id, sku_id, material_revision FROM supplier_sources WHERE id = ?")
      .bind(input.sourceId)
      .first<{ id: string; sku_id: string; material_revision: number }>();
    if (src === null || src.sku_id !== input.skuId) return { outcome: "invalid_request" };
    sourceMaterialRevision = src.material_revision;
  }

  // Prevent duplicate evidence binding on the same SKU (no inflated image counts).
  const existing = await db
    .prepare("SELECT id FROM sku_media WHERE sku_id = ? AND evidence_id = ?")
    .bind(input.skuId, input.evidenceId)
    .first<{ id: string }>();
  if (existing !== null) return { outcome: "duplicate", id: existing.id };

  const id = `med_${random(16)}`;
  const nowIso = now.toISOString();
  const createdRow: SkuMediaRow = {
    id,
    sku_id: input.skuId,
    evidence_id: input.evidenceId,
    source_id: input.sourceId ?? null,
    source_material_revision: sourceMaterialRevision,
    rights_state: rightsState,
    rights_note: input.rightsNote ?? null,
    accuracy_state: "PENDING",
    accuracy_blocker: null,
    status: "PENDING",
    exact_color: input.exactColor ?? null,
    alt_tj: input.altTj ?? null,
    alt_ru: input.altRu ?? null,
    webp_object_key: null,
    webp_width: null,
    webp_height: null,
    webp_byte_size: null,
    webp_sha256: null,
    preserved_rgb: null,
    sort_order: sortOrder,
    created_by: actorLabel(principal),
    created_at: nowIso,
    updated_at: nowIso,
    revision: 1,
  };
  const media = toSkuMedia(createdRow);

  const result = await runCreate(db, {
    table: TABLE,
    id,
    operation,
    credentialId: principal.credentialId,
    pauseScopes: pauses,
    values: {
      sku_id: createdRow.sku_id,
      evidence_id: createdRow.evidence_id,
      source_id: createdRow.source_id,
      source_material_revision: createdRow.source_material_revision,
      rights_state: createdRow.rights_state,
      rights_note: createdRow.rights_note,
      accuracy_state: createdRow.accuracy_state,
      accuracy_blocker: null,
      status: createdRow.status,
      exact_color: createdRow.exact_color,
      alt_tj: createdRow.alt_tj,
      alt_ru: createdRow.alt_ru,
      webp_object_key: null,
      webp_width: null,
      webp_height: null,
      webp_byte_size: null,
      webp_sha256: null,
      preserved_rgb: null,
      sort_order: createdRow.sort_order,
      created_by: createdRow.created_by,
      created_at: createdRow.created_at,
      updated_at: createdRow.updated_at,
    },
    resourceType: "media",
    audit: { rights: createdRow.rights_state.toLowerCase() },
    result: media,
  });

  if (result.outcome === "applied") return { outcome: "applied", media };
  if (result.outcome === "replayed") return replay(result);
  return result;
}

// ------------------------------------------------------------------ owner review, approval & square WebP generation

export interface ReviewSkuMediaInput {
  key: string;
  mediaId: string;
  expectedRevision: number;
  rightsState: MediaRightsState;
  rightsNote?: string | null | undefined;
  accuracyState: MediaAccuracyState;
  accuracyBlocker?: MediaAccuracyBlocker | null | undefined;
  exactColor?: string | null | undefined;
  altTj?: string | null | undefined;
  altRu?: string | null | undefined;
  sortOrder?: number | undefined;
  // The square WebP drawn from the original; not needed when the original is one.
  squareEvidenceId?: string | undefined;
  now?: Date | undefined;
}

export type ReviewSkuMediaResult =
  | { outcome: "applied" | "replayed"; media: SkuMedia }
  | { outcome: MediaDenial };

export async function reviewSkuMedia(
  db: D1Database,
  mediaBucket: R2Bucket,
  principal: Principal,
  input: ReviewSkuMediaInput,
): Promise<ReviewSkuMediaResult> {
  const now = input.now ?? new Date();
  const fields: string[] = ["rights_state", "accuracy_state"];
  if (input.rightsNote !== undefined) fields.push("rights_note");
  if (input.accuracyBlocker !== undefined) fields.push("accuracy_blocker");
  if (input.exactColor !== undefined) fields.push("exact_color");
  if (input.altTj !== undefined) fields.push("alt_tj");
  if (input.altRu !== undefined) fields.push("alt_ru");
  if (input.sortOrder !== undefined) fields.push("sort_order");
  if (input.squareEvidenceId !== undefined) fields.push("square_evidence_id");

  const decision = authorize(
    principal,
    {
      action: "media.review",
      resource: { type: "media" },
      fields,
      operationKey: input.key,
      expectedRevision: input.expectedRevision,
    },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };
  if (!MEDIA_ID.test(input.mediaId)) return { outcome: "not_found" };

  // Contradictory accuracy inputs are rejected immediately.
  const blocker: MediaAccuracyBlocker | null = input.accuracyBlocker ?? null;
  if (input.accuracyState === "APPROVED" && blocker !== null) return { outcome: "invalid_request" };
  if (input.accuracyState === "MISMATCHED" && blocker === null) return { outcome: "invalid_request" };

  const row = await db.prepare("SELECT * FROM sku_media WHERE id = ?").bind(input.mediaId).first<SkuMediaRow>();
  if (row === null) return { outcome: "not_found" };
  // An agent approves a photo it brought itself, under the origin it named when
  // it brought it, and never one the owner already decided on.
  const sellers = row.rights_note === PHOTO_FROM.supplier;
  if (principal.kind === "agent" && !(row.status === "PENDING" && row.source_id === null &&
      input.rightsState === (sellers ? "VERIFIED_SUPPLIER_LICENSE" : "VERIFIED_OWNED") && input.rightsNote === undefined &&
      input.accuracyState === "APPROVED" && input.squareEvidenceId === undefined)) {
    return { outcome: "forbidden" };
  }

  const nextRightsNote = principal.kind === "agent" && sellers ? ON_OWNERS_WORD
    : input.rightsNote === undefined ? row.rights_note : input.rightsNote;
  const nextExactColor = input.exactColor === undefined ? row.exact_color : input.exactColor;
  const nextAltTj = input.altTj === undefined ? row.alt_tj : input.altTj;
  const nextAltRu = input.altRu === undefined ? row.alt_ru : input.altRu;
  const nextSortOrder = input.sortOrder ?? row.sort_order;

  const unlicensed = !VERIFIED_RIGHTS.has(input.rightsState);
  const mismatched = input.accuracyState === "MISMATCHED" || blocker !== null;
  const approving = !unlicensed && !mismatched && input.accuracyState === "APPROVED";

  if (approving && (nextAltTj === null || nextAltTj.trim().length === 0 || nextAltRu === null || nextAltRu.trim().length === 0)) {
    return { outcome: "invalid_request" };
  }

  const nextStatus: MediaStatus = unlicensed || mismatched ? "BLOCKED" : approving ? "APPROVED" : "PENDING";

  let newWebpKey: string | null = null;
  let webpWidth: number | null = null;
  let webpHeight: number | null = null;
  let webpByteSize: number | null = null;
  let webpSha256: string | null = null;

  if (approving) {
    // The square must be the bound original itself or the owner's own upload.
    const ev = await loadEvidence(db, input.squareEvidenceId ?? row.evidence_id);
    if (ev === null || ev.content_type !== "image/webp") return { outcome: "invalid_request" };
    if (ev.id !== row.evidence_id &&
        (ev.kind !== "listing_capture" || ev.owner_kind !== "owner" || ev.owner_ref !== principal.ref)) return { outcome: "invalid_request" };
    const stored = await mediaBucket.get(ev.object_key);
    if (stored === null) return { outcome: "invalid_request" };
    const bytes = new Uint8Array(await stored.arrayBuffer());
    const side = publicSquareSide(bytes);
    if (side === null) return { outcome: "invalid_request" };
    newWebpKey = `media/${random(24)}.webp`;
    webpWidth = side;
    webpHeight = side;
    webpByteSize = bytes.length;
    webpSha256 = ev.sha256;
    await mediaBucket.put(newWebpKey, bytes, { httpMetadata: { contentType: "image/webp" } });
  }

  const nowIso = now.toISOString();
  const afterRow: SkuMediaRow = {
    ...row,
    rights_state: input.rightsState,
    rights_note: nextRightsNote,
    accuracy_state: input.accuracyState,
    accuracy_blocker: blocker,
    status: nextStatus,
    exact_color: nextExactColor,
    alt_tj: nextAltTj,
    alt_ru: nextAltRu,
    webp_object_key: newWebpKey,
    webp_width: webpWidth,
    webp_height: webpHeight,
    webp_byte_size: webpByteSize,
    webp_sha256: webpSha256,
    preserved_rgb: null,
    sort_order: nextSortOrder,
    updated_at: nowIso,
    revision: input.expectedRevision + 1,
  };
  const afterMedia = toSkuMedia(afterRow);

  const hash = await digestToken(
    JSON.stringify([
      "media.review",
      input.mediaId,
      input.expectedRevision,
      input.rightsState,
      nextRightsNote,
      input.accuracyState,
      blocker,
      nextExactColor,
      nextAltTj,
      nextAltRu,
      nextSortOrder,
      input.squareEvidenceId ?? null,
    ]),
  );

  let discardUncommittedWebp = false;
  try {
    const result = await runUpdate(db, {
      table: TABLE,
      id: input.mediaId,
      expectedRevision: input.expectedRevision,
      operation: { key: input.key, actor: actorLabel(principal), action: "media.review", payloadHash: hash },
      credentialId: principal.credentialId,
      pauseScopes: pauseScopesFor(decision.rule, principal),
      set: {
        rights_state: afterRow.rights_state,
        rights_note: afterRow.rights_note,
        accuracy_state: afterRow.accuracy_state,
        accuracy_blocker: afterRow.accuracy_blocker,
        status: afterRow.status,
        exact_color: afterRow.exact_color,
        alt_tj: afterRow.alt_tj,
        alt_ru: afterRow.alt_ru,
        webp_object_key: afterRow.webp_object_key,
        webp_width: afterRow.webp_width,
        webp_height: afterRow.webp_height,
        webp_byte_size: afterRow.webp_byte_size,
        webp_sha256: afterRow.webp_sha256,
        preserved_rgb: afterRow.preserved_rgb,
        sort_order: afterRow.sort_order,
        updated_at: afterRow.updated_at,
      },
      resourceType: "media",
      audit: {
        status: afterRow.status.toLowerCase(),
        rights: afterRow.rights_state.toLowerCase(),
        accuracy: afterRow.accuracy_state.toLowerCase(),
      },
      result: afterMedia,
    });

    if (result.outcome === "applied") {
      // If a prior derived WebP existed (e.g. re-approved or now blocked), delete
      // ONLY the old derived WebP — never touch original evidence_objects.
      if (row.webp_object_key !== null && row.webp_object_key !== newWebpKey) {
        await mediaBucket.delete(row.webp_object_key).catch(() => undefined);
      }
      return { outcome: "applied", media: afterMedia };
    }
    // Only a definite non-commit of this new key permits cleanup. If D1
    // throws after committing, the approved row may already reference it.
    discardUncommittedWebp = true;
    if (result.outcome === "replayed") {
      const first = storedResult(result, (v) => skuMediaSchema.parse(v));
      if (first !== null) return { outcome: "replayed", media: first };
      const reloaded = await db.prepare("SELECT * FROM sku_media WHERE id = ?").bind(input.mediaId).first<SkuMediaRow>();
      return reloaded === null ? { outcome: "not_found" } : { outcome: "replayed", media: toSkuMedia(reloaded) };
    }
    if (result.outcome === "step_up_required") return { outcome: "forbidden" };
    return result;
  } finally {
    if (discardUncommittedWebp && newWebpKey !== null) {
      await mediaBucket.delete(newWebpKey).catch(() => undefined);
    }
  }
}

// ------------------------------------------------------------------ owner & public reads

export type ListSkuMediaResult =
  | { outcome: "ok"; media: SkuMedia[] }
  | { outcome: "unauthorized" | "forbidden" | "not_found" | "invalid_request" | "paused" };

export async function listSkuMedia(
  db: D1Database,
  principal: Principal,
  skuId: string,
  now: Date = new Date(),
): Promise<ListSkuMediaResult> {
  const decision = authorize(principal, { action: "media.read", resource: { type: "media" } }, now);
  if (!decision.allow) return { outcome: decision.code };
  if (!SKU_ID.test(skuId)) return { outcome: "not_found" };
  const sku = await db.prepare("SELECT 1 AS x FROM skus WHERE id = ?").bind(skuId).first();
  if (sku === null) return { outcome: "not_found" };
  const rows = (
    await db
      .prepare("SELECT * FROM sku_media WHERE sku_id = ? ORDER BY sort_order ASC, id ASC")
      .bind(skuId)
      .all<SkuMediaRow>()
  ).results;
  return { outcome: "ok", media: rows.map(toSkuMedia) };
}

export const PUBLIC_SKU_MEDIA_PREDICATE = `
  status = 'APPROVED'
  AND rights_state IN ('VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE')
  AND accuracy_state = 'APPROVED'
  AND accuracy_blocker IS NULL
  AND alt_tj IS NOT NULL
  AND alt_ru IS NOT NULL
  AND webp_object_key IS NOT NULL
  AND webp_width IS NOT NULL
  AND webp_height IS NOT NULL
  AND webp_width = webp_height
  AND webp_sha256 IS NOT NULL
  AND NOT ${quarantinedSql("evidence", "sku_media.evidence_id")}`;

// Public rendering list: returns ONLY APPROVED, rights-verified, accuracy-approved
// square 1:1 WebP images with localized TJ/RU alt text. Never exposes original
// evidence IDs, supplier provenance notes, or PENDING/BLOCKED/RETIRED assets.
export async function listPublicSkuMedia(db: D1Database, skuId: string): Promise<PublicSkuMedia[]> {
  if (!SKU_ID.test(skuId)) return [];
  const rows = (
    await db
      .prepare(
        `SELECT id, sku_id, alt_tj, alt_ru, webp_width, webp_height, webp_sha256, sort_order
         FROM sku_media
         WHERE sku_id = ? AND ${PUBLIC_SKU_MEDIA_PREDICATE}
         ORDER BY sort_order ASC, id ASC`,
      )
      .bind(skuId)
      .all<{
        id: string;
        sku_id: string;
        alt_tj: string;
        alt_ru: string;
        webp_width: number;
        webp_height: number;
        webp_sha256: string;
        sort_order: number;
      }>()
  ).results;
  return rows.map((r) => ({
    id: r.id,
    sku_id: r.sku_id,
    alt_tj: r.alt_tj,
    alt_ru: r.alt_ru,
    width: r.webp_width,
    height: r.webp_height,
    sha256: r.webp_sha256,
    sort_order: r.sort_order,
  }));
}

// Returns derived square WebP bytes ONLY for APPROVED media rows.
// Blocked, pending, or retired rows return null (never served publicly).
export async function readApprovedMediaWebp(
  db: D1Database,
  mediaBucket: R2Bucket,
  mediaId: string,
): Promise<{ object: R2ObjectBody; sha256: string; width: number; height: number } | null> {
  if (!MEDIA_ID.test(mediaId)) return null;
  const row = await db
    .prepare(
      `SELECT webp_object_key, webp_sha256, webp_width, webp_height
       FROM sku_media
       WHERE id = ?
         AND status = 'APPROVED'
         AND rights_state IN ('VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE')
         AND accuracy_state = 'APPROVED'
         AND accuracy_blocker IS NULL
         AND webp_object_key IS NOT NULL`,
    )
    .bind(mediaId)
    .first<{
      webp_object_key: string;
      webp_sha256: string;
      webp_width: number;
      webp_height: number;
    }>();
  if (row === null) return null;
  const object = await mediaBucket.get(row.webp_object_key);
  if (object === null) return null;
  return { object, sha256: row.webp_sha256, width: row.webp_width, height: row.webp_height };
}
