import { useCallback,useRef,useState,type FormEvent } from "react";
import { z } from "zod";
import { OPERATION_KEY_HEADER, evidenceRecordSchema } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage,useOwnerRead } from "../OwnerReadSections";
const endpoint="/api/v1/owner/recommendations/reviewed-complementary";
const copy={workbook_pair:"Дарслик ва машқ дафтари",writing_practice:"Ёзув машқи",flashcards_pair:"Ёдлаш карточкалари",
  audio_companion:"Аудио қўшимча",study_bundle_addon:"Ўқув жамланмасига қўшимча"} as const;
const rel=z.enum(["workbook_pair","writing_practice","flashcards_pair","audio_companion","study_bundle_addon"]);
const product=z.object({id:z.string(),tj:z.string(),ru:z.string()});
const links=z.object({id:z.string(),source:z.string(),complement:z.string(),active:z.number().int(),revision:z.number().int().positive(),
  relation:rel,source_title:z.string(),complement_title:z.string(),reviewed:z.number().int()});
const shape=z.object({products:z.array(product),links:z.array(links),more:z.boolean()});
const field="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
export function ReviewedComplementary(){
  const read=useOwnerRead(endpoint,shape,7000);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const pause=useRef<{id:string;key:string}|null>(null),lock=useRef(false);
  if(read.status!=="ready")return <OwnerReadMessage lang="tj" uzbek state={read} rows={2}/>;
  return <section className="mt-4 space-y-3 rounded-2xl bg-paper-raised p-4" data-admin-no-snapshot>
    <h2 className="text-lg font-semibold">Мос ўқув товарлари</h2>
    <p className="text-sm text-ink-secondary">Тавсия харидга мажбурламайди. Сотувда йўқ товар кўрсатилмайди.</p>
    {open?<Editor catalog={read.data} close={()=>setOpen(false)} done={()=>{setOpen(false);read.retry();}}/>:
      <Button disabled={read.data.products.length<2} onClick={()=>setOpen(true)}>Мосликни ҳужжат билан қайд қилиш</Button>}
    {error&&<p role="alert">Ўзгариш тасдиқланмади.</p>}
    {!read.data.links.length&&<p>Мослик ёзуви йўқ.</p>}
    <ul className="divide-y divide-divider">{read.data.links.map(l=><li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div><strong>{l.source_title} · {l.complement_title}</strong><p className="text-sm">{copy[l.relation]} · {l.active===0?"Тўхтатилган":l.reviewed===1?"Ҳужжат текширилган":"Текширув ҳолати номаълум"}</p></div>
      {l.active===1&&<Button disabled={busy} onClick={()=>void stop(l)}>Мосликни тўхтатиш</Button>}
    </li>)}</ul>
    {read.data.more&&<p className="text-sm">Биринчи 80 та ёзув кўрсатилган.</p>}
  </section>;
  async function stop(l:z.infer<typeof links>){
    if(lock.current||!window.confirm("Ушбу мосликни тўхтатасизми?"))return;
    lock.current=true;setBusy(true);setError(false);
    if(pause.current?.id!==l.id)pause.current={id:l.id,key:newOperationKey()};
    try{await write({state:"inactive",source:l.source,complement:l.complement,expected_revision:l.revision},pause.current.key);pause.current=null;read.retry();}
    catch{setError(true);}finally{lock.current=false;setBusy(false);}
  }
}
function Editor({catalog,close,done}:{catalog:z.infer<typeof shape>;close:()=>void;done:()=>void}){
  const [data,setData]=useState({source:"",complement:"",relation:"workbook_pair",checked:false});
  const [file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[failure,setFailure]=useState<"unknown"|"invalid"|null>(null);
  const lock=useRef(false);
  const task=useRef({key:newOperationKey(),proofKey:newOperationKey(),proof:null as string|null});
  const dirty=Boolean(data.source||data.complement||file||data.checked);
  const leave=useCallback(()=>!lock.current&&(!dirty||window.confirm("Сақламасдан чиқасизми?")),[dirty]);
  useAdminLeaveGuard(dirty||busy,leave);
  async function submit(e:FormEvent){
    e.preventDefault();
    if(lock.current||!data.checked||!file||file.size>10*1024*1024||data.source===data.complement)return;
    lock.current=true;setBusy(true);setFailure(null);
    try{
      if(!task.current.proof){
        const response=await fetch("/api/v1/owner/evidence?kind=supplier_document",{method:"POST",cache:"no-store",credentials:"same-origin",
          body:file,headers:{"Content-Type":file.type,[OPERATION_KEY_HEADER]:task.current.proofKey}});
        if(response.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if(response.status>=500)throw new Error("unknown");
        if(!response.ok)throw new Error("invalid");
        task.current.proof=evidenceRecordSchema.parse(await response.json()).id;
      }
      const old=catalog.links.find(l=>l.source===data.source&&l.complement===data.complement);
      await write({state:"active",source:data.source,complement:data.complement,relation:data.relation,expected_revision:old?.revision??0,
        evidence_ref:task.current.proof,confirmed_learning_relevance:true},task.current.key);
      done();
    }catch(e){setFailure(e instanceof Error&&e.message==="invalid"?"invalid":"unknown");}
    finally{lock.current=false;setBusy(false);}
  }
  const options=catalog.products.map(p=><option key={p.id} value={p.id}>{p.tj}</option>);
  return <form className="space-y-2" onSubmit={(e)=>void submit(e)}>
    <fieldset disabled={busy||failure==="unknown"} className="grid gap-2 sm:grid-cols-2">
      <label>Асосий товар<select required aria-label="Асосий товар" value={data.source} className={field} onChange={(e)=>setData({...data,source:e.target.value})}>
        <option value="">Танланг</option>{options}</select></label>
      <label>Мос товар<select required aria-label="Мос товар" value={data.complement} className={field} onChange={(e)=>setData({...data,complement:e.target.value})}>
        <option value="">Танланг</option>{options}</select></label>
      <label>Мослик тури<select required aria-label="Мослик тури" value={data.relation} className={field} onChange={(e)=>setData({...data,relation:e.target.value})}>
        {Object.entries(copy).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label>Мосликни кўрсатувчи ҳужжат<input required type="file" className={field} accept="application/pdf,image/png,image/jpeg,image/webp"
        onChange={(e)=>{setFile(e.target.files?.[0]??null);task.current={key:newOperationKey(),proofKey:newOperationKey(),proof:null};}}/></label>
      <label className="flex gap-2"><input type="checkbox" required checked={data.checked} onChange={(e)=>setData({...data,checked:e.target.checked})}/>
        Иккала товар бир ўқув мақсадига мос</label>
    </fieldset>
    {failure&&<p role="alert">{failure==="unknown"?"Натижа аниқ эмас. Ўша маълумот билан қайта урининг.":"Товарлар ёки ҳужжатни текширинг."}</p>}
    <div className="flex gap-2"><Button pending={busy} disabled={!file||!data.checked||data.source===data.complement} type="submit" variant="primary">
      {failure==="unknown"?"Қайта уриниш":"Сақлаш"}</Button><Button disabled={busy||failure==="unknown"} type="button" onClick={close}>Бекор қилиш</Button></div>
  </form>;
}
async function write(body:unknown,key:string){
  const r=await fetch(endpoint,{method:"POST",credentials:"same-origin",cache:"no-store",body:JSON.stringify(body),
    headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:key}});
  if(r.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  if(r.status>=500)throw new Error("unknown");
  if(!r.ok)throw new Error("invalid");
  return r.json();
}
