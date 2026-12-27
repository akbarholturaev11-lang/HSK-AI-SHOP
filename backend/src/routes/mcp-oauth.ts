import { Hono } from "hono";
import { operationKeySchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { actorLabel, authorize } from "../auth/policy";
import { digestToken, MCP_OAUTH_PRINCIPAL_PREFIX } from "../auth/credentials";
import { payloadHash } from "../auth/operator";
import { runStepUpCreate, runUpdate } from "../operations";
import { fail, jsonBody, type AppContext, type AppEnv } from "../http";
import { CODE_SECONDS, exchangeCode, exchangeRefresh, grantFields, randomSecret, revokeToken } from "../auth/mcp-oauth";
import { knownClient, MCP_SCOPES, OAUTH_BASE, OAUTH_RESOURCE_METADATA, OAUTH_SCOPES, parseAuthorization, parseScopes, registration, resourceUrl, type AuthorizationRequest } from "../auth/mcp-oauth-clients";

export const mcpOAuth = new Hono<AppEnv>();
export const ownerMcpOAuth = new Hono<AppEnv>();
const ACTION = "credential.grant_mcp_oauth";

function oauthError(c: AppContext, error: string, status: 400 | 401 = 400) {
  return c.json({ error }, status, { "Cache-Control": "no-store", Pragma: "no-cache" });
}
function enabled(c: AppContext) { return c.get("config").mcpOwnerOAuth; }
// Cloudflare rate limit counters are per data center, not an account-wide hard quota.
export async function mcpOAuthRateLimit(c:AppContext, route:string):Promise<Response|null> {
  const local=c.env.SHOP_MCP_OAUTH_IP_LIMIT, global=c.env.SHOP_MCP_OAUTH_GLOBAL_LIMIT;
  if(!local||!global) return c.json({error:"temporarily_unavailable"},503,{"Cache-Control":"no-store"});
  // Cloudflare overwrites CF-Connecting-IP on a proxied request; never use an
  // arbitrary forwarded header. Missing/malformed values share a single bin.
  const ip=c.req.header("CF-Connecting-IP")??"unknown";
  const key=/^[0-9a-fA-F:.]{1,45}$/.test(ip)?ip:"unknown";
  try {
    const a=await local.limit({key:route+":"+key});
    if(!a.success) return c.json({error:"slow_down"},429,{"Cache-Control":"no-store","Retry-After":"60"});
    const b=await global.limit({key:"shop-owner-oauth"});
    if(!b.success) return c.json({error:"slow_down"},429,{"Cache-Control":"no-store","Retry-After":"60"});
    return null;
  } catch { return c.json({error:"temporarily_unavailable"},503,{"Cache-Control":"no-store"}); }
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
  const limited=await mcpOAuthRateLimit(c,"register"); if(limited) return limited;
  const raw = /^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type") ?? "") ? await boundedBody(c,4096) : null;
  let parsed: unknown;
  try { parsed = raw === null ? null : JSON.parse(raw); } catch { parsed = null; }
  const data = registration(parsed);
  return data ? c.json(data,201) : oauthError(c,"invalid_client_metadata");
});

// Untrusted request values are never interpreted as a URL by the server,
// except a callback that exactly matches the registered platform callback.
function redirectFor(req: AuthorizationRequest, issuer: string, result: {code:string} | {error:string}): string {
  const url = new URL(req.redirect_uri);
  for (const [key,value] of Object.entries(result)) url.searchParams.set(key,value);
  if (req.state) url.searchParams.set("state", req.state);
  url.searchParams.set("iss", issuer);
  return url.href;
}
function uniqueParams(p: URLSearchParams): Record<string,string> | null {
  const o: Record<string,string> = Object.create(null);
  for (const [k,v] of p) {
    if (Object.hasOwn(o,k) || k.length > 64 || v.length > 4096) return null;
    o[k]=v;
  }
  return o;
}
const AUTH_KEYS = ["client_id","redirect_uri","response_type","code_challenge","code_challenge_method","state","scope","resource"];
function fromQuery(p: Record<string,string>, base: string) {
  return parseAuthorization(Object.fromEntries(AUTH_KEYS.flatMap(k => p[k] === undefined ? [] : [[k,p[k]]])),base);
}

mcpOAuth.get(OAUTH_BASE + "/authorize", async c => {
  if (!enabled(c)) return fail(c,"not_found");
  const limited=await mcpOAuthRateLimit(c,"authorize"); if(limited) return limited;
  if (c.req.url.length > 8192) return oauthError(c,"invalid_request");
  const query = uniqueParams(new URL(c.req.url).searchParams);
  if (!query) return oauthError(c,"invalid_request");
  const client = knownClient(query.client_id ?? "");
  // Wrong client/callback: never redirect an invalid request.
  if (!client || query.redirect_uri !== client.redirect) return oauthError(c,"invalid_client");
  const input = fromQuery(query,origin(c));
  if (!input || (query.response_mode !== undefined && query.response_mode !== "query")) {
    const state = /^[\x21-\x7e]{0,1024}$/.test(query.state ?? "") ? query.state ?? "" : "";
    const url = new URL(client.redirect);
    url.searchParams.set("error", "invalid_request");
    url.searchParams.set("iss",origin(c));
    if (state) url.searchParams.set("state",state);
    return c.redirect(url.href,303);
  }
  return page(c, client.name, input, redirectFor(input,origin(c),{error:"access_denied"}));
});

// Token endpoints accept server-to-server form posts only; no cookies,
// Basic/client secrets, duplicate fields, arbitrary resource, or URI token.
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
  const limited=await mcpOAuthRateLimit(c,"token"); if(limited) return limited;
  const data = await form(c);
  if (!data) return oauthError(c,"invalid_request");
  if (!data.client_id || !knownClient(data.client_id)) return oauthError(c,"invalid_client",401);
  if (data.resource !== resourceUrl(origin(c))) return oauthError(c,"invalid_target");
  let result;
  if (data.grant_type === "authorization_code") {
    if (!data.code || !data.code_verifier || !data.redirect_uri ||
        Object.keys(data).some(k => !["client_id","grant_type","code","code_verifier","redirect_uri","resource","scope"].includes(k))) return oauthError(c,"invalid_request");
    const requested = data.scope === undefined ? undefined : parseScopes(data.scope);
    if (requested === null) return oauthError(c,"invalid_scope");
    result = await exchangeCode(c.env.SHOP_DB,{code:data.code,client:data.client_id,redirect:data.redirect_uri,verifier:data.code_verifier,resource:data.resource,...(requested===undefined?{}:{scope:requested.join(" ")})});
  } else if (data.grant_type === "refresh_token") {
    if (!data.refresh_token || Object.keys(data).some(k=>!["client_id","grant_type","refresh_token","resource","scope"].includes(k))) return oauthError(c,"invalid_request");
    const requested = data.scope === undefined ? undefined : parseScopes(data.scope);
    if (requested === null) return oauthError(c,"invalid_scope");
    result = await exchangeRefresh(c.env.SHOP_DB,{refresh:data.refresh_token,client:data.client_id,resource:data.resource,...(requested === undefined ? {} : {scope:requested.join(" ")})});
  } else return oauthError(c,"unsupported_grant_type");
  return result.ok ? c.json(result.tokens,200,{"Cache-Control":"no-store",Pragma:"no-cache"}) : oauthError(c,result.error);
});
mcpOAuth.post(OAUTH_BASE + "/revoke", async c => {
  // Public revocation remains possible after disabling new access, provided
  // edge protection is available. Owner revocation works independently.
  const limited=await mcpOAuthRateLimit(c,"revoke"); if(limited) return limited;
  const data=await form(c);
  if (!data || !data.client_id || !knownClient(data.client_id) || !data.token ||
      (data.resource !== undefined && data.resource !== resourceUrl(origin(c))) ||
      Object.keys(data).some(k=>!["client_id","token","token_type_hint","resource"].includes(k))) return oauthError(c,"invalid_request");
  if(enabled(c) || await hasGrantTable(c)) await revokeToken(c.env.SHOP_DB,data.token,data.client_id,origin(c));
  return c.body(null,200,{"Cache-Control":"no-store",Pragma:"no-cache"});
});

const OWNER_ROUTE="/mcp-oauth";
ownerMcpOAuth.post(OWNER_ROUTE + "/grant", async c => {
  if (!enabled(c)) return fail(c,"not_found");
  const limited=await mcpOAuthRateLimit(c,"grant"); if(limited) return limited;
  const principal=c.get("principal");
  if (principal.via === "bridge") return fail(c,"forbidden");
  const raw=await jsonBody(c,8192);
  const input=parseAuthorization(raw,origin(c));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!input||!key.success) return fail(c,"invalid_request");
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
  const {results}=await c.env.SHOP_DB.prepare("SELECT id,revision,platform,scope,issued_at,expires_at,revoked_at FROM mcp_oauth_grants WHERE owner_ref=? ORDER BY issued_at DESC LIMIT 100").bind(p.ref).all();
  return c.json({grants:results});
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

// Standalone first-party consent UI. No third-party script/style/image,
// browser storage, token, or credential in URL. Passkey assertions go to
// existing owner endpoints; the approval is bound to the exact grant input.
const htmlEscape=(s:string)=>s.replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch] ?? ch));
const scriptJson=(value:unknown)=>JSON.stringify(value).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/&/g,"\\u0026");
const scriptCommon=`
async function request(path, body, headers={}) {
 const res=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!res.ok) throw Error('Request failed: '+res.status); return res.json();
}
const decode=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(x.length/4)*4,'=')),c=>c.charCodeAt(0));
const encode=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
async function assertion(options){
 const o={...options,challenge:decode(options.challenge),...(options.allowCredentials?{allowCredentials:options.allowCredentials.map(c=>({...c,id:decode(c.id)}))}:{})};
 const credential=await navigator.credentials.get({publicKey:o}); if(!credential)throw Error('No passkey');
 const r=credential.response;
 return {id:credential.id,rawId:encode(credential.rawId),type:'public-key',clientExtensionResults:credential.getClientExtensionResults(),response:{clientDataJSON:encode(r.clientDataJSON),authenticatorData:encode(r.authenticatorData),signature:encode(r.signature),...(r.userHandle?{userHandle:encode(r.userHandle)}:{})}};
}
const message=document.getElementById('message');
async function ownerLogin(){
 const o=await request('/api/v1/operator-auth/login/options',{});
 const response=await assertion(o.public_key);
 await request('/api/v1/operator-auth/login/verify',{response});
}
function error(){message.textContent='Passkey ёки сўров тасдиқланмади. Қайта урининг.';}
`;
function render(c:AppContext, title:string,body:string,script:string){
 const nonce=randomSecret();
 return c.html(`<!doctype html><html lang="uz"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${htmlEscape(title)}</title><style nonce="${nonce}">body{font:16px system-ui;background:#f6f8fa;color:#172333;margin:0}main{max-width:480px;margin:7vh auto;padding:24px;background:white;border-radius:16px}button,a{display:inline-block;margin:6px 0;padding:12px;text-decoration:none}button{border:1px solid #4661ad;border-radius:9px;background:#f5f7ff;cursor:pointer}button:disabled{opacity:.55}p{line-height:1.5}li{margin:10px 0;overflow-wrap:anywhere}</style><main>${body}<p id="message" role="status" aria-live="polite"></p></main><script nonce="${nonce}">${scriptCommon}${script}</script></html>`,200,{
  "Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
  "Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Cache-Control":"no-store"
 });
}
function page(c:AppContext,name:string,req:AuthorizationRequest,deny:string){
 const body=`<h1>HSK AI SHOP</h1><h2>${htmlEscape(name)} — MCP</h2><p>Ушбу дастурни фақат ўзингизга тегишли бўлса уланг. Тасдиқланган рухсатлар:</p><ul>${req.scope.includes("catalog.prepare")?"<li>Товар қораламалари ва манбаларни тайёрлаш</li>":""}${req.scope.includes("jobs.run")?"<li>Каталог агент вазифаларини бажариш</li>":""}</ul><p>${req.scope.includes("offline_access")?"Қайта тасдиқламасдан 30 кунгача ишлаш (offline_access) сўралган.":"Фақат 15 дақиқалик рухсат; автоматик янгиланмайди."} Исталган вақтда бекор қилиш мумкин. Нашр, пул, буюртма ёки админ ҳуқуқи берилмайди.</p><button id="login">Passkey билан кириш</button><button id="approve" disabled>Рухсат бериш (Passkey)</button><a href="${htmlEscape(deny)}">Рад этиш</a>`;
 return render(c,"HSK AI SHOP MCP",body,`
const input=${scriptJson(req)}, key=crypto.randomUUID(), login=document.getElementById('login'), approve=document.getElementById('approve');
async function signedIn(){try{await request('/api/v1/owner/me');login.hidden=true;approve.disabled=false;}catch{login.hidden=false;approve.disabled=true;}}
login.onclick=async()=>{login.disabled=true;try{await ownerLogin();await signedIn();}catch{error();}finally{login.disabled=false;}};
approve.onclick=async()=>{approve.disabled=true;try{
 const options=await request('/api/v1/owner/step-up/options',{action:${scriptJson(ACTION)},resource_id:input.client_id,body:{purpose:'guarded_create',operation_key:key,body:input}});
 const receipt=await request('/api/v1/owner/step-up/verify',{response:await assertion(options.public_key)});
 const result=await request('/api/v1/owner/mcp-oauth/grant',input,{'Idempotency-Key':key,'X-Step-Up-Receipt':receipt.receipt_id});
 const redirect=new URL(result.redirect); if(redirect.origin+redirect.pathname!==input.redirect_uri)throw Error('Callback mismatch');
 location.replace(redirect.href);
 }catch{error();approve.disabled=false;}};
 signedIn();`);
}
mcpOAuth.get(OAUTH_BASE + "/manage", c=>render(c,"HSK AI SHOP MCP",
 "<h1>MCP уланишлари</h1><p>Фаол уланишларни кўриш ва бекор қилиш.</p><button id='login'>Passkey билан кириш</button><ul id='grants'></ul>",
 `const login=document.getElementById('login'), list=document.getElementById('grants');
 async function load(){try{const result=await request('/api/v1/owner/mcp-oauth/grants');login.hidden=true;list.replaceChildren();
 for(const g of result.grants){const li=document.createElement('li');li.textContent=g.platform+' · '+g.scope+' · '+g.expires_at+(g.revoked_at?' · Бекор қилинган':'');
 if(!g.revoked_at){const button=document.createElement('button');button.textContent='Бекор қилиш';button.onclick=async()=>{if(!confirm('Уланишни бекор қиласизми?'))return;button.disabled=true;try{await request('/api/v1/owner/mcp-oauth/grants/'+encodeURIComponent(g.id)+'/revoke',{expected_revision:g.revision},{'Idempotency-Key':crypto.randomUUID()});await load();}catch{error();button.disabled=false;}};li.append(' ',button);}list.append(li);}
 }catch{login.hidden=false;}}
 login.onclick=async()=>{login.disabled=true;try{await ownerLogin();await load();}catch{error();}finally{login.disabled=false;}};load();`));
