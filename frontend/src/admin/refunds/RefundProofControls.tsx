import { useCallback, useRef, useState, type FormEvent } from "react";
import { OPERATION_KEY_HEADER, evidenceRecordSchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { ApiError, newOperationKey, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { Button } from "../../ui/Button";

const pos=z.number().int().positive();
const eligible=z.object({amount_minor:pos,destination_version:pos,destination_revision:pos,account_suffix:z.string().length(4),case_revision:pos}).strict();
const destination=z.object({version:pos,revision:pos,account_suffix:z.string().length(4)}).strict();
const refund=z.object({id:z.string(),amount_minor:pos,revision:pos,status:z.string(),can_record_transfer:z.boolean(),
  destination_version:pos.optional(),account_suffix:z.string().length(4).optional()}).strict();
const shape=z.object({case_review:z.object({status:z.string(),revision:pos,decision:z.string().nullable()}).strict(),
  eligible:eligible.nullable().optional(),destination:destination.nullable().optional(),refund:refund.optional()}).strict();
const field="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base";
const money=(amount:number)=>`${(amount/100).toFixed(2)} TJS`;
type Mode="remedy"|"destination"|"approve"|"transfer";
type Props={caseRef:string;client:AccessClient;refreshList:()=>void};
export function RefundProofControls({caseRef,client,refreshList}:Props){
  const path=`/api/v1/owner/return-cases/${encodeURIComponent(caseRef)}`;
  const read=useOwnerRead(path+"/review",shape,7000);
  const [mode,setMode]=useState<Mode|null>(null),[saved,setSaved]=useState("");
  const [held,setHeld]=useState(false);
  const holdKey=useRef(newOperationKey()),lock=useRef(false);
  if(read.status!=="ready")return <OwnerReadMessage state={read} lang="tj" uzbek rows={1}/>;
  const data=read.data, state=data.case_review;
  async function hold(){
    if(lock.current)return;
    lock.current=true;setHeld(true);setSaved("");
    try{
      await post(path+"/review",{expected_revision:state.revision,decision:"needs_evidence"},holdKey.current);
      holdKey.current=newOperationKey();setSaved("Далил кутилмоқда. Ариза очиқ қолди.");read.retry();
    }catch{setSaved("Натижа тасдиқланмади. Қайта текширинг.");}
    finally{lock.current=false;setHeld(false);}
  }
  return <div className="mt-4 space-y-3" data-admin-no-snapshot>
    {saved&&<p role="status">{saved}</p>}
    {data.refund?.status==="verified_refund"?<p role="status">Банк ўтказмаси қайд этилди: {money(data.refund.amount_minor)}.</p>:null}
    {data.refund&&data.refund.status!=="verified_refund"?<p>Қайтариш тасдиқланган: {money(data.refund.amount_minor)}. Банк ўтказмаси ҳали қайд этилмаган.</p>:null}
    {state.decision==="needs_evidence"&&<p>Далил кутилмоқда.</p>}
    {state.decision==="remedy_reviewed"&&<p>Далил кўриб чиқилган. Ариза очиқ.</p>}
    {mode?<ProofForm key={`${mode}-${state.revision}`} {...{mode,data,path,caseRef,client}}
      close={()=>setMode(null)} done={(text)=>{setMode(null);setSaved(text);if(mode==="transfer")refreshList();else read.retry();}}/>
      :<div className="flex flex-wrap gap-2">
        {state.status==="active"&&!data.refund&&<><Button pending={held} onClick={()=>void hold()}>Далил кутиш</Button>
          <Button onClick={()=>setMode("remedy")}>Ариза далилини қайд қилиш</Button></>}
        {data.destination&&<Button onClick={()=>setMode("destination")}>Харидор ҳисобини текшириш</Button>}
        {data.eligible&&<Button onClick={()=>setMode("approve")}>Қайтаришни тасдиқлаш</Button>}
        {data.refund?.can_record_transfer&&<Button onClick={()=>setMode("transfer")}>Банк ўтказмасини қайд қилиш</Button>}
      </div>}
    {state.status==="active"&&!data.eligible&&!data.destination&&!data.refund&&<p className="text-sm text-ink-secondary">
      Қайтариш учун харидорнинг тасдиқланган ҳисоби ва ишлатилмаган банк тушуми керак. Мураккаб ҳолатлар алоҳида кўриб чиқилади.
    </p>}
  </div>;
}
function ProofForm({mode,data,path,caseRef,client,close,done}:{
  mode:Mode;data:z.infer<typeof shape>;path:string;caseRef:string;client:AccessClient;close:()=>void;done:(text:string)=>void;
}){
  const [checked,setChecked]=useState(false),[file,setFile]=useState<File|null>(null);
  const [received,setReceived]=useState({time:"",sum:"",ref:"",suffix:"",account:"",bank:""});
  const [pending,setPending]=useState(false),[error,setError]=useState<"unknown"|"refused"|null>(null);
  const lock=useRef(false);
  const operation=useRef({upload:newOperationKey(),action:newOperationKey(),document:null as string|null});
  const exit=useCallback(()=>!lock.current&&(!file&&!checked||window.confirm("Сақламасдан чиқасизми?")),[file,checked]);
  useAdminLeaveGuard(Boolean(file)||checked||pending,exit);
  const frozen=pending||error==="unknown";
  const readTime=()=>{
    const s=received.time.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)?.[0];
    const date=s?new Date(`${s}:00`.slice(0,19)+"+05:00"):null;
    return date&&Number.isFinite(date.getTime())?date.toISOString():null;
  };
  async function submit(event:FormEvent){
    event.preventDefault();if(lock.current||!checked||(mode!=="approve"&&(!file||file.size>10*1024*1024)))return;
    const instant=mode==="transfer"?readTime():null;
    if(mode==="transfer"&&(!instant||!data.refund||received.suffix.trim()!==data.refund.account_suffix||
      Number(received.sum)!==data.refund.amount_minor||!/^[A-Za-z0-9._ /:-]{4,120}$/.test(received.ref.trim())))return setError("refused");
    lock.current=true;setPending(true);setError(null);
    try{
      if(!operation.current.document&&mode!=="approve"&&file){
        const res=await fetch(`/api/v1/owner/evidence?kind=${mode==="remedy"?"delivery_proof":"payment_receipt"}`,{method:"POST",
          credentials:"same-origin",cache:"no-store",body:file,headers:{"Content-Type":file.type,[OPERATION_KEY_HEADER]:operation.current.upload}});
        if(res.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if(res.status>=500)throw new Error("unknown");
        if(!res.ok)throw new Error("refused");
        operation.current.document=evidenceRecordSchema.parse(await res.json()).id;
      }
      const document=operation.current.document;
      if(mode==="remedy")await post(path+"/review",{expected_revision:data.case_review.revision,decision:"remedy_reviewed",
        evidence_ref:document,confirmed_case_evidence:true},operation.current.action);
      if(mode==="destination"&&data.destination)await post(path+"/refund-destination-review",{
        expected_revision:data.destination.revision,destination_version:data.destination.version,bank_statement_proof:document,
        confirmed_customer_requested_destination:true,bank_account:received.account,bank_name:received.bank,
      },operation.current.action);
      if(mode==="approve"&&data.eligible)await client.reviewShopRefund(caseRef,null,{
        expected_revision:data.eligible.case_revision,destination_version:data.eligible.destination_version,
        destination_revision:data.eligible.destination_revision,confirmed_customer_destination_and_whole_unused_deposit:true,
      });
      if(mode==="transfer"&&data.refund)await client.reviewShopRefund(caseRef,data.refund.id,{
        expected_revision:data.refund.revision,receiving_destination_version:data.refund.destination_version,
        statement_evidence:document,bank_reference:received.ref.trim(),bank_amount_minor:Number(received.sum),account_suffix:received.suffix.trim(),
        occurred_at:instant,confirmed_actual_outgoing_bank_transfer:true,bank_account:received.account,bank_name:received.bank,
      });
      done({remedy:"Ариза далили қайд этилди.",destination:"Харидор ҳисоби текширилди.",approve:"Қайтариш тасдиқланди. Пул ўтказилмади.",
        transfer:"Банкда амалга ошган қайтариш қайд этилди."}[mode]);
    }catch(e){
      setError(e instanceof ApiError?e.status>=500||["network","bad_response"].includes(e.code)?"unknown":"refused":
        e instanceof Error&&e.message==="refused"?"refused":"unknown");
    }finally{lock.current=false;setPending(false);}
  }
  return <form className="space-y-3" onSubmit={(e)=>void submit(e)}>
    <p className="text-sm text-ink-secondary">{mode==="approve"?"Бу қарор пул ўтказмайди.":mode==="transfer"?"Фақат банкда ҳақиқатан ўтган тўловни қайд қилади.":"Ҳужжат шахсий сақланади."}</p>
    {data.eligible&&mode==="approve"&&<p>{money(data.eligible.amount_minor)} · •••• {data.eligible.account_suffix}</p>}
    {data.destination&&mode==="destination"&&<p>Харидор ҳисоби: •••• {data.destination.account_suffix}</p>}
    <fieldset disabled={frozen} className="grid gap-2">
      {mode!=="approve"&&<label>{mode==="remedy"?"Ариза ҳужжати":mode==="destination"?"Харидор берган ҳисобни тасдиқловчи банк ҳужжати":"Чиқим банк кўчирмаси"}
        <input type="file" required className={field} accept="application/pdf,image/jpeg,image/png,image/webp"
          onChange={(e)=>{setFile(e.target.files?.[0]??null);operation.current={upload:newOperationKey(),action:newOperationKey(),document:null};}}/></label>}
      {(mode==="transfer"||mode==="destination")&&<>
        <label>Ҳужжатдаги банк номи<input required maxLength={80} className={field} value={received.bank}
          onChange={(e)=>setReceived({...received,bank:e.target.value})}/></label>
        <label>Ҳужжатдаги тўлиқ ҳисоб<input required maxLength={48} autoComplete="off" className={field} value={received.account}
          onChange={(e)=>setReceived({...received,account:e.target.value})}/></label>
      </>}
      {mode==="transfer"&&<>
        <label>Банк амали рақами<input required maxLength={120} minLength={4} className={field} value={received.ref} onChange={(e)=>setReceived({...received,ref:e.target.value})}/></label>
        <label>Ўтган сумма (дирам)<input required type="number" min={1} className={field} value={received.sum} onChange={(e)=>setReceived({...received,sum:e.target.value})}/></label>
        <label>Ўтказилган вақт (Душанбе, UTC+05)<input required type="datetime-local" step={1} className={field} value={received.time} onChange={(e)=>setReceived({...received,time:e.target.value})}/></label>
        <label>Харидор ҳисобининг охирги 4 белгиси<input required maxLength={4} className={field} value={received.suffix} onChange={(e)=>setReceived({...received,suffix:e.target.value})}/></label>
      </>}
      <label className="flex gap-2"><input type="checkbox" required checked={checked} onChange={(e)=>setChecked(e.target.checked)}/>{{
        remedy:"Ҳужжат шу аризага тегишли",destination:"Харидор берган ҳисоб ҳужжатга мос",
        approve:"Бу ишлатилмаган маблағ ва харидор ҳисоби текширилган",transfer:"Банкдаги чиқимни ва харидор ҳисобини текширдим",
      }[mode]}</label>
    </fieldset>
    {error&&<p role="alert">{error==="unknown"?"Натижа аниқ эмас. Ўша маълумот билан қайта урининг.":"Маълумот ёки банк ҳужжати мос келмади."}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" pending={pending} disabled={!checked||(mode!=="approve"&&!file)} variant="primary">
      {error==="unknown"?"Қайта уриниш":mode==="approve"||mode==="transfer"?"Қурилмада тасдиқлаш":"Сақлаш"}
    </Button><Button type="button" disabled={frozen} onClick={close}>Бекор қилиш</Button></div>
  </form>;
}
async function post(path:string,body:unknown,key:string){
  const r=await fetch(path,{method:"POST",credentials:"same-origin",cache:"no-store",body:JSON.stringify(body),
    headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:key}});
  if(r.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  if(r.status>=500)throw new Error("unknown");
  if(!r.ok)throw new Error("refused");
  return r.json();
}
