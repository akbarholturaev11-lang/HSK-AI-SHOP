import { useCallback, useRef, useState, type FormEvent } from "react";
import { OPERATION_KEY_HEADER, evidenceRecordSchema, type CarrierDirectoryPage } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const root="/api/v1/owner/carrier-directory";
const input="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
const locality=z.object({id:z.string(),tj:z.string(),ru:z.string()}).strict();
const localities=z.object({operational:z.array(locality),customer:z.array(locality),more:z.boolean()}).strict();
type Carrier=CarrierDirectoryPage["items"][number];

export async function reviewedCargoPost(path:string,values:unknown,key:string,signal:AbortSignal){
  const res=await fetch(path,{method:"POST",cache:"no-store",credentials:"same-origin",signal,
    body:JSON.stringify(values),headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:key}});
  if(res.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  if(res.status>=500)throw new Error("network");
  if(!res.ok)throw new Error("refused");
  return await res.json() as unknown;
}

export function useCargoEvidenceAction(onSuccess:()=>void){
  const mutation=useRef({key:newOperationKey(),docKey:newOperationKey(),evidence:null as string|null,file:null as File|null});
  const lock=useRef(false);
  const [pending,setPending]=useState(false);
  const [problem,setProblem]=useState<"refused"|"unknown"|null>(null);
  const [file,setFile]=useState<File|null>(null);
  const leave=useCallback(()=>!lock.current&&(!file||window.confirm("Сақламасдан чиқасизми?")),[file]);
  useAdminLeaveGuard(Boolean(file)||pending,leave);
  async function save(path:string,make:(ref:string|null)=>unknown,withEvidence=true){
    if(lock.current||(withEvidence&&(!file||file.size>10*1024*1024)))return;
    lock.current=true;setPending(true);setProblem(null);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
    try{
      if(withEvidence&&mutation.current.file!==file)mutation.current={key:newOperationKey(),docKey:newOperationKey(),evidence:null,file};
      if(withEvidence&&!mutation.current.evidence){
        const res=await fetch("/api/v1/owner/evidence?kind=delivery_proof",{method:"POST",credentials:"same-origin",cache:"no-store",
          signal:controller.signal,body:file,headers:{"Content-Type":file?.type??"",[OPERATION_KEY_HEADER]:mutation.current.docKey}});
        if(res.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if(res.status>=500)throw new Error("network");
        if(!res.ok)throw new Error("refused");
        mutation.current.evidence=evidenceRecordSchema.parse(await res.json()).id;
      }
      await reviewedCargoPost(path,make(mutation.current.evidence),mutation.current.key,controller.signal);
      setFile(null);onSuccess();
    }catch(e){setProblem(e instanceof Error&&e.message==="refused"?"refused":"unknown");}
    finally{clearTimeout(timer);lock.current=false;setPending(false);}
  }
  return {file,setFile,pending,problem,frozen:pending||problem==="unknown",save};
}

export function CargoEvidenceField({label,setFile}:{label:string;setFile:(file:File|null)=>void}){
  return <label>{label}<input type="file" required className={input} accept="application/pdf,image/jpeg,image/png,image/webp"
    onChange={(e)=>setFile(e.target.files?.[0]??null)}/></label>;
}
export function CargoIssue({problem}:{problem:"refused"|"unknown"|null}){
  return problem?<p role="alert">{problem==="unknown"?"Натижа аниқ эмас. Ўша маълумот билан қайта урининг.":"Маълумот ёки ҳужжат мос келмади. Ҳолатни янгилаб текширинг."}</p>:null;
}

type Dates={effective:string;until:string;open:boolean};
const emptyDates:Dates={effective:"",until:"",open:false};
function dates(d:Dates){
  if(!d.effective||(!d.until&&!d.open))return null;
  return {effective_at:new Date(`${d.effective}T00:00:00+05:00`).toISOString(),valid_until:d.open?null:new Date(`${d.until}T23:59:59+05:00`).toISOString()};
}
function DatesField({value,update}:{value:Dates;update:(next:Dates)=>void}){
  return <>
    <label>Ҳужжат кучга кирган сана<input type="date" required className={input} value={value.effective} onChange={(e)=>update({...value,effective:e.target.value})}/></label>
    {!value.open&&<label>Ҳужжат амал қиладиган охирги сана<input type="date" required className={input} value={value.until} onChange={(e)=>update({...value,until:e.target.value})}/></label>}
    <label className="flex gap-2"><input type="checkbox" checked={value.open} onChange={(e)=>update({...value,open:e.target.checked})}/>Ҳужжатда тугаш санаси йўқ</label>
  </>;
}
export function CarrierStateControls({carrier,reload}:{carrier:Carrier;reload:()=>void}){
  const [show,setShow]=useState(false);
  const [last,setLast]=useState(false);
  const [checked,setChecked]=useState(false);
  const [valid,setValid]=useState(emptyDates);
  const op=useCargoEvidenceAction(()=>{setShow(false);reload();});
  if(!carrier.edit_revision||carrier.status==="archived")return null;
  const path=`${root}/${encodeURIComponent(carrier.id)}/state`;
  if(carrier.status==="active")return <div className="mt-3">
    <Button type="button" pending={op.pending} onClick={()=>{
      if(window.confirm("Янги буюртмалар учун карго фаоллигини тўхтатасизми?")) void op.save(path,()=>({
        status:"disabled",expected_revision:carrier.edit_revision,
      }),false);
    }}>{op.problem==="unknown"?"Қайта уриниш":"Фаолликни тўхтатиш"}</Button><CargoIssue problem={op.problem}/>
  </div>;
  if(!show)return <Button type="button" onClick={()=>setShow(true)}>Карго ҳужжатини текшириш</Button>;
  function submit(e:FormEvent){
    e.preventDefault();const applicability=dates(valid);if(!checked||!applicability)return;
    void op.save(path,(ref)=>({status:"active",expected_revision:carrier.edit_revision,evidence_ref:ref,
      confirmed_documented_tariff:true,verified_last_mile:last,applicability}));
  }
  return <form className="mt-3 space-y-2" data-admin-no-snapshot onSubmit={submit}>
    <fieldset className="grid gap-2" disabled={op.frozen}>
      <CargoEvidenceField label="Каргонинг тариф ва омбор ҳужжати" setFile={op.setFile}/>
      <DatesField value={valid} update={setValid}/>
      <label className="flex gap-2"><input type="checkbox" required checked={checked} onChange={(e)=>setChecked(e.target.checked)}/>
        Тариф, муддат ва омбор маълумоти ҳужжатга мос</label>
      <label className="flex gap-2"><input type="checkbox" checked={last} onChange={(e)=>setLast(e.target.checked)}/>
        Манзилга етказиш ҳужжатда кўрсатилган</label>
    </fieldset>
    <CargoIssue problem={op.problem}/>
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="primary" disabled={!op.file||!checked} pending={op.pending}>
        {op.problem==="unknown"?"Қайта уриниш":"Каргони ёқиш"}
      </Button><Button type="button" disabled={op.frozen} onClick={()=>setShow(false)}>Бекор қилиш</Button>
    </div>
  </form>;
}
export function CarrierCoverageControls({carrier,reload}:{carrier:Carrier;reload:()=>void}){
  const [section,setSection]=useState<"closed"|"route"|"locality">("closed");
  if(!carrier.edit_revision||carrier.status!=="active")return null;
  if(section==="closed")return <div className="mt-3 flex flex-wrap gap-2" data-admin-no-snapshot>
    <Button type="button" onClick={()=>setSection("route")}>Ҳудудни текшириш</Button>
    <Button type="button" onClick={()=>setSection("locality")}>Карго ҳудудини қўшиш</Button>
  </div>;
  return section==="locality"?<LocalityForm close={()=>setSection("closed")} done={()=>setSection("route")}/>
    :<CoverageForm carrier={carrier} close={()=>setSection("closed")} done={()=>{setSection("closed");reload();}}/>;
}
function LocalityForm({close,done}:{close:()=>void;done:()=>void}){
  const op=useCargoEvidenceAction(done);
  const [form,setForm]=useState({code:"",name_tj:"",name_ru:"",region_type:"city"});
  return <form data-admin-no-snapshot className="mt-3 space-y-2" onSubmit={(e)=>{e.preventDefault();void op.save(root+"/route-localities",()=>form,false);}}>
    <fieldset className="grid gap-2 sm:grid-cols-2" disabled={op.frozen}>
      <label>Ҳудуд коди<input required pattern="[a-z0-9_\-]{2,48}" className={input} value={form.code} onChange={(e)=>setForm({...form,code:e.target.value})}/></label>
      <label>Ҳудуд тури<select className={input} value={form.region_type} onChange={(e)=>setForm({...form,region_type:e.target.value})}><option value="city">Шаҳар</option><option value="district">Туман</option></select></label>
      <label>Номи (тожикча)<input required maxLength={120} className={input} value={form.name_tj} onChange={(e)=>setForm({...form,name_tj:e.target.value})}/></label>
      <label>Номи (русча)<input required maxLength={120} className={input} value={form.name_ru} onChange={(e)=>setForm({...form,name_ru:e.target.value})}/></label>
    </fieldset><CargoIssue problem={op.problem}/>
    <div className="flex flex-wrap gap-2"><Button type="submit" pending={op.pending}>{op.problem==="unknown"?"Қайта уриниш":"Ҳудудни сақлаш"}</Button>
      <Button type="button" disabled={op.frozen} onClick={close}>Бекор қилиш</Button></div>
  </form>;
}
function CoverageForm({carrier,close,done}:{carrier:Carrier;close:()=>void;done:()=>void}){
  const read=useOwnerRead(root+"/route-localities",localities,5000);
  const [form,setForm]=useState({locality:"",destination:"",name:"",address:"",checked:false,last:false});
  const op=useCargoEvidenceAction(done);
  const [valid,setValid]=useState(emptyDates);
  if(read.status!=="ready")return <OwnerReadMessage lang="tj" uzbek state={read} rows={2}/>;
  function submit(e:FormEvent){
    e.preventDefault();const applicability=dates(valid);if(!form.checked||!applicability)return;
    void op.save(`${root}/${encodeURIComponent(carrier.id)}/coverage`,(ref)=>({
      expected_revision:carrier.coverage.find((coverage)=>coverage.locality_id===form.locality)?.edit_revision??0,
      carrier_version:carrier.version,locality_id:form.locality,delivery_locality_id:form.destination,evidence_ref:ref,
      pickup_name:form.name,pickup_address:form.address,verified_last_mile:form.last,confirmed_exact_pickup_and_locality:true,applicability,
    }));
  }
  return <form data-admin-no-snapshot className="mt-3 space-y-2" onSubmit={submit}>
    {read.data.more&&<p>Биринчи 80 та ҳудуд кўрсатилган.</p>}
    <fieldset className="grid gap-2 sm:grid-cols-2" disabled={op.frozen}>
      <label>Карго ҳудуди<select aria-label="Карго ҳудуди" required value={form.locality} className={input} onChange={(e)=>{
        const v=carrier.coverage.find((row)=>row.locality_id===e.target.value);
        setForm({...form,locality:e.target.value,name:v?.pickup_point_name??"",address:v?.pickup_point_address??"",last:v?.supports_last_mile??false});
      }}><option value="">Танланг</option>{read.data.operational.map((l)=><option key={l.id} value={l.id}>{l.tj} · {l.ru}</option>)}</select></label>
      <label>Харидор рўйхатидаги ҳудуд<select aria-label="Харидор рўйхатидаги ҳудуд" required value={form.destination} className={input} onChange={(e)=>setForm({...form,destination:e.target.value})}>
        <option value="">Танланг</option>{read.data.customer.map((l)=><option key={l.id} value={l.id}>{l.tj} · {l.ru}</option>)}</select></label>
      <label>Олиш нуқтаси<input required minLength={2} maxLength={120} value={form.name} className={input} onChange={(e)=>setForm({...form,name:e.target.value})}/></label>
      <label>Олиш нуқтаси манзили<input required minLength={3} maxLength={240} value={form.address} className={input} onChange={(e)=>setForm({...form,address:e.target.value})}/></label>
      <CargoEvidenceField label="Шу ҳудуд ва олиш нуқтаси ҳужжати" setFile={op.setFile}/>
      <DatesField value={valid} update={setValid}/>
      {carrier.supports_last_mile&&<label className="flex gap-2"><input type="checkbox" checked={form.last} onChange={(e)=>setForm({...form,last:e.target.checked})}/>Шу ҳудудда манзилга ҳам етказилади</label>}
      <label className="flex gap-2 sm:col-span-2"><input type="checkbox" required checked={form.checked} onChange={(e)=>setForm({...form,checked:e.target.checked})}/>Ҳудуд ва олиш нуқтасини ҳужжатдан текширдим</label>
    </fieldset><CargoIssue problem={op.problem}/>
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={!op.file||!form.checked} pending={op.pending}>
      {op.problem==="unknown"?"Қайта уриниш":"Йўналишни сақлаш"}</Button><Button type="button" disabled={op.frozen} onClick={close}>Бекор қилиш</Button></div>
  </form>;
}
