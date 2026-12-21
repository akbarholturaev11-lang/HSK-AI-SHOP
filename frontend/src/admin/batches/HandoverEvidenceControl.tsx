import { useState } from "react";
import { Button } from "../../ui/Button";
import { CargoEvidenceField, CargoIssue, useCargoEvidenceAction } from "../carriers/CarrierReviewControls";

export function HandoverEvidenceControl({path,versions,reload}:{path:string;versions:{parcel_revision:number;release_revision:number};reload:()=>void}){
  const [open,setOpen]=useState(false),[time,setTime]=useState(""),[checked,setChecked]=useState(false);
  const [invalid,setInvalid]=useState(false);
  const op=useCargoEvidenceAction(()=>{setOpen(false);reload();});
  if(!open)return <Button type="button" onClick={()=>setOpen(true)}>Топширишни далил билан қайд қилиш</Button>;
  return <form data-admin-no-snapshot className="space-y-2" onSubmit={(event)=>{
    event.preventDefault();if(!checked||!op.file)return;
    const raw=time.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)?.[0];
    const instant=raw?new Date(`${raw}:00`.slice(0,19)+"+05:00"):null;
    if(!instant||!Number.isFinite(instant.getTime()))return setInvalid(true);
    setInvalid(false);
    void op.save(path,(proof)=>({expected_release_revision:versions.release_revision,expected_parcel_revision:versions.parcel_revision,
      evidence_ref:proof,occurred_at:instant.toISOString(),confirmed_physical_handover_to_authorized_recipient:true}));
  }}>
    <p className="text-sm text-ink-secondary">Фақат тўлиқ битта жўнатма. Бу харидорнинг қабул қилганини ёки тўловни тасдиқламайди.</p>
    <fieldset className="grid gap-2" disabled={op.frozen}>
      <CargoEvidenceField label="Топширилганини кўрсатувчи ҳужжат" setFile={op.setFile}/>
      <label>Топширилган вақт (Душанбе, UTC+05)<input required type="datetime-local" step={1} value={time} onChange={(e)=>setTime(e.target.value)}
        className="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base"/></label>
      <label className="flex gap-2"><input type="checkbox" required checked={checked} onChange={(e)=>setChecked(e.target.checked)}/>Юк ҳақиқатан ваколатли олувчига топширилган</label>
    </fieldset>
    {invalid&&<p role="alert">Топширилган вақтни текширинг.</p>}<CargoIssue problem={op.problem}/>
    <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" disabled={!op.file||!checked} pending={op.pending}>
      {op.problem==="unknown"?"Қайта уриниш":"Топширишни қайд қилиш"}</Button><Button type="button" disabled={op.frozen} onClick={()=>setOpen(false)}>Бекор қилиш</Button></div>
  </form>;
}
