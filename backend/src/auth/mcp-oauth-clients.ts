// Public clients are identified by exact pre-registered metadata IDs and
// callback URIs; no remote URL, secret or client metadata supplied by a caller
// controls a network fetch. These callback pairs are pinned to published host
// documentation. A public client identity is not authentication of a user.
export const MCP_PATH = "/api/v1/agent/mcp";
export const OAUTH_BASE = "/api/v1/mcp-oauth";
export const OAUTH_RESOURCE_METADATA = "/.well-known/oauth-protected-resource" + MCP_PATH;
export const MCP_SCOPES = ["catalog.prepare", "jobs.run"] as const;
export const OAUTH_SCOPES = [...MCP_SCOPES, "offline_access"] as const;
export type Platform = "chatgpt" | "claude" | "antigravity" | "antigravity_remote";

const clients = [
  { platform: "chatgpt", name: "ChatGPT / OpenAI", id: "https://chatgpt.com/oauth/client.json", registrationId: "shop-chatgpt", redirect: "https://chatgpt.com/connector_platform_oauth_redirect" },
  { platform: "claude", name: "Claude", id: "https://claude.ai/oauth/mcp-oauth-client-metadata", registrationId: "shop-claude", redirect: "https://claude.ai/api/mcp/auth_callback" },
  { platform: "antigravity", name: "Google Antigravity", id: "https://antigravity.google/oauth/client-metadata.json", registrationId: "shop-antigravity", redirect: "https://antigravity.google/oauth-callback" },
  { platform: "antigravity_remote", name: "Google Antigravity Remote", id: "shop-antigravity-remote", registrationId: "shop-antigravity-remote", redirect: "https://antigravity.google.com/oauth/callback" },
] as const;
type Client = typeof clients[number];

export function knownClient(id: string): Client | undefined {
  return clients.find((client) => client.id === id || client.registrationId === id);
}

export function clientByRedirect(redirect: string): Client | undefined {
  return clients.find((client) => client.redirect === redirect);
}

// Exact callback registration for public clients (no storage or arbitrary URL
// fetch). All registrations for the same platform return its pre-registered
// public identifier. Consent is unique per authorization, not per client ID.
export function registration(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const meta = input as Record<string, unknown>;
  if (meta.token_endpoint_auth_method !== undefined && meta.token_endpoint_auth_method !== "none") return null;
  if (meta.application_type !== undefined && meta.application_type !== "web") return null;
  if (!Array.isArray(meta.redirect_uris) || meta.redirect_uris.length !== 1 || typeof meta.redirect_uris[0] !== "string") return null;
  const client = clientByRedirect(meta.redirect_uris[0]);
  if (!client) return null;
  if (meta.grant_types !== undefined && (!Array.isArray(meta.grant_types) || !meta.grant_types.includes("authorization_code") ||
      meta.grant_types.some(g => g !== "authorization_code" && g !== "refresh_token"))) return null;
  if (meta.response_types !== undefined && (!Array.isArray(meta.response_types) || meta.response_types.length !== 1 ||
      meta.response_types[0] !== "code")) return null;
  if (meta.scope !== undefined && (typeof meta.scope !== "string" || !parseScopes(meta.scope))) return null;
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

export function parseAuthorization(input: unknown, origin: string): AuthorizationRequest | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const d = input as Record<string, unknown>;
  if (Object.keys(d).some(k => !["client_id","redirect_uri","response_type","code_challenge","code_challenge_method","state","scope","resource"].includes(k))) return null;
  const client = typeof d.client_id === "string" ? knownClient(d.client_id) : undefined;
  const scopes = d.scope === undefined || typeof d.scope === "string" ? parseScopes(d.scope) : null;
  if (!client || !scopes || d.redirect_uri !== client.redirect || d.response_type !== "code" ||
      d.code_challenge_method !== "S256" || typeof d.code_challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(d.code_challenge) ||
      d.resource !== resourceUrl(origin) || (d.state !== undefined && (typeof d.state !== "string" || !/^[\x21-\x7e]{0,1024}$/.test(d.state)))) return null;
  return {
    client_id: d.client_id as string, redirect_uri: client.redirect, response_type: "code",
    code_challenge: d.code_challenge, code_challenge_method: "S256",
    state: (d.state as string | undefined) ?? "", scope: scopes.join(" "), resource: resourceUrl(origin),
  };
}
