import { useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
const count=z.number().int().nonnegative();
const reply=z.object({report:z.object({period_key:z.string(),grain:z.enum(["daily","weekly","monthly"]),completeness:z.enum(["complete","partial","unknown"]),generated_at:z.string(),
  sales:z.object({verifiedSalesCount:count,fundsReceivedCount:count,refundedCount:count,netContributionTjsMinor:z.number().int().nullable()})})});
export function BuildOperationsReport({changed}:{changed:()=>void}){
  const [grain,setGrain]=useState<"daily"|"weekly"|"monthly">("daily");
  const [date,setDate]=useState(""),[pending,setPending]=useState(false),[error,setError]=useState(false);
  const [result,setResult]=useState<z.infer<typeof reply>["report"]|null>(null);
  const lock=useRef(false);
  async function build(){
    if(!date||lock.current)return;
    lock.current=true;setPending(true);setError(false);setResult(null);
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);
    try{
      const r=await fetch("/api/v1/owner/reports/generate-reviewed",{method:"POST",credentials:"same-origin",cache:"no-store",signal:abort.signal,
        body:JSON.stringify({grain,date}),headers:{"Content-Type":"application/json"}});
      if(r.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if(!r.ok)throw new Error("report_unavailable");
      setResult(reply.parse(await r.json()).report);changed();
    }catch{setError(true);}
    finally{clearTimeout(timer);lock.current=false;setPending(false);}
  }
  return <form className="mx-2 mt-3 space-y-3" data-admin-no-snapshot onSubmit={(e)=>{e.preventDefault();void build();}}>
    <div className="flex flex-wrap items-end gap-3">
      <label>Ҳисобот тури<select className="mt-1 block min-h-11 rounded-lg border border-divider bg-paper px-3" value={grain} disabled={pending}
        onChange={(e)=>{setGrain(e.target.value as typeof grain);setResult(null);}}>
        <option value="daily">Кунлик</option><option value="weekly">Ҳафталик</option><option value="monthly">Ойлик</option>
      </select></label>
      <label>Даврдаги сана (Душанбе)<input type="date" required className="mt-1 block min-h-11 rounded-lg border border-divider bg-paper px-3"
        value={date} onChange={(e)=>{setDate(e.target.value);setResult(null);}} disabled={pending}/></label>
      <Button type="submit" pending={pending} disabled={!date}>Ҳисобот тайёрлаш</Button>
    </div>
    <p className="text-sm text-ink-secondary">Фақат тугаган давр. Telegram’га хабар юборилмайди.</p>
    {error&&<p role="alert">Ҳисобот тайёрланмади. Тугаган даврни танлаб, қайта урининг.</p>}
    {result&&<dl role="status" className="grid grid-cols-2 gap-2 rounded-lg bg-paper p-3 text-sm">
      <dt>Давр боши</dt><dd>{result.period_key}</dd>
      <dt>Тасдиқланган сотув</dt><dd>{result.sales.verifiedSalesCount}</dd>
      <dt>Тушум қайдлари</dt><dd>{result.sales.fundsReceivedCount}</dd>
      <dt>Қайтаришлар</dt><dd>{result.sales.refundedCount}</dd>
      <dt>Соф натижа</dt><dd>{result.sales.netContributionTjsMinor===null?"Тўлиқ маълумот йўқ":`${(result.sales.netContributionTjsMinor/100).toFixed(2)} TJS`}</dd>
    </dl>}
  </form>;
}
