import { useCallback, useRef, useState, type FormEvent } from "react";
import { OPERATION_KEY_HEADER, evidenceRecordSchema } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
const field="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
type FieldKind="supplier_document"|"delivery_proof";
export function StockIntake({sku,changed}:{sku:string;changed:()=>void}){
  const [open,setOpen]=useState(false);
  const [saved,setSaved]=useState(false);
  return <div>
    {!open?<Button type="button" onClick={()=>{setSaved(false);setOpen(true);}}>Омбор киримини қайд қилиш</Button>
      :<Form sku={sku} close={()=>setOpen(false)} saved={()=>{setOpen(false);setSaved(true);changed();}}/>}
    {saved&&<p role="status">Омбор кирими сақланди. Сайтдаги таклиф ўзгармади.</p>}
  </div>;
}
function Form({sku,close,saved}:{sku:string;close:()=>void;saved:()=>void}){
  const [data,setData]=useState({qty:"",cost:"",currency:"TJS",when:"",checked:false});
  const [files,setFiles]=useState({supplier_document:null as File|null,delivery_proof:null as File|null});
  const [working,setWorking]=useState(false),[error,setError]=useState<"unknown"|"invalid"|null>(null);
  const lock=useRef(false);
  const proof=useRef<{supplier_document:{key:string;id:string|null};delivery_proof:{key:string;id:string|null};writeKey:string}>({
    supplier_document:{key:newOperationKey(),id:null},delivery_proof:{key:newOperationKey(),id:null},writeKey:newOperationKey(),
  });
  const dirty=Boolean(files.supplier_document||files.delivery_proof||data.qty||data.cost||data.when||data.checked);
  const leave=useCallback(()=>!lock.current&&(!dirty||window.confirm("Омбор киримини сақламасдан чиқасизми?")),[dirty]);
  useAdminLeaveGuard(dirty||working,leave);
  async function submit(event:FormEvent){
    event.preventDefault();if(lock.current||!files.supplier_document||!files.delivery_proof||!data.checked)return;
    const day=data.when.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)?.[0];
    const when=day?new Date(`${day}:00`.slice(0,19)+"+05:00"):null;
    const amount=Number(data.cost),quantity=Number(data.qty);
    if(!when||!Number.isFinite(when.getTime())||!Number.isSafeInteger(amount)||!Number.isSafeInteger(quantity)||amount<=0||quantity<=0)return setError("invalid");
    lock.current=true;setWorking(true);setError(null);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
    try{
      for(const kind of ["supplier_document","delivery_proof"] as const){
        const file=files[kind];if(!file||file.size>10*1024*1024)throw new Error("invalid");
        const p=proof.current[kind];if(p.id)continue;
        const res=await fetch(`/api/v1/owner/evidence?kind=${kind}`,{method:"POST",body:file,credentials:"same-origin",cache:"no-store",
          signal:controller.signal,headers:{"Content-Type":file.type,[OPERATION_KEY_HEADER]:p.key}});
        if(res.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if(res.status>=500)throw new Error("unknown");
        if(!res.ok)throw new Error("invalid");
        p.id=evidenceRecordSchema.parse(await res.json()).id;
      }
      const res=await fetch(`/api/v1/owner/skus/${encodeURIComponent(sku)}/stock-ledger/intake`,{method:"POST",credentials:"same-origin",cache:"no-store",signal:controller.signal,
        headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:proof.current.writeKey},
        body:JSON.stringify({title_evidence:proof.current.supplier_document.id,custody_evidence:proof.current.delivery_proof.id,quantity,
          unit_cost_minor:amount,currency:data.currency,intake_at:when.toISOString(),confirmed_shop_title_and_actual_sellable_custody:true}),
      });
      if(res.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if(res.status>=500)throw new Error("unknown");
      if(!res.ok)throw new Error("invalid");
      saved();
    }catch(e){setError(e instanceof Error&&e.message==="invalid"?"invalid":"unknown");}
    finally{lock.current=false;setWorking(false);clearTimeout(timer);}
  }
  const doc=(kind:FieldKind,label:string)=><label>{label}<input type="file" required className={field} accept="application/pdf,image/png,image/jpeg,image/webp"
    onChange={(e)=>{setFiles({...files,[kind]:e.target.files?.[0]??null});proof.current[kind]={key:newOperationKey(),id:null};proof.current.writeKey=newOperationKey();}}/></label>;
  return <form className="space-y-3" data-admin-no-snapshot onSubmit={(e)=>void submit(e)}>
    <p className="text-sm">Душанбе омбори. Фақат Shop’га тегишли ва сотишга яроқли товар.</p>
    <fieldset className="grid gap-2 sm:grid-cols-2" disabled={working||error==="unknown"}>
      {doc("supplier_document","Shop мулки эканини кўрсатувчи ҳужжат")}
      {doc("delivery_proof","Омбор қабул қилганини кўрсатувчи далил")}
      <label>Дона<input type="number" required min={1} max={1000} value={data.qty} className={field} onChange={(e)=>setData({...data,qty:e.target.value})}/></label>
      <label>Бир дона таннархи (майда пул бирлиги)<input type="number" required min={1} max={100000000} value={data.cost} className={field} onChange={(e)=>setData({...data,cost:e.target.value})}/></label>
      <label>Валюта<select value={data.currency} className={field} onChange={(e)=>setData({...data,currency:e.target.value})}><option>TJS</option><option>CNY</option><option>USD</option></select></label>
      <label>Қабул вақти (Душанбе, UTC+05)<input required type="datetime-local" step={1} value={data.when} className={field} onChange={(e)=>setData({...data,when:e.target.value})}/></label>
      <label className="flex gap-2 sm:col-span-2"><input type="checkbox" required checked={data.checked} onChange={(e)=>setData({...data,checked:e.target.checked})}/>Shop мулки ва омбордаги аниқ миқдорни текширдим</label>
    </fieldset>
    {error&&<p role="alert">{error==="unknown"?"Натижа аниқ эмас. Ўша маълумот билан қайта урининг.":"Ҳужжат, миқдор ёки таннархни текширинг."}</p>}
    <div className="flex gap-2"><Button type="submit" variant="primary" disabled={!data.checked||!files.supplier_document||!files.delivery_proof} pending={working}>
      {error==="unknown"?"Қайта уриниш":"Киримни сақлаш"}</Button>
      <Button type="button" disabled={working||error==="unknown"} onClick={close}>Бекор қилиш</Button></div>
  </form>;
}
