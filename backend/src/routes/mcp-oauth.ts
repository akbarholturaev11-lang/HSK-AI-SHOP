import { Hono } from "hono";
import { operationKeySchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { actorLabel, authorize } from "../auth/policy";
import { digestToken, MCP_OAUTH_PRINCIPAL_PREFIX } from "../auth/credentials";
import { payloadHash } from "../auth/operator";
import { runStepUpCreate, runUpdate } from "../operations";
import { fail, jsonBody, type AppContext, type AppEnv } from "../http";
import { CODE_SECONDS, exchangeCode, exchangeRefresh, grantFields, randomSecret, revokeToken } from "../auth/mcp-oauth";
import { acceptsRedirect, AUTHORIZATION_KEYS, isLoopback, knownClient, MCP_SCOPES, OAUTH_BASE, OAUTH_RESOURCE_METADATA, OAUTH_SCOPES, parseAuthorization, parseScopes, platformName, registration, resourceUrl, STATE, type AuthorizationRequest } from "../auth/mcp-oauth-clients";

import { consentPage, GRANT_ACTION, managePage, refusedPage } from "./mcp-oauth-pages";

export const mcpOAuth = new Hono<AppEnv>();
export const ownerMcpOAuth = new Hono<AppEnv>();
const ACTION = GRANT_ACTION;

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };
function oauthError(c: AppContext, error: string, status: 400 | 401 = 400) {
  return c.json({ error }, status, NO_STORE);
}
function enabled(c: AppContext) { return c.get("config").mcpOwnerOAuth; }
// One IPv6 customer owns at least a /64, so the whole network is one caller.
function network(ip:string):string {
  // Also an IPv4 address written as ::ffff:198.51.100.7.
  if(ip.includes(".")) return ip.slice(ip.lastIndexOf(":")+1);
  if(!ip.includes(":")) return ip;
  const [head="",tail]=ip.split("::"), first=head.split(":").filter(Boolean), last=(tail??"").split(":").filter(Boolean);
  return [...first,...(tail===undefined?[]:Array<string>(Math.max(0,8-first.length-last.length)).fill("0")),...last].slice(0,4).join(":");
}
// Bounds the sign-in routes by caller/IPv6 network and a shared budget key,
// before database access. Counters are approximate and per Cloudflare
// location. An agent's own work is not counted: a flood of made-up tokens
// would otherwise use up the shared budget and stop every connected agent.
async function mcpOAuthRateLimit(c:AppContext, route:string):Promise<Response|null> {
  const limiter=c.env.SHOP_MCP_OAUTH_IP_LIMIT,global=c.env.SHOP_MCP_OAUTH_GLOBAL_LIMIT;
  const busy=(status:429|503,error:string)=>c.json({error},status,{...NO_STORE,"Retry-After":status===429?"60":"5"});
  if(!limiter||!global) return busy(503,"temporarily_unavailable");
  // Cloudflare overwrites CF-Connecting-IP on a proxied request; never use an
  // arbitrary forwarded header. Missing/malformed values share a single bin.
  const ip=c.req.header("CF-Connecting-IP")??"unknown";
  const key=/^[0-9a-fA-F:.]{1,45}$/.test(ip)?network(ip):"unknown";
  try {
    if(!(await limiter.limit({key:route+":"+key})).success) return busy(429,"temporarily_unavailable");
    if(!(await global.limit({key:"shop-owner-oauth"})).success) return busy(429,"temporarily_unavailable");
    return null;
  } catch { return busy(503,"temporarily_unavailable"); }
}
function origin(c: AppContext) { return c.get("config").origin; }
async function hasGrantTable(c:AppContext) {
  return (await c.env.SHOP_DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mcp_oauth_grants'").first())!==null;
}

export function mcpChallenge(base: string, validToken = false): string {
  return `Bearer resource_metadata="${base}${OAUTH_RESOURCE_METADATA}", scope="${MCP_SCOPES.join(" ")}"${validToken ? ', error="invalid_token"' : ""}`;
}
function metadata(c: AppContext) {
  if (!enabled(c)) return fail(c, "not_found");
  return c.json({
    resource: resourceUrl(origin(c)), authorization_servers: [origin(c)],
    scopes_supported: MCP_SCOPES, bearer_methods_supported: ["header"],
  });
}
mcpOAuth.get(OAUTH_RESOURCE_METADATA, metadata);
mcpOAuth.get("/.well-known/oauth-protected-resource", metadata);
mcpOAuth.get("/.well-known/oauth-authorization-server", (c) => {
  if (!enabled(c)) return fail(c, "not_found");
  const base = origin(c) + OAUTH_BASE;
  return c.json({
    issuer: origin(c), authorization_endpoint: base + "/authorize", token_endpoint: base + "/token",
    registration_endpoint: base + "/register", revocation_endpoint: base + "/revoke",
    response_types_supported: ["code"], response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true, scopes_supported: OAUTH_SCOPES,
  });
});

mcpOAuth.post(OAUTH_BASE + "/register", async c => {
  if (!enabled(c)) return fail(c,"not_found");
  const refused=await mcpOAuthRateLimit(c,"register"); if(refused) return refused;
  const raw = /^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type") ?? "") ? await boundedBody(c,4096) : null;
  let parsed: unknown;
  try { parsed = raw === null ? null : JSON.parse(raw); } catch { parsed = null; }
  const data = registration(parsed);
  return typeof data === "string" ? oauthError(c,data) : c.json(data,201,NO_STORE);
});

// Untrusted request values are never interpreted as a URL by the server,
// except a callback that exactly matches the registered platform callback.
function redirectFor(req: Pick<AuthorizationRequest,"redirect_uri"|"state">, issuer: string, result: {code:string} | {error:string}): string {
  const url = new URL(req.redirect_uri);
  for (const [key,value] of Object.entries(result)) url.searchParams.set(key,value);
  if (req.state) url.searchParams.set("state", req.state);
  url.searchParams.set("iss", issuer);
  return url.href;
}
function uniqueParams(p: URLSearchParams): Record<string,string> | null {
  const o: Record<string,string> = Object.create(null), seen = new Set<string>();
  for (const [k,v] of p) {
    if (seen.has(k) || k.length > 64 || v.length > 4096) return null;
    seen.add(k);
    // RFC 6749 §3.1: a parameter sent without a value counts as omitted.
    if (v !== "") o[k]=v;
  }
  return o;
}

mcpOAuth.get(OAUTH_BASE + "/authorize", async c => {
  if (!enabled(c)) return fail(c,"not_found");
  const refused=await mcpOAuthRateLimit(c,"authorize"); if(refused) return refused;
  if (c.req.url.length > 8192) return oauthError(c,"invalid_request");
  const query = uniqueParams(new URL(c.req.url).searchParams);
  if (!query) return oauthError(c,"invalid_request");
  const client = knownClient(query.client_id ?? "");
  // Wrong client/callback: never redirect an invalid request.
  if (!client || !acceptsRedirect(client,query.redirect_uri)) return refusedPage(c,query.redirect_uri);
  const parsed = query.response_mode !== undefined && query.response_mode !== "query" ? { problem: "invalid_request" as const }
    : parseAuthorization(Object.fromEntries(AUTHORIZATION_KEYS.flatMap(k => query[k] === undefined ? [] : [[k,query[k]]])),origin(c));
  if ("problem" in parsed) {
    const state = STATE.test(query.state ?? "") ? query.state ?? "" : "";
    return c.redirect(redirectFor({redirect_uri:query.redirect_uri,state},origin(c),{error:parsed.problem}),303);
  }
  return consentPage(c, client.name, isLoopback(client), parsed.request, redirectFor(parsed.request,origin(c),{error:"access_denied"}));
});

// Token endpoints accept server-to-server form posts only: no cookies, client
// secrets, duplicate fields or tokens in the address. As RFC 6749 §3.2 asks,
// parameters we do not know are ignored.
async function form(c: AppContext): Promise<Record<string,string>|null> {
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(c.req.header("Content-Type") ?? "") ||
      c.req.header("Authorization") !== undefined || c.req.url.includes("?")) return null;
  const value = await boundedBody(c,8192);
  return value === null ? null : uniqueParams(new URLSearchParams(value));
}
async function boundedBody(c:AppContext,limit:number):Promise<string|null>{
  const declared = Number(c.req.header("Content-Length") ?? 0);
  if (!Number.isFinite(declared) || declared > limit) return null;
  // Bound read on declared or chunked requests without allocating huge bodies.
  if (!c.req.raw.body) return null;
  const reader = c.req.raw.body.getReader(); let n=0; const decoder=new TextDecoder(); let value="";
  try {
    for (;;) { const next=await reader.read(); if(next.done) break; n+=next.value.byteLength;
      if(n>limit) { await reader.cancel(); return null; } value+=decoder.decode(next.value,{stream:true}); }
    value+=decoder.decode();
  } finally { reader.releaseLock(); }
  return value;
}
mcpOAuth.post(OAUTH_BASE + "/token", async c => {
  if (!enabled(c)) return fail(c,"not_found");
  const refused=await mcpOAuthRateLimit(c,"token"); if(refused) return refused;
  const data = await form(c);
  if (!data) return oauthError(c,"invalid_request");
  if (!data.client_id || !knownClient(data.client_id)) return oauthError(c,"invalid_client",401);
  // Every grant is for this one resource; a different one is refused.
  const resource = data.resource ?? resourceUrl(origin(c));
  if (resource !== resourceUrl(origin(c))) return oauthError(c,"invalid_target");
  const requested = data.scope === undefined ? undefined : parseScopes(data.scope);
  if (requested === null) return oauthError(c,"invalid_scope");
  const scope = requested === undefined ? {} : {scope:requested.join(" ")};
  let result;
  if (data.grant_type === "authorization_code") {
    if (!data.code || !data.code_verifier || !data.redirect_uri) return oauthError(c,"invalid_request");
    result = await exchangeCode(c.env.SHOP_DB,{code:data.code,client:data.client_id,redirect:data.redirect_uri,verifier:data.code_verifier,resource,...scope});
  } else if (data.grant_type === "refresh_token") {
    if (!data.refresh_token) return oauthError(c,"invalid_request");
    result = await exchangeRefresh(c.env.SHOP_DB,{refresh:data.refresh_token,client:data.client_id,resource,...scope});
  } else return oauthError(c,"unsupported_grant_type");
  if (result.ok) return c.json(result.tokens,200,NO_STORE);
  if (result.error === "temporarily_unavailable") return c.json({error:result.error},503,{...NO_STORE,"Retry-After":"2"});
  return oauthError(c,result.error);
});
mcpOAuth.post(OAUTH_BASE + "/revoke", async c => {
  // Public revocation remains possible after disabling new access, provided
  // edge protection is available. Owner revocation works independently.
  const refused=await mcpOAuthRateLimit(c,"revoke"); if(refused) return refused;
  const data=await form(c);
  if (!data || !data.client_id || !knownClient(data.client_id) || !data.token) return oauthError(c,"invalid_request");
  if(enabled(c) || await hasGrantTable(c)) await revokeToken(c.env.SHOP_DB,data.token,data.client_id,origin(c));
  return c.body(null,200,NO_STORE);
});

const OWNER_ROUTE="/mcp-oauth";
ownerMcpOAuth.post(OWNER_ROUTE + "/grant", async c => {
  if (!enabled(c)) return fail(c,"not_found");
  const principal=c.get("principal");
  if (principal.via === "bridge") return fail(c,"forbidden");
  const refused=await mcpOAuthRateLimit(c,"grant"); if(refused) return refused;
  const raw=await jsonBody(c,8192);
  const parsed=parseAuthorization(raw,origin(c));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if("problem" in parsed||!key.success) return fail(c,"invalid_request");
  const input=parsed.request;
  const decision=authorize(principal,{action:ACTION,resource:{type:"credential"},fields:Object.keys(input),operationKey:key.data});
  if(!decision.allow) return fail(c,decision.code);
  const receipt=c.req.header("X-Step-Up-Receipt");
  if(!receipt) return fail(c,"step_up_required");
  // Only the owner-approved exact body is consumed. The code differs per
  // grant and only the hash is stored. A lost response requires new consent.
  const client=knownClient(input.client_id);
  if(!client) return fail(c,"invalid_request");
  const code=randomSecret(), id=crypto.randomUUID(), now=new Date();
  const result=await runStepUpCreate(c.env.SHOP_DB,{
    table:"mcp_oauth_grants",id,resourceType:"credential",
    operation:{key:key.data,actor:actorLabel(principal),action:ACTION},
    credentialId:principal.credentialId,stepUpReceiptId:receipt,
    approval:{target:input.client_id,body:{...input}},
    values:grantFields(input,principal.ref,client.platform,await digestToken(code),now),
  });
  switch (result.outcome) {
    case "applied": return c.json({redirect:redirectFor(input,origin(c),{code}),expires_in:CODE_SECONDS},201);
    case "replayed": return fail(c,"state_conflict");
    case "revoked": return fail(c,"unauthorized");
    case "step_up_required": return fail(c,"step_up_required");
    case "key_reused": return fail(c,"operation_key_reused");
    case "paused": return fail(c,"paused");
    case "conflict": return fail(c,"revision_conflict");
  }
});
ownerMcpOAuth.get(OWNER_ROUTE + "/grants", async c => {
  const p=c.get("principal");
  if(p.via==="bridge") return fail(c,"forbidden");
  if(!enabled(c) && !await hasGrantTable(c)) return c.json({grants:[]});
  // An approval the host never collected gives no access, so it is not listed.
  // Each direct owner can list and revoke only their own grants.
  const {results}=await c.env.SHOP_DB.prepare(`SELECT id,revision,platform,scope,issued_at,expires_at,revoked_at,last_rotated_at FROM mcp_oauth_grants
    WHERE owner_ref=? AND code_used_at IS NOT NULL ORDER BY revoked_at IS NOT NULL OR expires_at<=?, issued_at DESC LIMIT 100`).bind(p.ref,new Date().toISOString()).all<{platform:string}>();
  return c.json({grants:results.map(g=>({...g,name:platformName(g.platform)}))});
});
ownerMcpOAuth.post(OWNER_ROUTE + "/grants/:id/revoke", async c => {
  const p=c.get("principal"), id=c.req.param("id");
  if(p.via==="bridge") return fail(c,"forbidden");
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body=await jsonBody(c,1024);
  if(!key.success||!id||!body||typeof body!=="object"||Object.keys(body).length!==1||!Number.isSafeInteger((body as {expected_revision?:unknown}).expected_revision)) return fail(c,"invalid_request");
  const revision=(body as {expected_revision:number}).expected_revision;
  if(revision<1) return fail(c,"invalid_request");
  if(!enabled(c) && !await hasGrantTable(c)) return fail(c,"not_found");
  const row=await c.env.SHOP_DB.prepare("SELECT revoked_at FROM mcp_oauth_grants WHERE id=? AND owner_ref=?").bind(id,p.ref).first<{revoked_at:string|null}>();
  if(!row) return fail(c,"not_found");
  if(row.revoked_at) return c.json({revoked:true});
  const decision=authorize(p,{action:"credential.revoke",resource:{type:"credential"},operationKey:key.data,expectedRevision:revision,fields:[]});
  if(!decision.allow) return fail(c,decision.code);
  const now=new Date().toISOString();
  const r=await runUpdate(c.env.SHOP_DB,{
    table:"mcp_oauth_grants",id,expectedRevision:revision,resourceType:"credential",
    operation:{key:key.data,actor:actorLabel(p),action:"credential.revoke",payloadHash:await payloadHash("credential.revoke",id,body)},
    credentialId:p.credentialId,conditions:[{column:"owner_ref",op:"=",value:p.ref},{column:"revoked_at",op:"is_null"}],
    set:{revoked_at:now},updates:[{table:"auth_credentials",set:{revoked_at:now},where:[{column:"principal_ref",op:"=",value:MCP_OAUTH_PRINCIPAL_PREFIX+id},{column:"principal_kind",op:"=",value:"agent"},{column:"revoked_at",op:"is_null"}]}]
  });
  if(r.outcome==="applied"||r.outcome==="replayed") return c.json({revoked:true});
  if(r.outcome==="revoked") return fail(c,"unauthorized");
  if(r.outcome==="key_reused") return fail(c,"operation_key_reused");
  return fail(c,"revision_conflict");
});
mcpOAuth.get(OAUTH_BASE + "/manage", c=>managePage(c));
