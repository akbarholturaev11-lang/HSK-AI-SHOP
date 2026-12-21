import { useCallback,useRef,useState,type FormEvent } from "react";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey,OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage,useOwnerRead } from "../OwnerReadSections";

const api="/api/v1/owner/finance/owner-work-time";
const count=z.number().int().nonnegative();
const shape=z.object({week_monday:z.string(),current_week:z.string(),version:count,worked_minutes:count.nullable(),
  hourly_value_tjs_minor:count.nullable(),time_cost_tjs_minor:count.nullable(),is_cash_expense:z.literal(false)}).strict();
type Record=z.infer<typeof shape>;
const field="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base";
export function OwnerWorkTime(){
  const [opened,setOpened]=useState(false);
  return <section className="mt-4 space-y-2 rounded-2xl bg-paper-raised p-4" data-admin-no-snapshot>
    {!opened?<Button type="button" onClick={()=>setOpened(true)}>Ҳафталик меҳнатни киритиш</Button>:<WorkTimePanel/>}
  </section>;
}
function WorkTimePanel(){
  const [week,setWeek]=useState<string|undefined>();
  const state=useOwnerRead(week?`${api}?week=${encodeURIComponent(week)}`:api,shape,7000);
  if(state.status!=="ready")return <OwnerReadMessage state={state} lang="tj" rows={2} uzbek/>;
  return <WorkTimeForm key={`${state.data.week_monday}:${state.data.version}`} data={state.data} updateWeek={setWeek} refresh={state.retry}/>;
}
function WorkTimeForm({data,updateWeek,refresh}:{data:Record;updateWeek:(week:string)=>void;refresh:()=>void}){
  const [hours,setHours]=useState(data.worked_minutes===null?"":String(Math.floor(data.worked_minutes/60)));
  const [minutes,setMinutes]=useState(data.worked_minutes===null?"0":String(data.worked_minutes%60));
  const [rate,setRate]=useState(data.hourly_value_tjs_minor===null?"":(data.hourly_value_tjs_minor/100).toFixed(2));
  const [date,chooseDate]=useState(data.week_monday);
  const [pending,setPending]=useState(false),[problem,setProblem]=useState<"input"|"conflict"|"unknown"|null>(null);
  const key=useRef(newOperationKey()),locked=useRef(false);
  const dirty=hours!==(data.worked_minutes===null?"":String(Math.floor(data.worked_minutes/60)))||
    minutes!==(data.worked_minutes===null?"0":String(data.worked_minutes%60))||
    rate!==(data.hourly_value_tjs_minor===null?"":(data.hourly_value_tjs_minor/100).toFixed(2));
  const allowLeave=useCallback(()=>!locked.current&&(!dirty||window.confirm("Меҳнат вақти сақланмаган. Чиқасизми?")),[dirty]);
  useAdminLeaveGuard(dirty||pending,allowLeave);
  function change(next:string,set:(v:string)=>void){key.current=newOperationKey();set(next);}
  async function save(e:FormEvent){
    e.preventDefault();if(locked.current)return;
    const val=rate.trim().replace(",",".");
    const split=/^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(val);
    const elapsed=Number(hours)*60+Number(minutes);
    const minor=val===""?null:split?100*Number(split[1])+Number((split[2]??"").padEnd(2,"0")):NaN;
    if(hours===""||!/^\d+$/.test(hours)||!/^\d+$/.test(minutes)||Number(minutes)>59||!Number.isSafeInteger(elapsed)||elapsed>10080||
      (minor!==null&&(!Number.isSafeInteger(minor)||minor>100_000_000))){setProblem("input");return;}
    locked.current=true;setPending(true);setProblem(null);
    try{
      const r=await fetch(api,{method:"POST",cache:"no-store",credentials:"same-origin",headers:{
        "Content-Type":"application/json",[OPERATION_KEY_HEADER]:key.current,
      },body:JSON.stringify({week_monday:data.week_monday,expected_version:data.version,worked_minutes:elapsed,hourly_value_tjs_minor:minor})});
      if(r.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if(r.status===409){setProblem("conflict");return;}
      if(r.status>=500)throw new Error("unconfirmed work time");
      if(!r.ok){setProblem("input");return;}
      shape.parse(await r.json());
      refresh();
    }catch{setProblem("unknown");}
    finally{locked.current=false;setPending(false);}
  }
  return <>
    <h2 className="text-lg font-bold">Ҳафталик меҳнат</h2>
    <p className="text-sm text-ink-secondary">Ҳақиқий иш вақти. Бу пул чиқими ёки ҳисоб дафтари ёзуви эмас.</p>
    <div className="flex flex-wrap items-end gap-2">
      <label>Ҳафта боши (душанба)<input type="date" max={data.current_week} value={date} className={field} disabled={pending||problem==="unknown"}
        onChange={(e)=>chooseDate(e.target.value)}/></label>
      <Button type="button" disabled={date===data.week_monday||pending||problem==="unknown"} onClick={()=>{
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>data.current_week||new Date(date+"T00:00:00Z").getUTCDay()!==1){setProblem("input");return;}
        if(allowLeave())updateWeek(date);
      }}>Ҳафтани очиш</Button>
    </div>
    <form className="space-y-2" onSubmit={(e)=>void save(e)}>
      <fieldset className="grid max-w-lg gap-2 sm:grid-cols-3" disabled={pending||problem==="unknown"}>
        <label>Соат<input type="number" inputMode="numeric" min={0} max={168} step={1} required className={field} value={hours}
          onChange={(e)=>change(e.target.value,setHours)}/></label>
        <label>Дақиқа<input type="number" inputMode="numeric" min={0} max={59} step={1} required className={field} value={minutes}
          onChange={(e)=>change(e.target.value,setMinutes)}/></label>
        <label>Соатлик қиймат (сомони)<input className={field} inputMode="decimal" placeholder="Ихтиёрий" value={rate}
          onChange={(e)=>change(e.target.value,setRate)}/></label>
      </fieldset>
      {problem&&<p role="alert">{problem==="conflict"?"Бошқа версия сақланган. Охиргисини очинг.":problem==="unknown"?
        "Натижа тасдиқланмади. Ўша маълумотни қайта юборинг.":"Сана, вақт ёки қийматни текширинг."}</p>}
      <Button type="submit" variant="primary" pending={pending}>{problem==="unknown"?"Қайта уриниш":"Меҳнат вақтини сақлаш"}</Button>
      {problem==="conflict"&&<Button type="button" onClick={refresh}>Охирги версияни очиш</Button>}
    </form>
    <p className="text-sm" role="status">Меҳнат қиймати: <strong>{data.time_cost_tjs_minor===null?"—":`${(data.time_cost_tjs_minor/100).toFixed(2)} TJS`}</strong></p>
  </>;
}
