// Step 3.3. Evidence routes, mounted under the owner, customer and agent
// groups (index.ts), so the group guard has already resolved the caller.
//
//   POST /?kind=<kind>          raw file body, Content-Type, Idempotency-Key
//   GET  /:id                   metadata the caller may see
//   POST /:id/ticket            60-second single-use ticket
//   GET  /content/:token        the bytes, served inert
import { Hono } from "hono";
import { evidenceKindSchema, EXPECTED_INQUIRY_OWNER_HEADER, OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { authorize, type Principal } from "../auth/policy";
import { fail, type AppContext, type AppEnv } from "../http";
import { inspectEvidence, MAX_EVIDENCE_BYTES } from "../evidence/sniff";
import {
  auditDenied,
  canReadEvidence,
  issueTicket,
  loadEvidence,
  redeemTicket,
  toRecord,
  UPLOAD_KINDS,
  uploadEvidence,
} from "../evidence/store";

export const evidence = new Hono<AppEnv>();

const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

// Reads the body but stops as soon as it passes the limit, so an oversized
// upload is never held in memory whole.
async function readCapped(c: AppContext, max: number): Promise<Uint8Array | "too_large"> {
  const declared = Number(c.req.header("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > max) return "too_large";
  const body = c.req.raw.body;
  if (body === null) return new Uint8Array();
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return "too_large";
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

evidence.post("/", async (c) => {
  const principal = c.get("principal");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const kind = evidenceKindSchema.safeParse(c.req.query("kind"));
  if (!key.success || !kind.success) return fail(c, "invalid_request");
  const decision = authorize(principal, {
    action: "evidence.upload",
    resource: { type: "evidence" },
    operationKey: key.data,
  });
  if (!decision.allow) return fail(c, decision.code);
  const isReference = kind.data === "custom_reference_photo";
  const fixtureTtl = c.get("config").customReferenceFixtureTtlSeconds;
  const intent = operationKeySchema.safeParse(c.req.query("intent"));
  let customReference: { intentKey: string; expiresAt: string } | undefined;
  if (isReference) {
    if (principal.kind !== "customer" || fixtureTtl === null) return fail(c, "forbidden");
    const expectedOwner = c.req.header(EXPECTED_INQUIRY_OWNER_HEADER);
    if (!intent.success || !expectedOwner) return fail(c, "invalid_request");
    if (expectedOwner !== principal.ref) return fail(c, "state_conflict");
    customReference = { intentKey: intent.data, expiresAt: new Date(Date.now() + fixtureTtl * 1_000).toISOString() };
  } else if (!UPLOAD_KINDS[principal.kind].includes(kind.data)) return fail(c, "forbidden");

  const declared = (c.req.header("Content-Type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const bytes = await readCapped(c, MAX_EVIDENCE_BYTES);
  if (bytes === "too_large") return fail(c, "payload_too_large");
  const checked = inspectEvidence(bytes, declared);
  if (!checked.ok || (isReference && !checked.type.startsWith("image/"))) return fail(c, "unsupported_media_type");

  const result = await uploadEvidence(c.env.SHOP_DB, c.env.SHOP_MEDIA, principal, {
    kind: kind.data,
    type: checked.type,
    bytes: checked.bytes,
    operationKey: key.data,
    ...(customReference ? { customReference } : {}),
  });
  switch (result.outcome) {
    case "applied":
      return c.json(result.record, 201);
    case "replayed":
      return c.json(result.record, 200);
    case "key_reused":
      return fail(c, "operation_key_reused");
    case "revoked":
      return fail(c, "unauthorized");
    case "paused":
      return fail(c, "paused");
    case "reference_unavailable":
      return fail(c, "state_conflict");
  }
});

// Shared access path for metadata and tickets: the policy decides whether
// this actor may read evidence at all, then the row must be the caller's
// (or the caller is the owner). Every refusal answers not_found and leaves a
// denied audit row.
async function visibleRow(c: AppContext, principal: Principal, id: string, action: "evidence.read" | "evidence.ticket") {
  const row = await loadEvidence(c.env.SHOP_DB, id, c.get("config").customReferenceFixtureTtlSeconds !== null);
  const decision = authorize(principal, {
    action: "evidence.read",
    resource: { type: "evidence", ownerRef: row?.owner_kind === "customer" ? row.owner_ref : null },
  });
  if (decision.allow && row !== null && await canReadEvidence(c.env.SHOP_DB, row, principal)) return { row };
  if (!decision.allow && decision.code !== "not_found") return { code: decision.code };
  await auditDenied(c.env.SHOP_DB, principal, action, id);
  return { code: "not_found" as const };
}

evidence.get("/content/:token", async (c) => {
  const got = await redeemTicket(c.env.SHOP_DB, c.env.SHOP_MEDIA, c.get("principal"), c.req.param("token"), new Date(),
    c.get("config").customReferenceFixtureTtlSeconds !== null);
  if (got === null) return fail(c, "not_found");
  const { row, object } = got;
  const inline = row.content_type.startsWith("image/");
  const name = `${row.id}.${EXTENSION[row.content_type] ?? "bin"}`;
  return c.body(object.body, 200, {
    "Content-Type": row.content_type,
    "Content-Length": String(row.byte_size),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
});

evidence.get("/:id", async (c) => {
  const principal = c.get("principal");
  const got = await visibleRow(c, principal, c.req.param("id"), "evidence.read");
  if ("code" in got) return fail(c, got.code);
  return c.json(toRecord(got.row), 200);
});

evidence.post("/:id/ticket", async (c) => {
  const principal = c.get("principal");
  const got = await visibleRow(c, principal, c.req.param("id"), "evidence.ticket");
  if ("code" in got) return fail(c, got.code);
  const ticket = await issueTicket(c.env.SHOP_DB, principal, got.row);
  if (ticket === null) return fail(c, "unauthorized");
  return c.json(ticket, 201);
});
