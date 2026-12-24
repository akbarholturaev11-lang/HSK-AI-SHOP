// One short product video for the HSK AI limit window (PLAN S12.04g).
//
//   - Attached to a product. The file is stored once and never changes;
//     another file is another row with another id.
//   - The upload streams to R2, which checks it against the SHA-256 the client
//     names. The server then reads the format and the length from the stored
//     file and keeps only a file phones can play while it downloads.
//   - Only the owner uploads, approves or retires. Approval records verified
//     rights, the languages and the learning tags of the product in one batch,
//     and retires the video it replaces (migration 0095).
import {
  learningTagSchema,
  MAX_LEARNING_TAGS,
  productVideoSchema,
  videoLanguageSchema,
  type AdminProductVideo,
  type LearningTag,
  type MediaRightsState,
  type ProductVideo,
  type VideoLanguage,
  type VideoRejection,
} from "@hsk-ai-shop/shared";
import { auditInsert } from "../audit";
import { digestToken } from "../auth/credentials";
import { actorLabel, authorize, pauseScopesFor, POLICY, type Principal } from "../auth/policy";
import { CATALOG_LIMITS } from "../catalog";
import { enabledChannels, projectSku, type LaklakLinkPolicy, type OfferRow, type Surface } from "../catalog/offers";
import { priorCreate } from "../db";
import { runCreate, runUpdate, storedResult } from "../operations";
import { readSnapshotState } from "../parent/state";
import type { MediaDenial } from "./index";
import { inspectMp4 } from "./mp4";

const TABLE = "product_videos";
const PRODUCT_ID = /^prd_[A-Za-z0-9_-]{22}$/;
const VIDEO_ID = /^vid_[A-Za-z0-9_-]{22}$/;
const VERIFIED_RIGHTS: readonly MediaRightsState[] = ["VERIFIED_OWNED", "VERIFIED_SUPPLIER_LICENSE"];
const LEARNING_TAGS: ReadonlySet<string> = new Set(learningTagSchema.options);

export const VIDEO_TYPE = "video/mp4";
// The condition every public use of a video repeats next to the approved row.
export const PUBLIC_VIDEO_PREDICATE =
  "status = 'APPROVED' AND rights_state IN ('VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE') AND languages <> '[]'";

export const learningTags = (tags: readonly string[]): LearningTag[] =>
  learningTagSchema.options.filter((tag) => tags.includes(tag));
// One order, the one the table accepts.
const orderedLanguages = (languages: readonly VideoLanguage[]) =>
  videoLanguageSchema.options.filter((language) => languages.includes(language));

function random(n: number): string {
  let s = "";
  for (const b of crypto.getRandomValues(new Uint8Array(n))) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

interface VideoRow extends Omit<ProductVideo, "languages"> {
  object_key: string;
  languages: string;
}

const toVideo = (r: VideoRow): ProductVideo => productVideoSchema.parse({
  id: r.id, product_id: r.product_id, status: r.status, rights_state: r.rights_state,
  languages: JSON.parse(r.languages) as unknown, duration_seconds: r.duration_seconds, byte_size: r.byte_size,
  sha256: r.sha256, revision: r.revision, created_at: r.created_at, updated_at: r.updated_at,
});

const loadVideo = (db: D1Database, id: string) =>
  VIDEO_ID.test(id) ? db.prepare(`SELECT * FROM ${TABLE} WHERE id = ?`).bind(id).first<VideoRow>() : Promise.resolve(null);

const loadProduct = (db: D1Database, id: string) =>
  PRODUCT_ID.test(id)
    ? db.prepare("SELECT id, scope, tags, revision FROM products WHERE id = ?").bind(id)
      .first<{ id: string; scope: string; tags: string; revision: number }>()
    : Promise.resolve(null);

// ------------------------------------------------------------------ upload

export type UploadVideoResult =
  | { outcome: "applied" | "replayed"; video: ProductVideo }
  | { outcome: "rejected"; reason: VideoRejection }
  | { outcome: MediaDenial };

export interface UploadVideoInput {
  key: string;
  productId: string;
  // Declared length and digest; storage holds the upload to both.
  byteSize: number;
  sha256: string;
  body: ReadableStream;
  now?: Date;
}

export async function uploadProductVideo(
  db: D1Database, bucket: R2Bucket, principal: Principal, input: UploadVideoInput,
): Promise<UploadVideoResult> {
  const now = input.now ?? new Date();
  const decision = authorize(principal, {
    action: "video.upload", resource: { type: "media" }, fields: ["product_id"], operationKey: input.key,
  }, now);
  if (!decision.allow) return { outcome: decision.code };
  const operation = {
    key: input.key, actor: actorLabel(principal), action: "video.upload",
    payloadHash: await digestToken(JSON.stringify(["video.upload", input.productId, input.sha256])),
  };
  const replay = (r: { result?: string }): UploadVideoResult => {
    const video = storedResult(r, (v) => productVideoSchema.parse(v));
    if (video === null) throw new Error("video.upload stored no result");
    return { outcome: "replayed", video };
  };
  // A repeat returns the first result without storing the file again.
  const prior = await priorCreate(db, TABLE, operation);
  if (prior?.outcome === "replayed") return replay(prior);
  if (prior?.outcome === "key_reused") return prior;

  const product = await loadProduct(db, input.productId);
  if (product === null) return { outcome: "not_found" };
  if (product.scope !== "educational") return { outcome: "invalid_request" };

  const objectKey = `video/${random(24)}.mp4`;
  const discard = () => bucket.delete(objectKey).catch(() => undefined);
  let stored: R2Object | null;
  try {
    stored = await bucket.put(objectKey, input.body, { sha256: input.sha256, httpMetadata: { contentType: VIDEO_TYPE } });
  } catch (err) {
    // The bytes that arrived are not the bytes that were named: a cut upload.
    if (/checksum/i.test(String(err))) return { outcome: "invalid_request" };
    throw err;
  }
  if (stored === null || stored.size !== input.byteSize) {
    await discard();
    return { outcome: "invalid_request" };
  }
  const checked = await inspectMp4(stored.size, async (offset, length) => {
    if (offset >= input.byteSize || length <= 0) return new Uint8Array(0);
    const part = await bucket.get(objectKey, { range: { offset, length: Math.min(length, input.byteSize - offset) } });
    if (part === null) throw new Error("uploaded video disappeared");
    return new Uint8Array(await part.arrayBuffer());
  }).catch(async (err: unknown) => { await discard(); throw err; });
  if (!checked.ok) {
    await discard();
    return { outcome: "rejected", reason: checked.reason };
  }

  const at = now.toISOString();
  const video: ProductVideo = {
    id: `vid_${random(16)}`, product_id: product.id, status: "PENDING", rights_state: "UNKNOWN", languages: [],
    duration_seconds: checked.durationSeconds, byte_size: stored.size, sha256: input.sha256, revision: 1,
    created_at: at, updated_at: at,
  };
  // If D1 throws, the row may still have committed, so the file stays and the
  // orphan check removes it later when nothing refers to it.
  const result = await runCreate(db, {
    table: TABLE, id: video.id, operation, credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(POLICY["video.upload"], principal),
    values: {
      product_id: video.product_id, object_key: objectKey, sha256: video.sha256, byte_size: video.byte_size,
      duration_seconds: video.duration_seconds, languages: "[]", rights_state: video.rights_state, status: video.status,
      created_by: actorLabel(principal), created_at: at, updated_at: at,
    },
    resourceType: "media",
    audit: { duration: video.duration_seconds, byte_size: video.byte_size },
    result: video,
  });
  if (result.outcome === "applied") return { outcome: "applied", video };
  const answer = result.outcome === "replayed" ? replay(result) : result;
  // Never the file of a row that exists.
  if (!("video" in answer) || answer.video.id !== video.id) await discard();
  return answer;
}

// ------------------------------------------------------------------ approve, change, retire

export type VideoWriteResult = { outcome: "applied" | "replayed"; video: ProductVideo } | { outcome: MediaDenial };

export interface ReviewVideoInput {
  key: string;
  videoId: string;
  expectedRevision: number;
  expectedProductRevision: number;
  rightsState: MediaRightsState;
  languages: readonly VideoLanguage[];
  learningTags: readonly LearningTag[];
  now?: Date;
}

function written(r: { outcome: string; result?: string }, video: ProductVideo): VideoWriteResult {
  if (r.outcome === "applied") return { outcome: "applied", video };
  if (r.outcome === "replayed") {
    return { outcome: "replayed", video: storedResult(r, (v) => productVideoSchema.parse(v)) ?? video };
  }
  return { outcome: r.outcome === "step_up_required" ? "forbidden" : r.outcome as MediaDenial };
}

// Verified rights approve the video; anything else blocks it. The learning
// tags belong to the product, so they change on the product in the same batch.
export async function reviewProductVideo(db: D1Database, principal: Principal, input: ReviewVideoInput): Promise<VideoWriteResult> {
  const now = input.now ?? new Date();
  const decision = authorize(principal, {
    action: "video.review", resource: { type: "media" }, fields: ["rights_state", "languages", "learning_tags"],
    operationKey: input.key, expectedRevision: input.expectedRevision,
  }, now);
  if (!decision.allow) return { outcome: decision.code };
  const languages = orderedLanguages(input.languages);
  const chosen = learningTags(input.learningTags);
  if (languages.length === 0 || chosen.length > MAX_LEARNING_TAGS) return { outcome: "invalid_request" };
  const row = await loadVideo(db, input.videoId);
  const product = row === null ? null : await loadProduct(db, row.product_id);
  if (row === null || product === null) return { outcome: "not_found" };

  const actor = actorLabel(principal);
  const at = now.toISOString();
  const video: ProductVideo = {
    ...toVideo(row), status: VERIFIED_RIGHTS.includes(input.rightsState) ? "APPROVED" : "BLOCKED",
    rights_state: input.rightsState, languages, updated_at: at, revision: input.expectedRevision + 1,
  };
  const operation = {
    key: input.key, actor, action: "video.review",
    payloadHash: await digestToken(JSON.stringify([
      "video.review", row.id, input.expectedRevision, input.expectedProductRevision, input.rightsState, languages, chosen,
    ])),
  };
  const before = JSON.parse(product.tags) as string[];
  const tags = JSON.stringify([...before.filter((tag) => !LEARNING_TAGS.has(tag)), ...chosen].sort());
  if ((JSON.parse(tags) as string[]).length > CATALOG_LIMITS.tags) return { outcome: "invalid_request" };
  const sameProduct = [
    { column: "id", op: "=" as const, value: product.id },
    { column: "revision", op: "=" as const, value: input.expectedProductRevision },
  ];
  const changesTags = tags !== JSON.stringify([...before].sort());
  const result = await runUpdate(db, {
    table: TABLE, id: row.id, expectedRevision: input.expectedRevision, operation,
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    conditions: [{ column: "status", op: "<>", value: "RETIRED" }],
    requireExisting: [{ table: "products", where: sameProduct }],
    set: { status: video.status, rights_state: video.rights_state, languages: JSON.stringify(languages), updated_at: at },
    ...(changesTags ? {
      updates: [{
        table: "products", where: sameProduct,
        set: { tags, revision: input.expectedProductRevision + 1, last_operation_key: input.key, updated_at: at },
      }],
      rows: [auditInsert({
        actor, action: "product.set_learning_tags", resourceType: "product", resourceId: product.id, outcome: "applied",
        detail: { count: chosen.length },
      })],
    } : {}),
    resourceType: "media",
    audit: { status: video.status.toLowerCase(), rights: video.rights_state.toLowerCase(), languages: languages.length },
    result: video,
  }).catch((err: unknown) => {
    // Blocking the video on air while another one waits: retire one of them first.
    if (/UNIQUE constraint failed: product_videos/.test(String(err))) return { outcome: "duplicate" as const };
    throw err;
  });
  return written(result, video);
}

export async function retireProductVideo(
  db: D1Database, principal: Principal, input: { key: string; videoId: string; expectedRevision: number; now?: Date },
): Promise<VideoWriteResult> {
  const now = input.now ?? new Date();
  const decision = authorize(principal, {
    action: "video.retire", resource: { type: "media" }, fields: [], operationKey: input.key,
    expectedRevision: input.expectedRevision,
  }, now);
  if (!decision.allow) return { outcome: decision.code };
  const row = await loadVideo(db, input.videoId);
  if (row === null) return { outcome: "not_found" };
  const at = now.toISOString();
  const video: ProductVideo = { ...toVideo(row), status: "RETIRED", updated_at: at, revision: input.expectedRevision + 1 };
  const result = await runUpdate(db, {
    table: TABLE, id: row.id, expectedRevision: input.expectedRevision,
    operation: {
      key: input.key, actor: actorLabel(principal), action: "video.retire",
      payloadHash: await digestToken(JSON.stringify(["video.retire", row.id, input.expectedRevision])),
    },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    conditions: [{ column: "status", op: "<>", value: "RETIRED" }],
    set: { status: "RETIRED", updated_at: at },
    resourceType: "media",
    result: video,
  });
  return written(result, video);
}

// ------------------------------------------------------------------ reads

export type AdminVideoResult = { outcome: "ok"; state: AdminProductVideo } | { outcome: "unauthorized" | "forbidden" | "not_found" | "invalid_request" | "paused" };

export async function readProductVideo(db: D1Database, principal: Principal, productId: string, now = new Date()): Promise<AdminVideoResult> {
  const decision = authorize(principal, { action: "video.read", resource: { type: "media" } }, now);
  if (!decision.allow) return { outcome: decision.code };
  const product = await loadProduct(db, productId);
  if (product === null) return { outcome: "not_found" };
  const { results } = await db.prepare(`SELECT * FROM ${TABLE} WHERE product_id = ? AND status <> 'RETIRED'`)
    .bind(product.id).all<VideoRow>();
  const videos = results.map(toVideo);
  const sent = await readSnapshotState(db);
  return {
    outcome: "ok",
    state: {
      approved: videos.find((v) => v.status === "APPROVED") ?? null,
      waiting: videos.find((v) => v.status !== "APPROVED") ?? null,
      product_revision: product.revision,
      learning_tags: learningTags(JSON.parse(product.tags) as string[]),
      last_sent: sent.attempted_at === null || sent.outcome === null ? null : { at: sent.attempted_at, outcome: sent.outcome },
    },
  };
}

export interface StoredVideo { object_key: string; byte_size: number; sha256: string }

// The owner may watch a video before approving it.
export async function ownerVideoFile(db: D1Database, principal: Principal, id: string): Promise<StoredVideo | null> {
  if (!authorize(principal, { action: "video.read", resource: { type: "media" } }).allow) return null;
  const row = await loadVideo(db, id);
  return row === null || row.status === "RETIRED" ? null : row;
}

// The same visibility rule as a public catalog picture: approved, of a
// published product, with an offer the storefront shows right now.
export async function publicVideoFile(
  db: D1Database, id: string,
  options: { flags: Readonly<Record<string, boolean>>; surface?: Surface; laklakLinks?: LaklakLinkPolicy | undefined; now?: Date },
): Promise<StoredVideo | null> {
  const channels = enabledChannels(options.flags, options.surface ?? "shop");
  if (channels.size === 0 || !VIDEO_ID.test(id)) return null;
  const { results } = await db.prepare(`
    SELECT o.id, o.sku_id, o.channel, o.status, o.price_tjs_minor, o.availability_state, o.available_qty,
           o.observed_at, o.expires_at, o.eta_min_days, o.eta_max_days, o.destination_ref,
           v.object_key, v.byte_size, v.sha256,
           EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'new_orders' AND active = 1) AS new_orders_paused
    FROM (SELECT * FROM ${TABLE} WHERE id = ? AND ${PUBLIC_VIDEO_PREDICATE}) v
    JOIN products p ON p.id = v.product_id AND p.status = 'PUBLISHED' AND p.scope = 'educational'
    JOIN skus s ON s.product_id = p.id AND s.status = 'ACTIVE'
    JOIN offers o ON o.sku_id = s.id AND o.status = 'PUBLISHED'
  `).bind(id).all<OfferRow & StoredVideo & { new_orders_paused: number }>();
  const first = results[0];
  if (first === undefined) return null;
  const now = (options.now ?? new Date()).toISOString();
  const visible = [...new Set(results.map((r) => r.sku_id))].some((sku) =>
    projectSku(results.filter((r) => r.sku_id === sku), channels, first.new_orders_paused === 1, now, options.laklakLinks).offers.length > 0);
  return visible ? first : null;
}

// ------------------------------------------------------------------ bytes

export type ByteRange = { offset: number; length: number };

// One byte range of a file. null: send the whole file. An iPhone plays a video
// only from a server that answers these (RFC 9110 §14).
export function parseRange(header: string | undefined, size: number): ByteRange | "unsatisfiable" | null {
  if (header === undefined || !/^\s*bytes\s*=/i.test(header)) return null;
  const spec = header.slice(header.indexOf("=") + 1).trim();
  if (spec.includes(",")) return null; // Several ranges at once: the whole file is a valid answer.
  const match = /^(\d{0,15})-(\d{0,15})$/.exec(spec);
  if (match === null || (match[1] === "" && match[2] === "")) return "unsatisfiable";
  if (match[1] === "") {
    const length = Math.min(Number(match[2]), size);
    return length === 0 ? "unsatisfiable" : { offset: size - length, length };
  }
  const offset = Number(match[1]);
  const last = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  return offset >= size || last < offset ? "unsatisfiable" : { offset, length: last - offset + 1 };
}

// 200, 206 or 416 for GET and HEAD. null when the file is missing.
export async function videoResponse(
  bucket: R2Bucket, file: StoredVideo, request: Request, headers: Record<string, string>,
): Promise<Response | null> {
  const etag = `"${file.sha256}"`;
  const base = {
    ...headers, "Content-Type": VIDEO_TYPE, "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes", ETag: etag,
  };
  const ifRange = request.headers.get("If-Range");
  const range = ifRange !== null && ifRange !== etag ? null : parseRange(request.headers.get("Range") ?? undefined, file.byte_size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...base, "Cache-Control": "no-store", "Content-Range": `bytes */${file.byte_size}` } });
  }
  const status = range === null ? 200 : 206;
  const all = {
    ...base, "Content-Length": String(range?.length ?? file.byte_size),
    ...(range === null ? {} : { "Content-Range": `bytes ${range.offset}-${range.offset + range.length - 1}/${file.byte_size}` }),
  };
  if (request.method === "HEAD") {
    return await bucket.head(file.object_key) === null ? null : new Response(null, { status, headers: all });
  }
  const object = await bucket.get(file.object_key, range === null ? {} : { range });
  return object === null ? null : new Response(object.body, { status, headers: all });
}
