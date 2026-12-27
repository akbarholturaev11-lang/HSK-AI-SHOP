import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { createJob } from "../src/jobs";
import { submitIntake } from "../src/intake";
import { guardedWrite } from "../src/db";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { beginLogin, beginRegistration, createEnrollmentGrant, createOperator, disableOperator, finishLogin, finishRegistration, payloadHash } from "../src/auth/operator";
import { challengeFor, randomSecret, ROTATION_OVERLAP_SECONDS } from "../src/auth/mcp-oauth";
import { FakePasskey } from "./fake-authenticator";
import { applyMigrations, localStack, testEnvBindings } from "./helpers";

const origin="https://shop.hskai.app", rp={origin,rpId:"shop.hskai.app"};
const endpoint="/api/v1/agent/mcp", base="/api/v1/mcp-oauth", owner="/api/v1/owner/mcp-oauth";
const client="https://chatgpt.com/oauth/client.json", callback="https://chatgpt.com/connector_platform_oauth_redirect", resource=origin+endpoint;
const rpc={jsonrpc:"2.0",id:1,method:"tools/list"};
let flags:Record<string,boolean>={},callerIp:string|undefined,limitKeys:string[]=[];
let mf:Miniflare,db:D1Database,media:R2Bucket,live=true, rateMode:"ok"|"absent"|"limited"|"error"="ok";

beforeEach(async()=>{({mf,db,media}=await localStack());await applyMigrations(db);live=true;rateMode="ok";flags={};callerIp=undefined;limitKeys=[];});
afterEach(async()=>{await mf?.dispose();});
function request(path:string,body?:unknown,headers:Record<string,string>={},asForm=false) {
  return app.request(origin+path,{method:body===undefined?"GET":"POST",headers:{Origin:origin,...(callerIp===undefined?{}:{"CF-Connecting-IP":callerIp}),"Content-Type":asForm?"application/x-www-form-urlencoded":"application/json",...headers},
    ...(body===undefined?{}:{body:asForm?new URLSearchParams(body as Record<string,string>).toString():JSON.stringify(body)})},
  testEnvBindings({SHOP_DB:db,SHOP_MEDIA:media,SHOP_ENV:"production",SHOP_ORIGIN:origin,...(rateMode==="absent"?{}:{SHOP_MCP_OAUTH_IP_LIMIT:{async limit(i:{key:string}){limitKeys.push(i.key);if(rateMode==="error")throw Error("unavailable");return {success:rateMode!=="limited"};}}}),RELEASE_FLAGS:JSON.stringify({"agent.mcp_oauth":live,...flags}),ASSETS:{fetch:()=>Promise.resolve(new Response(null,{status:404}))}}));
}
async function operator(){
 const ref=await createOperator(db,"Fixture operator"); const passkey=await FakePasskey.create();
 const enrollment=await createEnrollmentGrant(db,ref);const registration=await beginRegistration(db,rp,enrollment.token);
 if(!registration) throw Error("missing registration");expect(await finishRegistration(db,rp,enrollment.token,await passkey.register(registration,origin))).toBe(true);
 const login=await finishLogin(db,rp,await passkey.assert(await beginLogin(db,rp),origin));if(!login)throw Error("missing login");
 return {headers:{Cookie:`__Host-hsk_shop_owner=${login.token}`},passkey,ref};
}
type Owner=Awaited<ReturnType<typeof operator>>;
async function setup(client_id=client,redirect_uri=callback){
 const verifier=randomSecret();
 const body={client_id,redirect_uri,response_type:"code",code_challenge:await challengeFor(verifier),code_challenge_method:"S256",state:"csrf_fixture_313",scope:"catalog.prepare jobs.run offline_access",resource};
 return {verifier,body};
}
type Setup=Awaited<ReturnType<typeof setup>>;
async function approve(o:Owner,s:Setup){
 const key=crypto.randomUUID();
 const options=await request("/api/v1/owner/step-up/options",{action:"credential.grant_mcp_oauth",resource_id:s.body.client_id,body:{purpose:"guarded_create",operation_key:key,body:s.body}},o.headers);
 expect(options.status).toBe(200);
 const {public_key}=await options.json() as {public_key:Parameters<FakePasskey["assert"]>[0]};
 const proof=await request("/api/v1/owner/step-up/verify",{response:await o.passkey.assert(public_key,origin)},o.headers);
 expect(proof.status).toBe(200);
 const {receipt_id}=await proof.json() as {receipt_id:string};
 return {...o.headers,"Idempotency-Key":key,"X-Step-Up-Receipt":receipt_id};
}
async function grant(o:Owner,s:Setup){
 const h=await approve(o,s);const res=await request(owner+"/grant",s.body,h);
 expect(res.status).toBe(201);const {redirect}=await res.json() as {redirect:string};const url=new URL(redirect);
 expect(url.origin+url.pathname).toBe(s.body.redirect_uri);expect(url.searchParams.get("state")).toBe(s.body.state);expect(url.searchParams.get("iss")).toBe(origin);
 expect(url.searchParams.has("access_token")).toBe(false);const code=url.searchParams.get("code");if(!code)throw Error("missing code");
 return {code,h};
}
type Tokens={access_token:string;refresh_token:string;token_type:string;expires_in:number;scope:string};
function codeExchange(s:Setup,code:string,more:Record<string,string>={}){
 return request(base+"/token",{client_id:s.body.client_id,grant_type:"authorization_code",code,code_verifier:s.verifier,redirect_uri:s.body.redirect_uri,resource,...more},{},true);
}
function refresh(token:string,more:Record<string,string>={}) {
 return request(base+"/token",{client_id:client,grant_type:"refresh_token",refresh_token:token,resource,...more},{},true);
}
// Pretend the last refresh happened long enough ago that reuse means theft.
const afterOverlap=()=>db.prepare("UPDATE mcp_oauth_refresh_tokens SET consumed_at=? WHERE consumed_at IS NOT NULL")
 .bind(new Date(Date.now()-(ROTATION_OVERLAP_SECONDS+1)*1000).toISOString()).run();
const bearer=(token:string)=>({Authorization:"Bearer "+token});
const callTool=async(token:string,name:string,args:Record<string,unknown>)=>
 (await (await request(endpoint,{jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}},bearer(token))).json() as {result:{isError?:boolean;structuredContent:Record<string,unknown>}}).result;
const lastRevoke=async()=>(await db.prepare("SELECT detail FROM audit_events WHERE action='credential.revoke' ORDER BY id DESC LIMIT 1").first<{detail:string}>())?.detail;
const count=async(table:string)=>(await db.prepare("SELECT count(*) n FROM "+table).first<{n:number}>())?.n;

it("publishes discovery and exact stateless host registration, accepts no anonymous grant",async()=>{
 const unauthorized=await request(endpoint,rpc);expect(unauthorized.status).toBe(401);expect(unauthorized.headers.get("WWW-Authenticate")).toContain("resource_metadata");
 const prm=await request("/.well-known/oauth-protected-resource"+endpoint);expect(await prm.json()).toMatchObject({resource,authorization_servers:[origin],scopes_supported:["catalog.prepare","jobs.run"]});
 const metadata=await request("/.well-known/oauth-authorization-server");expect(await metadata.json()).toMatchObject({issuer:origin,code_challenge_methods_supported:["S256"],authorization_response_iss_parameter_supported:true});
 for(const callback of ["https://claude.ai/api/mcp/auth_callback","https://antigravity.google/oauth-callback","https://antigravity.google.com/oauth/callback","https://chatgpt.com/connector_platform_oauth_redirect"]){
 const r=await request(base+"/register",{redirect_uris:[callback],token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"]});expect(r.status).toBe(201);expect(await r.json()).toMatchObject({redirect_uris:[callback],token_endpoint_auth_method:"none"});
 }
 for(const uri of ["https://claude.ai.evil.example/api/mcp/auth_callback","https://claude.ai/api/mcp/auth_callback?evil=1","http://127.0.0.1/callback"]){
 expect((await request(base+"/register",{redirect_uris:[uri],token_endpoint_auth_method:"none"})).status).toBe(400);
 }
 const s=await setup();expect((await request(owner+"/grant",s.body,{"Idempotency-Key":crypto.randomUUID()})).status).toBe(401);
 expect(await count("mcp_oauth_grants")).toBe(0);
 const consent=await request(base+"/authorize?"+new URLSearchParams(s.body));
 expect(consent.status).toBe(200);const shown=await consent.text();expect(shown).toContain("<h1>ChatGPT</h1>");expect(shown).toContain("Жавоб қайтадиган манзил: chatgpt.com");expect(consent.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
 const malicious=await request(base+"/authorize?"+new URLSearchParams({...s.body,redirect_uri:"https://evil.example"}));expect(malicious.status).toBe(400);expect(malicious.headers.get("Location")).toBeNull();
 const wrong=await request(base+"/authorize?"+new URLSearchParams({...s.body,scope:"owner"}));expect(wrong.status).toBe(303);
 const back=new URL(wrong.headers.get("Location")??"");expect(back.origin+back.pathname).toBe(callback);
 expect(Object.fromEntries(back.searchParams)).toEqual({error:"invalid_scope",state:s.body.state,iss:origin});
});

it("binds exact native owner passkey, PKCE and audience; OAuth cannot publish or use REST",async()=>{
 const o=await operator(),s=await setup(),other=await operator();
 const h=await approve(o,s);
 expect((await request(owner+"/grant",{...s.body,state:"changed"},h)).status).toBe(403);
 expect((await request(owner+"/grant",s.body,{...h,...other.headers})).status).toBe(403);
 expect((await request(owner+"/grant",s.body,{...h,Origin:"https://evil.example"})).status).toBe(403);
 const good=await request(owner+"/grant",s.body,h);expect(good.status).toBe(201);
 const response=await good.json() as {redirect:string};
 const code=new URL(response.redirect).searchParams.get("code");if(!code)throw Error("missing code");
 expect((await request(owner+"/grant",s.body,h)).status).toBe(409);
 expect((await codeExchange(s,code,{code_verifier:randomSecret()})).status).toBe(400);
 expect((await codeExchange(s,code,{resource:origin+"/api/v1/owner"})).status).toBe(400);
 expect((await codeExchange(s,code,{client_id:"shop-claude"})).status).toBe(400);
 expect((await codeExchange(s,code,{redirect_uri:"https://evil.example"})).status).toBe(400);
 const t=await (await codeExchange(s,code)).json() as Tokens;
 expect(t).toMatchObject({token_type:"Bearer",scope:"catalog.prepare jobs.run offline_access",expires_in:900});
 expect(await resolveCredential(db,t.access_token)).toMatchObject({kind:"agent",mcpOAuth:true,scopes:["catalog.prepare","jobs.run"],mcpOAuthResource:resource});
 expect(await count("mcp_oauth_refresh_tokens")).toBe(1);
 const tools=await request(endpoint,rpc,bearer(t.access_token));expect(tools.status).toBe(200);
 const names=(await tools.json() as {result:{tools:{name:string}[]}}).result.tools.map(x=>x.name);
 expect(names).toContain("job_list");expect(names).toContain("catalog_create_product_draft");expect(names).not.toContain("catalog_publish_offer");
 const publish=await request(endpoint,{jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"catalog_publish_offer",arguments:{}}},bearer(t.access_token));
 expect(await publish.json()).toMatchObject({result:{isError:true,structuredContent:{error:{code:"forbidden"}}}});
 expect((await request("/api/v1/agent/jobs",undefined,bearer(t.access_token))).status).toBe(401);
 expect((await request("/api/v1/owner/me",undefined,bearer(t.access_token))).status).toBe(401);
 expect((await request(endpoint+"?access_token="+t.access_token,rpc,bearer(t.access_token))).status).toBe(400);
 expect((await request(endpoint,rpc,{...bearer(t.access_token),Origin:"https://evil.example"})).status).toBe(403);
 const grants=await db.prepare("SELECT * FROM mcp_oauth_grants").all(), tokens=await db.prepare("SELECT * FROM mcp_oauth_refresh_tokens").all();
 for(const secret of [t.access_token,t.refresh_token,code,s.verifier]) expect(JSON.stringify([grants,tokens])).not.toContain(secret);
});

it("rotates refresh atomically, replay and revocation fence all tokens; legacy works with switch off",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 const p=await resolveCredential(db,t.access_token);
 expect((await refresh(t.refresh_token,{scope:"catalog.prepare jobs.run owner"})).status).toBe(400);
 const good=await refresh(t.refresh_token);expect(good.status).toBe(200);
 const second=await good.json() as Tokens;
 expect(second.refresh_token).not.toBe(t.refresh_token);
 expect((await resolveCredential(db,second.access_token))?.ref).toBe(p?.ref);
 // A call already running may finish on the old access token, but not for long.
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(200);
 expect(await resolveCredential(db,t.access_token,new Date(Date.now()+(ROTATION_OVERLAP_SECONDS+1)*1000))).toBeNull();
 expect(await resolveCredential(db,second.access_token,new Date(Date.now()+(ROTATION_OVERLAP_SECONDS+1)*1000))).not.toBeNull();
 await afterOverlap();
 expect((await refresh(t.refresh_token)).status).toBe(400);
 expect((await request(endpoint,rpc,bearer(second.access_token))).status).toBe(401);
 expect((await refresh(second.refresh_token)).status).toBe(400);
 const legacy=await issueCredential(db,{kind:"agent",ref:"legacy-fixture",ttlSeconds:120,scopes:["catalog.prepare","jobs.run"]});
 const newSetup=await setup(),fresh=await grant(o,newSetup);
 const freshTokens=await (await codeExchange(newSetup,fresh.code)).json() as Tokens;
 const owners=await request(owner+"/grants",undefined,o.headers);
 expect(owners.status).toBe(200);
 const row=(await owners.json() as {grants:{id:string;revision:number;revoked_at:string|null}[]}).grants.find(x=>x.revoked_at===null);
 if(!row) throw Error("missing grant");
 expect(row).toBeDefined();
 live=false;
 expect((await request("/.well-known/oauth-authorization-server")).status).toBe(404);
 expect((await request(endpoint,rpc,bearer(freshTokens.access_token))).status).toBe(401);
 expect((await request(endpoint,rpc,bearer(legacy.token))).status).toBe(200);
 expect((await request(owner+"/grants/"+row.id+"/revoke",{expected_revision:row.revision},{...o.headers,"Idempotency-Key":crypto.randomUUID()})).status).toBe(200);
 live=true;
 expect((await request(endpoint,rpc,bearer(freshTokens.access_token))).status).toBe(401);
 expect((await refresh(freshTokens.refresh_token)).status).toBe(400);
});

it("supports distinct platform clients and grants only exact requested scope without refresh absent offline_access",async()=>{
 const o=await operator();
 for (const [client,callback] of [
  ["https://claude.ai/oauth/mcp-oauth-client-metadata","https://claude.ai/api/mcp/auth_callback"],
  ["https://antigravity.google/oauth/client-metadata.json","https://antigravity.google/oauth-callback"],
  ["shop-antigravity-remote","https://antigravity.google.com/oauth/callback"],
 ]) {
  if(!client||!callback)throw Error("fixture");
  const s=await setup(client,callback);s.body.scope="catalog.prepare";
  const g=await grant(o,s);
  const r=await codeExchange(s,g.code,{scope:"catalog.prepare jobs.run"});expect(r.status).toBe(400);expect(await r.json()).toEqual({error:"invalid_scope"});
  const t=await (await codeExchange(s,g.code)).json() as Tokens;
  expect(t.scope).toBe("catalog.prepare");expect(t.refresh_token).toBeUndefined();
  const response=await request(endpoint,rpc,bearer(t.access_token));expect(response.status).toBe(200);
  const tools=(await response.json() as {result:{tools:{name:string;_meta:{securitySchemes:unknown}}[]}}).result.tools;
  expect(tools.some(t=>t.name==="job_list")).toBe(false);
  expect(tools.find(t=>t.name==="catalog_list_products")?._meta.securitySchemes).toEqual([{type:"oauth2",scopes:["catalog.prepare"]}]);
  const deny=await request(endpoint,{jsonrpc:"2.0",id:8,method:"tools/call",params:{name:"job_list",arguments:{}}},bearer(t.access_token));
  expect(deny.status).toBe(403);expect(deny.headers.get("WWW-Authenticate")).toContain("insufficient_scope");
  expect(await deny.json()).toMatchObject({result:{isError:true,_meta:{"mcp/www_authenticate":[expect.stringContaining("jobs.run")]}}});
 }
 expect(await count("mcp_oauth_grants")).toBe(3);
 expect(await count("mcp_oauth_refresh_tokens")).toBe(0);
});

it("expires authorization code, rate-bounds bad verifiers, rejects duplicate/oversize input, and revokes on refresh race",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 await db.prepare("UPDATE mcp_oauth_grants SET code_expires_at=?").bind(new Date(Date.now()-1000).toISOString()).run();
 expect((await codeExchange(s,g.code)).status).toBe(400);
 const a=await setup(),b=await grant(o,a);
 for(let i=0;i<5;i++) expect((await codeExchange(a,b.code,{code_verifier:randomSecret()})).status).toBe(400);
 expect((await codeExchange(a,b.code)).status).toBe(400);
 expect(await count("auth_credentials")).toBe(1);
 const duplicate=await request(base+"/authorize?"+new URLSearchParams(a.body)+"&scope=jobs.run");expect(duplicate.status).toBe(400);
 const large=await request(base+"/register",{redirect_uris:[callback],client_name:"a".repeat(5000)});expect(large.status).toBe(400);
 const x=await setup(),y=await grant(o,x);
 const t=await (await codeExchange(x,y.code)).json() as Tokens;
 // Two workers of one host refresh at once: one wins, the other is told to try
 // again, and the owner is not asked to approve the same agent twice.
 const [r1,r2]=await Promise.all([refresh(t.refresh_token),refresh(t.refresh_token)]);
 expect([r1.status,r2.status].sort()).toEqual([200,503]);
 const lost=r1.status===200?r2:r1;expect(lost.headers.get("Retry-After")).toBe("2");expect(await lost.json()).toEqual({error:"temporarily_unavailable"});
 const winner=await (r1.status===200?r1:r2).json() as Tokens;
 expect(await count("mcp_oauth_refresh_tokens")).toBe(2);
 expect((await request(endpoint,rpc,bearer(winner.access_token))).status).toBe(200);
 // The same used token later is theft: everything from this approval ends.
 await afterOverlap();
 expect((await refresh(t.refresh_token)).status).toBe(400);
 expect(await lastRevoke()).toBe('{"reason":"refresh_reused"}');
 expect((await request(endpoint,rpc,bearer(winner.access_token))).status).toBe(401);
 expect((await refresh(winner.refresh_token)).status).toBe(400);
});

it("ends an approval whose code is presented again, but only by the holder of the verifier",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 expect((await codeExchange(s,g.code,{code_verifier:randomSecret()})).status).toBe(400);
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(200);
 expect((await codeExchange(s,g.code)).status).toBe(400);
 expect(await lastRevoke()).toBe('{"reason":"code_reused"}');
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(401);
 expect((await refresh(t.refresh_token)).status).toBe(400);
 // Only one of two simultaneous exchanges can win.
 const x=await setup(),y=await grant(o,x);
 const results=await Promise.all([codeExchange(x,y.code),codeExchange(x,y.code)]);
 expect(results.map(r=>r.status).sort()).toEqual([200,400]);
});

it("accepts what real hosts send: unknown fields, an omitted resource, a narrower scope, mixed registration",async()=>{
 const registered=await request(base+"/register",{client_name:"Google Antigravity",application_type:"native",token_endpoint_auth_method:"client_secret_basic",
  grant_types:["authorization_code","refresh_token","urn:ietf:params:oauth:grant-type:jwt-bearer"],response_types:["code"],scope:"catalog.prepare jobs.run offline_access",
  redirect_uris:["https://evil.example/callback","https://antigravity.google.com/oauth/callback"]});
 expect(registered.status).toBe(201);
 expect(await registered.json()).toMatchObject({client_id:"shop-antigravity-remote",redirect_uris:["https://antigravity.google.com/oauth/callback"],token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"]});
 expect(await (await request(base+"/register",{redirect_uris:["https://evil.example/callback"]})).json()).toEqual({error:"invalid_redirect_uri"});
 expect(await (await request(base+"/register",{redirect_uris:[callback],grant_types:["client_credentials"]})).json()).toEqual({error:"invalid_client_metadata"});
 expect((await request(base+"/register",{redirect_uris:[callback],scope:"owner"})).status).toBe(400);
 const o=await operator(),s=await setup();
 const bare=new URLSearchParams({...s.body,prompt:"consent"});bare.delete("resource");
 expect((await request(base+"/authorize?"+bare)).status).toBe(200);
 const elsewhere=await request(base+"/authorize?"+new URLSearchParams({...s.body,resource:origin+"/api/v1/owner"}));
 expect(elsewhere.headers.get("Location")).toContain("error=invalid_target");
 const g=await grant(o,s);
 const res=await request(base+"/token",{client_id:client,grant_type:"authorization_code",code:g.code,code_verifier:s.verifier,redirect_uri:callback,audience:"ignored"},{},true);
 expect(res.status).toBe(200);
 const t=await res.json() as Tokens;
 const narrow=await request(base+"/token",{client_id:client,grant_type:"refresh_token",refresh_token:t.refresh_token,scope:"jobs.run"},{},true);
 expect(narrow.status).toBe(200);
 const n=await narrow.json() as Tokens;
 expect(n.scope).toBe("jobs.run offline_access");
 expect((await resolveCredential(db,n.access_token))?.scopes).toEqual(["jobs.run"]);
 // Empty fields count as omitted (RFC 6749 §3.1).
 expect((await request(base+"/authorize?"+new URLSearchParams({...s.body,resource:"",response_mode:"",state:""}))).status).toBe(200);
 // Asking for less once does not shrink what the owner approved.
 expect(((await (await refresh(n.refresh_token)).json()) as Tokens).scope).toBe("catalog.prepare jobs.run offline_access");
});

it("lets Claude Code use a loopback callback on any port and nothing else",async()=>{
 const o=await operator(),id="https://claude.ai/oauth/claude-code-client-metadata";
 for(const redirect of ["http://localhost:3118/callback","http://127.0.0.1:54123/callback"]){
  const s=await setup(id,redirect);
  const consent=await (await request(base+"/authorize?"+new URLSearchParams(s.body))).text();
  expect(consent).toContain("<h1>Claude Code</h1>");expect(consent).toContain("шу компьютердаги дастурга");expect(consent).toContain(new URL(redirect).host);
  const g=await grant(o,s);
  expect((await codeExchange(s,g.code,{redirect_uri:"http://localhost:9/callback"})).status).toBe(400);
  expect((await codeExchange(s,g.code)).status).toBe(200);
 }
 for(const redirect of ["http://localhost/callback","http://localhost:70000/callback","http://localhost:80/callback","https://localhost:3118/callback","http://localhost:3118/other","http://localhost:3118/callback?x=1","http://localhost.evil.example:3118/callback","http://user@localhost:3118/callback",callback]){
  const refused=await request(base+"/authorize?"+new URLSearchParams((await setup(id,redirect)).body));
  expect([redirect,refused.status,refused.headers.get("Location")]).toEqual([redirect,400,null]);
  expect(await refused.text()).toContain("Бу дастурни улаб бўлмайди");
 }
 // A host with its own web callback can never be sent to a loopback address.
 expect((await request(base+"/authorize?"+new URLSearchParams((await setup(client,"http://localhost:3118/callback")).body))).status).toBe(400);
 expect((await request(base+"/register",{redirect_uris:["http://localhost:3118/callback"]})).status).toBe(400);
});

it("keeps every connection a separate agent: one cannot touch another's job, tokens or revocation",async()=>{
 const o=await operator();
 const connect=async(id:string,cb:string)=>{const s=await setup(id,cb),g=await grant(o,s);return {id,tokens:await (await codeExchange(s,g.code)).json() as Tokens};};
 const chatgpt=await connect(client,callback),claude=await connect("shop-claude","https://claude.ai/api/mcp/auth_callback");
 const refs=await Promise.all([chatgpt,claude].map(async a=>(await resolveCredential(db,a.tokens.access_token))?.ref));
 expect(new Set(refs).size).toBe(2);
 const call=callTool;
 const session=await resolveCredential(db,o.headers.Cookie.slice(o.headers.Cookie.indexOf("=")+1));if(!session)throw Error("fixture");
 const made=await createJob(db,session,{key:"oauth-separate-agents-0",kind:"catalog.fixture",
  targetKind:"fixture",targetRef:"fixture-1",businessKey:"fixture:separate-agents",runner:"agent",agentScope:"catalog.prepare",priority:"intake"});
 if(made.outcome!=="applied")throw Error("fixture job "+made.outcome);
 const job_id=made.job.id;
 const claimed=await call(chatgpt.tokens.access_token,"job_claim",{operation_key:"oauth-separate-agents-1",job_id});
 expect(claimed.isError).not.toBe(true);
 const held=(claimed.structuredContent as {job:{id:string;lease_generation:number;revision:number}}).job;
 expect(held.id).toBe(job_id);
 // The other host cannot take the job, nor report on it with a copied generation.
 expect((await call(claude.tokens.access_token,"job_claim",{operation_key:"oauth-separate-agents-2",job_id})).isError).toBe(true);
 const forged=await call(claude.tokens.access_token,"job_renew",{operation_key:"oauth-separate-agents-3",job_id,generation:held.lease_generation,expected_revision:held.revision});
 expect(forged.isError).toBe(true);
 const beat=await call(chatgpt.tokens.access_token,"job_renew",{operation_key:"oauth-separate-agents-4",job_id,generation:held.lease_generation,expected_revision:held.revision});
 expect(beat.isError).not.toBe(true);
 // The lease belongs to the connection, so it survives a token refresh.
 const next=await (await refresh(chatgpt.tokens.refresh_token)).json() as Tokens;chatgpt.tokens=next;
 expect((await call(next.access_token,"job_read",{job_id})).isError).not.toBe(true);
 // Another host's client identity can neither refresh nor revoke this one.
 expect((await refresh(chatgpt.tokens.refresh_token,{client_id:"shop-claude"})).status).toBe(400);
 await request(base+"/revoke",{client_id:"shop-claude",token:chatgpt.tokens.refresh_token},{},true);
 expect((await request(endpoint,rpc,bearer(chatgpt.tokens.access_token))).status).toBe(200);
 const {grants}=await (await request(owner+"/grants",undefined,o.headers)).json() as {grants:{id:string;name:string;revision:number}[]};
 expect(grants.map(g=>g.name).sort()).toEqual(["ChatGPT","Claude"]);
 const row=grants.find(g=>g.name==="ChatGPT");if(!row)throw Error("missing grant");
 expect((await request(owner+"/grants/"+row.id+"/revoke",{expected_revision:row.revision},{...o.headers,"Idempotency-Key":crypto.randomUUID()})).status).toBe(200);
 expect((await request(endpoint,rpc,bearer(chatgpt.tokens.access_token))).status).toBe(401);
 expect((await request(endpoint,rpc,bearer(claude.tokens.access_token))).status).toBe(200);
});

it("revokes by RFC7009 and disables all family tokens when its owner is disabled",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 expect((await request(base+"/revoke",{client_id:"shop-claude",token:t.refresh_token},{},true)).status).toBe(200);
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(200);
 expect((await request(base+"/revoke",{client_id:client,token:t.refresh_token},{},true)).status).toBe(200);
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(401);
 expect((await refresh(t.refresh_token)).status).toBe(400);
 const next=await setup(),fresh=await grant(o,next);
 const another=await (await codeExchange(next,fresh.code)).json() as Tokens;
 const principal=await resolveCredential(db,another.access_token);
 if(!principal)throw Error("fixture");
 await db.prepare("UPDATE operators SET status='disabled' WHERE id=?").bind(o.ref).run();
 expect((await request(endpoint,rpc,bearer(another.access_token))).status).toBe(401);
 expect((await refresh(another.refresh_token)).status).toBe(400);
 expect(await db.prepare("SELECT revoked_at FROM auth_credentials WHERE id=?").bind(principal.credentialId).first()).toMatchObject({revoked_at:expect.any(String)});
 // Re-enabling owner cannot revive an OAuth grant previously revoked by disable.
 await db.prepare("UPDATE operators SET status='active' WHERE id=?").bind(o.ref).run();
 expect((await request(endpoint,rpc,bearer(another.access_token))).status).toBe(401);
});

it("legacy bearer and owner session remain valid when additive migration is not installed and OAuth switch is off",async()=>{
 const o=await operator(); const legacy=await issueCredential(db,{kind:"agent",ref:"legacy-pre-migration",ttlSeconds:120,scopes:["catalog.prepare","jobs.run"]});
 // Mimic an old database, then verify existing transport never queries new schema.
 await db.batch([db.prepare("DROP TRIGGER mcp_oauth_owner_disable"),db.prepare("DROP TABLE mcp_oauth_refresh_tokens"),db.prepare("DROP TABLE mcp_oauth_grants")]);
 live=false;
 expect((await request(endpoint,rpc,bearer(legacy.token))).status).toBe(200);
 expect((await request("/api/v1/owner/me",undefined,o.headers)).status).toBe(200);
 expect((await request(endpoint,rpc)).status).toBe(401);
 expect(await (await request(owner+"/grants",undefined,o.headers)).json()).toEqual({grants:[]});
 expect((await request(owner+"/grants/"+crypto.randomUUID()+"/revoke",{expected_revision:1},{...o.headers,"Idempotency-Key":crypto.randomUUID()})).status).toBe(404);
 expect((await request(base+"/revoke",{client_id:client,token:"hskr_"+randomSecret()},{},true)).status).toBe(200);
});

it("family revocation fences a write even if the caller already resolved its credential",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 const principal=await resolveCredential(db,t.access_token);expect(principal).not.toBeNull();
 if(!principal)throw Error("fixture");
 // Preflight occurred before revocation; the actual guarded D1 commit occurs after.
 const before=await db.prepare("SELECT label_tj,revision FROM categories WHERE id='cat_writing'").first();
 await db.prepare("UPDATE mcp_oauth_grants SET revoked_at=? WHERE id=?").bind(new Date().toISOString(),principal.ref.slice("shop-mcp:".length)).run();
 const operationKey=crypto.randomUUID(),action="category.edit",id="cat_writing";
 const result=await guardedWrite(db,{table:"categories",id,expectedRevision:1,credentialId:principal.credentialId,
   operation:{key:operationKey,actor:"agent:"+principal.ref,action,payloadHash:await payloadHash(action,id,{label_tj:"Fixture only"})},set:{label_tj:"Fixture only"}});
 expect(result).toEqual({outcome:"revoked"});
 expect(await db.prepare("SELECT label_tj,revision FROM categories WHERE id='cat_writing'").first()).toEqual(before);
 expect((await refresh(t.refresh_token)).status).toBe(400);
});

it("documents current legacy negotiation fallback and exact OAuth resource path",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 const headers=bearer(t.access_token);
 const discover=await request(endpoint,{jsonrpc:"2.0",id:1,method:"server/discover",params:{}},headers);
 expect(await discover.json()).toMatchObject({error:{code:-32601}});
 for(const protocolVersion of ["2026-07-28","2025-11-25","2025-06-18"]){
  const init=await request(endpoint,{jsonrpc:"2.0",id:2,method:"initialize",params:{protocolVersion,capabilities:{},clientInfo:{name:"fixture",version:"1"}}},headers);
  expect(await init.json()).toMatchObject({result:{protocolVersion:"2025-06-18"}});
 }
 expect((await request(endpoint,rpc,headers)).status).toBe(200);
 expect((await request(endpoint+"/",rpc,headers)).status).not.toBe(200);
});

it("fails closed without optional limit bindings or when runtime rate checks fail; legacy remains unchanged",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const legacy=await issueCredential(db,{kind:"agent",ref:"legacy-rate-fixture",ttlSeconds:120,scopes:["catalog.prepare","jobs.run"]});
 rateMode="absent";
 expect((await request("/.well-known/oauth-authorization-server")).status).toBe(404);
 expect((await codeExchange(s,g.code)).status).toBe(404);
 expect((await request(endpoint,rpc,bearer(legacy.token))).status).toBe(200);
 // A host must read this as "later", not as a reason to ask the owner again.
 rateMode="limited";const slow=await codeExchange(s,g.code);expect(slow.status).toBe(429);expect(await slow.json()).toEqual({error:"temporarily_unavailable"});
 rateMode="error";expect((await codeExchange(s,g.code)).status).toBe(503);
 rateMode="ok";
 const good=await codeExchange(s,g.code);expect(good.status).toBe(200);
 const t=await good.json() as Tokens;
 // Work itself is not counted: agents of one host share a few addresses.
 rateMode="limited";expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(200);
 expect((await request(endpoint,rpc,bearer(legacy.token))).status).toBe(200);
});

it("counts one IPv6 network as one caller",async()=>{
 for(const ip of ["2001:db8:1:2::1","2001:db8:1:2:ffff:1:2:3","2001:db8::9","198.51.100.7","::ffff:198.51.100.7","not an address"]){callerIp=ip;await request(base+"/register",{});}
 expect(limitKeys).toEqual(["register:2001:db8:1:2","register:2001:db8:1:2","register:2001:db8:0:0","register:198.51.100.7","register:198.51.100.7","register:unknown"]);
});

it("lets the owner's short term stand when the host repeats its wish for renewal",async()=>{
 const o=await operator(),s=await setup();s.body.scope="catalog.prepare jobs.run";
 const g=await grant(o,s);
 const res=await codeExchange(s,g.code,{scope:"catalog.prepare jobs.run offline_access"});
 expect(res.status).toBe(200);
 const t=await res.json() as Tokens;
 expect(t.scope).toBe("catalog.prepare jobs.run");expect(t.refresh_token).toBeUndefined();
});

it("shows and ends every connection for any owner, live ones first",async()=>{
 const first=await operator(),second=await operator();
 const s=await setup(),g=await grant(first,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 const day=86_400_000,at=(ms:number)=>new Date(Date.now()+ms).toISOString();
 await db.batch(Array.from({length:101},(_,i)=>db.prepare(`INSERT INTO mcp_oauth_grants (id,last_operation_key,owner_ref,client_id,platform,redirect_uri,resource,scope,code_digest,code_challenge,code_expires_at,code_used_at,issued_at,expires_at)
  VALUES (?,?,?,?,'claude','r',?,'jobs.run',?,?,?,?,?,?)`).bind("old-"+i,"op-old-"+i,first.ref,client,resource,String(i).padStart(64,"0"),"c".repeat(43),at(-1000),at(-1000),at(day),at(-1000))));
 const {grants}=await (await request(owner+"/grants",undefined,second.headers)).json() as {grants:{id:string;name:string;revision:number}[]};
 expect(grants[0]?.name).toBe("ChatGPT");
 expect((await request(owner+"/grants/"+(grants[0]?.id??"")+"/revoke",{expected_revision:grants[0]?.revision},{...second.headers,"Idempotency-Key":crypto.randomUUID()})).status).toBe(200);
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(401);
});

it("reports a disabled operator as disabled even when its agents end with it",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 await codeExchange(s,g.code);
 expect(await disableOperator(db,o.ref)).toBe(true);
 expect(await disableOperator(db,o.ref)).toBe(false);
});

it("does not hand a remote agent the job it has no way to finish",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 const session=await resolveCredential(db,o.headers.Cookie.slice(o.headers.Cookie.indexOf("=")+1));if(!session)throw Error("fixture");
 const add=(kind:string,n:number)=>createJob(db,session,{key:"oauth-kinds-fixture-"+n,kind,targetKind:"source",targetRef:"src-"+n,businessKey:"fixture:kinds:"+n,runner:"agent",agentScope:"catalog.prepare",priority:"price_check"});
 expect((await add("catalog.source_check",1)).outcome).toBe("applied");
 expect((await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0001"})).structuredContent).toMatchObject({job:null});
 const check=await db.prepare("SELECT id FROM agent_jobs WHERE kind='catalog.source_check'").first<{id:string}>();
 expect((await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0004",job_id:check?.id})).structuredContent).toMatchObject({error:{code:"state_conflict"}});
 expect(await db.prepare("SELECT state,attempts FROM agent_jobs WHERE id=?").bind(check?.id??"").first()).toEqual({state:"QUEUED",attempts:0});
 expect((await add("catalog.fixture",2)).outcome).toBe("applied");
 expect((await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0002"})).structuredContent).toMatchObject({work:{kind:"catalog.fixture"}});
 // An API-key agent can upload, so nothing changes for it.
 const legacy=await issueCredential(db,{kind:"agent",ref:"legacy-kinds",ttlSeconds:120,scopes:["catalog.prepare","jobs.run"]});
 expect((await callTool(legacy.token,"job_claim",{operation_key:"oauth-kinds-claim-0003"})).structuredContent).toMatchObject({work:{kind:"catalog.source_check"}});
 const hello=async(token:string)=>(await (await request(endpoint,{jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"x",version:"1"}}},bearer(token))).json() as {result:{instructions:string}}).result.instructions;
 expect(await hello(t.access_token)).toContain("leave it to another agent");expect(await hello(legacy.token)).toContain("source_observe with a new screenshot");
});

it("cannot put a new variant on a public product page by preparing it",async()=>{
 flags={"catalog.laklak":true};
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 const past=new Date(Date.now()-300_000).toISOString(),fresh=new Date(Date.now()+3_600_000).toISOString(),id=(k:string)=>k+"_livexxxxxxxxxxxxxxxxxx";
 await db.batch([
  db.prepare(`INSERT INTO products (id,slug,title_tj,title_ru,scope,category_ids,status,created_by,created_at,updated_at,last_operation_key) VALUES (?,'live-item','Live','Live','educational','["cat_writing"]','PUBLISHED','fixture',?,?,'op_p')`).bind(id("prd"),past,past),
  db.prepare("INSERT INTO product_categories (product_id,category_id) VALUES (?,'cat_writing')").bind(id("prd")),
  db.prepare(`INSERT INTO skus (id,product_id,variant_key,pack_qty,status,created_by,created_at,updated_at,last_operation_key) VALUES (?,?,'pack=5',5,'ACTIVE','fixture',?,?,'op_s')`).bind(id("sku"),id("prd"),past,past),
  db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,destination_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key) VALUES (?,?,'laklak','PUBLISHED',3900,'in_stock',2,'https://laklak.tj/tg/products/900000000001',?,?,'fixture',?,?,'op_o')`).bind(id("ofr"),id("sku"),past,fresh,past,past),
  db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,created_at,last_operation_key) VALUES (?,'listing_capture','owner',?,'image/png',3,?,'evidence/live',?,'op_e')`).bind(id("ev"),o.ref,"a".repeat(64),past),
 ]);
 const session=await resolveCredential(db,o.headers.Cookie.slice(o.headers.Cookie.indexOf("=")+1));if(!session)throw Error("fixture");
 expect((await submitIntake(db,session,{key:"oauth-public-intake-1",channel:"laklak",query:"notebook",evidenceIds:[id("ev")]})).outcome).toBe("created");
 const page=async()=>({...await (await request("/api/v1/catalog/products/live-item")).json() as {skus:unknown[]},generated_at:null});
 const before=await page();expect(before.skus).toHaveLength(1);
 const draft=((await callTool(t.access_token,"intake_list",{})).structuredContent.drafts as {job_id:string;revision:number}[])[0];
 const done=await callTool(t.access_token,"intake_resume",{operation_key:"oauth-public-resume-1",job_id:draft?.job_id,expected_revision:draft?.revision,product_id:id("prd"),pack_qty:1,
  attributes:{note:"text chosen by an agent"},price_minor:1,currency:"TJS",price_basis:"normal_payable",availability_state:"in_stock",available_qty:1});
 expect(done.isError).not.toBe(true);
 expect(await count("skus")).toBe(2);
 expect(await page()).toEqual(before);
});
