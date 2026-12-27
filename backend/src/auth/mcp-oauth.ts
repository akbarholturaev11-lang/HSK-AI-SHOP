// OAuth-only transport credentials. Business commands still use the existing
// auth_credentials/guarded-write/lease layer. Secret values never enter logs,
// journals, browser storage or the database in plaintext.
import { digestToken, MCP_OAUTH_PRINCIPAL_PREFIX, MCP_OAUTH_TOKEN_PREFIX, MCP_UPLOAD_TOKEN_PREFIX } from "./credentials";
import type { Principal } from "./policy";
import { MCP_SCOPES, resourceUrl, type AuthorizationRequest } from "./mcp-oauth-clients";
import { WORKERS_LOCKED_SQL } from "../recovery/gates";

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_SHAPE = /^[A-Za-z0-9._~-]{43,128}$/;
export const CODE_SECONDS = 120;
export const ACCESS_SECONDS = 900;
// As long as the longest API key (shared/src/agent-access.ts).
export const FAMILY_SECONDS = 90 * 86400;
const MAX_ROTATIONS = 100000;
export const UPLOAD_SECONDS = 600;
// Remote hosts refresh from several workers at once. For this long after a
// rotation the used refresh token is refused as "try again" instead of being
// treated as stolen. No second token is ever issued for it, so a thief gains
// nothing.
export const ROTATION_OVERLAP_SECONDS = 60;

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function randomSecret(): string { return base64url(crypto.getRandomValues(new Uint8Array(32))); }
export async function challengeFor(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}
export const timeAfter = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString();

type Family = {
  id: string; owner_ref: string; client_id: string; redirect_uri: string;
  resource: string; scope: string; code_challenge: string; code_expires_at: string;
  code_used_at: string | null; code_attempts: number; expires_at: string;
  revoked_at: string | null; rotation_count: number;
};
type RefreshRow = Family & { consumed_at: string | null };
type Tokens = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token?: string; scope: string };
type Exchange = { ok: true; tokens: Tokens } | { ok: false; error: "invalid_grant" | "invalid_scope" | "temporarily_unavailable" };
const failed = { ok: false, error: "invalid_grant" } as const;
const busy = { ok: false, error: "temporarily_unavailable" } as const;
// The same rule as quarantinedSql, asked from the open quarantine rows: a
// family collects thousands of ended credentials in 90 days.
const familyActive = "g.revoked_at IS NULL AND g.expires_at > ? AND EXISTS (SELECT 1 FROM operators o WHERE o.id=g.owner_ref AND o.status='active')" +
  " AND NOT " + WORKERS_LOCKED_SQL +
  " AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q CROSS JOIN auth_credentials ac ON ac.id=q.ref_id WHERE q.state='OPEN' AND q.ref_type='credential' AND ac.principal_kind='agent' AND ac.principal_ref='shop-mcp:' || g.id)";

function scopes(scope: string): string {
  return JSON.stringify(MCP_SCOPES.filter(s => scope.split(" ").includes(s)));
}
// A client may ask for less than the owner approved, never for more.
function narrowed(approved: string, requested: string | undefined): string | null {
  if (requested === undefined) return approved;
  // The owner may have chosen the short term; repeating the wish is no error.
  const wanted = requested.split(" ").filter(s => s !== "offline_access"), have = approved.split(" ");
  if (wanted.some(s => !have.includes(s))) return null;
  return have.filter(s => wanted.includes(s) || s === "offline_access").join(" ");
}

export function grantFields(req: AuthorizationRequest, owner: string, platform: string, digest: string, now: Date) {
  return {
    owner_ref: owner, client_id: req.client_id, platform, redirect_uri: req.redirect_uri,
    resource: req.resource, scope: req.scope, code_digest: digest, code_challenge: req.code_challenge,
    code_expires_at: timeAfter(now, CODE_SECONDS), issued_at: now.toISOString(),
    expires_at: timeAfter(now, req.scope.split(" ").includes("offline_access") ? FAMILY_SECONDS : CODE_SECONDS + ACCESS_SECONDS),
  };
}

async function tokenPair(family: Family, scope: string, now: Date) {
  const access = MCP_OAUTH_TOKEN_PREFIX + randomSecret();
  const refresh = family.scope.split(" ").includes("offline_access") ? "hskr_" + randomSecret() : null;
  const expiry = new Date(Math.min(Date.parse(family.expires_at), now.getTime() + ACCESS_SECONDS * 1000)).toISOString();
  return {
    access, refresh, accessDigest: await digestToken(access), refreshDigest: refresh === null ? null : await digestToken(refresh),
    id: crypto.randomUUID(), expiry,
    response: { access_token: access, token_type: "Bearer" as const, expires_in: Math.floor((Date.parse(expiry) - now.getTime()) / 1000), ...(refresh === null ? {} : {refresh_token:refresh}), scope },
  };
}
type Pair = Awaited<ReturnType<typeof tokenPair>>;

// Both statements are conditioned on a fresh random winning marker inside
// the same D1 batch. A failed guard cannot issue any credential or refresh.
function insertPair(db: D1Database, family: Family, pair: Pair, marker: string, now: Date) {
  const won = "EXISTS (SELECT 1 FROM mcp_oauth_grants g WHERE g.id=? AND g.exchange_marker=? AND g.revoked_at IS NULL)";
  return [
    db.prepare(`INSERT INTO auth_credentials
      (id, principal_kind, principal_ref, token_digest, scopes, issued_at, expires_at, via)
      SELECT ?, 'agent', ?, ?, ?, ?, ?, 'direct' WHERE ${won}`)
      .bind(pair.id, MCP_OAUTH_PRINCIPAL_PREFIX + family.id, pair.accessDigest, scopes(pair.response.scope), now.toISOString(), pair.expiry, family.id, marker),
    ...(pair.refreshDigest === null ? [] : [db.prepare(`INSERT INTO mcp_oauth_refresh_tokens (digest, grant_id, access_id, issued_at)
      SELECT ?, ?, ?, ? WHERE ${won}`).bind(pair.refreshDigest, family.id, pair.id, now.toISOString(), family.id, marker)]),
  ];
}

export async function exchangeCode(db: D1Database, input: {
  code: string; client: string; redirect: string; verifier: string; resource: string; scope?: string;
}, now = new Date()): Promise<Exchange> {
  if (!TOKEN_SHAPE.test(input.code) || !VERIFIER_SHAPE.test(input.verifier)) return failed;
  const digest = await digestToken(input.code);
  const family = await db.prepare(`SELECT g.* FROM mcp_oauth_grants g WHERE g.code_digest=? AND g.client_id=? AND g.redirect_uri=? AND g.resource=? AND ${familyActive}`)
    .bind(digest, input.client, input.redirect, input.resource, now.toISOString()).first<Family>();
  if (!family) return failed;
  const proven = await challengeFor(input.verifier) === family.code_challenge;
  // OAuth 2.1 §4.1.3: a code presented again ends everything issued from it.
  // Only the holder of the verifier can do that, so a leaked code alone cannot
  // disconnect the agent.
  if (family.code_used_at !== null) {
    if (proven) await revokeFamily(db,family.id,"code_reused",now);
    return failed;
  }
  if (family.code_expires_at <= now.toISOString() || family.code_attempts >= 5) return failed;
  const scope = narrowed(family.scope, input.scope);
  if (scope === null) return {ok:false,error:"invalid_scope"};
  if (!proven) {
    await db.prepare("UPDATE mcp_oauth_grants SET code_attempts=code_attempts+1 WHERE id=? AND code_attempts<5 AND code_used_at IS NULL AND code_expires_at>?").bind(family.id,now.toISOString()).run();
    return failed;
  }
  const pair = await tokenPair(family, scope, now);
  if (pair.response.expires_in < 1) return failed;
  const marker = crypto.randomUUID();
  const result = await db.batch([
    db.prepare(`UPDATE mcp_oauth_grants AS g SET code_used_at=?, exchange_marker=?, last_rotated_at=?, scope=?
      WHERE g.id=? AND g.code_digest=? AND g.client_id=? AND g.redirect_uri=? AND g.resource=?
      AND g.code_used_at IS NULL AND g.code_attempts<5 AND g.code_expires_at>? AND ${familyActive}`)
      .bind(now.toISOString(), marker, now.toISOString(), scope, family.id, digest, input.client, input.redirect, input.resource, now.toISOString(), now.toISOString()),
    ...insertPair(db, family, pair, marker, now),
  ]);
  if ((result[0]?.meta.changes ?? 0) !== 1) {
    const used=await db.prepare("SELECT code_used_at FROM mcp_oauth_grants WHERE id=?").bind(family.id).first<{code_used_at:string|null}>();
    if(used?.code_used_at) await revokeFamily(db,family.id,"code_reused",now);
    return failed;
  }
  return { ok: true, tokens: pair.response };
}

// On confirmed refresh-token reuse or explicit RFC7009 revocation, fence the
// grant and every access credential atomically. The grant guard also blocks
// an in-flight business write that has not yet committed.
async function revokeFamily(db: D1Database, id: string, reason: "code_reused" | "refresh_reused" | "host_request", now: Date) {
  const marker = crypto.randomUUID();
  await db.batch([
    db.prepare("UPDATE mcp_oauth_grants SET revoked_at=?, exchange_marker=?, revision=revision+1 WHERE id=? AND revoked_at IS NULL")
      .bind(now.toISOString(), marker, id),
    db.prepare("UPDATE auth_credentials SET revoked_at=? WHERE principal_ref=? AND principal_kind='agent' AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM mcp_oauth_grants WHERE id=? AND exchange_marker=?)")
      .bind(now.toISOString(), MCP_OAUTH_PRINCIPAL_PREFIX + id, id, marker),
    db.prepare("INSERT INTO audit_events (actor,action,resource_type,resource_id,outcome,detail) SELECT ?, 'credential.revoke', 'credential', ?, 'applied', json_object('reason', ?) WHERE EXISTS (SELECT 1 FROM mcp_oauth_grants WHERE id=? AND exchange_marker=?)")
      .bind("agent:" + MCP_OAUTH_PRINCIPAL_PREFIX + id, id, reason, id, marker),
  ]);
}

export async function exchangeRefresh(db: D1Database, input: {
  refresh: string; client: string; resource: string; scope?: string;
}, now = new Date()): Promise<Exchange> {
  if (!/^hskr_[A-Za-z0-9_-]{43}$/.test(input.refresh)) return failed;
  const digest = await digestToken(input.refresh);
  const row = await db.prepare(`SELECT g.*,r.consumed_at FROM mcp_oauth_refresh_tokens r JOIN mcp_oauth_grants g ON g.id=r.grant_id WHERE r.digest=? AND g.client_id=? AND g.resource=? AND ${familyActive}`)
    .bind(digest, input.client, input.resource, now.toISOString()).first<RefreshRow>();
  if (!row) return failed;
  if (row.consumed_at !== null) {
    if (now.getTime() < Date.parse(row.consumed_at) + ROTATION_OVERLAP_SECONDS * 1000) return busy;
    await revokeFamily(db,row.id,"refresh_reused",now);
    return failed;
  }
  const scope = narrowed(row.scope, input.scope);
  if (scope === null) return {ok:false,error:"invalid_scope"};
  if (row.rotation_count >= MAX_ROTATIONS) return failed;
  const pair = await tokenPair(row, scope, now);
  if (pair.response.expires_in < 1 || pair.refreshDigest === null) return failed;
  const marker = crypto.randomUUID();
  const result = await db.batch([
    db.prepare(`UPDATE mcp_oauth_refresh_tokens SET consumed_at=?, exchange_marker=?
      WHERE digest=? AND consumed_at IS NULL AND grant_id=? AND EXISTS (SELECT 1 FROM mcp_oauth_grants g WHERE g.id=? AND g.client_id=? AND g.resource=? AND g.rotation_count<? AND ${familyActive})`)
      .bind(now.toISOString(), marker, digest, row.id, row.id, input.client, input.resource, MAX_ROTATIONS, now.toISOString()),
    db.prepare("UPDATE mcp_oauth_grants SET exchange_marker=?, last_rotated_at=?, scope=?, rotation_count=rotation_count+1 WHERE id=? AND EXISTS (SELECT 1 FROM mcp_oauth_refresh_tokens WHERE digest=? AND exchange_marker=?)")
      .bind(marker,now.toISOString(),scope,row.id,digest,marker),
    // Upload permits are not touched, they end on their own.
    db.prepare("UPDATE auth_credentials SET revoked_at=? WHERE revoked_at IS NULL AND id=(SELECT access_id FROM mcp_oauth_refresh_tokens WHERE digest=? AND exchange_marker=?)")
      .bind(now.toISOString(),digest,marker),
    ...insertPair(db, row, pair, marker, now),
  ]);
  // Lost to a parallel refresh, or the grant ended meanwhile: the next attempt tells.
  if ((result[0]?.meta.changes ?? 0) !== 1) return busy;
  return {ok:true,tokens:pair.response};
}

export async function revokeToken(db: D1Database, token: string, client: string, origin: string, now = new Date()) {
  if (!/^(?:hskr_|hskm_)[A-Za-z0-9_-]{43}$/.test(token)) return;
  const digest = await digestToken(token);
  const sql = token.startsWith("hskr_")
    ? "SELECT g.id FROM mcp_oauth_grants g JOIN mcp_oauth_refresh_tokens r ON r.grant_id=g.id WHERE r.digest=? AND g.client_id=? AND g.resource=?"
    : "SELECT g.id FROM mcp_oauth_grants g JOIN auth_credentials a ON a.principal_ref='shop-mcp:' || g.id AND a.principal_kind='agent' WHERE a.token_digest=? AND g.client_id=? AND g.resource=?";
  const row = await db.prepare(sql).bind(digest,client,resourceUrl(origin)).first<{id:string}>();
  if (row) await revokeFamily(db,row.id,"host_request",now);
}

// A remote agent has no token it could send a file with: the host keeps the
// access token to itself. So it asks for a permit that only opens the evidence
// upload, for one file. Ending the connection ends its permits too, because
// they are credentials of the same agent.
export async function issueUploadPermit(db: D1Database, p: Principal, now = new Date()): Promise<{ token: string; expires_at: string } | null> {
  const token = MCP_UPLOAD_TOKEN_PREFIX + randomSecret(), expires_at = timeAfter(now, UPLOAD_SECONDS);
  const made = await db.prepare(`INSERT INTO auth_credentials (id, principal_kind, principal_ref, token_digest, scopes, issued_at, expires_at, via)
    SELECT ?, 'agent', ?, ?, '["catalog.prepare"]', ?, ?, 'direct'
    WHERE EXISTS (SELECT 1 FROM auth_credentials WHERE id=? AND revoked_at IS NULL AND expires_at>?)`)
    .bind(crypto.randomUUID(), p.ref, await digestToken(token), now.toISOString(), expires_at, p.credentialId, now.toISOString()).run();
  return made.meta.changes === 1 ? { token, expires_at } : null;
}
