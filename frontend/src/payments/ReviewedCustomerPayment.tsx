import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../account/customerRead";
import type { Lang } from "../locales";
import { formatDushanbeTime } from "../locales/dushanbe-time";
import { C07ManualPayment } from "./C07ManualPayment";
import { classifyReceiptRead, readPrepareCheckpoint, readReceiptCheckpoint, savePrepareCheckpoint, saveReceiptCheckpoint, type ReceiptCheckpoint } from "./receiptRecovery";

const shape = z.discriminatedUnion("state",[
  z.object({state:z.literal("ready")}).strict(),z.object({state:z.literal("unavailable"),can_submit_receipt:z.boolean().optional()}).strict(),
  z.object({state:z.literal("review"),can_submit_receipt:z.boolean(),receipt_operation_recorded:z.boolean().optional()}).strict(),
  z.object({state:z.literal("verified"),can_submit_receipt:z.literal(false),receipt_operation_recorded:z.boolean().optional()}).strict(),
  z.object({state:z.literal("refunded"),can_submit_receipt:z.literal(false)}).strict(),
  z.object({state:z.literal("payable"),orderRef:z.string(),bankName:z.string(),recipientName:z.string(),accountOrCard:z.string(),
    exactAmountTjsMinor:z.number().int().positive(),currency:z.literal("TJS"),expiresAt:z.string().datetime(),receiving_version:z.number().int().positive(),can_submit_receipt:z.boolean()}).strict(),
]);
const resubmit = z.object({state:z.literal("review")}).strict();
type PaymentView = z.infer<typeof shape>;
const langCopy = {
  tj:{ none:"Ҳоло дастури пардохти тасдиқшуда нест. Пул нафиристед.", prepare:"Дастури пардохт",wait:"Боргирӣ…",check:"Аз нав санҷидан",
    failed:"Натиҷа тасдиқ нашуд. Аз нав санҷед.", receiptRetry:"Ҳамон расидро дубора фиристед", noRepeat:"Пардохтро такрор накунед.", copy:"Нусхаи ҳисоб", copied:"Ҳисоб нусха шуд", unconfirmed:"Сабти расид ҳанӯз тасдиқ нашудааст.",refunded:"Баргардонии маблағ тасдиқ шуд." },
  ru:{ none:"Подтверждённых реквизитов пока нет. Не переводите деньги.", prepare:"Платёжные инструкции",wait:"Загрузка…",check:"Проверить снова",
    failed:"Результат не подтверждён. Проверьте снова.", receiptRetry:"Отправить ту же квитанцию снова", noRepeat:"Не повторяйте платёж.",copy:"Скопировать счёт",copied:"Счёт скопирован",unconfirmed:"Сохранение квитанции пока не подтверждено.",refunded:"Возврат денег подтверждён." },
} as const;
const anotherCopy={
  tj:{upload:"Расиди дигар фиристед",unknown:"Сабти расиди нав ҳанӯз тасдиқ нашудааст."},
  ru:{upload:"Отправить другую квитанцию",unknown:"Сохранение новой квитанции пока не подтверждено."},
} as const;

export function ReviewedCustomerPayment({orderRef,lang,fetcher}:{orderRef:string;lang:Lang;fetcher:typeof fetch}) {
  const t=langCopy[lang],path=`/api/v1/customer/orders/custom-requests/${encodeURIComponent(orderRef)}/payment`;
  const [view,setView]=useState<PaymentView|null>(null);
  const [attempt,refresh]=useState(0);
  const [pending,setPending]=useState(false);
  const [alert,setAlert]=useState(false);
  const [copied,setCopied]=useState(false);
  const [checkpoint,setCheckpoint]=useState(()=>readReceiptCheckpoint(orderRef));
  const receiptCheckpoint=useRef(checkpoint);
  const [retryAllowed,setRetryAllowed]=useState(false);
  const allowRetry=useRef(false);
  const inFlight=useRef(false);
  const [prepareOperation,setPrepareOperation]=useState(()=>readPrepareCheckpoint(orderRef));
  const prepareKey=useRef(prepareOperation);
  const canRepeatPrepare=useRef(false);
  const prepareAbort=useRef<AbortController|null>(null);
  const freshnessEpoch=useRef(0);
  const pendingFile=useRef<{file:File;evidence:string|null}|null>(null);
  const uploadAbort=useRef<AbortController|null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const pickerIntent=useRef<"another"|"retry"|null>(null);
  useEffect(()=>{
    function recheck(){
      freshnessEpoch.current++;
      allowRetry.current=false;
      canRepeatPrepare.current=false;
      setRetryAllowed(false);
      setCopied(false);
      setView((old)=>old?.state==="payable"?{state:"unavailable",can_submit_receipt:true}:
        old?.state==="ready"&&prepareKey.current?{state:"unavailable"}:old);
      if(document.visibilityState!=="hidden")refresh((n)=>n+1);
    }
    document.addEventListener("visibilitychange",recheck);
    window.addEventListener("pageshow",recheck);
    window.addEventListener("focus",recheck);
    return ()=>{
      document.removeEventListener("visibilitychange",recheck);
      window.removeEventListener("pageshow",recheck);
      window.removeEventListener("focus",recheck);
      prepareAbort.current?.abort();
      uploadAbort.current?.abort();
    };
  },[]);
  useEffect(()=>{
    if(document.visibilityState==="hidden")return;
    const controller=new AbortController();
    const expected=freshnessEpoch.current;
    void withCustomerReadDeadline(controller.signal,async(signal)=>{
      const saved=receiptCheckpoint.current;
      const key=saved?.mode==="pending"&&saved.additional?saved.attachKey:undefined;
      const data=await freshView(path,orderRef,fetcher,signal,key);
      if(controller.signal.aborted||expected!==freshnessEpoch.current||document.visibilityState==="hidden"||uploadAbort.current||prepareAbort.current)return;
      if(receiptCheckpoint.current){
        const outcome=classifyReceiptRead(data,key!==undefined);
        if(outcome==="recorded"){
          const recorded={mode:"recorded"} as const;
          receiptCheckpoint.current=recorded;
          setCheckpoint(recorded);
          saveReceiptCheckpoint(orderRef,recorded);
          pendingFile.current=null;
          setView(data);
        }else{
          // Even an authoritative "no receipt yet" is not a prompt to pay
          // again. It only permits a deliberate retry with the original keys.
          setView(key!==undefined&&data.state==="review"?data:null);
          const retry=receiptCheckpoint.current.mode==="pending"&&outcome==="retry_same";
          allowRetry.current=retry;
          setRetryAllowed(retry);
        }
        return;
      }
      if(prepareKey.current){
        canRepeatPrepare.current=data.state==="ready";
        if(data.state!=="unavailable")setAlert(false);
        if(knownPrepared(data)){
          prepareKey.current=null;
          setPrepareOperation(null);
          savePrepareCheckpoint(orderRef,null);
        }
      }
      setView(data);
    }).catch(()=>{
      if(controller.signal.aborted||expected!==freshnessEpoch.current)return;
      allowRetry.current=false;
      canRepeatPrepare.current=false;
      setRetryAllowed(false);
      setView(receiptCheckpoint.current?null:{state:"unavailable"});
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
    if(inFlight.current||receiptCheckpoint.current||document.visibilityState==="hidden")return;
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
    const prior=prepareKey.current;
    const isHidden=()=>document.visibilityState==="hidden";
    if(inFlight.current||receiptCheckpoint.current||(prior&&!canRepeatPrepare.current)||isHidden())return;
    inFlight.current=true;setPending(true);setAlert(false);
    const operation=prior??crypto.randomUUID();
    prepareKey.current=operation;
    setPrepareOperation(operation);
    savePrepareCheckpoint(orderRef,operation);
    canRepeatPrepare.current=false;
    setView({state:"unavailable"});
    const expected=++freshnessEpoch.current;
    const controller=new AbortController();
    prepareAbort.current=controller;
    const timeout=window.setTimeout(()=>controller.abort("prepare_timeout"),20_000);
    try{
      if(prior){
        const status=await withCustomerReadDeadline(controller.signal,(signal)=>freshView(path,orderRef,fetcher,signal));
        if(status.state!=="ready"||expected!==freshnessEpoch.current||isHidden())throw new Error("prepare_recheck_required");
      }
      const result=await fetcher(path,{method:"POST",cache:"no-store",credentials:"same-origin",body:"{}",signal:controller.signal,
        headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:operation}});
      if(!result.ok)throw new Error("uncertain");
      const data=fresh(shape.parse(await result.json()),orderRef);
      if(expected===freshnessEpoch.current&&!isHidden()&&knownPrepared(data)){
        prepareKey.current=null;
        setPrepareOperation(null);
        savePrepareCheckpoint(orderRef,null);
        setView(data);
      }
      else if(!isHidden())refresh((n)=>n+1);
    }catch{
      if(!controller.signal.aborted||controller.signal.reason==="prepare_timeout"){
        setAlert(true);
        if(!isHidden())refresh((n)=>n+1);
      }
    }finally{
      window.clearTimeout(timeout);
      prepareAbort.current=null;
      inFlight.current=false;
      setPending(false);
    }
  }
  async function upload(file:File,another=false){
    const current=receiptCheckpoint.current;
    const previous=current?.mode==="pending"?current:null;
    if(inFlight.current||(current?.mode==="recorded"&&!another)||(previous&&another))return;
    inFlight.current=true;setPending(true);setAlert(false);
    allowRetry.current=false;
    setRetryAllowed(false);
    if(prepareKey.current){
      prepareKey.current=null;
      canRepeatPrepare.current=false;
      setPrepareOperation(null);
      savePrepareCheckpoint(orderRef,null);
    }
    // The buyer says funds may already have been sent. Cancel any pre-upload
    // view/copy immediately and don't restore payment details on response loss.
    freshnessEpoch.current++;
    setCopied(false);
    setView(null);
    const next:ReceiptCheckpoint=previous??{mode:"pending",uploadKey:crypto.randomUUID(),attachKey:crypto.randomUUID(),...(another?{additional:true as const}:{})};
    receiptCheckpoint.current=next;
    setCheckpoint(next);
    saveReceiptCheckpoint(orderRef,next);
    const controller=new AbortController();
    uploadAbort.current=controller;
    const timeout=window.setTimeout(()=>controller.abort("receipt_timeout"),30_000);
    const entry=pendingFile.current??{file,evidence:null};
    pendingFile.current=entry;
    try{
      // The native chooser can sit open or change focus. Reconcile again
      // immediately before any retry post, not only before offering the CTA.
      if(previous||another){
        const status=await withCustomerReadDeadline(controller.signal,(signal)=>freshView(path,orderRef,fetcher,signal,next.additional?next.attachKey:undefined));
        if(classifyReceiptRead(status,next.additional)!=="retry_same"||document.visibilityState==="hidden")throw new Error("receipt_not_retryable");
      }
      if(!entry.evidence){
        const result=await fetcher("/api/v1/customer/evidence?kind=payment_receipt",{method:"POST",cache:"no-store",credentials:"same-origin",body:entry.file,signal:controller.signal,
          headers:{"Content-Type":entry.file.type,[OPERATION_KEY_HEADER]:next.uploadKey}});
        if(!result.ok)throw new Error("receipt");
        entry.evidence=evidenceRecordSchema.parse(await result.json()).id;
      }
      const result=await fetcher(`${path}/receipt`,{method:"POST",cache:"no-store",credentials:"same-origin",
        body:JSON.stringify({evidence_ref:entry.evidence}),signal:controller.signal,headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:next.attachKey}});
      if(!result.ok)throw new Error("receipt");resubmit.parse(await result.json());
      freshnessEpoch.current++;
      setCopied(false);
      const recorded={mode:"recorded"} as const;
      receiptCheckpoint.current=recorded;
      setCheckpoint(recorded);
      saveReceiptCheckpoint(orderRef,recorded);
      pendingFile.current=null;
      setView({state:"review",can_submit_receipt:false});
      if(document.visibilityState!=="hidden")refresh((n)=>n+1);
    }catch{
      if(!controller.signal.aborted||controller.signal.reason==="receipt_timeout"){
        freshnessEpoch.current++;
        refresh((n)=>n+1);
      }
    }finally{
      window.clearTimeout(timeout);
      uploadAbort.current=null;
      inFlight.current=false;
      setPending(false);
    }
  }
  const hasReceiptControl=(!checkpoint&&view!==null&&view.state!=="review"&&"can_submit_receipt" in view&&view.can_submit_receipt===true);
  const canUploadAnother=checkpoint?.mode!=="pending"&&view?.state==="review"&&view.can_submit_receipt;
  const payable=!checkpoint&&view?.state==="payable"&&Date.parse(view.expiresAt)>Date.now()?view:null;
  const receiptUnconfirmed=checkpoint?.mode==="pending"||Boolean(checkpoint&&!view);
  const prepareUnconfirmed=Boolean(prepareOperation&&!checkpoint&&!pending&&(!view||view.state==="unavailable"&&view.can_submit_receipt!==true));
  if(!view&&!checkpoint&&!prepareOperation)return <p role="status">{t.wait}</p>;
  return <div className="space-y-3" data-testid="reviewed-customer-payment">
    {view?.state==="refunded"?<p role="status">{t.refunded}</p>:view?.state==="ready" ? <button type="button" className="min-h-12 w-full rounded-md bg-cinnabar-dark text-paper-raised" onClick={()=>void prepare()} disabled={pending} data-testid="prepare-payment">{t.prepare}</button>
      : view?.state==="unavailable"&&!hasReceiptControl ? <p>{t.none}</p> : <C07ManualPayment locale={lang} orderRef={orderRef} orderId={orderRef}
        instruction={payable?{receivingMethodId:"verified",receivingRevision:payable.receiving_version,methodLabel:payable.bankName,recipientName:payable.recipientName,
          accountMasked:payable.accountOrCard,referenceCode:orderRef,amountDueTjsMinor:payable.exactAmountTjsMinor,currency:"TJS",
          expiresAt:formatDushanbeTime(payable.expiresAt,lang)}:null} p4GateAvailable={Boolean(payable)}
        uploadedReceiptStatus={view?.state==="verified" ? "matched" : view?.state==="review" ? "pending_review":"none"}
        allowExistingReceipt={hasReceiptControl} showUnavailableGate={!receiptUnconfirmed&&view?.state!=="review"&&view?.state!=="verified"}
        {...(hasReceiptControl ? {onUploadReceipt:()=>{if(!inFlight.current)fileInput.current?.click();}} : {})}/>}
    {receiptUnconfirmed&&<p role="status" data-testid="receipt-result-unknown" className="text-sm">{checkpoint?.mode==="pending"&&checkpoint.additional?anotherCopy[lang].unknown:t.unconfirmed}</p>}
    {(view?.state==="review"||receiptUnconfirmed)&&<p className="text-sm">{t.noRepeat}</p>}
    {payable&&<button type="button" className="min-h-11 text-cinnabar-dark" onClick={()=>void copyAccount(payable.accountOrCard)}>{copied?t.copied:t.copy}</button>}
    {(hasReceiptControl||canUploadAnother||checkpoint?.mode==="pending")&&<input ref={fileInput} className="hidden" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"
      onChange={(event)=>{
        const file=event.target.files?.[0],intent=pickerIntent.current;
        pickerIntent.current=null;event.target.value="";
        if(file&&(intent||hasReceiptControl))void upload(file,intent==="another");
      }}/>}
    {canUploadAnother&&<button type="button" className="min-h-11 text-cinnabar-dark" data-testid="upload-another-receipt" disabled={pending} onClick={()=>{
      pickerIntent.current="another";fileInput.current?.click();
    }}>{anotherCopy[lang].upload}</button>}
    {(alert||prepareUnconfirmed)&&<p role="alert" data-testid="prepare-payment-unknown">{t.failed}</p>}
    {retryAllowed&&<button type="button" className="min-h-11 text-cinnabar-dark" data-testid="retry-receipt" disabled={pending} onClick={()=>{
      if(pendingFile.current)void upload(pendingFile.current.file);else if(allowRetry.current){pickerIntent.current="retry";fileInput.current?.click();}
    }}>{t.receiptRetry}</button>}
    <button type="button" className="min-h-11 text-cinnabar-dark" data-testid="check-receipt-status" disabled={pending} onClick={()=>{
      freshnessEpoch.current++;
      allowRetry.current=false;
      canRepeatPrepare.current=false;
      setRetryAllowed(false);
      setCopied(false);
      setView((old)=>old?.state==="payable"?{state:"unavailable",can_submit_receipt:true}:
        old?.state==="ready"&&prepareKey.current?{state:"unavailable"}:old);
      refresh((n)=>n+1);
    }}>{t.check}</button>
  </div>;
}

function knownPrepared(data:PaymentView):boolean {
  return data.state!=="ready"&&(data.state!=="unavailable"||data.can_submit_receipt===true);
}

function fresh(data:z.infer<typeof shape>,ref:string):z.infer<typeof shape>{
  if(data.state!=="payable")return data;
  if(data.orderRef!==ref)return {state:"unavailable"};
  return Date.parse(data.expiresAt)>Date.now()?data:{state:"unavailable",can_submit_receipt:true};
}

async function freshView(path:string,ref:string,fetcher:typeof fetch,signal:AbortSignal,receiptKey?:string){
  const result=await fetcher(path,{cache:"no-store",credentials:"same-origin",signal,...(receiptKey?{headers:{[OPERATION_KEY_HEADER]:receiptKey}}:{})});
  return result.ok?fresh(shape.parse(await result.json()),ref):{state:"unavailable" as const};
}
