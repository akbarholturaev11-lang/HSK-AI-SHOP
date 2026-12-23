import { useEffect, useRef, useState } from "react";
import { OPERATION_KEY_HEADER, reviewedDeliveryActionSchema } from "@hsk-ai-shop/shared";

// Shared write path for customer choices and explicit operator evidence.
// A lost reply is ambiguous; re-read the same record, never auto-submit.
// The unchanged explicit retry keeps its previous idempotency key.
export function useReviewedDeliveryWrite(path: string, reload: () => void) {
  const [state,setState]=useState<"idle"|"busy"|"unconfirmed">("idle");
  const active=useRef<AbortController|null>(null);
  const operation=useRef<{payload:string; key:string}|null>(null);
  useEffect(()=>()=>{
    const controller=active.current;
    active.current=null;
    controller?.abort();
    operation.current=null;
  },[path]);
  async function save(value:unknown){
    if(active.current)return false;
    const payload=JSON.stringify(value);
    if(operation.current?.payload!==payload)operation.current={payload,key:crypto.randomUUID()};
    const controller=new AbortController();active.current=controller;
    const timer=setTimeout(()=>controller.abort(),12_000);
    setState("busy");
    try{
      const response=await fetch(path,{method:"POST",credentials:"same-origin",cache:"no-store",signal:controller.signal,
        headers:{"Content-Type":"application/json",[OPERATION_KEY_HEADER]:operation.current.key},body:payload});
      if(!response.ok || !reviewedDeliveryActionSchema.safeParse(await response.json()).success || controller.signal.aborted)
        throw new Error("delivery_write_unconfirmed");
      operation.current=null;
      setState("idle");
      return true;
    }catch{
      if(active.current===controller)setState("unconfirmed");
      return false;
    }finally{
      clearTimeout(timer);
      if(active.current===controller){active.current=null;reload();}
    }
  }
  return {state,save};
}
