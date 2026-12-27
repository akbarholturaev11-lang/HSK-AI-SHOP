// Step 3.1. Issue, resolve and revoke opaque credentials (PLAN S15.02b).
// The token is shown once at issue time; only its SHA-256 digest is stored.
import type { Principal, PrincipalKind } from "./policy";
import { quarantinedSql } from "../recovery/gates";
import { PRINCIPAL_KINDS } from "./policy";

const TOKEN_PREFIX: Record<PrincipalKind, string> = {
  owner: "hsko_",
  customer: "hskc_",
  agent: "hska_",
  service: "hsks_",
};
const TOKEN_BODY = /^[A-Za-z0-9_-]{43}$/;
export const MCP_OAUTH_TOKEN_PREFIX = "hskm_";
export const MCP_OAUTH_PRINCIPAL_PREFIX = "shop-mcp:";
// Lets a remote agent send one file to the evidence route and nothing else.
export const MCP_UPLOAD_TOKEN_PREFIX = "hsku_";
export const isMcpUploadToken = (token: string) => token.startsWith(MCP_UPLOAD_TOKEN_PREFIX) && TOKEN_BODY.test(token.slice(MCP_UPLOAD_TOKEN_PREFIX.length));
export const isMcpOAuthToken = (token: string) => token.startsWith(MCP_OAUTH_TOKEN_PREFIX) && TOKEN_BODY.test(token.slice(MCP_OAUTH_TOKEN_PREFIX.length));

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function digestToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Cheap shape check so a malformed header never reaches the database.
export function tokenKind(token: string): PrincipalKind | null {
  if (isMcpOAuthToken(token) || isMcpUploadToken(token)) return "agent";
  for (const kind of PRINCIPAL_KINDS) {
    const prefix = TOKEN_PREFIX[kind];
    if (token.startsWith(prefix) && TOKEN_BODY.test(token.slice(prefix.length))) return kind;
  }
  return null;
}

export interface IssueInput {
  kind: PrincipalKind;
  ref: string;
  ttlSeconds: number;
  scopes?: readonly string[];
  // Step 4.5. Owner credentials from the parent admin bridge only.
  via?: "direct" | "bridge";
  now?: Date;
}

export async function issueCredential(
  db: D1Database,
  input: IssueInput,
): Promise<{ id: string; token: string; expiresAt: string }> {
  if (!Number.isSafeInteger(input.ttlSeconds) || input.ttlSeconds <= 0) {
    throw new Error("ttlSeconds must be a positive integer");
  }
  const scopes = input.scopes ?? [];
  if (input.kind !== "agent" && scopes.length > 0) throw new Error("only agents carry scopes");
  const via = input.via ?? "direct";
  if (via === "bridge" && input.kind !== "owner") throw new Error("only owner credentials come from the bridge");
  const now = input.now ?? new Date();
  const token = TOKEN_PREFIX[input.kind] + base64url(crypto.getRandomValues(new Uint8Array(32)));
  const id = crypto.randomUUID();
  const issuedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + input.ttlSeconds * 1000).toISOString();
  await db
    .prepare(
      "INSERT INTO auth_credentials (id, principal_kind, principal_ref, token_digest, scopes, issued_at, expires_at, via) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id, input.kind, input.ref, await digestToken(token), JSON.stringify(scopes), issuedAt, expiresAt, via)
    .run();
  return { id, token, expiresAt };
}

interface CredentialRow {
  id: string;
  principal_kind: PrincipalKind;
  principal_ref: string;
  scopes: string;
  expires_at: string;
  via: "direct" | "bridge";
  mcp_resource?: string;
}

// An owner credential is live only while its operator is active, so
// disabling an operator ends its sessions even before they are revoked.
export const OWNER_ACTIVE =
  "(principal_kind <> 'owner' OR EXISTS (SELECT 1 FROM operators WHERE operators.id = principal_ref AND operators.status = 'active'))";

// Returns the live principal for a token, or null when the token is unknown,
// malformed, revoked, expired or belongs to a disabled operator. The kind comes from the stored row; the
// token prefix is only a pre-check and must agree with it.
export async function resolveCredential(
  db: D1Database,
  token: string,
  now: Date = new Date(),
): Promise<Principal | null> {
  const prefixKind = tokenKind(token);
  if (prefixKind === null) return null;
  const oauth = isMcpOAuthToken(token) || isMcpUploadToken(token);
  // Legacy resolution never queries the new schema (safe while switched off
  // or before the additive OAuth migration during a release).
  const row = oauth ? await db.prepare(
      `SELECT a.id,a.principal_kind,a.principal_ref,a.scopes,a.expires_at,a.via,g.resource AS mcp_resource
       FROM auth_credentials a JOIN mcp_oauth_grants g ON a.principal_ref='shop-mcp:' || g.id
       JOIN operators o ON o.id=g.owner_ref
       WHERE a.token_digest=? AND a.principal_kind='agent' AND a.revoked_at IS NULL AND a.expires_at>?
       AND g.revoked_at IS NULL AND g.expires_at>? AND o.status='active'
       AND NOT ${quarantinedSql("credential","a.id")}
       AND NOT EXISTS (SELECT 1 FROM recovery_runs WHERE state='LOCKED')`
    ).bind(await digestToken(token),now.toISOString(),now.toISOString()).first<CredentialRow>()
    : await db.prepare(
      `SELECT id, principal_kind, principal_ref, scopes, expires_at, via FROM auth_credentials
       WHERE token_digest = ? AND revoked_at IS NULL AND expires_at > ? AND ${OWNER_ACTIVE}
       AND NOT ${quarantinedSql("credential", "auth_credentials.id")}`
    ).bind(await digestToken(token),now.toISOString()).first<CredentialRow>();
  if (row === null || row.principal_kind !== prefixKind || oauth !== row.principal_ref.startsWith(MCP_OAUTH_PRINCIPAL_PREFIX)) return null;
  const scopes = JSON.parse(row.scopes) as unknown;
  return {
    kind: row.principal_kind,
    ref: row.principal_ref,
    credentialId: row.id,
    expiresAt: row.expires_at,
    scopes: Array.isArray(scopes) ? scopes.filter((s): s is string => typeof s === "string") : [],
    ...(row.via === "bridge" ? { via: "bridge" as const } : {}),
    ...(oauth && typeof row.mcp_resource === "string" ? { mcpOAuth: true as const, mcpOAuthResource: row.mcp_resource } : {}),
  };
}

// Revoking one credential leaves the principal's other credentials working
// (S15.02b: revoke one identity without blocking others).
export async function revokeCredential(db: D1Database, id: string, now: Date = new Date()): Promise<boolean> {
  const res = await db
    .prepare("UPDATE auth_credentials SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
    .bind(now.toISOString(), id)
    .run();
  return res.meta.changes === 1;
}

// Revokes every live credential of one principal, for example all sessions
// of an operator after a password change.
export async function revokePrincipal(
  db: D1Database,
  kind: PrincipalKind,
  ref: string,
  now: Date = new Date(),
): Promise<number> {
  const res = await db
    .prepare(
      "UPDATE auth_credentials SET revoked_at = ? WHERE principal_kind = ? AND principal_ref = ? AND revoked_at IS NULL",
    )
    .bind(now.toISOString(), kind, ref)
    .run();
  return res.meta.changes;
}
