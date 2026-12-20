import { useCallback, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../ui/Button";
import { ApiError, newOperationKey, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "./access/api";
import { useAdminLeaveGuard } from "./navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";

const positive=z.number().int().positive();
const exact=z.object({instruction_id:z.string(),revision:positive,receiving_version:positive,currency:z.literal("TJS"),issued_at:z.string().datetime(),expected_minor:positive,account_suffix:z.string().length(4)}).strict();
const schema=z.object({instruction:exact.nullable()}).strict();
const inp="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
const labels={exact:"Маблағ аниқ мос",partial_shortfall:"Қисман тушган маблағ",excess_overpaid:"Ортиқча тушган маблағ",late_preserved:"Кеч тушган маблағ қайд этилди"} as const;
export type Receipt=Awaited<ReturnType<AccessClient["verifyActualShopBankReceipt"]>>;

export function BankVerification({reference,client,afterRecorded}:{reference:string;client:AccessClient;afterRecorded:(r:Receipt)=>void}) {
  const endpoint=`/api/v1/owner/custom-commerce/payments/${encodeURIComponent(reference)}/bank-review`;
  const read=useOwnerRead(endpoint,schema,8000);
  const [confirmed,setConfirmed]=useState<Receipt|null>(null);
  return <div className="space-y-3" data-testid="owner-bank-verification" data-admin-no-snapshot>
    {confirmed && <div role="status" className="space-y-1"><p>{labels[confirmed.status]}. Жами тушум: {(confirmed.total_received_minor/100).toFixed(2)} TJS.</p>
      {confirmed.shortfall_minor>0 && <p>Етишмагани: {(confirmed.shortfall_minor/100).toFixed(2)} TJS.</p>}
      {confirmed.excess_minor>0 && <p>Ортиқча маблағ: {(confirmed.excess_minor/100).toFixed(2)} TJS. Қайтариш алоҳида текширилади.</p>}
      <p className="text-sm text-ink-secondary">{confirmed.ledger_recorded ? "Тушум мажбурият сифатида ҳисобга олинди." : "Банк тушуми қайд этилди, ҳисоб ёзуви ҳали тасдиқланмади."} Бу амал пул ўтказмайди ва харидга рухсат бермайди.</p></div>}
    {read.status!=="ready" ? <OwnerReadMessage state={read} lang="tj" uzbek rows={1}/> : read.data.instruction ?
      <Form key={read.data.instruction.revision} reference={reference} client={client} item={read.data.instruction}
        onSaved={(value)=>{setConfirmed(value);read.retry();afterRecorded(value);}} onRefresh={read.retry}/> : null}
  </div>;
}
function Form({reference,client,item,onSaved,onRefresh}:{reference:string;client:AccessClient;item:z.infer<typeof exact>;onSaved:(v:Receipt)=>void;onRefresh:()=>void}){
  const [editing,setEditing]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [details,setDetails]=useState({bank:"",amount:"",received:"",suffix:"",verified:false});
  const [pending,setPending]=useState(false);
  const [error,setError]=useState<"invalid"|"conflict"|"unknown"|null>(null);
  const busy=useRef(false);
  const doc=useRef<{file:File;key:string;ref:string|null}|null>(null);
  const allow=useCallback(()=>!busy.current&&(!editing||window.confirm(error==="unknown"?"Тасдиқ натижаси аниқ эмас. Чиқасизми?":"Солиштиришни сақламасдан чиқасизми?")),[editing,error]);
  useAdminLeaveGuard(editing||pending,allow);
  const frozen=pending||error==="unknown"||error==="conflict";
  async function submit(e:FormEvent){
    e.preventDefault();if(busy.current||!file||!details.verified||error==="conflict")return;
    // Bank statements are entered in labeled Dushanbe time (UTC+05).
    // Never interpret the fields in the operator device timezone.
    const raw=details.received.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)?.[0];
    const received=new Date(raw?`${raw}:00`.slice(0,19)+"+05:00":"");
    const minor=Number(details.amount);
    if(!/^[A-Za-z0-9._ /:-]{4,120}$/.test(details.bank.trim())||details.suffix.trim()!==item.account_suffix||
      !Number.isSafeInteger(minor)||minor<=0||!Number.isFinite(received.getTime())||received.getTime()<Date.parse(item.issued_at)||file.size>10*1024*1024)return setError("invalid");
    busy.current=true;setPending(true);setError(null);
    try{
      if(doc.current?.file!==file)doc.current={file,key:newOperationKey(),ref:null};
      if(!doc.current.ref){
        const res=await fetch("/api/v1/owner/evidence?kind=payment_receipt",{method:"POST",credentials:"same-origin",cache:"no-store",body:file,
          headers:{"Content-Type":file.type,[OPERATION_KEY_HEADER]:doc.current.key}});
        if(res.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if(res.status>=500)throw new Error("unknown");if(!res.ok)return setError("invalid");doc.current.ref=evidenceRecordSchema.parse(await res.json()).id;
      }
      const result=await client.verifyActualShopBankReceipt(reference,item.instruction_id,{expected_revision:item.revision,statement_evidence:doc.current.ref,
        bank_reference:details.bank.trim(),amount_minor:minor,received_at:received.toISOString(),receiving_version:item.receiving_version,
        account_suffix:details.suffix.trim(),actual_bank_entry_verified:true});
      setEditing(false);onSaved(result);
    }catch(err){setError(err instanceof ApiError&&!["network","bad_response"].includes(err.code)&&err.status<500?"conflict":"unknown");}
    finally{busy.current=false;setPending(false);}
  }
  if(!editing)return <Button type="button" onClick={()=>setEditing(true)}>Ҳақиқий банк тушумини солиштириш</Button>;
  return <form className="space-y-3" onSubmit={(e)=>void submit(e)}>
    <p className="text-sm text-ink-secondary">Ҳисоб охири: •••• {item.account_suffix} · {item.receiving_version}-версия. Харидорнинг чеки ўзи етарли эмас.</p>
    <fieldset className="grid gap-2 lg:grid-cols-2" disabled={frozen}>
      <label className="lg:col-span-2">Банк кўчирмаси<input required type="file" className={inp} accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e)=>setFile(e.target.files?.[0]??null)}/></label>
      <label>Банк амали рақами<input required className={inp} minLength={4} maxLength={120} value={details.bank} onChange={(e)=>setDetails({...details,bank:e.target.value})}/></label>
      <label>Тушган сумма (дирам)<input required min="1" type="number" inputMode="numeric" className={inp} value={details.amount} onChange={(e)=>setDetails({...details,amount:e.target.value})}/></label>
      <label>Банкда тушган вақт (Душанбе, UTC+05)<input required type="datetime-local" step="1" className={inp} value={details.received} onChange={(e)=>setDetails({...details,received:e.target.value})}/></label>
      <label>Ҳисобнинг охирги 4 белгиси<input required className={inp} minLength={4} maxLength={4} value={details.suffix} onChange={(e)=>setDetails({...details,suffix:e.target.value})}/></label>
      <label className="flex gap-2 lg:col-span-2"><input type="checkbox" required checked={details.verified} onChange={(e)=>setDetails({...details,verified:e.target.checked})}/>
        Ушбу ҳақиқий тушумни банк кўчирмасида ва шу ҳисобда кўрдим</label>
    </fieldset>
    {error&&<p role="alert">{error==="unknown"?"Натижа аниқ эмас. Ўша маълумот билан қайта урининг.":error==="conflict"?"Банк ёзуви мос келмади ёки аллақачон қайд этилган.":"Маблағ, ҳисоб ва банк вақтини текширинг."}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" pending={pending} disabled={error==="conflict"||!file||!details.verified}>
      {error==="unknown"?"Қайта уриниш":"Қурилмада тасдиқлаш"}</Button>
      {error==="conflict"?<Button type="button" onClick={onRefresh}>Янги ҳолатни очиш</Button>:<Button type="button" disabled={frozen} onClick={()=>setEditing(false)}>Бекор қилиш</Button>}</div>
  </form>;
}
