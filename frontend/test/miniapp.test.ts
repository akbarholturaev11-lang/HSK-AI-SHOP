import { beforeEach, describe, expect, it, vi } from "vitest";
import { finishMiniAppLaunch, launchMiniApp, prepareMiniAppLaunch } from "../src/hosts/miniapp";

const proof="query_id=fixture&user=%7B%22id%22%3A1%7D&hash="+"a".repeat(64);
let host: Window;
function browserHost(): Window {
  let url=new URL("https://shop.hskai.app/");
  const storage=new Map<string,string>();
  return {
    get location(){return url;},
    history:{state:null,replaceState(_state:unknown,_unused:string,path:string){url=new URL(path,url);}},
    sessionStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),
      removeItem:(k:string)=>storage.delete(k),clear:()=>storage.clear()},
  } as unknown as Window;
}
const locationWithProof=() => host.history.replaceState(null,"","/ru#tgWebAppData="+encodeURIComponent(proof)+"&tgWebAppVersion=9.0");
beforeEach(()=>{host=browserHost();});

describe("Mini App bootstrap before private UI",()=>{
  it("consumes signed fragment in memory, keeps a reload fence, and posts only proof",async()=>{
    locationWithProof();
    const launch=prepareMiniAppLaunch(host);
    expect(launch).toEqual({kind:"miniapp",proof});
    expect(host.location.hash).not.toContain("tgWebAppData");
    expect(host.location.hash).toContain("tgWebAppVersion");
    // Reload of an unfinished launch has no raw proof persisted and must
    // not mount any previous browser identity.
    expect(prepareMiniAppLaunch(host)).toEqual({kind:"miniapp",proof:null});
    expect(JSON.stringify({...host.sessionStorage})).not.toContain("hash=");
    const send=vi.fn<typeof fetch>(async()=>Response.json({authenticated:true,destination:"/orders"}));
    expect(await launchMiniApp(proof,true,send)).toEqual({ok:true,authenticated:true,destination:"/ru/orders"});
    expect(send).toHaveBeenCalledTimes(1);
    const [url,init]=send.mock.calls[0]??[];
    expect(url).toBe("/api/v1/auth/miniapp/launch");
    expect(JSON.parse(String(init?.body))).toEqual({init_data:proof});
    expect(init?.credentials).toBe("same-origin");
    finishMiniAppLaunch(host,"/ru/orders");
    expect(host.location.pathname).toBe("/ru/orders");
    expect(prepareMiniAppLaunch(host)).toEqual({kind:"browser"});
  });
  it("stays on the page the bot's button names, and on no other",()=>{
    const land=(address:string,destination:string)=>{
      host.history.replaceState(null,"",address+"#tgWebAppData="+encodeURIComponent(proof));
      expect(prepareMiniAppLaunch(host).kind).toBe("miniapp");
      finishMiniAppLaunch(host,destination);
      return host.location.pathname+host.location.search+host.location.hash;
    };
    expect(land("/ru/orders?tab=requests","/ru")).toBe("/ru/orders?tab=requests");
    expect(land("/notifications","/")).toBe("/notifications");
    // A start parameter the server read wins; anything unnamed opens the front page.
    expect(land("/orders?tab=requests","/p/brush-set")).toBe("/p/brush-set");
    expect(land("/auth/callback?code=1","/")).toBe("/");
  });
  it("does not use initDataUnsafe or unverified query-string identity",()=>{
    host.history.replaceState(null,"","/?tgWebAppData="+encodeURIComponent(proof));
    expect(prepareMiniAppLaunch(host)).toEqual({kind:"browser"});
    const unsignedHost={location:host.location,history:host.history,sessionStorage:host.sessionStorage,
      Telegram:{WebApp:{initDataUnsafe:{user:{id:1}}}}} as unknown as Window;
    // An unsigned provider hint/meta never creates a launch.
    expect(prepareMiniAppLaunch(unsignedHost)).toEqual({kind:"browser"});
  });
  it("a conflict, bad signature, expiry, or network error keeps the private UI fenced",async()=>{
    locationWithProof();
    prepareMiniAppLaunch(host);
    const blocked=vi.fn<typeof fetch>(async()=>new Response(null,{status:409}));
    expect(await launchMiniApp(proof,false,blocked)).toEqual({ok:false,reason:"owner_conflict"});
    expect(prepareMiniAppLaunch(host)).toEqual({kind:"miniapp",proof:null});
    for(const status of [401,403,503]){
      expect(await launchMiniApp(proof,false,async()=>new Response(null,{status}))).toEqual({ok:false,reason:"unavailable"});
    }
    expect(await launchMiniApp(proof,false,async()=>{throw Error("offline")})).toEqual({ok:false,reason:"unavailable"});
    const unused=vi.fn<typeof fetch>();
    expect(await launchMiniApp(null,false,unused)).toEqual({ok:false,reason:"unavailable"});
    expect(unused).not.toHaveBeenCalled();
    // Only a confirmed clean local logout can release the blocked entry.
    finishMiniAppLaunch(host,"/auth");
    expect(prepareMiniAppLaunch(host)).toEqual({kind:"browser"});
  });
  it("accepts only safe same-Shop destinations and guest fallback, never arbitrary URLs",async()=>{
    for(const destination of ["https://bad.example","//bad.example","/admin","/p/../admin","/orders?leak=1"]){
      expect(await launchMiniApp(proof,false,async()=>Response.json({authenticated:true,destination}))).toEqual({ok:false,reason:"unavailable"});
    }
    expect(await launchMiniApp(proof,false,async()=>Response.json({authenticated:false,destination:"/"}))).toEqual({ok:true,authenticated:false,destination:"/"});
  });
});
