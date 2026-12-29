// The owner's own pages for remote agents: consent, a refusal and the list of
// connections. First party only: no third-party script, style or image, nothing
// kept in the browser. The passkey goes to the existing owner endpoints, and
// what the owner approves is bound to the exact request shown here.
import { ROUTINE_SCOPE } from "@hsk-ai-shop/shared";
import { AGENT_DAILY_PUBLICATIONS, AGENT_DAILY_TAKE_OFFS } from "../catalog/publication";
import type { AppContext } from "../http";
import { randomSecret } from "../auth/mcp-oauth";
import type { AuthorizationRequest } from "../auth/mcp-oauth-clients";

export const GRANT_ACTION = "credential.grant_mcp_oauth";
const htmlEscape=(s:string)=>s.replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch] ?? ch));
const scriptJson=(value:unknown)=>JSON.stringify(value).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/&/g,"\\u0026");

const STYLE=`
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#0b1424;color:#edf2fc;font:16px/1.5 Inter,"Noto Sans",system-ui,sans-serif;display:grid;place-items:center;padding:24px 16px}
main{width:100%;max-width:440px}
img{display:block;width:56px;height:56px;border-radius:14px;margin:0 auto 20px}
h1{font-size:24px;line-height:1.25;font-weight:700;text-align:center;margin:0 0 8px;overflow-wrap:anywhere}
p{margin:0 0 12px;color:#aab6cc}
.lead{text-align:center;margin-bottom:24px}
section,fieldset{border:1px solid #24334c;border-radius:16px;background:#111c30;padding:16px;margin:0 0 12px}
h2,legend{font-size:14px;font-weight:600;color:#aab6cc;margin:0 0 8px;padding:0}
legend{float:left;width:100%}
legend+*{clear:both}
ul{margin:0;padding:0;list-style:none}
li{padding:4px 0;overflow-wrap:anywhere}
section>:last-child{margin-bottom:0}
.warn{color:#f0b45b}
label{display:flex;gap:12px;align-items:center;min-height:44px;cursor:pointer}
input{width:20px;height:20px;margin:0;accent-color:#83adff;flex:none}
button,.deny{display:flex;align-items:center;justify-content:center;width:100%;min-height:52px;border-radius:14px;border:0;font-family:inherit;font-size:16px;font-weight:600;text-decoration:none;cursor:pointer;margin-top:12px}
button{background:#245bd6;color:#fff}
button:disabled{opacity:.55;cursor:default}
button.quiet,.deny{background:#16233a;color:#edf2fc}
button:focus-visible,.deny:focus-visible,input:focus-visible{outline:2px solid #83adff;outline-offset:2px}
[hidden]{display:none!important}
#message{min-height:24px;margin:12px 0 0;text-align:center;color:#f0b45b}
.row strong{display:block}
.row span{display:block;color:#aab6cc;font-size:14px}
.row button{min-height:44px;margin-top:8px}
`;

const SCRIPT=`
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
const el=id=>document.getElementById(id), message=el('message'), login=el('login');
async function ownerLogin(){
 const o=await request('/api/v1/operator-auth/login/options',{});
 const response=await assertion(o.public_key);
 await request('/api/v1/operator-auth/login/verify',{response});
}
function error(){message.textContent='Калит тасдиқланмади. Қайта урининг.';}
async function press(button,work){button.disabled=true;message.textContent='';try{await work();}catch{error();}finally{button.disabled=false;}}
`;

function render(c:AppContext, title:string, body:string, script:string|null, status:200|400=200){
  const nonce=randomSecret();
  return c.html(`<!doctype html><html lang="uz-Cyrl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${htmlEscape(title)} · HSK AI SHOP</title><style nonce="${nonce}">${STYLE}</style><main><img src="/icons/hsk-ai-logo.svg" alt="HSK AI SHOP">${body}<p id="message" role="status" aria-live="polite"></p></main>${script===null?"":`<script nonce="${nonce}">${SCRIPT}${script}</script>`}</html>`,status,{
    "Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    "Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Cache-Control":"no-store",
  });
}

// Shown instead of a redirect, because the address asking is not trusted. It
// names that address so the owner can see which program asked.
export function refusedPage(c:AppContext, redirect:string|undefined){
  const asked=redirect===undefined?"":`<section><h2>Сўраган манзил</h2><p>${htmlEscape(redirect.slice(0,300))}</p></section>`;
  return render(c,"Уланиш рад этилди",`<h1>Бу дастурни улаб бўлмайди</h1><p class="lead">У Shop рўйхатида йўқ, шунинг учун рухсат берилмади.</p>${asked}`,null,400);
}

export function consentPage(c:AppContext, name:string, loopback:boolean, req:AuthorizationRequest, deny:string){
  const callback=new URL(req.redirect_uri).host;
  const routine=req.scope.split(" ").includes(ROUTINE_SCOPE);
  const rights=(routine?[
    `Товарни тайёрлаш ва сайтга чиқариш, кунига ${String(AGENT_DAILY_PUBLICATIONS)} тагача`,
    "LakLak нархи ва қолдиғини, Хитой товарининг тахминий нархини ёзиш",
    "Сиз берган расмни тасдиқлаш",
    `Сиз айтган товарни сотувдан олиш, кунига ${String(AGENT_DAILY_TAKE_OFFS)} тагача (қайтариш фақат сизда)`,
    "Хитой буюртмасининг нархини тайёрлаш ва юкини белгилаш, мижознинг исми ва телефонисиз",
    "Кейинроқ: пост қўйиш",
  ]:[
    req.scope.includes("jobs.run")?"Каталог вазифаларини олиш ва бажариш":"",
    req.scope.includes("catalog.prepare")?"Товар қораламаси, манба ва расмларни тайёрлаш":"",
  ]).filter(Boolean).map(text=>`<li>${text}</li>`).join("");
  const target=loopback
    ? `<p class="warn">Жавоб шу компьютердаги дастурга қайтади: ${htmlEscape(callback)}. Уланишни ўзингиз бошламаган бўлсангиз, рад этинг.</p>`
    : `<p>Жавоб қайтадиган манзил: ${htmlEscape(callback)}</p>`;
  const body=`<h1>${htmlEscape(name)}</h1><p class="lead">HSK AI SHOP’га уланмоқчи. Уланишни ҳозир ўзингиз бошлаган бўлсангизгина рухсат беринг.</p>
<section><h2>Рухсат берилади</h2><ul>${rights}</ul></section>
<section><h2>Берилмайди</h2><p>${routine?"Пул, тўлов, буюртмани тасдиқлаш, мижоз маълумотлари.":"Сайтда нашр қилиш, буюртма, тўлов, мижоз ва админ маълумотлари."}</p></section>
<fieldset id="terms"><legend>Муддат</legend><label><input type="radio" name="term" value="long">90 кун, ўзи янгиланади</label><label><input type="radio" name="term" value="short" checked>15 дақиқа, бир марта</label></fieldset>
<section>${target}</section>
<button id="login" hidden>Кириш</button><button id="approve" hidden>Рухсат бериш</button><a class="deny" href="${htmlEscape(deny)}">Рад этиш</a>`;
  // The owner, not the host, decides how long access lasts; a fresh operation
  // key per press keeps each approval bound to the choice made for it.
  return render(c,"Уланиш",body,`
const asked=${scriptJson(req)}, approve=el('approve');
const show=signed=>{login.hidden=signed;approve.hidden=!signed;};
async function signedIn(){try{await request('/api/v1/owner/me');show(true);}catch{show(false);}}
login.onclick=()=>press(login,async()=>{await ownerLogin();await signedIn();});
approve.onclick=()=>press(approve,async()=>{
 const long=document.querySelector('input[name=term]:checked').value==='long';
 const input={...asked,scope:asked.scope.split(' ').filter(s=>s!=='offline_access').concat(long?['offline_access']:[]).join(' ')}, key=crypto.randomUUID();
 const options=await request('/api/v1/owner/step-up/options',{action:${scriptJson(GRANT_ACTION)},resource_id:input.client_id,body:{purpose:'guarded_create',operation_key:key,body:input}});
 const receipt=await request('/api/v1/owner/step-up/verify',{response:await assertion(options.public_key)});
 const result=await request('/api/v1/owner/mcp-oauth/grant',input,{'Idempotency-Key':key,'X-Step-Up-Receipt':receipt.receipt_id});
 const redirect=new URL(result.redirect); if(redirect.origin+redirect.pathname!==input.redirect_uri)throw Error('Callback mismatch');
 location.replace(redirect.href);
});
signedIn();`);
}

export function managePage(c:AppContext){
  return render(c,"Уланган агентлар",
    `<h1>Уланган агентлар</h1><p class="lead">ChatGPT, Claude ва Antigravity уланишлари. Узилган агент шу заҳоти Shop’га кира олмайди.</p><button id="login" hidden>Кириш</button><div id="grants"></div><a class="deny" href="/admin/settings">Созламаларга қайтиш</a>`,`
const list=el('grants'), day=value=>new Date(value).toLocaleDateString('ru-RU');
async function load(){
 let result;
 try{result=await request('/api/v1/owner/mcp-oauth/grants');}catch{login.hidden=false;return;}
 login.hidden=true;list.replaceChildren();
 if(!result.grants.length){const p=document.createElement('p');p.className='lead';p.textContent='Ҳозирча уланган агент йўқ.';list.append(p);}
 for(const g of result.grants){
  const row=document.createElement('section'), name=document.createElement('strong'), when=document.createElement('span');
  row.className='row';name.textContent=g.name;
  const ended=g.revoked_at?'Узилган: '+day(g.revoked_at):Date.parse(g.expires_at)<=Date.now()?'Муддати тугаган: '+day(g.expires_at):null;
  when.textContent=ended??'Уланган: '+day(g.issued_at)+' · Муддати: '+day(g.expires_at);
  row.append(name,when);
  if(!ended){const button=document.createElement('button');button.className='quiet';button.textContent='Узиш';
   button.onclick=()=>{if(!confirm(g.name+' уланишини узасизми?'))return;press(button,async()=>{await request('/api/v1/owner/mcp-oauth/grants/'+encodeURIComponent(g.id)+'/revoke',{expected_revision:g.revision},{'Idempotency-Key':crypto.randomUUID()});await load();});};
   row.append(button);}
  list.append(row);
 }
}
login.onclick=()=>press(login,async()=>{await ownerLogin();await load();});
load();`);
}
