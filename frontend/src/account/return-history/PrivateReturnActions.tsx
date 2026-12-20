import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../../ui";
import type { Lang } from "../../locales";
const copy={
  tj:{open:"Дархости бекоркунӣ",request:"Фиристодани дархост",requested:"Дархости бекоркунӣ сабт шуд. Баргардонии маблағ алоҳида санҷида мешавад.",
    bankInfo:"Ҳисоб барои баргардонӣ",bank:"Номи бонк",name:"Номи гиранда",account:"Рақами пурраи ҳисоб ё корт",
    confirm:"Ин ҳисоби ман барои баргардонӣ аст",send:"Сабт кардан",saved:"Ҳисоб барои санҷиш сабт шуд.",approved:"Ҳисоб тасдиқ шудааст.",
    error:"Натиҷа тасдиқ нашуд. Аз нав санҷед.",close:"Бекор кардан"},
  ru:{open:"Запросить отмену",request:"Отправить запрос",requested:"Запрос отмены записан. Возврат денег проверяется отдельно.",
    bankInfo:"Счёт для возврата",bank:"Название банка",name:"Имя получателя",account:"Полный номер счёта или карты",
    confirm:"Это мой счёт для возврата",send:"Сохранить",saved:"Счёт сохранён для проверки.",approved:"Счёт подтверждён.",
    error:"Результат не подтверждён. Проверьте снова.",close:"Отмена"},
} as const;
const shape=z.object({available:z.boolean(),state:z.enum(["pending_review","approved","rejected"]).nullable().optional()});
const field="mt-1 block min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base";
function useAvailability(path:string){
  const [value,setValue]=useState<z.infer<typeof shape>|null>(null);
  useEffect(()=>{
    const abort=new AbortController();
    void fetch(path,{credentials:"same-origin",cache:"no-store",signal:abort.signal}).then(async(r)=>{
      if(r.ok&&!abort.signal.aborted){const data=shape.parse(await r.json());if(!abort.signal.aborted)setValue(data);}
    }).catch(()=>null);
    return ()=>abort.abort();
  },[path]);
  return {value,setValue};
}
export function RequestOrderCancellation({ref,lang,onSaved}:{ref:string;lang:Lang;onSaved:()=>void}){
  const path=`/api/v1/customer/returns/orders/${encodeURIComponent(ref)}/cancellation`,t=copy[lang];
  const {value,setValue}=useAvailability(path);
  const [ask,setAsk]=useState(false),[saved,save]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const lock=useRef(false),key=useRef(crypto.randomUUID());
  if(saved)return <p role="status" className="mt-5">{t.requested}</p>;
  if(!value?.available)return null;
  return <div className="mt-5 space-y-2">
    {ask?<div className="flex flex-wrap gap-2"><Button pending={busy} onClick={()=>void submit()}>{t.request}</Button>
      <Button disabled={busy} onClick={()=>setAsk(false)}>{t.close}</Button></div>:
      <Button onClick={()=>setAsk(true)}>{t.open}</Button>}
    {error&&<p role="alert">{t.error}</p>}
  </div>;
  async function submit(){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError(false);
    try{
      const r=await fetch(path,{method:"POST",cache:"no-store",credentials:"same-origin",body:JSON.stringify({confirmed_request:true}),
        headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:key.current}});
      if(!r.ok)throw new Error("unconfirmed");
      z.object({case_ref:z.string(),state:z.string()}).parse(await r.json());
      save(true);setValue({available:false});onSaved();
    }catch{setError(true);}
    finally{lock.current=false;setBusy(false);}
  }
}
export function ProvidePrivateRefundDestination({caseRef,lang}:{caseRef:string;lang:Lang}){
  const path=`/api/v1/customer/returns/${encodeURIComponent(caseRef)}/refund-destination`,t=copy[lang];
  const {value,setValue}=useAvailability(path);
  const [editing,edit]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [fields,setFields]=useState({bank:"",recipient:"",account:"",checked:false});
  const lock=useRef(false),key=useRef(crypto.randomUUID());
  function change(next:typeof fields){key.current=crypto.randomUUID();setFields(next);}
  if(!value?.available&&!value?.state)return null;
  return <div className="mt-7 space-y-2" data-private-evidence>
    {value?.state==="approved"&&<p>{t.approved}</p>}
    {value?.state==="pending_review"&&<p role="status">{t.saved}</p>}
    {value?.available&&(!editing?<Button onClick={()=>edit(true)}>{t.bankInfo}</Button>:
      <form className="space-y-3" autoComplete="off" onSubmit={e=>{e.preventDefault();void submit();}}>
        <fieldset className="grid gap-2" disabled={busy}>
          <label>{t.bank}<input required minLength={2} maxLength={80} value={fields.bank} className={field} onChange={(e)=>change({...fields,bank:e.target.value})}/></label>
          <label>{t.name}<input required minLength={2} maxLength={120} value={fields.recipient} className={field} onChange={(e)=>change({...fields,recipient:e.target.value})}/></label>
          <label>{t.account}<input required minLength={8} maxLength={48} value={fields.account} autoComplete="off" className={field}
            onChange={(e)=>change({...fields,account:e.target.value})}/></label>
          <label className="flex gap-2"><input type="checkbox" required checked={fields.checked} onChange={(e)=>change({...fields,checked:e.target.checked})}/>{t.confirm}</label>
        </fieldset>
        <Button type="submit" variant="primary" pending={busy} disabled={!fields.checked}>{t.send}</Button>
        <Button disabled={busy} type="button" onClick={()=>{edit(false);setFields({bank:"",recipient:"",account:"",checked:false});}}>{t.close}</Button>
      </form>)}
    {error&&<p role="alert">{t.error}</p>}
  </div>;
  async function submit(){
    if(lock.current||!fields.checked)return;
    lock.current=true;setBusy(true);setError(false);
    try{
      const r=await fetch(path,{method:"POST",cache:"no-store",credentials:"same-origin",headers:{
        "Content-Type":"application/json",[OPERATION_KEY_HEADER]:key.current},
        body:JSON.stringify({bank:fields.bank,recipient:fields.recipient,account:fields.account,confirmed_own_refund_account:true})});
      if(!r.ok)throw new Error("unconfirmed");
      z.object({version:z.number().int().positive(),state:z.literal("pending_review")}).parse(await r.json());
      setValue({available:true,state:"pending_review"});edit(false);setFields({bank:"",recipient:"",account:"",checked:false});key.current=crypto.randomUUID();
    }catch{setError(true);}
    finally{lock.current=false;setBusy(false);}
  }
}
