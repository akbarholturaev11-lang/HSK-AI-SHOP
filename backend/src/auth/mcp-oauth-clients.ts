// The remote hosts that may ask the owner for access. Every identifier and
// callback below is pinned from the host's own documentation: nothing a caller
// sends ever decides where the server fetches from or redirects to. A client
// identity is public and proves nothing about the user; the owner's passkey does.
export const MCP_PATH = "/api/v1/agent/mcp";
export const MCP_UPLOAD_PATH = "/api/v1/agent/evidence";
export const OAUTH_BASE = "/api/v1/mcp-oauth";
export const OAUTH_RESOURCE_METADATA = "/.well-known/oauth-protected-resource" + MCP_PATH;
export const MCP_SCOPES = ["catalog.prepare", "jobs.run"] as const;
export const OAUTH_SCOPES = [...MCP_SCOPES, "offline_access"] as const;
export type Platform = "chatgpt" | "claude" | "claude_code" | "antigravity" | "antigravity_remote";

interface Client {
  platform: Platform;
  name: string;
  // The host's Client ID Metadata Document, or our own fixed identifier.
  id: string;
  // What dynamic registration answers. Absent: this host never registers.
  registrationId?: string;
  // The one exact callback. Absent: a loopback listener on any port.
  redirect?: string;
}

const clients: readonly Client[] = [
  { platform: "chatgpt", name: "ChatGPT", id: "https://chatgpt.com/oauth/client.json", registrationId: "shop-chatgpt", redirect: "https://chatgpt.com/connector_platform_oauth_redirect" },
  { platform: "claude", name: "Claude", id: "https://claude.ai/oauth/mcp-oauth-client-metadata", registrationId: "shop-claude", redirect: "https://claude.ai/api/mcp/auth_callback" },
  { platform: "claude_code", name: "Claude Code", id: "https://claude.ai/oauth/claude-code-client-metadata" },
  { platform: "antigravity", name: "Google Antigravity", id: "https://antigravity.google/oauth/client-metadata.json", registrationId: "shop-antigravity", redirect: "https://antigravity.google/oauth-callback" },
  { platform: "antigravity_remote", name: "Google Antigravity Remote", id: "shop-antigravity-remote", registrationId: "shop-antigravity-remote", redirect: "https://antigravity.google.com/oauth/callback" },
];

export function platformName(platform: string): string {
  return clients.find((client) => client.platform === platform)?.name ?? platform;
}

export function knownClient(id: string): Client | undefined {
  return clients.find((client) => client.id === id || client.registrationId === id);
}

// RFC 8252 §7.3: a command-line client listens on a port chosen at run time,
// so only the port may differ from its published callback.
const LOOPBACK = /^http:\/\/(?:localhost|127\.0\.0\.1):([1-9]\d{0,4})\/callback$/;
export function isLoopback(client: Client): boolean {
  return client.redirect === undefined;
}
export function acceptsRedirect(client: Client, uri: unknown): uri is string {
  if (typeof uri !== "string") return false;
  if (!isLoopback(client)) return uri === client.redirect;
  // An address the URL parser would rewrite could not be matched on the way back.
  return LOOPBACK.test(uri) && URL.canParse(uri) && new URL(uri).href === uri;
}

// Dynamic registration (RFC 7591) without storage: a host that registers an
// allowed callback gets that host's fixed public identifier. As the RFC allows,
// values we do not support are replaced, and the answer says what was
// registered; a callback outside the list is never registered.
export function registration(input: unknown): Record<string, unknown> | "invalid_redirect_uri" | "invalid_client_metadata" {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "invalid_client_metadata";
  const meta = input as Record<string, unknown>;
  const uris: unknown[] = Array.isArray(meta.redirect_uris) ? meta.redirect_uris : [];
  const client = clients.find((c) => c.registrationId !== undefined && uris.includes(c.redirect));
  if (client === undefined) return "invalid_redirect_uri";
  const needs = (value: unknown, one: string) => value === undefined || (Array.isArray(value) && value.includes(one));
  if (!needs(meta.grant_types, "authorization_code") || !needs(meta.response_types, "code")) return "invalid_client_metadata";
  if (meta.scope !== undefined && (typeof meta.scope !== "string" || !parseScopes(meta.scope))) return "invalid_client_metadata";
  return {
    client_id: client.registrationId, client_name: client.name,
    redirect_uris: [client.redirect], token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
  };
}

export function parseScopes(raw: string | undefined): string[] | null {
  if (raw === undefined || raw === "") return [...MCP_SCOPES];
  const requested = raw.split(" ");
  if (new Set(requested).size !== requested.length || requested.some(s => !(OAUTH_SCOPES as readonly string[]).includes(s))) return null;
  if (!requested.some(s => (MCP_SCOPES as readonly string[]).includes(s))) return null;
  return OAUTH_SCOPES.filter(s => requested.includes(s));
}

export function resourceUrl(origin: string): string { return origin + MCP_PATH; }

export const AUTHORIZATION_KEYS = ["client_id","redirect_uri","response_type","code_challenge","code_challenge_method","state","scope","resource"] as const;
export interface AuthorizationRequest {
  client_id: string;
  redirect_uri: string;
  response_type: "code";
  code_challenge: string;
  code_challenge_method: "S256";
  state: string;
  scope: string;
  resource: string;
}
export type AuthorizationProblem = "invalid_request" | "unsupported_response_type" | "invalid_scope" | "invalid_target";

export const STATE = /^[\x20-\x7e]{0,2048}$/;

// The client and its callback are checked first by the caller, because a
// problem may only be reported to a callback that is already trusted.
export function parseAuthorization(input: unknown, origin: string): { request: AuthorizationRequest } | { problem: AuthorizationProblem } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { problem: "invalid_request" };
  const d = input as Record<string, unknown>;
  if (Object.keys(d).some(k => !(AUTHORIZATION_KEYS as readonly string[]).includes(k))) return { problem: "invalid_request" };
  const client = typeof d.client_id === "string" ? knownClient(d.client_id) : undefined;
  if (!client || !acceptsRedirect(client, d.redirect_uri)) return { problem: "invalid_request" };
  if (d.response_type !== "code") return { problem: "unsupported_response_type" };
  if (d.code_challenge_method !== "S256" || typeof d.code_challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(d.code_challenge)) return { problem: "invalid_request" };
  if (d.state !== undefined && (typeof d.state !== "string" || !STATE.test(d.state))) return { problem: "invalid_request" };
  // This server protects exactly one resource, so an omitted indicator can only
  // mean that one; any other value is refused.
  if (d.resource !== undefined && d.resource !== resourceUrl(origin)) return { problem: "invalid_target" };
  const scopes = d.scope === undefined || typeof d.scope === "string" ? parseScopes(d.scope) : null;
  if (!scopes) return { problem: "invalid_scope" };
  return { request: {
    client_id: d.client_id as string, redirect_uri: d.redirect_uri, response_type: "code",
    code_challenge: d.code_challenge, code_challenge_method: "S256",
    state: (d.state as string | undefined) ?? "", scope: scopes.join(" "), resource: resourceUrl(origin),
  } };
}
