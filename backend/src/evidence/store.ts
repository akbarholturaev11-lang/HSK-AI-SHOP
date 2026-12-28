// Step 3.3. Private evidence references (PLAN S15.02a, S15.03a).
//
// - Bytes live in the private R2 bucket under a random key that never leaves
//   the server. Clients see only an evidence id.
// - The uploader owns the row. The owner reads every row; anyone else reads
//   only rows they uploaded, and an agent also the supplier photos linked to
//   a job in its scope. A foreign or unknown id answers not_found and
//   writes a "denied" audit row, so probing leaves a trace.
// - Content is fetched with a ticket: 60 seconds, single use, bound to the
//   credential that asked and to one evidence id.
// - File content is data. Nothing in it is parsed for meaning, logged or
//   copied into a row; only the server-built facts (kind, type, size,
//   digest) are stored.
import { evidenceRecordSchema, ROUTINE_SCOPE, type ErrorCode, type EvidenceKind, type EvidenceRecord } from "@hsk-ai-shop/shared";
import { actorLabel, authorize, pauseScopesFor, POLICY, type Principal, type PrincipalKind } from "../auth/policy";
import { digestToken } from "../auth/credentials";
import { pauseActive, priorCreate } from "../db";
import { auditInsert, recordAudit } from "../audit";
import { runCreate, storedResult } from "../operations";
import { quarantinedSql } from "../recovery/gates";
import type { EvidenceType } from "./sniff";

export const TICKET_TTL_MS = 60 * 1000;
const TABLE = "evidence_objects";
const EVIDENCE_ID = /^ev_[A-Za-z0-9_-]{22}$/;
const TICKET_TOKEN = /^evt_[A-Za-z0-9_-]{43}$/;

// Kinds each actor may upload. The owner may file any kind; a customer only
// a payment receipt; an agent only what catalog preparation needs.
export const UPLOAD_KINDS: Record<PrincipalKind, readonly EvidenceKind[]> = {
  owner: ["payment_receipt", "listing_capture", "delivery_proof", "supplier_document"],
  customer: ["payment_receipt"],
  agent: ["listing_capture", "supplier_document", "delivery_proof"],
  service: [],
};

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const random = (n: number) => base64url(crypto.getRandomValues(new Uint8Array(n)));

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const isEvidenceId = (id: string) => EVIDENCE_ID.test(id);
export const isTicketToken = (token: string) => TICKET_TOKEN.test(token);

interface EvidenceRow {
  id: string;
  kind: EvidenceKind;
  owner_kind: PrincipalKind;
  owner_ref: string;
  content_type: EvidenceType;
  byte_size: number;
  sha256: string;
  object_key: string;
  created_at: string;
  custom_reference_intent_key?: string | null;
}

export function toRecord(r: EvidenceRow): EvidenceRecord {
  return {
    id: r.id,
    kind: r.kind,
    content_type: r.content_type,
    byte_size: r.byte_size,
    sha256: r.sha256,
    created_at: r.created_at,
  };
}

// Normal business uses never receive a reference photo as a legacy image capture.
export async function loadEvidence(db: D1Database, id: string, includeReference = false): Promise<EvidenceRow | null> {
  if (!isEvidenceId(id)) return null;
  return db
    .prepare(
      // Step 3.8: evidence whose object a restore found missing or changed
      // stays out of use until it is recovered.
      `SELECT id, CASE WHEN custom_reference_intent_key IS NOT NULL THEN 'custom_reference_photo' ELSE kind END AS kind,
         owner_kind, owner_ref, content_type, byte_size, sha256, object_key, created_at, custom_reference_intent_key
       FROM evidence_objects WHERE id = ? AND NOT ${quarantinedSql("evidence", "evidence_objects.id")}
         AND (custom_reference_intent_key IS NULL OR (? = 1 AND custom_reference_expires_at >
           strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))`,
    )
    .bind(id, includeReference ? 1 : 0)
    .first<EvidenceRow>();
}

export function visibleTo(row: EvidenceRow, p: Principal): boolean {
  return p.kind === "owner" || (row.owner_kind === p.kind && row.owner_ref === p.ref);
}

// Source photos and supplier documents linked to an agent job are its input:
// any agent with that job's scope may open and cite them, whoever uploaded
// them. Only the owner or the uploader can create the link (jobs/index.ts).
async function linkedToAgentJob(db: D1Database, row: EvidenceRow, p: Principal): Promise<boolean> {
  if (p.kind !== "agent" || p.scopes.length === 0 || !["listing_capture", "supplier_document"].includes(row.kind)) return false;
  return (await db.prepare(`SELECT 1 FROM job_outputs o JOIN agent_jobs j ON j.id = o.job_id
    WHERE o.evidence_id = ? AND j.runner = 'agent' AND j.agent_scope IN (${p.scopes.map(() => "?").join(", ")}) LIMIT 1`)
    .bind(row.id, ...p.scopes).first()) !== null;
}

// References become visible to the owner only after this precise intent
// committed an order which actually contains the photo, and to an agent with
// the routine-work right while it looks for those goods (panel plan 4.1). A
// held, draft or uploaded image is nobody's input.
const seesReferences = (p: Principal) => p.kind === "agent" && p.scopes.includes(ROUTINE_SCOPE);

export async function canReadEvidence(db: D1Database, row: EvidenceRow, p: Principal): Promise<boolean> {
  if (row.kind !== "custom_reference_photo") return visibleTo(row, p) || linkedToAgentJob(db, row, p);
  if (p.kind !== "customer" && p.kind !== "owner" && !seesReferences(p)) return false;
  if (p.kind === "customer") {
    if (p.ref !== row.owner_ref) return false;
    return (await db.prepare("SELECT 1 FROM customers WHERE id = ? AND status = 'active'")
      .bind(p.ref).first()) !== null;
  }
  return (await db.prepare(`SELECT 1 FROM orders o
    JOIN order_items i ON i.order_id=o.id AND i.customer_id=o.customer_id AND i.item_kind='custom_inquiry'
    JOIN json_each(i.attachment_evidence_ids) j ON j.value=?
    WHERE o.customer_id=? AND o.intent_key=? AND o.order_kind='custom_inquiry'
      AND o.order_status IN ('inquiry_submitted','quote_pending') LIMIT 1`)
    .bind(row.id, row.owner_ref, row.custom_reference_intent_key ?? "").first()) !== null;
}

// For later steps that attach evidence to an order, offer or delivery: the
// reference must exist, belong to the caller (or the caller is the owner)
// and be one of the expected kinds. A foreign reference is refused.
export async function assertEvidenceUsable(
  db: D1Database,
  p: Principal,
  id: string,
  kinds: readonly EvidenceKind[],
): Promise<boolean> {
  const row = await loadEvidence(db, id);
  return row !== null && kinds.includes(row.kind) && (visibleTo(row, p) || await linkedToAgentJob(db, row, p));
}

export async function auditDenied(db: D1Database, p: Principal, action: "evidence.read" | "evidence.ticket", id: string) {
  await recordAudit(db, { actor: actorLabel(p), action, resourceType: "evidence", resourceId: id, outcome: "denied" });
}

export type UploadResult =
  | { outcome: "applied" | "replayed"; record: EvidenceRecord }
  | { outcome: "revoked" | "paused" | "key_reused" | "reference_unavailable" };

// `bytes` must already have passed inspectEvidence (sniff.ts).
export async function uploadEvidence(
  db: D1Database,
  media: R2Bucket,
  p: Principal,
  input: { kind: EvidenceKind; type: EvidenceType; bytes: Uint8Array; operationKey: string;
    customReference?: { intentKey: string; expiresAt: string } },
): Promise<UploadResult> {
  const reference = input.customReference;
  if ((input.kind === "custom_reference_photo") !== (reference !== undefined) ||
      (reference && (p.kind !== "customer" || !input.type.startsWith("image/")))) {
    return { outcome: "reference_unavailable" };
  }
  const sha256 = await sha256Hex(input.bytes);
  const operation = {
    key: input.operationKey,
    actor: actorLabel(p),
    action: "evidence.upload",
    payloadHash: await digestToken(JSON.stringify(["evidence.upload", input.kind, input.type, sha256,
      ...(reference ? [reference.intentKey] : [])])),
  };
  // A repeat returns the stored first result without storing the bytes again.
  const replayed = async (r: { result?: string }): Promise<UploadResult> => {
    const record = storedResult(r, (v) => evidenceRecordSchema.parse(v));
    if (record === null) throw new Error("evidence upload stored no result");
    if (reference && await loadEvidence(db, record.id, true) === null) return { outcome: "reference_unavailable" };
    return { outcome: "replayed", record };
  };
  const prior = await priorCreate(db, TABLE, operation);
  if (prior?.outcome === "replayed") return replayed(prior);
  if (prior?.outcome === "key_reused") return prior;
  const pauses = reference ? ["new_orders"] : pauseScopesFor(POLICY["evidence.upload"], p);
  if (await pauseActive(db, pauses)) return { outcome: "paused" };

  const id = `ev_${random(16)}`;
  const objectKey = `evidence/${random(24)}`;
  const record: EvidenceRecord = {
    id,
    kind: input.kind,
    content_type: input.type,
    byte_size: input.bytes.length,
    sha256,
    created_at: new Date().toISOString(),
  };
  await media.put(objectKey, input.bytes, { httpMetadata: { contentType: input.type } });
  let kept = false;
  try {
    const result = await runCreate(db, {
      table: TABLE,
      id,
      operation,
      credentialId: p.credentialId,
      pauseScopes: pauses,
      values: {
        kind: reference ? "listing_capture" : input.kind,
        ...(reference ? { custom_reference_intent_key: reference.intentKey, custom_reference_expires_at: reference.expiresAt } : {}),
        owner_kind: p.kind,
        owner_ref: p.ref,
        content_type: input.type,
        byte_size: input.bytes.length,
        sha256,
        object_key: objectKey,
        created_at: record.created_at,
      },
      resourceType: "evidence",
      audit: { kind: input.kind, content_type: input.type, byte_size: input.bytes.length },
      result: record,
    });
    if (result.outcome === "applied") {
      kept = true;
      return { outcome: "applied", record };
    }
    if (result.outcome === "replayed") return replayed(result);
    return result;
  } catch (err) {
    if (reference) {
      if (err instanceof Error && err.message.includes("custom_reference_not_open")) return { outcome: "reference_unavailable" };
      // An unknown D1 result may already have committed. Keep its bytes and
      // let the existing orphan reconciler handle a truly unreferenced object.
      kept = true;
    }
    throw err;
  } finally {
    // The object is ours only if this call created the row. Otherwise remove
    // it; a failed delete leaves an orphan for the 3.8 reconciliation.
    if (!kept) await media.delete(objectKey).catch(() => undefined);
  }
}

// Issues a ticket for content the caller may see. Commits only while the
// caller's credential is still live.
export async function issueTicket(
  db: D1Database,
  p: Principal,
  row: EvidenceRow,
  now: Date = new Date(),
): Promise<{ token: string; expires_at: string } | null> {
  const token = `evt_${random(32)}`;
  const expiresAt = new Date(now.getTime() + TICKET_TTL_MS).toISOString();
  const audit = auditInsert({
    actor: actorLabel(p),
    action: "evidence.ticket",
    resourceType: "evidence",
    resourceId: row.id,
    outcome: "applied",
  });
  const ticketId = crypto.randomUUID();
  const live =
    "EXISTS (SELECT 1 FROM auth_credentials WHERE id = ? AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
  const [insert] = await db.batch([
    db
      .prepare(
        `INSERT INTO evidence_tickets (id, evidence_id, credential_id, token_digest, expires_at) SELECT ?, ?, ?, ?, ? WHERE ${live}`,
      )
      .bind(ticketId, row.id, p.credentialId, await digestToken(token), expiresAt, p.credentialId),
    db
      .prepare(
        `INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome, detail) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM evidence_tickets WHERE id = ?)`,
      )
      .bind(...Object.values(audit.values), ticketId),
  ]);
  return (insert?.meta.changes ?? 0) === 1 ? { token, expires_at: expiresAt } : null;
}

// Consumes a ticket. Only the credential it was issued to can use it, once,
// before it expires. Another credential's attempt does not consume it.
export async function redeemTicket(
  db: D1Database,
  media: R2Bucket,
  p: Principal,
  token: string,
  now: Date = new Date(),
  includeReference = false,
): Promise<{ row: EvidenceRow; object: R2ObjectBody } | null> {
  if (!isTicketToken(token)) return null;
  const claimed = await db
    .prepare(
      "UPDATE evidence_tickets SET consumed_at = ? WHERE token_digest = ? AND credential_id = ? AND consumed_at IS NULL AND expires_at > ? RETURNING evidence_id",
    )
    .bind(now.toISOString(), await digestToken(token), p.credentialId, now.toISOString())
    .first<{ evidence_id: string }>();
  if (claimed === null) return null;
  const row = await loadEvidence(db, claimed.evidence_id, includeReference);
  if (row === null || !(await canReadEvidence(db, row, p))) return null;
  const object = await media.get(row.object_key);
  if (object === null) return null;
  await recordAudit(db, {
    actor: actorLabel(p),
    action: "evidence.read",
    resourceType: "evidence",
    resourceId: row.id,
    outcome: "read",
  });
  return { row, object };
}

// The bytes of one image for a Remote MCP client, under the same access
// check, ticket and audit rows as the REST download.
export async function readEvidenceImage(db: D1Database, media: R2Bucket, p: Principal, id: string, maxBytes: number):
Promise<{ ok: true; record: EvidenceRecord; bytes: Uint8Array } | { ok: false; code: ErrorCode; reason?: string }> {
  const row = await loadEvidence(db, id, seesReferences(p));
  const decision = authorize(p, { action: "evidence.read", resource: { type: "evidence", ownerRef: row?.owner_kind === "customer" ? row.owner_ref : null } });
  if (!decision.allow && decision.code !== "not_found") return { ok: false, code: decision.code };
  if (!decision.allow || row === null || !(await canReadEvidence(db, row, p))) {
    await auditDenied(db, p, "evidence.read", id);
    return { ok: false, code: "not_found" };
  }
  if (!row.content_type.startsWith("image/")) return { ok: false, code: "unsupported_media_type", reason: "not_an_image" };
  if (row.byte_size > maxBytes) return { ok: false, code: "payload_too_large" };
  const ticket = await issueTicket(db, p, row);
  const got = ticket === null ? null : await redeemTicket(db, media, p, ticket.token, new Date(), seesReferences(p));
  if (got === null) return { ok: false, code: ticket === null ? "unauthorized" : "not_found" };
  return { ok: true, record: toRecord(got.row), bytes: new Uint8Array(await got.object.arrayBuffer()) };
}

// Bounded cleanup, run by the Worker schedule and after each new photo, so it
// happens without a schedule too. An expired photo cannot be served even
// before that. Never delete another evidence purpose or modify order/payment
// history.
export async function pruneExpiredReferencePhotos(db: D1Database, media: R2Bucket, now: Date): Promise<void> {
  const expired = await db.prepare(`SELECT id, object_key FROM evidence_objects
    WHERE custom_reference_intent_key IS NOT NULL AND custom_reference_expires_at <= ?
    ORDER BY custom_reference_expires_at, id LIMIT 16`).bind(now.toISOString()).all<{ id: string; object_key: string }>();
  for (const row of expired.results) {
    // Guard the row before deleting its private, unique object. An R2 retry
    // can finish cleanup while the expired DB metadata remains addressable.
    await media.delete(row.object_key);
    const expiredFence = "id=? AND object_key=? AND custom_reference_intent_key IS NOT NULL AND custom_reference_expires_at <= ?";
    await db.batch([
      db.prepare(`DELETE FROM evidence_tickets WHERE evidence_id IN (SELECT id FROM evidence_objects WHERE ${expiredFence})`)
        .bind(row.id, row.object_key, now.toISOString()),
      db.prepare(`DELETE FROM evidence_objects WHERE ${expiredFence}`).bind(row.id, row.object_key, now.toISOString()),
    ]);
  }
}
