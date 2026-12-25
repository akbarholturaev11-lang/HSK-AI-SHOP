import { Hono } from "hono";
import { catalogAgentCredentialSchema, catalogAgentGrantSchema, OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { actorLabel, authorize } from "../auth/policy";
import { OWNER_ACTIVE } from "../auth/credentials";
import { CATALOG_AGENT_SCOPES } from "../db";
import { fail, jsonBody, type AppEnv } from "../http";
import { quarantinedSql } from "../recovery/gates";
import { runStepUpCreate, storedResult } from "../operations";
import { auditInsert } from "../audit";
import { payloadHash } from "../auth/operator";

// A client keeps its random bearer token. The owner approves only its digest;
// no bearer is ever displayed by Shop or sent through the owner browser.
const PREFIX = "shop-catalog:";
const HOUR_MS = 60 * 60 * 1000;
const ACTION = "credential.grant_catalog";
const ROUTE = "/agent-access/catalog";
const UUID = /^[a-f0-9-]{36}$/;
const liveOwner = `SELECT 1 FROM auth_credentials WHERE id = ? AND principal_kind = 'owner'
  AND via = 'direct' AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  AND ${OWNER_ACTIVE} AND NOT ${quarantinedSql("credential", "auth_credentials.id")}`;

export const ownerAgentAccess = new Hono<AppEnv>();

ownerAgentAccess.get(ROUTE, async (c) => {
  const principal = c.get("principal");
  if (principal.via === "bridge") return fail(c, "forbidden");
  const { results } = await c.env.SHOP_DB.prepare(`SELECT id, substr(principal_ref, ?, length(principal_ref) - ?) AS name, expires_at
    FROM auth_credentials WHERE principal_kind = 'agent' AND principal_ref GLOB ?
    AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    AND NOT ${quarantinedSql("credential", "auth_credentials.id")}
    ORDER BY issued_at DESC, id LIMIT 100`).bind(PREFIX.length + 1, PREFIX.length + 37, PREFIX + "*:*")
    .all<{ id: string; name: string; expires_at: string }>();
  c.header("Cache-Control", "no-store");
  return c.json({ credentials: results });
});

ownerAgentAccess.post(ROUTE, async (c) => {
  const principal = c.get("principal");
  if (principal.via === "bridge") return fail(c, "forbidden");
  const input = catalogAgentGrantSchema.safeParse(await jsonBody(c, 1024));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!input.success || !key.success) return fail(c, "invalid_request");
  const decision = authorize(principal, {
    action: ACTION, resource: { type: "credential" }, operationKey: key.data, fields: Object.keys(input.data),
  });
  if (!decision.allow) return fail(c, decision.code);
  const receipt = c.req.header("X-Step-Up-Receipt");
  if (!receipt) return fail(c, "step_up_required");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (input.data.ttl_days === undefined ? 8 : input.data.ttl_days * 24) * HOUR_MS).toISOString();
  const id = crypto.randomUUID();
  const result = await runStepUpCreate(c.env.SHOP_DB, {
    table: "auth_credentials", id, resourceType: "credential",
    operation: { key: key.data, actor: actorLabel(principal), action: ACTION },
    credentialId: principal.credentialId, stepUpReceiptId: receipt,
    approval: { target: input.data.name, body: input.data },
    values: {
      principal_kind: "agent", principal_ref: PREFIX + input.data.name + ":" + id, via: "direct",
      token_digest: input.data.digest, scopes: CATALOG_AGENT_SCOPES,
      issued_at: now.toISOString(), expires_at: expiresAt,
    },
    result: { id, name: input.data.name, expires_at: expiresAt },
  });
  switch (result.outcome) {
    case "applied":
    case "replayed": {
      const view = storedResult(result, (v) => catalogAgentCredentialSchema.parse(v));
      if (view === null) return fail(c, "not_found");
      c.header("Cache-Control", "no-store");
      return c.json(view, result.outcome === "applied" ? 201 : 200);
    }
    case "revoked": return fail(c, "unauthorized");
    case "step_up_required": return fail(c, "step_up_required");
    case "key_reused": return fail(c, "operation_key_reused");
    case "paused": return fail(c, "paused");
    case "conflict": return fail(c, "revision_conflict");
  }
});

// Stop one credential without affecting the rest. A uniquely keyed journal
// row, written only while the credential and owner session are both live,
// anchors the revoke and the audit in the same D1 batch.
ownerAgentAccess.post(ROUTE + "/:id/revoke", async (c) => {
  const principal = c.get("principal");
  if (principal.via === "bridge") return fail(c, "forbidden");
  const id = c.req.param("id");
  if (!id || !UUID.test(id)) return fail(c, "not_found");
  const db = c.env.SHOP_DB;
  const row = await db.prepare("SELECT revoked_at FROM auth_credentials WHERE id = ? AND principal_kind = 'agent' AND principal_ref GLOB ?")
    .bind(id, PREFIX + "*:*").first<{ revoked_at: string | null }>();
  if (row === null) return fail(c, "not_found");
  if (row.revoked_at === null) {
    const key = crypto.randomUUID();
    const actor = actorLabel(principal);
    const action = "credential.revoke";
    const hash = await payloadHash(action, id, {});
    const audit = auditInsert({ actor, action, resourceType: "credential", resourceId: id, outcome: "applied" });
    const columns = Object.keys(audit.values);
    const won = "EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ? AND resource_id = ?)";
    await db.batch([
      db.prepare(`INSERT INTO operation_journal
        (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
        SELECT ?, ?, ?, ?, 'auth_credentials', ?, 1, 2
        WHERE EXISTS (SELECT 1 FROM auth_credentials WHERE id = ? AND principal_kind = 'agent'
          AND principal_ref GLOB ? AND revoked_at IS NULL)
        AND EXISTS (${liveOwner})`).bind(key, actor, action, hash, id, id, PREFIX + "*:*", principal.credentialId),
      db.prepare(`UPDATE auth_credentials SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ? AND ${won}`).bind(id, key, id),
      db.prepare(`INSERT INTO audit_events (${columns.join(", ")}) SELECT ${columns.map(() => "?").join(", ")} WHERE ${won}`)
        .bind(...Object.values(audit.values), key, id),
    ]);
    const done = await db.prepare("SELECT revoked_at FROM auth_credentials WHERE id = ?").bind(id).first<{ revoked_at: string | null }>();
    if (!done?.revoked_at) return fail(c, "unauthorized");
  }
  c.header("Cache-Control", "no-store");
  return c.json({ revoked: true });
});
