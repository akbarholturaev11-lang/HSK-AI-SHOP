import { useCallback, useRef, useState } from "react";
import { ownerResolveVariantRequestSchema, type OwnerResolveVariantRequest, type OwnerResolveVariantResponse } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { ApiError } from "../access/api";
import { requestAdminLeave, useAdminLeaveGuard } from "../navigation/leave";

const fields = { color: "Ранг", size: "Ўлчам", model: "Модель", edition: "Нашр" } as const;

export function VariantEditor({ resolve, operationKey, done, cancel }: {
  resolve: (body: OwnerResolveVariantRequest, key: string) => Promise<OwnerResolveVariantResponse>;
  operationKey: () => string;
  done: (result: OwnerResolveVariantResponse) => void;
  cancel: () => void;
}) {
  const [form, setForm] = useState({ pack: "", color: "", size: "", model: "", edition: "", barcode: "" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const submitting = useRef(false);
  const last = useRef<{ serialized: string; key: string } | null>(null);
  const dirty = Object.values(form).some(Boolean);
  const allowLeave = useCallback(() => {
    if (submitting.current) {
      setNote("Сақлаш тугамади. Шу ерда кутинг.");
      return false;
    }
    return !dirty || window.confirm(uncertain ? "Сақлаш натижаси ноаниқ. Қайта уринишни ташлаб чиқасизми?" : "Тўлдирилган маълумотни сақламай чиқасизми?");
  }, [dirty, uncertain]);
  useAdminLeaveGuard(dirty || busy || uncertain, allowLeave);
  function change(field: keyof typeof form, value: string) {
    if (uncertain) return;
    setForm((old) => ({ ...old, [field]: value }));
    setNote("");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    const attributes = Object.fromEntries(Object.keys(fields).flatMap((k) => {
      const value = form[k as keyof typeof fields].trim();
      return value ? [[k, value]] : [];
    }));
    const data = ownerResolveVariantRequestSchema.safeParse({
      pack_qty: form.pack === "" ? undefined : Number(form.pack),
      attributes, ...(form.barcode.trim() ? { barcode: form.barcode.trim() } : {}),
    });
    if (!data.success) { setNote("Тўплам миқдори ва штрихкодни текширинг."); return; }
    const serialized = JSON.stringify(data.data);
    if (uncertain && last.current?.serialized !== serialized) { setNote("Аввал шу маълумот билан қайта урининг."); return; }
    if (last.current?.serialized !== serialized) last.current = { serialized, key: operationKey() };
    submitting.current = true;
    setBusy(true);
    setNote("");
    try {
      done(await resolve(data.data, last.current.key));
    } catch (e) {
      const error = e instanceof ApiError ? e : null;
      const ambiguous = error === null || error.status === 0 || error.status >= 500 || error.code === "bad_response";
      setUncertain((was) => error?.code === "state_conflict" || error?.code === "operation_key_reused" ? false : was || ambiguous);
      setNote(error?.code === "state_conflict" ? "Шу ўлчам ёки штрихкод бўйича номувофиқлик бор. Мавжуд турларни текширинг."
        : error?.code === "invalid_request" ? "Киритилган маълумотни текширинг." : ambiguous
          ? "Сақлаш тасдиқланмади. Шу маълумот билан қайта урининг." : "Товар турини сақлаб бўлмади.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const input = "block min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base";
  return <form className="mt-4 space-y-3 rounded-xl bg-card-surface p-4" onSubmit={save} data-admin-no-snapshot data-testid="owner-variant-form">
    <h3 className="font-semibold">Янги товар тури</h3>
    <p className="text-sm text-ink-secondary">Мавжуд аниқ тур топилса, ўша очилади. Нарх ва қолдиқ ўзгармайди.</p>
    <fieldset disabled={busy || uncertain} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Тўпламдаги дона
        <input className={input} type="number" inputMode="numeric" required min={1} max={10_000} value={form.pack} onChange={(e)=>change("pack",e.target.value)} />
      </label>
      <label className="text-sm">Штрихкод
        <input className={input} inputMode="numeric" pattern="[0-9]{8,14}" maxLength={14} value={form.barcode} onChange={(e)=>change("barcode",e.target.value)} />
      </label>
      {(Object.keys(fields) as (keyof typeof fields)[]).map((key)=><label className="text-sm" key={key}>{fields[key]}
        <input className={input} maxLength={64} value={form[key]} onChange={(e)=>change(key,e.target.value)} />
      </label>)}
    </fieldset>
    {note && <p role="alert" className="text-sm font-semibold text-cinnabar-dark">{note}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="primary" pending={busy}>Турни сақлаш</Button>
      <Button type="button" onClick={() => { if (requestAdminLeave()) cancel(); }}>Бекор қилиш</Button>
    </div>
  </form>;
}
