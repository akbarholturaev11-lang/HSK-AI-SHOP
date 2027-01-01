import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
import { CURRENT_LEGAL_DOCS } from "../src/auth/terms";
import { submitCustomInquiry } from "../src/inquiry";
import { stagePendingNotificationBinding, verifyAndSwitchNotificationDestination } from "../src/notifications/channels";

const origin="https://shop.hskai.app", rp={origin,rpId:"shop.hskai.app"};
const endpoint="/api/v1/agent/mcp", base="/api/v1/mcp-oauth", owner="/api/v1/owner/mcp-oauth";
const client="https://chatgpt.com/oauth/client.json", callback="https://chatgpt.com/connector_platform_oauth_redirect", resource=origin+endpoint;
const rpc={jsonrpc:"2.0",id:1,method:"tools/list"};
let flags:Record<string,boolean>={},callerIp:string|undefined,limitKeys:string[]=[];
let mf:Miniflare,db:D1Database,media:R2Bucket,live=true, rateMode:"ok"|"absent"|"limited"|"global"|"error"="ok";

beforeEach(async()=>{({mf,db,media}=await localStack());await applyMigrations(db);live=true;rateMode="ok";flags={};callerIp=undefined;limitKeys=[];});
afterEach(async()=>{vi.unstubAllGlobals();vi.useRealTimers();await mf?.dispose();});
function request(path:string,body?:unknown,headers:Record<string,string>={},asForm=false) {
  return app.request(origin+path,{method:body===undefined?"GET":"POST",headers:{Origin:origin,...(callerIp===undefined?{}:{"CF-Connecting-IP":callerIp}),"Content-Type":asForm?"application/x-www-form-urlencoded":"application/json",...headers},
    ...(body===undefined?{}:{body:body instanceof Uint8Array?body as Uint8Array<ArrayBuffer>:asForm?new URLSearchParams(body as Record<string,string>).toString():JSON.stringify(body)})},
  testEnvBindings({SHOP_DB:db,SHOP_MEDIA:media,SHOP_ENV:"production",SHOP_ORIGIN:origin,...(rateMode==="absent"?{}:{SHOP_MCP_OAUTH_IP_LIMIT:{async limit(i:{key:string}){limitKeys.push(i.key);if(rateMode==="error")throw Error("unavailable");return {success:rateMode!=="limited"};}},SHOP_MCP_OAUTH_GLOBAL_LIMIT:{async limit(){return {success:rateMode!=="global"};}}}),RELEASE_FLAGS:JSON.stringify({"agent.mcp_oauth":live,...flags}),ASSETS:{fetch:()=>Promise.resolve(new Response(null,{status:404}))}}));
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
 const prm=await request("/.well-known/oauth-protected-resource"+endpoint);expect(await prm.json()).toMatchObject({resource,authorization_servers:[origin],scopes_supported:["catalog.prepare","jobs.run","routine.work"]});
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
 expect(names).toContain("job_list");expect(names).toContain("catalog_create_product_draft");expect(names).not.toContain("catalog_publish_offer");expect(names).toContain("catalog_preview_offer");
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
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(401);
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

it("an earlier approval keeps only preparing; routine work reaches an agent through a new approval that names it",async()=>{
 const o=await operator(),s=await setup();
 const save=(access:string)=>request(endpoint,{jsonrpc:"2.0",id:9,method:"tools/call",params:{name:"product_save",arguments:{operation_key:"oauth-fixture-save-0001"}}},bearer(access));
 const page=async(x:Setup)=>(await request(base+"/authorize?"+new URLSearchParams(x.body))).text();
 expect(await page(s)).toContain("Сайтда нашр қилиш, буюртма");expect(await page(s)).not.toContain("кунига 20 тагача");
 const t=await (await codeExchange(s,(await grant(o,s)).code)).json() as Tokens;
 // Listed, so the host can ask the owner for the right it lacks.
 const listed=(await (await request(endpoint,rpc,bearer(t.access_token))).json() as {result:{tools:{name:string;_meta:{securitySchemes:unknown}}[]}}).result.tools;
 expect(listed.find(x=>x.name==="product_save")?._meta.securitySchemes).toEqual([{type:"oauth2",scopes:["routine.work"]}]);
 const denied=await save(t.access_token);
 expect(denied.status).toBe(403);expect(denied.headers.get("WWW-Authenticate")).toContain('scope="routine.work"');
 expect((await refresh(t.refresh_token,{scope:"catalog.prepare jobs.run routine.work"})).status).toBe(400);
 const later=await (await refresh(t.refresh_token)).json() as Tokens;
 expect((await save(later.access_token)).status).toBe(403);

 const again=await setup();again.body.scope="catalog.prepare jobs.run routine.work offline_access";
 const text=await page(again);
 for(const right of ["сайтга чиқариш, кунига 20 тагача","LakLak нархи ва қолдиғини, Хитой товарининг тахминий нархини","Сиз берган расмни тасдиқлаш","Сиз айтган товарни сотувдан олиш, кунига 20 тагача (қайтариш фақат сизда)","Хитой буюртмасининг нархини тайёрлаш","Пул, тўлов, буюртмани тасдиқлаш, мижоз маълумотлари"]) expect(text).toContain(right);
 const n=await (await codeExchange(again,(await grant(o,again)).code)).json() as Tokens;
 expect(n.scope).toBe("catalog.prepare jobs.run routine.work offline_access");
 const answer=await save(n.access_token);expect(answer.status).toBe(200);
 expect(await answer.json()).toMatchObject({result:{isError:false,structuredContent:{on_website:false,to_fix:[expect.stringContaining("text:"),expect.stringContaining("variant:"),expect.stringContaining("laklak or china:"),expect.stringContaining("photo:")]}}});
 const publish=await request(endpoint,{jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"catalog_publish_offer",arguments:{}}},bearer(n.access_token));
 expect(await publish.json()).toMatchObject({result:{structuredContent:{error:{code:"forbidden"}}}});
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
 const successful=results.find(r=>r.status===200);if(!successful)throw Error("missing winning exchange");
 const winner=await successful.json() as Tokens;
 expect((await request(endpoint,rpc,bearer(winner.access_token))).status).toBe(401);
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
 // A narrow token never re-expands its family.
 expect((await refresh(n.refresh_token,{scope:"catalog.prepare jobs.run"})).status).toBe(400);
 expect(((await (await refresh(n.refresh_token)).json()) as Tokens).scope).toBe("jobs.run offline_access");
});

it("persists scope narrowed at the first code exchange",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const first=await codeExchange(s,g.code,{scope:"jobs.run"});expect(first.status).toBe(200);
 const t=await first.json() as Tokens;expect(t.scope).toBe("jobs.run offline_access");
 expect((await refresh(t.refresh_token,{scope:"catalog.prepare jobs.run"})).status).toBe(400);
 const rotated=await refresh(t.refresh_token);expect(rotated.status).toBe(200);
 expect((await rotated.json() as Tokens).scope).toBe("jobs.run offline_access");
});

it("rejects unapproved Claude Code and any loopback callback",async()=>{
 const id="https://claude.ai/oauth/claude-code-client-metadata";
 for(const redirect of ["http://localhost:3118/callback","http://127.0.0.1:54123/callback",callback]){
  const refused=await request(base+"/authorize?"+new URLSearchParams((await setup(id,redirect)).body));
  expect([redirect,refused.status,refused.headers.get("Location")]).toEqual([redirect,400,null]);
 }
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
 rateMode="global";expect((await codeExchange(s,g.code)).status).toBe(429);
 rateMode="error";expect((await codeExchange(s,g.code)).status).toBe(503);
 rateMode="ok";
 const good=await codeExchange(s,g.code);expect(good.status).toBe(200);
 const t=await good.json() as Tokens;
 // Work itself is not counted, so a flood of sign-in calls cannot stop a connected agent.
 for(const mode of ["limited","global","error"] as const){rateMode=mode;expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(200);}
 expect((await request(endpoint,rpc,bearer(legacy.token))).status).toBe(200);
});

it("counts one IPv6 network as one caller",async()=>{
 for(const ip of ["2001:db8:1:2::1","2001:db8:1:2:ffff:1:2:3","2001:db8::9","198.51.100.7","::ffff:198.51.100.7","not an address"]){callerIp=ip;await request(base+"/register",{});}
 expect(limitKeys).toEqual(["register:2001:db8:1:2","register:2001:db8:1:2","register:2001:db8:0:0","register:198.51.100.7","register:198.51.100.7","register:unknown"]);
});

it("lets the owner's short term stand when the host repeats its wish for renewal",async()=>{
 const o=await operator(),s=await setup();s.body.scope="catalog.prepare jobs.run";
 const consent=await (await request(base+"/authorize?"+new URLSearchParams(s.body))).text();
 // The owner has both choices, whatever the host asked for.
 expect(consent).toContain('value="long"');expect(consent).toContain('value="short" checked');
 const g=await grant(o,s);
 const res=await codeExchange(s,g.code,{scope:"catalog.prepare jobs.run offline_access"});
 expect(res.status).toBe(200);
 const t=await res.json() as Tokens;
 expect(t.scope).toBe("catalog.prepare jobs.run");expect(t.refresh_token).toBeUndefined();
 const term=async()=>{const g=await db.prepare("SELECT issued_at,expires_at FROM mcp_oauth_grants ORDER BY rowid DESC LIMIT 1").first<{issued_at:string;expires_at:string}>();return (Date.parse(g?.expires_at??"")-Date.parse(g?.issued_at??""))/1000;};
 expect(await term()).toBeLessThanOrEqual(1020);
 // The long term is 90 days, and a host that refreshes early lasts all of it.
 const long=await setup(),h=await grant(o,long);
 expect(await term()).toBe(90*86_400);
 const lasting=await (await codeExchange(long,h.code)).json() as Tokens;
 await db.prepare("UPDATE mcp_oauth_grants SET rotation_count=90*24*20").run();
 expect((await refresh(lasting.refresh_token)).status).toBe(200);
});

it("shows and ends only the approving owner’s connections, live ones first",async()=>{
 const first=await operator(),second=await operator();
 const s=await setup(),g=await grant(first,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 const day=86_400_000,at=(ms:number)=>new Date(Date.now()+ms).toISOString();
 await db.batch(Array.from({length:101},(_,i)=>db.prepare(`INSERT INTO mcp_oauth_grants (id,last_operation_key,owner_ref,client_id,platform,redirect_uri,resource,scope,code_digest,code_challenge,code_expires_at,code_used_at,issued_at,expires_at)
  VALUES (?,?,?,?,'claude','r',?,'jobs.run',?,?,?,?,?,?)`).bind("old-"+i,"op-old-"+i,first.ref,client,resource,String(i).padStart(64,"0"),"c".repeat(43),at(-1000),at(-1000),at(day),at(-1000))));
 expect((await (await request(owner+"/grants",undefined,second.headers)).json() as {grants:unknown[]}).grants).toEqual([]);
 const {grants}=await (await request(owner+"/grants",undefined,first.headers)).json() as {grants:{id:string;name:string;revision:number}[]};
 expect(grants[0]?.name).toBe("ChatGPT");
 expect((await request(owner+"/grants/"+(grants[0]?.id??"")+"/revoke",{expected_revision:grants[0]?.revision},{...second.headers,"Idempotency-Key":crypto.randomUUID()})).status).toBe(404);
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(200);
 expect((await request(owner+"/grants/"+(grants[0]?.id??"")+"/revoke",{expected_revision:grants[0]?.revision},{...first.headers,"Idempotency-Key":crypto.randomUUID()})).status).toBe(200);
 expect((await request(endpoint,rpc,bearer(t.access_token))).status).toBe(401);
});

it("reports a disabled operator as disabled even when its agents end with it",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 await codeExchange(s,g.code);
 expect(await disableOperator(db,o.ref)).toBe(true);
 expect(await disableOperator(db,o.ref)).toBe(false);
});

const PNG=Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),c=>c.charCodeAt(0));
const other=()=>{const b=PNG.slice();b[b.length-20]=(b[b.length-20]??0)^1;return b;};
type Permit={upload:{method:string;url:string;headers:{Authorization:string};expires_at:string;max_bytes:number}};
async function connected(scope?:string){
 const o=await operator(),s=await setup();if(scope)s.body.scope=scope;const g=await grant(o,s);
 return {o,s,t:await (await codeExchange(s,g.code)).json() as Tokens};
}
async function permit(token:string,args:Record<string,unknown>={}){
 const r=await callTool(token,"evidence_upload",args);expect(r.isError).toBe(false);
 const {upload}=r.structuredContent as Permit;expect(upload.method).toBe("POST");expect(upload.url.startsWith(origin+"/")).toBe(true);
 expect(upload.url).not.toContain("hsku_");
 // Exactly what curl --data-binary sends.
 return {upload,send:(body:Uint8Array,path=upload.url.slice(origin.length))=>request(path,body,{...upload.headers,"Content-Type":"application/x-www-form-urlencoded"})};
}
async function upload(token:string){return (await (await (await permit(token)).send(PNG)).json() as {id:string}).id;}

it("stops a connection whose credential a restore put into quarantine",async()=>{
 const {t}=await connected(),now=new Date().toISOString();
 const next=await (await refresh(t.refresh_token)).json() as Tokens;
 const ended=await db.prepare("SELECT id FROM auth_credentials WHERE principal_kind='agent' AND revoked_at IS NOT NULL").first<{id:string}>();
 await db.batch([
  db.prepare("INSERT INTO recovery_runs (id,fixture_sha256,fixture_version,backup_at,restored_at,restored_by,state,unlocked_by,unlocked_at) VALUES ('rcv_fixture0001',?,1,?,?,'x','UNLOCKED','x',?)").bind("a".repeat(64),now,now,now),
  db.prepare("INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at) VALUES ('rq_fixture00001','rcv_fixture0001','credential_unverified','credential',?,?)").bind(ended?.id,now),
 ]);
 expect((await refresh(next.refresh_token)).status).toBe(400);
 await db.prepare("UPDATE recovery_quarantine SET state='RESOLVED',resolution='ok',resolved_by='x',resolved_at=?").bind(now).run();
 expect((await refresh(next.refresh_token)).status).toBe(200);
});

it("lets a remote agent send one photo with a one-time permit and nothing else",async()=>{
 const {o,t}=await connected();
 const p=await permit(t.access_token);
 expect(Date.parse(p.upload.expires_at)-Date.now()).toBeLessThanOrEqual(600_000);
 // The permit opens no other door, and the access token does not open this one.
 for(const [path,body] of [[endpoint,rpc],["/api/v1/agent/jobs",undefined],["/api/v1/agent/evidence/ev_"+"a".repeat(22),undefined],["/api/v1/agent/evidence?kind=listing_capture",undefined],["/api/v1/agent/evidence/ev_"+"a".repeat(22)+"/ticket",{}],["/api/v1/owner/me",undefined],["/api/v1/customer/settings",undefined]] as const)
  expect((await request(path,body,p.upload.headers)).status,path).toBe(401);
 expect((await request("/api/v1/agent/evidence?kind=listing_capture",PNG,{...bearer(t.access_token),"Content-Type":"image/png","Idempotency-Key":"oauth-rest-upload-1"})).status).toBe(401);
 // Only what an agent may file, and only real files.
 expect((await p.send(PNG,"/api/v1/agent/evidence?kind=payment_receipt")).status).toBe(403);
 expect((await p.send(new TextEncoder().encode("<svg onload=alert(1)>"))).status).toBe(415);
 // A refresh meanwhile does not cut the permit short.
 const next=await (await refresh(t.refresh_token)).json() as Tokens;
 vi.useFakeTimers({toFake:["Date"],now:Date.now()+65_000});
 const first=await p.send(PNG);expect(first.status).toBe(201);
 const {id}=await first.json() as {id:string};
 // A lost answer can be asked for again; a second file needs a second permit.
 const again=await p.send(PNG);expect(again.status).toBe(200);expect(await again.json()).toMatchObject({id});
 expect((await p.send(other())).status).toBe(409);
 expect(await upload(next.access_token)).not.toBe(id);
 expect((await callTool(next.access_token,"evidence_view",{evidence_id:id})).isError).toBe(false);
 expect(await db.prepare("SELECT DISTINCT owner_kind,owner_ref LIKE 'shop-mcp:%' own FROM evidence_objects").all().then(r=>r.results)).toEqual([{owner_kind:"agent",own:1}]);
 expect(JSON.stringify((await db.prepare("SELECT * FROM auth_credentials").all()).results)).not.toContain("hsku_");
 // It ends by time, with the switch and with the connection.
 const late=await permit(next.access_token),off=await permit(next.access_token);
 live=false;expect((await off.send(PNG)).status).toBe(401);live=true;
 const {grants}=await (await request(owner+"/grants",undefined,o.headers)).json() as {grants:{id:string;revision:number}[]};
 vi.setSystemTime(Date.now()+601_000);expect((await late.send(PNG)).status).toBe(401);
 const fresh=await callTool(next.access_token,"evidence_upload",{});const last=(fresh.structuredContent as Permit).upload;
 expect((await request(owner+"/grants/"+(grants[0]?.id??"")+"/revoke",{expected_revision:grants[0]?.revision},{...o.headers,"Idempotency-Key":crypto.randomUUID()})).status).toBe(200);
 expect((await request("/api/v1/agent/evidence?kind=listing_capture",PNG,last.headers)).status).toBe(401);
});

// Panel plan 4.1, the way the owner's own agent is connected: OAuth, one-time
// photo addresses and a token that is renewed in the middle of the work.
it("lets a remote agent prepare an order from China, and only with the right that names it",async()=>{
 vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
 const {o,t}=await connected("catalog.prepare jobs.run routine.work offline_access"),at=new Date().toISOString();
 await db.prepare("INSERT INTO customers (id,status,terms_version,privacy_version,acknowledged_at,created_at,updated_at) VALUES ('oauth-buyer','active',?,?,?,?,?)")
  .bind(CURRENT_LEGAL_DOCS.termsVersion,CURRENT_LEGAL_DOCS.privacyVersion,at,at,at).run();
 const staged=await stagePendingNotificationBinding(db,{customerId:"oauth-buyer",channel:"telegram",destinationKey:"tg-oauth-buyer",evidenceRef:"ev-chat",evidenceProof:"proof"});
 if(!staged.staged)throw Error("no channel");
 await verifyAndSwitchNotificationDestination(db,{customerId:"oauth-buyer",pendingBindingId:staged.bindingId,expectedRevision:0,verificationEvidenceRef:"ev-chat-2",verificationProof:"proof"});
 const asked=await submitCustomInquiry(db,{customerId:"oauth-buyer",intentKey:"oauth-inquiry-fixture",originHost:"browser",quantity:2,description:"Brush set"});
 if(!asked.ok)throw Error(asked.errorCode);
 const ref=asked.order.orderRef;
 const names=(await (await request(endpoint,rpc,bearer(t.access_token))).json() as {result:{tools:{name:string}[]}}).result.tools.map(x=>x.name);
 expect(names).toEqual(expect.arrayContaining(["order_list","order_get","order_save","evidence_upload","evidence_view"]));
 for(const [id,letter] of [["terms","t"],["seller","s"]] as const)
  await db.prepare("INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key) VALUES (?,'supplier_document','owner',?,'image/png',40,?,?,?)")
   .bind("ev_"+letter.repeat(22),o.ref,"2".repeat(64),"evidence/oauth-"+id,"oauth-fixture-"+id).run();
 await db.prepare("INSERT INTO custom_checkout_policy_versions (version,seller_legal_name,terms_tj,terms_ru,reviewed_by_scholar_and_lawyer,terms_evidence_ref,seller_evidence_ref,approved_by,effective_at,valid_until) VALUES (1,'Fixture seller','TJ','RU',1,?,?,?,?,'2099-01-01T00:00:00.000Z')")
  .bind("ev_"+"t".repeat(22),"ev_"+"s".repeat(22),o.ref,at).run();
 expect((await callTool(t.access_token,"order_list",{})).structuredContent).toMatchObject({orders:[{order_ref:ref,todo:"quote"}]});

 await db.prepare("INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key) VALUES (?,'supplier_document','owner',?,'image/png',40,?,'evidence/oauth-rate','oauth-rate-fixture')")
  .bind("ev_"+"r".repeat(22),o.ref,"1".repeat(64)).run();
 expect((await request("/api/v1/owner/finance/rates",{currency:"CNY",rate_micros:1_500_000,evidence_ref:"ev_"+"r".repeat(22),observed_at:new Date().toISOString()},{...o.headers,"Idempotency-Key":"oauth-rate-entered"})).status).toBe(200);
 const page=await (await (await permit(t.access_token,{kind:"supplier_document"})).send(PNG)).json() as {id:string;kind:string};
 expect(page.kind).toBe("supplier_document");
 // The host renews its token between the photo and the price.
 const next=(await (await refresh(t.refresh_token)).json() as Tokens).access_token;
 const quote={source_url:"https://detail.1688.com/offer/712345678901.html",exact_variant:"Set of 5",unit_cost:40,currency:"CNY",available_qty:9,service_fee_tjs:15,evidence_id:page.id};
 const saved=await callTool(next,"order_save",{operation_key:"oauth-order-quote-1",order_ref:ref,quote});
 expect(saved).toMatchObject({isError:false,structuredContent:{quote:{goods_tjs:120,fee_tjs:15,total_tjs:135},waits_for_owner:["send_quote"]}});
 // The owner who connected this agent answers for it.
 expect(await db.prepare("SELECT approved_by,prepared_by LIKE 'shop-mcp:%' AS remote FROM custom_checkout_source_reviews").first()).toEqual({approved_by:o.ref,remote:1});
 expect(await (await request(`/api/v1/owner/custom-commerce/quotes/${ref}/issuance`,undefined,o.headers)).json()).toMatchObject({issuance:{by_agent:true,has_amounts:true,source_url:quote.source_url}});
 // The carrier's proof goes the same way; nothing travels before it is bought.
 const slip=await (await (await permit(next,{kind:"delivery_proof"})).send(other())).json() as {id:string;kind:string};
 expect(slip.kind).toBe("delivery_proof");
 expect((await callTool(next,"order_save",{operation_key:"oauth-order-cargo-1",order_ref:ref,cargo:{stage:"accepted",at:new Date().toISOString(),evidence_id:slip.id}})).structuredContent)
  .toMatchObject({error:{code:"not_found"}});
});

it("stores a ChatGPT conversation file, fetched from OpenAI's file domain only",async()=>{
 const {t}=await connected();
 const asked:string[]=[];let answer=()=>new Response(PNG,{headers:{"Content-Type":"application/octet-stream"}});
 vi.stubGlobal("fetch",(url:string,init:RequestInit)=>{asked.push(url);expect(init.redirect).toBe("manual");return Promise.resolve(answer());});
 const send=(download_url:string,file_id="file_1")=>callTool(t.access_token,"evidence_upload",{file:{download_url,file_id,mime_type:"image/png",file_name:"p.png"}});
 for(const url of ["http://files.oaiusercontent.com/a","https://oaiusercontent.com.evil.example/a","https://evil-oaiusercontent.com/a","https://files.oaiusercontent.com:8443/a","https://user@files.oaiusercontent.com/a","https://127.0.0.1/a","https://shop.hskai.app/api/v1/health","file:///etc/passwd","x"])
  expect((await send(url)).structuredContent,url).toEqual({error:{code:"invalid_request",fields:["file"],reason:"file_unavailable"}});
 expect(asked).toEqual([]);
 const good="https://files.oaiusercontent.com/file-abc?se=1&sig=x";
 answer=()=>new Response(null,{status:302,headers:{Location:"https://127.0.0.1/"}});expect((await send(good)).isError).toBe(true);
 answer=()=>{throw Error("network");};expect((await send(good)).isError).toBe(true);
 answer=()=>new Response("<html>",{headers:{"Content-Type":"image/png"}});expect((await send(good)).structuredContent).toMatchObject({error:{code:"unsupported_media_type"}});
 answer=()=>new Response(PNG,{headers:{"Content-Length":"99999999"}});expect((await send(good)).structuredContent).toMatchObject({error:{code:"payload_too_large"}});
 expect(await count("evidence_objects")).toBe(0);
 answer=()=>new Response(PNG);
 const first=await send(good);expect(first.isError).toBe(false);
 expect((await send(good+"&again=1")).structuredContent).toEqual(first.structuredContent);
 expect((await send(good,"file_2")).structuredContent.id).not.toBe(first.structuredContent.id);
 // The address itself carries access, so it is kept nowhere.
 for(const table of ["evidence_objects","operation_journal","audit_events"]) expect(JSON.stringify((await db.prepare("SELECT * FROM "+table).all()).results)).not.toContain("oaiusercontent");
 // ChatGPT finds the file field by this contract; an API-key agent has no such tool.
 const list=async(token:string)=>(await (await request(endpoint,rpc,bearer(token))).json() as {result:{tools:{name:string;_meta?:Record<string,unknown>;inputSchema:{properties?:Record<string,{required?:string[]}>}}[]}}).result.tools;
 const tool=(await list(t.access_token)).find(x=>x.name==="evidence_upload");
 expect(tool?._meta).toMatchObject({"openai/fileParams":["file"],securitySchemes:[{type:"oauth2"}]});expect(tool?.inputSchema.properties?.file?.required).toEqual(["download_url","file_id"]);
 const legacy=await issueCredential(db,{kind:"agent",ref:"legacy-upload",ttlSeconds:120,scopes:["catalog.prepare","jobs.run"]});
 expect((await list(legacy.token)).some(x=>x.name==="evidence_upload")).toBe(false);
 expect(await (await request(endpoint,{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"evidence_upload",arguments:{}}},bearer(legacy.token))).json()).toMatchObject({error:{code:-32602}});
});

it("carries a product from the agent's own photo to a finished source check",async()=>{
 const {t}=await connected();let n=0;const operation_key=()=>"oauth-whole-flow-"+String(++n).padStart(4,"0");
 const ok=async(name:string,args:Record<string,unknown>)=>{const r=await callTool(t.access_token,name,args);expect(r.structuredContent.error,name).toBeUndefined();return r.structuredContent;};
 const {product_id}=await ok("catalog_create_product_draft",{operation_key:operation_key(),slug:"oauth-flow",title_tj:"Дафтари HSK",title_ru:"Прописи HSK",categories:["writing"]});
 const {draft}=await ok("intake_submit",{operation_key:operation_key(),channel:"china",product_id,source_url:"https://1688.example/offer/701.html",listing_ref:"701",exact_variant_ref:"a5-10",evidence_ids:[await upload(t.access_token)],
  pack_qty:10,attributes:{size:"A5"},price_minor:2500,currency:"CNY",price_basis:"normal_payable",cargo_cost_minor:600,availability_state:"in_stock",available_qty:40}) as {draft:{state:string;source_id:string}};
 expect(draft).toMatchObject({state:"SUCCEEDED"});
 await db.prepare("UPDATE supplier_sources SET monitor_interval_hours=12, observed_at='2026-01-01T00:00:00.000Z', expires_at='2026-01-02T00:00:00.000Z' WHERE id=?").bind(draft.source_id).run();
 const {scheduled}=await ok("source_schedule_checks",{operation_key:operation_key()}) as {scheduled:{job_id:string}[]};
 const {source}=await ok("source_get",{source_id:draft.source_id}) as {source:{revision:number;attributes:object;terms:object}};
 const evidence_id=await upload(t.access_token);
 const {job}=await ok("job_claim",{operation_key:operation_key(),job_id:scheduled[0]?.job_id}) as {job:{id:string;lease_generation:number;revision:number}};
 await ok("source_observe",{operation_key:operation_key(),source_id:draft.source_id,expected_revision:source.revision,pack_qty:10,attributes:source.attributes,evidence_id,observed_at:new Date(Date.now()-1000).toISOString(),terms:{...source.terms,price_basis:"normal_payable",price_minor:2700}});
 await ok("job_complete",{operation_key:operation_key(),job_id:job.id,generation:job.lease_generation,expected_revision:job.revision,result_ref:draft.source_id});
 expect(await ok("source_get",{source_id:draft.source_id})).toMatchObject({source:{usable:true,terms:{price_minor:2700}}});
});

it("gives a source check to a remote agent only by id and after a screenshot for it",async()=>{
 const o=await operator(),s=await setup(),g=await grant(o,s);
 const t=await (await codeExchange(s,g.code)).json() as Tokens;
 // A photo sent before the job existed says nothing about this job.
 await upload(t.access_token);
 const session=await resolveCredential(db,o.headers.Cookie.slice(o.headers.Cookie.indexOf("=")+1));if(!session)throw Error("fixture");
 const add=(kind:string,n:number)=>createJob(db,session,{key:"oauth-kinds-fixture-"+n,kind,targetKind:"source",targetRef:"src-"+n,businessKey:"fixture:kinds:"+n,runner:"agent",agentScope:"catalog.prepare",priority:"price_check"});
 expect((await add("catalog.source_check",1)).outcome).toBe("applied");
 expect((await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0001"})).structuredContent).toMatchObject({job:null});
 const check=await db.prepare("SELECT id FROM agent_jobs WHERE kind='catalog.source_check'").first<{id:string}>();
 expect((await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0004",job_id:check?.id})).structuredContent).toMatchObject({error:{code:"state_conflict"}});
 expect(await db.prepare("SELECT state,attempts FROM agent_jobs WHERE id=?").bind(check?.id??"").first()).toEqual({state:"QUEUED",attempts:0});
 await upload(t.access_token);
 expect((await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0006"})).structuredContent).toMatchObject({job:null});
 const taken=(await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0005",job_id:check?.id})).structuredContent.job as {lease_generation:number;revision:number};
 expect(taken).toMatchObject({state:"RUNNING"});
 expect((await callTool(t.access_token,"job_release",{operation_key:"oauth-kinds-release-01",job_id:check?.id,generation:taken.lease_generation,expected_revision:taken.revision})).isError).toBe(false);
 await db.prepare("DELETE FROM evidence_objects").run();
 expect((await add("catalog.fixture",2)).outcome).toBe("applied");
 expect((await callTool(t.access_token,"job_claim",{operation_key:"oauth-kinds-claim-0002"})).structuredContent).toMatchObject({work:{kind:"catalog.fixture"}});
 // An API-key agent can upload, so nothing changes for it.
 const legacy=await issueCredential(db,{kind:"agent",ref:"legacy-kinds",ttlSeconds:120,scopes:["catalog.prepare","jobs.run"]});
 expect((await callTool(legacy.token,"job_claim",{operation_key:"oauth-kinds-claim-0003"})).structuredContent).toMatchObject({work:{kind:"catalog.source_check"}});
 const hello=async(token:string)=>(await (await request(endpoint,{jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"x",version:"1"}}},bearer(token))).json() as {result:{instructions:string}}).result.instructions;
 expect(await hello(t.access_token)).toContain("evidence_upload a new screenshot");expect(await hello(legacy.token)).toContain("source_observe with a new screenshot");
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
