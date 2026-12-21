import { useEffect, useRef, useState, type FormEvent } from "react";
import { customerAddressEditRecordSchema, customerAddressEditRequestSchema, customerAddressEditResultSchema,
  OPERATION_KEY_HEADER, type CustomerAddressEditRecord, type CustomerAddressEditRequest, type CustomerLocalityDirectory } from "@hsk-ai-shop/shared";
import type { Lang } from "../../locales";
import { Button } from "../../ui";
import { withCustomerReadDeadline } from "../customerRead";
import { matchesLocality, readLocalityDirectory } from "./localityDirectory";

const copy={
  tj:{ label:"Номи суроға", recipient:"Қабулкунанда", phone:"Телефони нав", phoneHint:"Агар телефон иваз нашавад, ин майдонро холӣ гузоред.",
    locality:"Шаҳр ё ноҳия", city:"Тағйири шаҳр ё ноҳия", lookup:"Ҷустуҷӯи шаҳр ё ноҳия", street:"Суроға барои расонидан ба хона", note:"Эзоҳи ихтиёрӣ",
    save:"Сабт кардан", saved:"Суроға сабт шуд.", loading:"Боргирӣ…", missing:"Ин суроға дастрас нест.", error:"Суроға бор нашуд.", read:"Аз нав бор кардан",
    needCity:"Ин шаҳр ё ноҳия дигар дастрас нест. Ҷои дигарро интихоб кунед.", noCity:"Шаҳреро ёфта натавонистем.", failed:"Маълумотро санҷед ва аз нав кӯшиш кунед.",
    unknown:"Сабт ҳанӯз тасдиқ нашудааст. Бо ҳамон маълумот такрор кунед.", conflict:"Суроға дар ҷои дигар иваз шуд. Пеш аз сабт нусхаи навро кушоед.",
    pickup:"Барои гирифтани бор аз анбор суроғаи хона лозим нест.", snapshot:"Тағйирот ба фармоишҳои қаблӣ таъсир намерасонад." },
  ru:{ label:"Название адреса", recipient:"Получатель", phone:"Новый телефон", phoneHint:"Оставьте поле пустым, если номер не меняется.",
    locality:"Город или район", city:"Изменить город или район", lookup:"Поиск города или района", street:"Адрес доставки на дом", note:"Необязательное примечание",
    save:"Сохранить", saved:"Адрес сохранён.", loading:"Загрузка…", missing:"Этот адрес недоступен.", error:"Не удалось загрузить адрес.", read:"Загрузить снова",
    needCity:"Этот город или район больше недоступен. Выберите другой.", noCity:"Город или район не найден.", failed:"Проверьте данные и попробуйте снова.",
    unknown:"Сохранение пока не подтверждено. Повторите с теми же данными.", conflict:"Адрес изменился в другом месте. Загрузите новую версию перед сохранением.",
    pickup:"Для получения со склада домашний адрес не нужен.", snapshot:"Изменения не затронут предыдущие заказы." },
} as const;

type ReadState = { state:"loading"|"error"|"missing" } | { state:"ready";record:CustomerAddressEditRecord };
type SaveIssue = "failed" | "conflict" | "unknown";
const inputClass="min-h-12 w-full rounded-md border border-divider bg-card-surface px-3 py-2 text-base disabled:opacity-65";

export function OwnedAddressEditor({id,lang}:{id:string;lang:Lang}) {
  const t=copy[lang],path=`/api/v1/customer/addresses/${encodeURIComponent(id)}`;
  const [result,setResult]=useState<ReadState>({state:"loading"});
  const [epoch,refresh]=useState(0);
  const [saved,setSaved]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void withCustomerReadDeadline(controller.signal,async(signal)=>{
      const response=await fetch(path,{signal,credentials:"same-origin",cache:"no-store"});
      if(response.status===401||response.status===403||response.status===404){if(!signal.aborted)setResult({state:"missing"});return;}
      if(!response.ok)throw new Error("address_read_unavailable");
      const record=customerAddressEditRecordSchema.parse(await response.json());
      if(record.id!==id)throw new Error("address_read_unavailable");
      if(!signal.aborted)setResult({state:"ready",record});
    }).catch(()=>{if(!controller.signal.aborted)setResult({state:"error"});});
    return ()=>controller.abort();
  },[path,id,epoch]);
  function recheck(justSaved=false){setSaved(justSaved);setResult({state:"loading"});refresh((v)=>v+1);}
  return <section data-testid="address-editor" className="space-y-4">
    {saved&&<p role="status" data-testid="address-edit-saved" className="text-jade-ink">{t.saved}</p>}
    {result.state==="loading"&&<p role="status">{t.loading}</p>}
    {result.state==="missing"&&<p role="status">{t.missing}</p>}
    {result.state==="error"&&<p role="alert">{t.error} <Button type="button" onClick={()=>recheck(saved)}>{t.read}</Button></p>}
    {result.state==="ready"&&<AddressForm key={result.record.revision} record={result.record} lang={lang} path={path}
      reset={()=>recheck(false)} saved={()=>recheck(true)} denied={()=>{setSaved(false);setResult({state:"missing"});}}/>}
  </section>;
}

function AddressForm({record,lang,path,reset,saved,denied}:{record:CustomerAddressEditRecord;lang:Lang;path:string;reset:()=>void;saved:()=>void;denied:()=>void}) {
  const t=copy[lang];
  const [label,setLabel]=useState(record.label),[name,setName]=useState(record.recipient_name),[phone,setPhone]=useState("");
  const [locality,setLocality]=useState(record.locality.id),[street,setStreet]=useState(record.street??""),[note,setNote]=useState(record.delivery_note??"");
  const [open,setOpen]=useState(false),[query,setQuery]=useState("");
  const [directory,setDirectory]=useState<CustomerLocalityDirectory|null>();
  const [directoryRetry,retryDirectory]=useState(0);
  const [issue,setIssue]=useState<SaveIssue|null>(null),[pending,setPending]=useState(false);
  const operation=useRef<{body:string;key:string}|null>(null);
  const submitting=useRef<AbortController|null>(null);
  useEffect(()=>()=>{submitting.current?.abort();},[]);
  useEffect(()=>{
    if(!open||directory!==undefined)return;
    const controller=new AbortController();
    void readLocalityDirectory(controller.signal).then((rows)=>{if(!controller.signal.aborted)setDirectory(rows);})
      .catch(()=>{if(!controller.signal.aborted)setDirectory(null);});
    return ()=>controller.abort();
  },[open,directory,directoryRetry]);
  const choices=directory?.localities??[];
  const current=choices.find((item)=>item.id===locality);
  const canUseLocality=locality===record.locality.id?record.locality.available:Boolean(current);
  const localityLabel=current?(lang==="ru"?current.label_ru:current.label_tj):(lang==="ru"?record.locality.label_ru:record.locality.label_tj);
  const cleanStreet=street.trim()||null, cleanNote=note.trim()||null;
  const patch:CustomerAddressEditRequest={expected_revision:record.revision,
    ...(label.trim()!==record.label?{label:label.trim()}:{}),...(name.trim()!==record.recipient_name?{recipient_name:name.trim()}:{}),
    ...(phone.trim()?{contact_phone:phone.trim()}:{}),...(locality!==record.locality.id?{locality_id:locality}:{}),
    ...(cleanStreet!==record.street?{street:cleanStreet}:{}),...(cleanNote!==record.delivery_note?{delivery_note:cleanNote}:{})};
  const hasChanges=Object.keys(patch).length>1;
  const lockInputs=pending||issue==="unknown"||issue==="conflict";

  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(submitting.current||!canUseLocality||!hasChanges||issue==="conflict")return;
    const parsed=customerAddressEditRequestSchema.safeParse(patch);
    if(!parsed.success){setIssue("failed");return;}
    const body=JSON.stringify(parsed.data);
    if(operation.current?.body!==body)operation.current={body,key:crypto.randomUUID()};
    const controller=new AbortController();
    submitting.current=controller;
    const timeout=window.setTimeout(()=>controller.abort("address_timeout"),15_000);
    setPending(true);setIssue(null);
    try{
      const response=await fetch(path,{method:"PATCH",credentials:"same-origin",cache:"no-store",signal:controller.signal,
        body,headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:operation.current.key}});
      if(controller.signal.aborted)return;
      if(response.status===401||response.status===403||response.status===404){denied();return;}
      if(response.status===409){setIssue("conflict");return;}
      if(response.status>=500)throw new Error("address_save_unknown");
      if(!response.ok){setIssue("failed");return;}
      const acknowledged=customerAddressEditResultSchema.parse(await response.json());
      if(controller.signal.aborted)return;
      if(acknowledged.revision!==(acknowledged.changed?record.revision+1:record.revision))throw new Error("address_save_unknown");
      saved();
    }catch{if(!controller.signal.aborted||controller.signal.reason==="address_timeout")setIssue("unknown");}
    finally{window.clearTimeout(timeout);submitting.current=null;setPending(false);}
  }

  const visible=choices.filter((item)=>item.id===locality||matchesLocality(item,query));
  return <form noValidate onSubmit={(event)=>void submit(event)} className="grid gap-4" data-testid="address-edit-form">
    <label className="grid gap-1.5 text-sm font-semibold">{t.label}<input className={inputClass} name="label" required maxLength={64} disabled={lockInputs} value={label} onChange={(event)=>setLabel(event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm font-semibold">{t.recipient}<input className={inputClass} name="recipient_name" required maxLength={120} disabled={lockInputs} value={name} onChange={(event)=>setName(event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm font-semibold">{t.phone}<input className={inputClass} name="contact_phone" type="tel" autoComplete="off" maxLength={32} aria-describedby="saved-phone-hint" disabled={lockInputs} placeholder={record.masked_phone} value={phone} onChange={(event)=>setPhone(event.target.value)} /></label>
    <p id="saved-phone-hint" className="text-sm text-ink-secondary">{record.masked_phone} · {t.phoneHint}</p>
    <div className="space-y-2">
      <div className="text-sm font-semibold">{t.locality}: <span data-testid="address-edit-locality-name">{localityLabel}</span></div>
      {!canUseLocality&&<p role="status" className="text-gold-ink">{t.needCity}</p>}
      <button type="button" data-testid="address-edit-locality-open" aria-expanded={open} disabled={lockInputs} className="min-h-11 text-cinnabar-dark" onClick={()=>setOpen((value)=>!value)}>{t.city}</button>
      {open&&<div className="space-y-2">
        <label className="grid gap-1.5 text-sm font-semibold">{t.lookup}<input type="search" className={inputClass} disabled={lockInputs} value={query} onChange={(event)=>setQuery(event.target.value)} onKeyDown={(event)=>{if(event.key==="Enter")event.preventDefault();}} /></label>
        {directory===undefined&&<p role="status">{t.loading}</p>}
        {directory===null&&<p role="alert">{t.error} <Button type="button" onClick={()=>{setDirectory(undefined);retryDirectory((v)=>v+1);}}>{t.read}</Button></p>}
        {directory&&<label className="grid gap-1.5 text-sm font-semibold">{t.locality}
          <select className={inputClass} name="locality_id" data-testid="address-edit-locality" disabled={lockInputs} value={locality} onChange={(event)=>setLocality(event.target.value)}>
            {!current&&<option value={locality} disabled={!record.locality.available}>{localityLabel}</option>}
            {visible.map((city)=><option key={city.id} value={city.id}>{lang==="ru"?`${city.label_ru} · ${city.region_ru}`:`${city.label_tj} · ${city.region_tj}`}</option>)}
          </select>
        </label>}
        {directory&&visible.length===0&&<p role="status">{t.noCity}</p>}
      </div>}
    </div>
    <label className="grid gap-1.5 text-sm font-semibold">{t.street}<input className={inputClass} name="street" maxLength={240} disabled={lockInputs} value={street} onChange={(event)=>setStreet(event.target.value)} /></label>
    <p className="text-sm text-ink-secondary">{t.pickup}</p>
    <label className="grid gap-1.5 text-sm font-semibold">{t.note}<textarea className={inputClass} name="delivery_note" maxLength={240} disabled={lockInputs} value={note} onChange={(event)=>setNote(event.target.value)} /></label>
    <p className="text-sm text-ink-secondary">{t.snapshot}</p>
    {issue&&<p role="alert">{t[issue]} {issue==="conflict"&&<Button type="button" onClick={reset}>{t.read}</Button>}</p>}
    <Button id="address-save" type="submit" className="w-full" variant="primary" disabled={!hasChanges||!canUseLocality||pending||issue==="conflict"}>{t.save}</Button>
  </form>;
}
