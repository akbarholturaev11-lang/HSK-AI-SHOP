import { useCallback, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { ApiError, newOperationKey, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import type { ReceivingMethodItem } from "./A065ReceivingMethods";

const policyEnvelope = z.object({ policy: z.object({ version:z.number().int().positive(), seller_legal_name:z.string(), valid_until:z.string().datetime() }).nullable() }).strict();
const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

export function ReceivingMethodControls({ method, client, changed }: { method:ReceivingMethodItem; client:AccessClient; changed:()=>void }) {
  const [open,setOpen] = useState(false);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState(false);
  const lock = useRef(false);
  if (method.active) return <div className="flex flex-wrap items-center gap-2" data-admin-no-snapshot>
    <Button type="button" pending={pending} onClick={() => void disable()}>Фаолликни тўхтатиш</Button>
    {error && <p role="alert">Фаоллик тўхтатилгани тасдиқланмади.</p>}
  </div>;
  async function disable() {
    if (lock.current) return;
    lock.current = true; setPending(true); setError(false);
    try { await client.changeReceivingMethod(method.id,{state:"inactive",expected_revision:method.revision}); changed(); }
    catch { setError(true); }
    finally { lock.current = false; setPending(false); }
  }
  return open ? <Approval key={method.revision} method={method} client={client} close={() => setOpen(false)} changed={changed} />
    : <Button type="button" onClick={() => setOpen(true)}>Банк далилини текшириш</Button>;
}

function Approval({ method, client, close, changed }: { method:ReceivingMethodItem; client:AccessClient; close:()=>void; changed:()=>void }) {
  const read = useOwnerRead("/api/v1/owner/receiving-methods/activation-policy",policyEnvelope,8_000);
  const [file,setFile] = useState<File|null>(null);
  const [valid,setValid] = useState("");
  const [reviewed,setReviewed] = useState(false);
  const [merchant,setMerchant] = useState(false);
  const [pending,setPending] = useState(false);
  const [notice,setNotice] = useState<"invalid"|"blocked"|"unknown"|null>(null);
  const lock = useRef(false);
  const saved = useRef<{file:File;key:string;ref:string|null}|null>(null);
  const dirty = Boolean(file || valid || reviewed || merchant);
  const leave = useCallback(() => !lock.current && (!dirty || window.confirm(notice === "unknown" ?
    "Тасдиқ натижаси аниқ эмас. Қайта уринишни ташлаб чиқасизми?" : "Далилни сақламасдан чиқасизми?")),[dirty,notice]);
  useAdminLeaveGuard(dirty || pending,leave);
  const policy = read.status === "ready" ? read.data.policy : null;
  const frozen = pending || notice === "unknown";
  async function submit(event:FormEvent){
    event.preventDefault();
    if (lock.current || !file || !policy || !reviewed || !merchant) return;
    const date = new Date(valid);
    if (file.size > 10*1024*1024 || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now() || date.getTime() > Date.parse(policy.valid_until)) {
      return setNotice("invalid");
    }
    lock.current=true; setPending(true); setNotice(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),18000);
    try {
      if (saved.current?.file !== file) saved.current={file,key:newOperationKey(),ref:null};
      if (!saved.current.ref) {
        const response=await fetch("/api/v1/owner/evidence?kind=supplier_document",{method:"POST",credentials:"same-origin", cache:"no-store",
          signal:controller.signal,body:file,headers:{"Content-Type":file.type,[OPERATION_KEY_HEADER]:saved.current.key}});
        if(response.status===401)window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if(response.status>=500)throw new Error("unknown");
        if(!response.ok)return setNotice("invalid");
        saved.current.ref=evidenceRecordSchema.parse(await response.json()).id;
      }
      clearTimeout(timer);
      await client.changeReceivingMethod(method.id,{state:"active",expected_revision:method.revision,policy_version:policy.version,
        bank_authorization_ref:saved.current.ref,authorization_valid_until: date.toISOString(), checked_exact_bank_and_account:true,
        approved_for_commercial_receipts:true});
      changed();
    } catch(err) {
      setNotice(err instanceof ApiError && !["network","bad_response"].includes(err.code) && err.status < 500 ? "blocked":"unknown");
    } finally { clearTimeout(timer); lock.current=false; setPending(false); }
  }
  return <div className="w-full space-y-2" data-testid="owner-receiving-activation" data-admin-no-snapshot>
    {read.status !== "ready" ? <OwnerReadMessage state={read} lang="tj" rows={1} uzbek /> : !policy ?
      <p>Сотувчининг тасдиқланган ҳужжати ва шартлари йўқ.</p> :
      <form onSubmit={(event) => void submit(event)} className="space-y-2">
        <p className="text-sm text-ink-secondary">Сотувчи: {policy.seller_legal_name}. Тасдиқ фақат янги тўловлар учун; ҳеч қандай пул ўтказилмайди.</p>
        <fieldset className="space-y-2" disabled={frozen}>
          <label className="block text-sm">Банкнинг савдо учун рухсат ҳужжати<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" required className={field}
            onChange={(e) => {setFile(e.target.files?.[0] ?? null);setNotice(null);}} /></label>
          <label className="block text-sm">Ҳужжат амал қиладиган муддат<input type="datetime-local" required className={field} value={valid} onChange={(e) => setValid(e.target.value)} /></label>
          <label className="flex gap-2 text-sm"><input type="checkbox" required checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />Банк, олувчи ва ҳисоб рақамини ҳужжат билан солиштирдим</label>
          <label className="flex gap-2 text-sm"><input type="checkbox" required checked={merchant} onChange={(e) => setMerchant(e.target.checked)} />Банк ушбу ҳисобга савдо тўловларини қабул қилишга рухсат берган</label>
        </fieldset>
        {notice && <p role="alert">{notice === "unknown" ? "Тасдиқ натижаси аниқ эмас. Ўша маълумот билан қайта урининг." :
          notice === "invalid" ? "Файл ёки ҳужжат муддатини текширинг." : "Банк ёки сотувчи далили мос келмади."}</p>}
        <Button type="submit" variant="primary" pending={pending} disabled={!file || !valid || !reviewed || !merchant}>
          {notice === "unknown" ? "Қайта уриниш" : "Қурилмада тасдиқлаш ва ёқиш"}</Button>
      </form>}
    <Button type="button" disabled={frozen} onClick={() => {if (leave()) close();}}>Бекор қилиш</Button>
  </div>;
}
