import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../account/customerRead";
import type { Lang } from "../locales";
import { formatDushanbeTime } from "../locales/dushanbe-time";
import { C07ManualPayment } from "./C07ManualPayment";

const shape = z.discriminatedUnion("state",[
  z.object({state:z.literal("ready")}).strict(),z.object({state:z.literal("unavailable"),can_submit_receipt:z.boolean().optional()}).strict(),
  z.object({state:z.literal("review"),can_submit_receipt:z.boolean()}).strict(),z.object({state:z.literal("verified"),can_submit_receipt:z.literal(false)}).strict(),
  z.object({state:z.literal("refunded"),can_submit_receipt:z.literal(false)}).strict(),
  z.object({state:z.literal("payable"),orderRef:z.string(),bankName:z.string(),recipientName:z.string(),accountOrCard:z.string(),
    exactAmountTjsMinor:z.number().int().positive(),currency:z.literal("TJS"),expiresAt:z.string().datetime(),receiving_version:z.number().int().positive(),can_submit_receipt:z.boolean()}).strict(),
]);
const resubmit = z.object({state:z.literal("review")}).strict();
const langCopy = {
  tj:{ none:"Ҳоло дастури пардохти тасдиқшуда нест. Пул нафиристед.", prepare:"Дастури пардохт",wait:"Боргирӣ…",check:"Аз нав санҷидан",
    failed:"Натиҷа тасдиқ нашуд. Аз нав санҷед.", receiptFailed:"Расид сабт нашуд. Бо ҳамон файл такрор кунед.", noRepeat:"Пардохтро такрор накунед.", copy:"Нусхаи ҳисоб", copied:"Ҳисоб нусха шуд", unconfirmed:"Сабти расид ҳанӯз тасдиқ нашудааст.",refunded:"Баргардонии маблағ тасдиқ шуд." },
  ru:{ none:"Подтверждённых реквизитов пока нет. Не переводите деньги.", prepare:"Платёжные инструкции",wait:"Загрузка…",check:"Проверить снова",
    failed:"Результат не подтверждён. Проверьте снова.", receiptFailed:"Квитанция не записана. Повторите с тем же файлом.", noRepeat:"Не повторяйте платёж.",copy:"Скопировать счёт",copied:"Счёт скопирован",unconfirmed:"Сохранение квитанции пока не подтверждено.",refunded:"Возврат денег подтверждён." },
} as const;

export function ReviewedCustomerPayment({orderRef,lang,fetcher}:{orderRef:string;lang:Lang;fetcher:typeof fetch}) {
  const t=langCopy[lang],path=`/api/v1/customer/orders/custom-requests/${encodeURIComponent(orderRef)}/payment`;
  const [view,setView]=useState<z.infer<typeof shape>|{state:"attachment_unconfirmed";can_submit_receipt:true}|null>(null);
  const [attempt,refresh]=useState(0);
  const [pending,setPending]=useState(false);
  const [alert,setAlert]=useState<"receipt"|"payment"|null>(null);
  const [copied,setCopied]=useState(false);
  const inFlight=useRef(false);
  const prepareKey=useRef<string|null>(null);
  const freshnessEpoch=useRef(0);
  const pendingFile=useRef<{file:File;uploadKey:string;attachKey:string;evidence:string|null}|null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    function recheck(){
      freshnessEpoch.current++;
      setCopied(false);
      setView((old)=>old?.state==="payable"?{state:"unavailable",can_submit_receipt:true}:old);
      if(document.visibilityState!=="hidden")refresh((n)=>n+1);
    }
    document.addEventListener("visibilitychange",recheck);
    window.addEventListener("pageshow",recheck);
    window.addEventListener("focus",recheck);
    return ()=>{
      document.removeEventListener("visibilitychange",recheck);
      window.removeEventListener("pageshow",recheck);
      window.removeEventListener("focus",recheck);
    };
  },[]);
  useEffect(()=>{
    if(document.visibilityState==="hidden")return;
    const controller=new AbortController();
    const expected=freshnessEpoch.current;
    void withCustomerReadDeadline(controller.signal,async(signal)=>{
      const data=await freshView(path,orderRef,fetcher,signal);
      if(!controller.signal.aborted&&expected===freshnessEpoch.current&&document.visibilityState!=="hidden"&&
        !(data.state==="payable"&&pendingFile.current))setView(data);
    }).catch(()=>{
      if(!controller.signal.aborted&&expected===freshnessEpoch.current)setView({state:"unavailable"});
    });
    return ()=>controller.abort();
  },[path,fetcher,orderRef,attempt]);
  const expiresAt=view?.state==="payable"?view.expiresAt:null;
  useEffect(()=>{
    if(!expiresAt)return;
    let timer:number;
    const expire=()=>{
      const remaining=Date.parse(expiresAt)-Date.now();
      if(remaining>0){timer=window.setTimeout(expire,Math.min(remaining,2_147_483_647));return;}
      freshnessEpoch.current++;
      setCopied(false);
      setView((old)=>old?.state==="payable"?{state:"unavailable",can_submit_receipt:true}:old);
      if(document.visibilityState!=="hidden")refresh((n)=>n+1);
    };
    expire();
    return ()=>window.clearTimeout(timer);
  },[expiresAt]);
  async function copyAccount(expectedAccount:string){
    if(inFlight.current||document.visibilityState==="hidden")return;
    const expected=freshnessEpoch.current;
    async function checked(){
      const data=await withCustomerReadDeadline(new AbortController().signal,(signal)=>freshView(path,orderRef,fetcher,signal));
      if(expected!==freshnessEpoch.current||document.visibilityState==="hidden")throw new Error("view_changed");
      setView(data);
      if(data.state!=="payable"||data.accountOrCard!==expectedAccount||Date.parse(data.expiresAt)<=Date.now())throw new Error("not_payable");
      return data.accountOrCard;
    }
    try{
      // Initiate writing during the click (Safari can require activation) but
      // supply its bytes only after exact fresh server confirmation.
      if(typeof ClipboardItem==="function"&&navigator.clipboard?.write){
        const item=new ClipboardItem({"text/plain":checked().then((value)=>new Blob([value],{type:"text/plain"}))});
        await navigator.clipboard.write([item]);
      }else await navigator.clipboard.writeText(await checked());
      if(expected===freshnessEpoch.current)setCopied(true);
    }catch{
      if(expected===freshnessEpoch.current)refresh((n)=>n+1);
    }
  }
  async function prepare(){
    if(inFlight.current)return;
    inFlight.current=true;setPending(true);setAlert(null);prepareKey.current??=crypto.randomUUID();
    const expected=freshnessEpoch.current;
    try{
      const result=await fetcher(path,{method:"POST",cache:"no-store",credentials:"same-origin",body:"{}",
        headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:prepareKey.current}});
      if(!result.ok)throw new Error("uncertain");
      const data=shape.parse(await result.json());
      if(expected===freshnessEpoch.current&&document.visibilityState!=="hidden")setView(fresh(data,orderRef));
      else if(document.visibilityState!=="hidden")refresh((n)=>n+1);
    }catch{setAlert("payment");}
    finally{inFlight.current=false;setPending(false);}
  }
  async function upload(file:File){
    if(inFlight.current)return;
    inFlight.current=true;setPending(true);setAlert(null);
    // The buyer says funds may already have been sent. Cancel any pre-upload
    // view/copy immediately and don't restore payment details on response loss.
    freshnessEpoch.current++;
    setCopied(false);
    setView({state:"attachment_unconfirmed",can_submit_receipt:true});
    try{
      if(pendingFile.current?.file!==file)pendingFile.current={file,uploadKey:crypto.randomUUID(),attachKey:crypto.randomUUID(),evidence:null};
      if(!pendingFile.current.evidence){
        const result=await fetcher("/api/v1/customer/evidence?kind=payment_receipt",{method:"POST",cache:"no-store",credentials:"same-origin",body:file,
          headers:{"Content-Type":file.type,[OPERATION_KEY_HEADER]:pendingFile.current.uploadKey}});
        if(!result.ok)throw new Error("receipt");
        pendingFile.current.evidence=evidenceRecordSchema.parse(await result.json()).id;
      }
      const result=await fetcher(`${path}/receipt`,{method:"POST",cache:"no-store",credentials:"same-origin",
        body:JSON.stringify({evidence_ref:pendingFile.current.evidence}),headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:pendingFile.current.attachKey}});
      if(!result.ok)throw new Error("receipt");resubmit.parse(await result.json());
      freshnessEpoch.current++;
      setCopied(false);
      pendingFile.current=null;setView({state:"review",can_submit_receipt:true});
    }catch{setAlert("receipt");}
    finally{inFlight.current=false;setPending(false);}
  }
  const hasReceiptControl=(view!==null&&"can_submit_receipt" in view&&view.can_submit_receipt===true);
  const payable=view?.state==="payable"&&Date.parse(view.expiresAt)>Date.now()?view:null;
  if(!view)return <p role="status">{t.wait}</p>;
  return <div className="space-y-3" data-testid="reviewed-customer-payment">
    {view.state==="refunded"?<p role="status">{t.refunded}</p>:view?.state==="ready" ? <button type="button" className="min-h-12 w-full rounded-md bg-cinnabar-dark text-paper-raised" onClick={()=>void prepare()} disabled={pending}>{t.prepare}</button>
      : view?.state==="unavailable"&&!hasReceiptControl ? <p>{t.none}</p> : <C07ManualPayment locale={lang} orderRef={orderRef} orderId={orderRef}
        instruction={payable?{receivingMethodId:"verified",receivingRevision:payable.receiving_version,methodLabel:payable.bankName,recipientName:payable.recipientName,
          accountMasked:payable.accountOrCard,referenceCode:orderRef,amountDueTjsMinor:payable.exactAmountTjsMinor,currency:"TJS",
          expiresAt:formatDushanbeTime(payable.expiresAt,lang)}:null} p4GateAvailable={Boolean(payable)}
        uploadedReceiptStatus={view?.state==="verified" ? "matched" : view?.state==="review" ? "pending_review":"none"}
        allowExistingReceipt={hasReceiptControl} showUnavailableGate={view?.state!=="review"&&view?.state!=="verified"&&view?.state!=="attachment_unconfirmed"}
        {...(hasReceiptControl ? {onUploadReceipt:()=>{if(!inFlight.current)fileInput.current?.click();}} : {})}/>}
    {view?.state==="attachment_unconfirmed"&&<p role="status" className="text-sm">{t.unconfirmed}</p>}
    {(view?.state==="review"||view?.state==="attachment_unconfirmed")&&<p className="text-sm">{t.noRepeat}</p>}
    {payable&&<button type="button" className="min-h-11 text-cinnabar-dark" onClick={()=>void copyAccount(payable.accountOrCard)}>{copied?t.copied:t.copy}</button>}
    {hasReceiptControl&&<input ref={fileInput} className="hidden" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"
      onChange={(event)=>{const file=event.target.files?.[0];event.target.value="";if(file)void upload(file);}}/>}
    {alert&&<p role="alert">{alert==="receipt"?t.receiptFailed:t.failed}</p>}
    {alert==="receipt"&&pendingFile.current&&<button type="button" className="min-h-11 text-cinnabar-dark" disabled={pending} onClick={()=>{if(pendingFile.current)void upload(pendingFile.current.file);}}>{t.check}</button>}
    <button type="button" className="min-h-11 text-cinnabar-dark" disabled={pending} onClick={()=>{
      freshnessEpoch.current++;
      setCopied(false);
      setView((old)=>old?.state==="payable"?{state:"unavailable",can_submit_receipt:true}:old);
      refresh((n)=>n+1);
    }}>{t.check}</button>
  </div>;
}

function fresh(data:z.infer<typeof shape>,ref:string):z.infer<typeof shape>{
  if(data.state!=="payable")return data;
  if(data.orderRef!==ref)return {state:"unavailable"};
  return Date.parse(data.expiresAt)>Date.now()?data:{state:"unavailable",can_submit_receipt:true};
}

async function freshView(path:string,ref:string,fetcher:typeof fetch,signal:AbortSignal){
  const result=await fetcher(path,{cache:"no-store",credentials:"same-origin",signal});
  return result.ok?fresh(shape.parse(await result.json()),ref):{state:"unavailable" as const};
}
