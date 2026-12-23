import { useState } from "react";
import type { OwnerReviewedCarrierDelivery } from "@hsk-ai-shop/shared";
import type { useReviewedDeliveryWrite } from "../../orders/useReviewedDeliveryWrite";
import { Button } from "../../ui";

const status={
  carrier_pending:"Карго жавоби кутилмоқда",
  awaiting_consent:"Мижоз розилиги кутилмоқда",
  delivery_consented:"Мижоз нарх ва шартларни қабул қилди",
  delivery_dispatched:"Карго жўнатишни тасдиқлаган",
  dispatch_outcome_unknown:"Жўнатиш натижаси номаълум. Қайта жўнатманг.",
  delivery_unavailable:"Карго жўнатиш бўлмаганини тасдиқлади. Мижоз олиш усулини танлайди.",
  review_required:"Аниқ манзил ёки шартларни қайта текшириш керак",
} as const;
const proofPattern=/^ev_[A-Za-z0-9_-]{22}$/;
const checkedMoney=(s:string)=>{
  if(!/^\d{1,10}(?:[.,]\d{1,2})?$/.test(s))return null;
  const [whole,minor=""]=s.replace(",",".").split(".");
  return Number(whole)*100+Number(minor.padEnd(2,"0"));
};
export function ReviewedCarrierDeliveryOwnerControl({data,write}:{data:OwnerReviewedCarrierDelivery;write:ReturnType<typeof useReviewedDeliveryWrite>}){
  const {state,save}=write;
  const request=data.request_proof;
  const [proof,setProof]=useState("");
  const [fee,setFee]=useState(data.quote?(data.quote.fee_minor/100).toFixed(2):"");
  const [tj,setTJ]=useState(data.quote?.terms_tj??""),[ru,setRU]=useState(data.quote?.terms_ru??"");
  const [limit,setLimit]=useState("");
  const [mode,setMode]=useState<"request_sent"|"quote"|"dispatch_confirmed"|"dispatch_unknown"|"dispatch_not_sent">(data.phase==="delivery_consented"||
    data.phase==="dispatch_outcome_unknown"?"dispatch_confirmed":request?"quote":"request_sent");
  const [confirmed,setConfirmed]=useState(false);
  const offerMode=mode==="quote";
  const editable=data.phase!=="delivery_dispatched"&&data.phase!=="review_required"&&data.phase!=="delivery_unavailable"
    &&(data.phase!=="dispatch_outcome_unknown"||data.attempt_proof!==undefined);
  const ship=data.phase==="delivery_consented"||data.phase==="dispatch_outcome_unknown";
  const expires=new Date(limit);
  const amount=checkedMoney(fee);
  const valid=confirmed&&proofPattern.test(proof)&&(offerMode?
    request!==null&&request!==proof&&amount!==null&&tj.trim().length>0&&ru.trim().length>0&&expires.getTime()>Date.now():mode==="request_sent"?!request:ship);
  const field="min-h-11 w-full rounded-xl border border-divider bg-paper-raised px-3";
  return <section className="mt-4 space-y-3" data-testid="owner-reviewed-carrier">
    <p role="status">{data.phase==="carrier_pending"&&!request?"Каргога сўров юборилгани ҳали қайд этилмаган":status[data.phase]}</p>
    {data.recipient && <details className="rounded-md bg-card-surface p-3">
      <summary>Каргога керакли қабул қилувчи маълумоти</summary>
      <p className="mt-2 break-words text-sm">{data.recipient.name} · {data.recipient.phone}</p>
      <p className="break-words text-sm">{data.recipient.locality}, {data.recipient.street}</p>
    </details>}
    {editable&&<form className="grid gap-3" onSubmit={event=>{
      event.preventDefault();
      if(!valid)return;
      void save(offerMode?{action:"quote",intent_revision:data.intent_revision,fee_minor:amount,terms_tj:tj,terms_ru:ru,
        expires_at:expires.toISOString(),request_proof:request,quote_proof:proof,confirmed_same_carrier_parcel_and_destination:true}:
        mode==="request_sent"?{action:mode,intent_revision:data.intent_revision,request_proof:proof,confirmed_same_carrier_parcel_and_destination:true}:
        mode==="dispatch_unknown"?{action:mode,intent_revision:data.intent_revision,attempt_proof:proof}:
        mode==="dispatch_not_sent"?{action:mode,intent_revision:data.intent_revision,expected_attempt_proof:data.attempt_proof,
          cancellation_proof:proof,confirmed_no_competing_delivery:true}:
          {action:mode,intent_revision:data.intent_revision,dispatch_proof:proof,expected_attempt_proof:data.attempt_proof,
            confirmed_same_carrier_dispatched:true});
    }}>
      <label className="grid gap-1 text-sm">Ёзув
        <select className={field} value={mode} disabled={state==="busy"} onChange={e=>{
          const next=e.target.value;
          if(next==="request_sent"||next==="quote"||next==="dispatch_confirmed"||next==="dispatch_unknown"||next==="dispatch_not_sent"){setMode(next);setConfirmed(false);setProof("");}
        }}>
          {!request&&data.phase==="carrier_pending"&&<option value="request_sent">Сўров каргога юборилди</option>}
          {request&&data.phase!=="dispatch_outcome_unknown"&&<option value="quote">Карго нархи ва шартлари</option>}
          {ship&&<option value="dispatch_confirmed">Карго жўнатишни тасдиқлади</option>}
          {data.phase==="delivery_consented"&&<option value="dispatch_unknown">Жўнатиш натижаси номаълум</option>}
          {data.phase==="dispatch_outcome_unknown"&&<option value="dispatch_not_sent">Карго жўнатиш бўлмаганини тасдиқлади</option>}
        </select>
      </label>
      {offerMode&&<>
        <label className="grid gap-1 text-sm">Карго оладиган нарх (TJS)
          <input className={field} value={fee} inputMode="decimal" onChange={e=>setFee(e.target.value)} required /></label>
        <label className="grid gap-1 text-sm">Тожикча шартлар
          <textarea className={field} value={tj} maxLength={1000} onChange={e=>setTJ(e.target.value)} required /></label>
        <label className="grid gap-1 text-sm">Русча шартлар
          <textarea className={field} value={ru} maxLength={1000} onChange={e=>setRU(e.target.value)} required /></label>
        <label className="grid gap-1 text-sm">Карго таклифи муддати (қурилма вақти)
          <input className={field} type="datetime-local" value={limit} onChange={e=>setLimit(e.target.value)} required /></label>
      </>}
      <label className="grid gap-1 text-sm">Каргога тегишли далил рақами
        <input className={field} value={proof} onChange={e=>setProof(e.target.value.trim())} placeholder="ev_…" required /></label>
      <label className="flex gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} />
        {mode==="dispatch_not_sent"?"Карго бу жўнатма етказишга берилмаганини тасдиқлади.":"Шу карго, жўнатма ва манзилга тегишли далилни текширдим."}
      </label>
      <Button type="submit" disabled={!valid} pending={state==="busy"}>Далилни қайд этиш</Button>
    </form>}
    {state==="unconfirmed"&&<p role="alert" className="text-sm">Ёзув тасдиқланмади. Янгиланган ҳолатни текширинг.</p>}
  </section>;
}
