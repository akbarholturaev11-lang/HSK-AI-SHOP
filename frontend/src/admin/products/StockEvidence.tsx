import { CargoEvidenceField, CargoIssue, useCargoEvidenceAction } from "../carriers/CarrierReviewControls";
import { KitPackingAndReplenishment } from "./KitPackingAndReplenishment";
import { StockIntake } from "./StockIntake";
import { useState } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import type { Lang } from "../access/copy";

const quantity = z.number().int().nonnegative();
const kind = z.enum(["intake", "reserve", "release_reserve", "consume", "return_restore", "freeze"]);
const location = z.enum(["dushanbe_warehouse", "china_warehouse", "in_transit", "laklak_warehouse"]);
const candidate=z.object({id:z.string(),revision:z.number().int().positive(),quantity:z.number().int().positive()}).strict();
const ledger = z.object({freeze_candidates:z.array(candidate).max(20).optional(), counts: z.object({
  lots: quantity, unsupported_lots: quantity, sellable: quantity.nullable(),
  reserved: quantity.nullable(), inbound: quantity.nullable(), damaged: quantity.nullable(), disputed_frozen: quantity.nullable().optional(),
}), movements: z.array(z.object({ kind, qty: quantity, source_path: z.enum(["automatic", "manual_owner", "a02_4"]),
  occurred_at: z.string(), location })).max(20), more: z.boolean() });
const movement = {
  intake: "Кирим", reserve: "Банд қилинди", release_reserve: "Банддан чиқарилди", consume: "Чиқим",
  return_restore: "Қолдиққа қайтарилди", freeze: "Музлатилди",
} as const;
const place = { dushanbe_warehouse: "Душанбе омбори", china_warehouse: "Хитой омбори", in_transit: "Йўлда", laklak_warehouse: "LakLak омбори" } as const;

export function StockEvidence({ lang, sku }: { lang: Lang; sku: string }) {
  const [open, setOpen] = useState(false);
  return <section className="mt-4 space-y-2">
    <Button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>Қолдиқ ҳаракати</Button>
    {open && <ExactStockEvidence lang={lang} sku={sku} />}
  </section>;
}

function ExactStockEvidence({ lang, sku }: { lang: Lang; sku: string }) {
  const state = useOwnerRead(`/api/v1/owner/skus/${encodeURIComponent(sku)}/stock-ledger`, ledger, 8_000);
  if (state.status !== "ready") return <OwnerReadMessage state={state} lang={lang} rows={2} uzbek />;
  const { counts, movements, more } = state.data;
  const countsShown = [["Сотишга яроқли", counts.sellable], ["Банд қилинган", counts.reserved],
    ["Йўлда", counts.inbound], ["Шикастланган", counts.damaged], ["Музлатилган", counts.disputed_frozen ?? null]] as const;
  return <div className="space-y-3 rounded-xl border border-divider p-4" data-testid="exact-sku-stock-ledger" data-private-evidence>
    <StockIntake sku={sku} changed={state.retry}/>
    {state.data.freeze_candidates?.length?<StockFreeze sku={sku} candidates={state.data.freeze_candidates} refresh={state.retry}/>:null}
    {counts.lots === 0 ? <p role="status">Бу товар турига омбор партияси қайд этилмаган.</p> : <dl className="grid grid-cols-2 gap-2 text-sm">
      {countsShown.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{counts.unsupported_lots === counts.lots ? "—" : value ?? "—"}</dd></div>)}
    </dl>}
    {counts.unsupported_lots > 0 && <p className="text-sm">Ҳужжати тасдиқланмаган партиялар қолдиқ жамига киритилмади.</p>}
    <ol className="divide-y divide-divider text-sm">
      {movements.map((entry, index) => <li key={index} className="flex flex-wrap justify-between gap-2 py-2">
        <span>{movement[entry.kind]} · {place[entry.location]}</span>
        <strong>{entry.qty} дона</strong>
      </li>)}
    </ol>
    {more && <p className="text-sm">Энг сўнгги 20 та ҳаракат кўрсатилди.</p>}
    <KitPackingAndReplenishment lang={lang} sku={sku} onChanged={state.retry} />
  </div>;
}


function StockFreeze({sku,candidates,refresh}:{sku:string;candidates:z.infer<typeof candidate>[];refresh:()=>void}){
  const [show,setShow]=useState(false),[target,setTarget]=useState(""),[confirmed,setConfirmed]=useState(false);
  const [saved,setSaved]=useState(false);
  const op=useCargoEvidenceAction(()=>{setShow(false);setSaved(true);refresh();});
  const lot=candidates.find(x=>x.id===target);
  if(!show)return <div><Button type="button" onClick={()=>{setSaved(false);setShow(true);}}>Низоли партияни музлатиш</Button>
    {saved&&<p role="status">Янги банд қилиш тўхтатилди.</p>}</div>;
  return <form data-admin-no-snapshot className="space-y-2" onSubmit={(e)=>{
    e.preventDefault();if(!confirmed||!lot)return;
    void op.save(`/api/v1/owner/skus/${encodeURIComponent(sku)}/stock-ledger/${encodeURIComponent(lot.id)}/freeze`,(ref)=>({
      expected_revision:lot.revision,evidence_ref:ref,confirmed_disputed_custody:true,
    }));
  }}>
    <p className="text-sm">Янги банд қилиш тўхтайди. Олдинги буюртма ва пулга тегилмайди.</p>
    <fieldset disabled={op.frozen} className="grid gap-2">
      <label>Партия<select required aria-label="Партия" className="ml-2 min-h-11 rounded-lg border border-divider" value={target} onChange={(e)=>setTarget(e.target.value)}>
        <option value="">Танланг</option>{candidates.map(x=><option value={x.id} key={x.id}>{x.id.slice(-7)} · {x.quantity} дона</option>)}</select></label>
      <CargoEvidenceField label="Низо ёки сақлаш далили" setFile={op.setFile}/>
      <label className="flex gap-2"><input type="checkbox" required checked={confirmed} onChange={(e)=>setConfirmed(e.target.checked)}/>Шу партияни текширдим</label>
    </fieldset><CargoIssue problem={op.problem}/>
    <div className="flex gap-2"><Button type="submit" pending={op.pending} disabled={!lot||!confirmed||!op.file}>
      {op.problem==="unknown"?"Қайта уриниш":"Партияни музлатиш"}</Button>
      <Button type="button" disabled={op.frozen} onClick={()=>setShow(false)}>Бекор қилиш</Button></div>
  </form>;
}
