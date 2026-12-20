import { useState } from "react";
import { Button } from "../../ui/Button";
import { CargoEvidenceField,CargoIssue,useCargoEvidenceAction } from "../carriers/CarrierReviewControls";

export function PickupReadinessControl({path,versions,changed}:{path:string;versions:{parcel_revision:number;order_revision:number};changed:()=>void}){
  const [open,setOpen]=useState(false),[mode,setMode]=useState<""|"phone_only"|"name_and_phone">(""),[checked,setChecked]=useState(false);
  const action=useCargoEvidenceAction(()=>{setOpen(false);changed();});
  if(!open)return <Button type="button" onClick={()=>setOpen(true)}>Олиб кетишга тайёрлигини қайд қилиш</Button>;
  return <form className="mt-3 space-y-2" data-admin-no-snapshot onSubmit={(event)=>{
    event.preventDefault();if(!action.file||!mode||!checked)return;
    void action.save(path,(ref)=>({expected_order_revision:versions.order_revision,expected_parcel_revision:versions.parcel_revision,
      evidence_ref:ref,id_mode:mode,confirmed_carrier_warehouse_ready_and_identification_reviewed:true}));
  }}>
    <p className="text-sm text-ink-secondary">Омбор ва олувчи маълумоти тасдиқланган буюртмадан олинади. Бу топшириш тасдиғи эмас. Карго QR талаб қилса, бу шаклни ишлатманг.</p>
    <fieldset className="grid gap-2" disabled={action.frozen}>
      <CargoEvidenceField label="Карго омборидан тайёрлик ва олиш тартиби ҳужжати" setFile={action.setFile}/>
      <label>Карго сўрайдиган маълумот
        <select required value={mode} onChange={(event)=>setMode(event.target.value as typeof mode)} className="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base">
          <option value="">Танланг</option><option value="phone_only">Телефон рақами</option><option value="name_and_phone">Исм ва телефон рақами</option>
        </select>
      </label>
      <label className="flex gap-2"><input type="checkbox" required checked={checked} onChange={(event)=>setChecked(event.target.checked)}/>Карго юкни беришга тайёр ва шу тартибни тасдиқлаган</label>
    </fieldset>
    <CargoIssue problem={action.problem}/>
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="primary" pending={action.pending}>{action.problem==="unknown"?"Қайта уриниш":"Тайёрлигини сақлаш"}</Button>
      <Button type="button" disabled={action.frozen} onClick={()=>setOpen(false)}>Бекор қилиш</Button>
    </div>
  </form>;
}
