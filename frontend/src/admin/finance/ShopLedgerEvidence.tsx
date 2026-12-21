import { useState } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const currency=z.enum(["TJS","CNY","USD"]);
const shape=z.object({currency,from:z.string(),to:z.string(),next_offset:z.number().nullable(),
  items:z.array(z.object({id:z.string(),category:z.string(),entry_kind:z.enum(["original","correction","reversal"]),
    accounting_effect:z.enum(["increase","decrease","informational"]),effective_at:z.string(),cash_movement:z.number(),
    proof_available:z.number(),amount_minor:z.number().int().nullable()}).strict()).max(25)}).strict();
const labels:Record<string,string>={
  cash:"Пул", customer_advance_liability:"Харидор аванси",agency_principal_liability:"Харидор маблағи",agency_principal_expense:"Харидор харажати",
  inventory:"Омбор",receivable:"Олиниши керак",recognized_revenue:"Тан олинган тушум",agency_fee_revenue:"Хизмат ҳақи",cogs:"Сотилган товар таннархи",
  seller_freight_expense:"Сотувчи етказиш харажати",operating_expense:"Иш харажати",refund_liability:"Қайтариш мажбурияти",
  supplier_recovery:"Етказиб берувчидан қайтиш",informational:"Маълумот",
};
const filters=["all","cash","liability","expense","adjustment"] as const;
const names=["Барчаси","Пул","Мажбурият","Харажат","Тузатиш"];
const time=new Intl.DateTimeFormat("uz-Cyrl-UZ",{timeZone:"Asia/Dushanbe",dateStyle:"medium",timeStyle:"short"});
export function ShopLedgerEvidence(){
  const [days,setDays]=useState("30"),[unit,setUnit]=useState("TJS"),[filter,setFilter]=useState<typeof filters[number]>("all"),[offset,setOffset]=useState(0);
  const state=useOwnerRead(`/api/v1/owner/finance/shop-ledger?days=${days}&currency=${unit}&filter=${filter}&offset=${offset}`,shape,7000);
  const data=state.status==="ready"?state.data:null;
  return <section className="min-w-0 rounded-2xl bg-paper-raised p-4" data-testid="shop-ledger-evidence" data-admin-no-snapshot>
    <h2 className="text-lg font-bold">Shop ҳисоб дафтари</h2>
    <p className="mt-2 text-sm text-ink-secondary">LakLak алоҳида. Тарихий тузатиш пул ҳаракати ёки янги тушум эмас.</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <label className="text-sm">Давр<select aria-label="Давр" className="ml-2 min-h-11 rounded-lg border border-divider px-2" value={days}
        onChange={(e)=>{setDays(e.target.value);setOffset(0);}}><option value="7">7 кун</option><option value="30">30 кун</option><option value="90">90 кун</option></select></label>
      <label className="text-sm">Валюта<select aria-label="Валюта" className="ml-2 min-h-11 rounded-lg border border-divider px-2" value={unit}
        onChange={(e)=>{setUnit(e.target.value);setOffset(0);}}>{currency.options.map(c=><option key={c}>{c}</option>)}</select></label>
    </div>
    <div role="group" aria-label="Ёзув тури" className="mt-3 flex gap-2 overflow-x-auto" data-admin-no-swipe>
      {filters.map((item,i)=><button type="button" key={item} aria-pressed={item===filter} className="min-h-11 shrink-0 rounded-lg border border-divider px-3"
        onClick={()=>{setFilter(item);setOffset(0);}}>{names[i]}</button>)}
    </div>
    {state.status!=="ready"?<OwnerReadMessage lang="tj" uzbek state={state} rows={2}/>:!data?.items.length?<p role="status" className="mt-3">Даврда ёзув йўқ.</p>:
      <ul className="mt-3 divide-y divide-divider">{data.items.map(x=><li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div><strong>{labels[x.category]??"Ҳисоб ёзуви"}</strong>
          <p className="text-sm">{x.entry_kind==="original"?x.cash_movement===1?"Ҳақиқий пул ҳаракати":"Ҳисоб ёзуви":x.entry_kind==="reversal"?"Бекорловчи ёзув":"Тузатувчи ёзув"}</p>
          <time className="text-xs text-ink-secondary" dateTime={x.effective_at}>{Number.isFinite(Date.parse(x.effective_at))?time.format(new Date(x.effective_at)):"—"}</time>
        </div>{x.amount_minor===null?<span className="text-sm">Далил текширилмоқда</span>:
          <strong className="tabular-nums">{(x.amount_minor/100).toFixed(2)} {data.currency}</strong>}
      </li>)}</ul>}
    <div className="mt-3 flex gap-2">
      {offset>0&&<Button onClick={()=>setOffset((n)=>Math.max(0,n-25))}>Олдинги</Button>}
      {data?.next_offset!=null&&<Button onClick={()=>setOffset(data.next_offset??0)}>Кейинги</Button>}
    </div>
  </section>;
}
