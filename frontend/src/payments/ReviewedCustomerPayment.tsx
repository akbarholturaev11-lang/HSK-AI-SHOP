import { useEffect, useRef, useState, type ReactNode } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../account/customerRead";
import { formatTjs, type Lang } from "../locales";
import { CheckoutLoading } from "../inquiry/CheckoutFrame";
import { Button } from "../ui";
import { formatDushanbeTime } from "../locales/dushanbe-time";
import { C07ManualPayment } from "./C07ManualPayment";
import { PaymentState } from "./PaymentParts";
import { classifyReceiptRead, readPrepareCheckpoint, readReceiptCheckpoint, savePrepareCheckpoint, saveReceiptCheckpoint, type ReceiptCheckpoint } from "./receiptRecovery";

export const reviewedPaymentSchema = z.discriminatedUnion("state",[
  z.object({state:z.literal("ready")}).strict(),z.object({state:z.literal("unavailable"),can_submit_receipt:z.boolean().optional()}).strict(),
  z.object({state:z.literal("review"),can_submit_receipt:z.boolean(),receipt_operation_recorded:z.boolean().optional(),
    partial:z.object({received_minor:z.number().int().positive(),remaining_minor:z.number().int().positive(),receipt_waits:z.boolean(),
      pay_to:z.object({bank_name:z.string(),recipient_name:z.string(),account_or_card:z.string(),receiving_version:z.number().int().positive(),expires_at:z.string().datetime()}).strict().nullable()}).strict().optional(),
    // The last receipt was refused and no newer one waits: why, in both languages.
    refused:z.object({tj:z.string(),ru:z.string()}).strict().optional()}).strict(),
  z.object({state:z.literal("verified"),can_submit_receipt:z.literal(false),receipt_operation_recorded:z.boolean().optional()}).strict(),
  z.object({state:z.literal("refunded"),can_submit_receipt:z.literal(false)}).strict(),
  z.object({state:z.literal("payable"),orderRef:z.string(),bankName:z.string(),recipientName:z.string(),accountOrCard:z.string(),
    exactAmountTjsMinor:z.number().int().positive(),currency:z.literal("TJS"),expiresAt:z.string().datetime(),receiving_version:z.number().int().positive(),can_submit_receipt:z.boolean()}).strict(),
]);
const resubmit = z.object({state:z.literal("review")}).strict();
const shape = reviewedPaymentSchema;
type PaymentView = z.infer<typeof shape>;
const langCopy = {
  tj:{ accepted:"Шартҳо қабул шуданд",none:"Реквизитҳо ҳанӯз тайёр нестанд. Пул нафиристед.", prepare:"Ба пардохт",wait:"Боргирӣ…",check:"Аз нав санҷидан",
    failed:"Натиҷа маълум нест. Аз нав санҷед.", receiptRetry:"Ҳамон расидро дубора фиристед", noRepeat:"Пардохтро такрор накунед.",unconfirmed:"Расид ҳанӯз сабт нашудааст",refunded:"Маблағ баргардонида шуд",
    another:"Расиди дигар фиристед",heldTitle:"Маблағи шумо маҳфуз аст" },
  ru:{ accepted:"Условия приняты",none:"Реквизиты ещё не готовы. Не переводите деньги.", prepare:"Перейти к оплате",wait:"Загрузка…",check:"Проверить снова",
    failed:"Результат неизвестен. Проверьте снова.", receiptRetry:"Отправить тот же чек снова", noRepeat:"Не повторяйте платёж.",unconfirmed:"Чек ещё не сохранён",refunded:"Деньги возвращены",
    another:"Отправить другой чек",heldTitle:"Ваши деньги в сохранности" },
} as const;
// A part of the sum has come (PLAN S08.02b): only the rest is asked for.
const partCopy={
  tj:(got:string,all:string)=>`Гирифта шуд ${got} аз ${all}`,
  ru:(got:string,all:string)=>`Получено ${got} из ${all}`,
} as const;
export function PaymentPart({lang,received,remaining}:{lang:Lang;received:number;remaining:number}) {
  const all=received+remaining;
  return <div className="mx-auto mt-4 max-w-[300px]" data-testid="payment-part">
    <div className="h-2 overflow-hidden rounded-full bg-divider" aria-hidden="true"><div className="h-full rounded-full bg-jade-ink" style={{width:`${Math.round(received/all*100)}%`}}/></div>
    <p role="status" className="mt-2 text-sm font-medium text-jade-ink">{partCopy[lang](formatTjs(received),formatTjs(all))}</p>
  </div>;
}

export function ReviewedCustomerPayment({orderRef,lang,fetcher,support}:{orderRef:string;lang:Lang;fetcher:typeof fetch;support?:ReactNode}) {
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
  const expiresAt=view?.state==="payable"?view.expiresAt:view?.state==="review"?view.partial?.pay_to?.expires_at??null:null;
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
  const part=view?.state==="review"&&checkpoint?.mode!=="pending"?view.partial:undefined;
  const restTo=part?.pay_to&&Date.parse(part.pay_to.expires_at)>Date.now()?part.pay_to:null;
  async function copyAccount(expectedAccount:string){
    if(inFlight.current||(receiptCheckpoint.current&&!restTo)||document.visibilityState==="hidden")return;
    const expected=freshnessEpoch.current;
    async function checked(){
      const data=await withCustomerReadDeadline(new AbortController().signal,(signal)=>freshView(path,orderRef,fetcher,signal));
      if(expected!==freshnessEpoch.current||document.visibilityState==="hidden")throw new Error("view_changed");
      setView(data);
      const to=data.state==="payable"?{account:data.accountOrCard,until:data.expiresAt}:
        data.state==="review"&&data.partial?.pay_to?{account:data.partial.pay_to.account_or_card,until:data.partial.pay_to.expires_at}:null;
      if(!to||to.account!==expectedAccount||Date.parse(to.until)<=Date.now())throw new Error("not_payable");
      return to.account;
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
  // The terms were accepted one screen earlier, so the payment opens by itself
  // (C06.1 leads to C07.1). A button is left only for a second try after a lost answer.
  const opensItself=view?.state==="ready"&&!prepareOperation&&!checkpoint;
  useEffect(()=>{if(opensItself)void prepare();});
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
  if(opensItself||!checkpoint&&(prepareOperation?pending:!view))return <CheckoutLoading label={t.wait}/>;
  const refused=view?.state==="review"&&!receiptUnconfirmed?view.refused:undefined;
  const held=Boolean(part&&!restTo&&!part.receipt_waits&&!refused);
  const settled=view?.state==="verified"||view?.state==="refunded";
  const another=()=>{if(inFlight.current)return;pickerIntent.current="another";fileInput.current?.click();};
  const progress=part&&<PaymentPart lang={lang} received={part.received_minor} remaining={part.remaining_minor}/>;
  const quiet="min-h-11 px-3 text-sm font-medium text-cinnabar-dark disabled:opacity-60";
  return <div className="space-y-6 pb-8" data-testid="reviewed-customer-payment">
    {receiptUnconfirmed?<PaymentState mark="clock" title={t.unconfirmed} text={t.noRepeat} testId="receipt-result-unknown"/>
      :view?.state==="refunded"?<PaymentState mark="back" tone="jade" title={t.refunded}/>
      :view?.state==="ready"?<>
        <PaymentState mark="check" tone="jade" title={t.accepted}/>
        <Button variant="primary" pending={pending} onClick={()=>void prepare()} data-testid="prepare-payment" className="w-full rounded-xl text-base font-semibold">{t.prepare}</Button></>
      :!view||view.state==="unavailable"&&!hasReceiptControl?<PaymentState mark={prepareUnconfirmed?"clock":"check"} tone={prepareUnconfirmed?"gold":"jade"} title={t.accepted} text={prepareUnconfirmed||alert?undefined:t.none}/>
      :<>
        {held&&<div className="text-center"><PaymentState mark="check" tone="jade" title={t.heldTitle}/>{progress}</div>}
        <C07ManualPayment locale={lang} orderRef={orderRef} orderId={orderRef} pending={pending} progress={held?undefined:progress}
          instruction={payable?{receivingMethodId:"verified",receivingRevision:payable.receiving_version,methodLabel:payable.bankName,recipientName:payable.recipientName,
            accountMasked:payable.accountOrCard,referenceCode:orderRef,amountDueTjsMinor:payable.exactAmountTjsMinor,currency:"TJS",
            expiresAt:formatDushanbeTime(payable.expiresAt,lang)}:part&&restTo?{receivingMethodId:"verified",receivingRevision:restTo.receiving_version,methodLabel:restTo.bank_name,
            recipientName:restTo.recipient_name,accountMasked:restTo.account_or_card,referenceCode:orderRef,amountDueTjsMinor:part.remaining_minor,currency:"TJS",
            expiresAt:formatDushanbeTime(restTo.expires_at,lang)}:null} p4GateAvailable={Boolean(payable||restTo)}
          uploadedReceiptStatus={view.state==="verified"?"matched":refused?"rejected":view.state==="review"&&(!part||part.receipt_waits)?"pending_review":"none"} refusedText={refused?.[lang]}
          allowExistingReceipt={hasReceiptControl||Boolean(refused)} showUnavailableGate={view.state!=="review"&&view.state!=="verified"}
          accountCopied={copied} onCopyAccount={()=>void copyAccount(payable?payable.accountOrCard:restTo?.account_or_card??"")}
          onUploadReceipt={hasReceiptControl?()=>{if(!inFlight.current)fileInput.current?.click();}:another}/>
        {canUploadAnother&&!restTo&&!refused&&<Button data-testid="upload-another-receipt" disabled={pending} onClick={another} className="w-full rounded-xl text-base">{t.another}</Button>}
      </>}
    {(hasReceiptControl||canUploadAnother||checkpoint?.mode==="pending")&&<input ref={fileInput} className="hidden" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"
      onChange={(event)=>{
        const file=event.target.files?.[0],intent=pickerIntent.current;
        pickerIntent.current=null;event.target.value="";
        if(file&&(intent||hasReceiptControl))void upload(file,intent==="another");
      }}/>}
    {(alert||prepareUnconfirmed)&&<p role="alert" data-testid="prepare-payment-unknown" className="rounded-md bg-gold-soft px-4 py-3 text-center text-sm text-gold-ink">{t.failed}</p>}
    {retryAllowed&&<Button variant="primary" data-testid="retry-receipt" pending={pending} className="w-full rounded-xl text-base font-semibold" onClick={()=>{
      if(pendingFile.current)void upload(pendingFile.current.file);else if(allowRetry.current){pickerIntent.current="retry";fileInput.current?.click();}
    }}>{t.receiptRetry}</Button>}
    <div className="flex flex-wrap items-center justify-center gap-x-4">
      {!settled&&<button type="button" className={quiet} data-testid="check-receipt-status" disabled={pending} onClick={()=>{
        freshnessEpoch.current++;
        allowRetry.current=false;
        canRepeatPrepare.current=false;
        setRetryAllowed(false);
        setCopied(false);
        setView((old)=>old?.state==="payable"?{state:"unavailable",can_submit_receipt:true}:
          old?.state==="ready"&&prepareKey.current?{state:"unavailable"}:old);
        refresh((n)=>n+1);
      }}>{t.check}</button>}
      {support}
    </div>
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
