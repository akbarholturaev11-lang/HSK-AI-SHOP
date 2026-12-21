import { useCallback,useRef,useState,type FormEvent } from "react";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OwnerReadMessage,useOwnerRead } from "../OwnerReadSections";
import { newOperationKey,OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
const api="/api/v1/owner/marketing/private-drafts";
const draft=z.object({id:z.string(),revision:z.number().int().positive(),locale:z.enum(["tg","ru"]),headline:z.string(),body_copy:z.string()}).strict();
const product=z.object({id:z.string(),title:z.string()}).strict();
const results=z.object({products:z.array(product),drafts:z.array(draft),more:z.boolean(),transport_enabled:z.literal(false)}).strict();
const field="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
export function PrivateMarketingDrafts(){
  const state=useOwnerRead(api,results,7000);
  const [select,choose]=useState<z.infer<typeof draft>|"new"|null>(null);
  if(state.status!=="ready")return <OwnerReadMessage state={state} lang="tj" uzbek rows={2}/>;
  return <section className="mt-4 space-y-3 rounded-2xl bg-paper-raised p-4" data-admin-no-snapshot>
    <h2 className="text-lg font-bold">Махфий матн қораламалари</h2>
    <p className="text-sm text-ink-secondary">Бу ерда матн тайёрланади. Нашр жўнатилмайди. Канал ва нашр далили алоҳида текширилади.</p>
    {select?<Editor initial={select==="new"?null:select} products={state.data.products} close={()=>choose(null)} saved={()=>{choose(null);state.retry();}}/>:
      <Button disabled={state.data.products.length===0} onClick={()=>choose("new")}>Янги матн қораламаси</Button>}
    <ul className="divide-y divide-divider">{state.data.drafts.map((d)=><li key={d.id}>
      <button type="button" onClick={()=>{if(!select)choose(d);}} disabled={select!==null} className="min-h-11 w-full break-words py-2 text-left">{d.headline}</button>
    </li>)}</ul>
    {state.data.more&&<p className="text-sm">Биринчи 80 та ёзув кўрсатилган.</p>}
  </section>;
}
function Editor({initial,products,close,saved}:{initial:z.infer<typeof draft>|null;products:z.infer<typeof product>[];close:()=>void;saved:()=>void}){
  const [data,setData]=useState({headline:initial?.headline??"",copy:initial?.body_copy??"",locale:initial?.locale??"tg",product:""});
  const [busy,setBusy]=useState(false),[error,setError]=useState<"invalid"|"unknown"|null>(null);
  const key=useRef(newOperationKey()),lock=useRef(false);
  const dirty=data.headline!==(initial?.headline??"")||data.copy!==(initial?.body_copy??"")||Boolean(data.product);
  const allow=useCallback(()=>!lock.current&&(!dirty||window.confirm("Сақламасдан чиқасизми?")),[dirty]);
  useAdminLeaveGuard(dirty||busy,allow);
  async function submit(e:FormEvent){
    e.preventDefault();if(lock.current)return;
    lock.current=true;setBusy(true);setError(null);
    const body=initial?{kind:"edit",id:initial.id,expected_revision:initial.revision,headline:data.headline,copy:data.copy}:
      {kind:"create",...data};
    try{
      const r=await fetch(api,{method:"POST",cache:"no-store",credentials:"same-origin",body:JSON.stringify(body),
        headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:key.current}});
      if(r.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if(r.status>=500)throw new Error("unknown");
      if(!r.ok)throw new Error("invalid");
      z.object({id:z.string(),revision:z.number().int().positive(),published:z.literal(false)}).strict().parse(await r.json());
      saved();
    }catch(e){setError(e instanceof Error&&e.message==="invalid"?"invalid":"unknown");}
    finally{lock.current=false;setBusy(false);}
  }
  function update(next:typeof data){key.current=newOperationKey();setData(next);}
  return <form className="space-y-2" onSubmit={(e)=>void submit(e)}>
    <fieldset disabled={busy||error==="unknown"} className="grid gap-2">
      {!initial&&<><label>Товар<select required aria-label="Товар" className={field} value={data.product} onChange={(e)=>update({...data,product:e.target.value})}>
        <option value="">Танланг</option>{products.map(x=><option value={x.id} key={x.id}>{x.title}</option>)}
      </select></label>
      <label>Матн тили<select aria-label="Матн тили" className={field} value={data.locale} onChange={(e)=>update({...data,locale:e.target.value as typeof data.locale})}><option value="tg">Тожикча</option><option value="ru">Русча</option></select></label></>}
      <label>Сарлавҳа<input required maxLength={160} className={field} value={data.headline} onChange={(e)=>update({...data,headline:e.target.value})}/></label>
      <label>Матн<textarea required maxLength={4000} rows={5} className={field} value={data.copy} onChange={(e)=>update({...data,copy:e.target.value})}/></label>
    </fieldset>
    {error&&<p role="alert">{error==="unknown"?"Натижа тасдиқланмади. Ўша матн билан қайта урининг.":"Товар, матн ёки қоралама ҳолатини текширинг."}</p>}
    <div className="flex gap-2"><Button type="submit" variant="primary" pending={busy}>{error==="unknown"?"Қайта уриниш":"Қораламани сақлаш"}</Button>
      <Button disabled={busy||error==="unknown"} type="button" onClick={close}>Бекор қилиш</Button></div>
  </form>;
}
