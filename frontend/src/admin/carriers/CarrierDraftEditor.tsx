import { useCallback, useRef, useState, type FormEvent } from "react";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { requestAdminLeave, useAdminLeaveGuard } from "../navigation/leave";

const initial = { provider_code: "", provider_name: "", service_mode: "ordinary", billing_basis: "weight_kg",
  tariff_rate_minor: "", tariff_currency: "TJS", eta_min_days: "", eta_max_days: "", pickup_warehouse_address: "", pickup_contact: "" };
const texts = {
  provider_name: "Карго номи", provider_code: "Карго коди", pickup_warehouse_address: "Омбор манзили", pickup_contact: "Карго алоқаси",
} as const;
const numerics = { tariff_rate_minor: "Тариф (майда пул бирлигида)", eta_min_days: "Энг қисқа муддат (кун)", eta_max_days: "Энг узоқ муддат (кун)" } as const;
const confirmed = z.object({ carrier_id: z.string().regex(/^csv_[A-Za-z0-9_-]{20}$/), version: z.literal(1) }).strict();

export function CarrierDraftEditor({ close, saved }: { close: () => void; saved: (id: string) => void }) {
  const [form, setForm] = useState(initial);
  const [state, setState] = useState<"unknown" | "invalid" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const operation = useRef<{ body: string; key: string } | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const canLeave = useCallback(() => !inFlight.current &&
    (!dirty || window.confirm(state === "unknown" ? "Сақлаш натижаси ноаниқ. Қайта уринишни ташлаб чиқасизми?" : "Карго қораламасини сақламасдан чиқасизми?")), [dirty, state]);
  useAdminLeaveGuard(dirty || busy || state === "unknown", canLeave);

  function change(key: keyof typeof initial, value: string) { setForm({ ...form, [key]: value }); setState(null); }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const ints = Object.keys(numerics) as (keyof typeof numerics)[];
    if (!/^[a-z0-9][a-z0-9_-]{1,47}$/i.test(form.provider_code.trim()) ||
      Object.keys(texts).some((field) => form[field as keyof typeof texts].trim().length < (field.startsWith("pickup") ? 3 : 2)) ||
      ints.some((key) => !/^\d+$/.test(form[key]) || Number(form[key]) < 1) ||
      Number(form.eta_max_days) < Number(form.eta_min_days)) { setState("invalid"); return; }
    const body = JSON.stringify({ ...form, provider_code: form.provider_code.trim().toLowerCase(),
      provider_name: form.provider_name.trim(), pickup_warehouse_address: form.pickup_warehouse_address.trim(), pickup_contact: form.pickup_contact.trim(),
      ...Object.fromEntries(ints.map((key) => [key, Number(form[key])])) });
    if (state === "unknown" && operation.current?.body !== body) return;
    if (operation.current?.body !== body) operation.current = { body, key: newOperationKey() };
    inFlight.current = true; setBusy(true); setState(null);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 18_000);
    try {
      const response = await fetch("/api/v1/owner/carrier-directory/drafts", {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: abort.signal, body,
        headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: operation.current.key },
      });
      if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (response.status >= 500) throw Error("uncertain");
      if (!response.ok) { setState(response.status === 400 ? "invalid" : "failed"); return; }
      const result = confirmed.parse(await response.json());
      saved(result.carrier_id);
    } catch { setState("unknown"); } finally { clearTimeout(timer); inFlight.current = false; setBusy(false); }
  }
  const control = "mt-1 block min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base";
  return <form className="mt-4 space-y-3 rounded-2xl bg-paper-raised p-5" data-admin-no-snapshot data-testid="owner-carrier-draft" onSubmit={(event) => void save(event)}>
    <h2 className="font-semibold">Карго қораламаси</h2>
    <p className="text-sm text-ink-secondary">Сақлаш хизматни фаоллаштирмайди. Харидорга йўналиш очилмайди.</p>
    <fieldset disabled={busy || state === "unknown"} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {(Object.keys(texts) as (keyof typeof texts)[]).map((field) => <label key={field} className="text-sm">{texts[field]}
        <input required className={control} value={form[field]} minLength={field.startsWith("pickup") ? 3 : 2}
          maxLength={field === "provider_code" ? 48 : field === "pickup_warehouse_address" ? 240 : 120}
          onChange={(e) => change(field, e.target.value)} />
      </label>)}
      <label className="text-sm">Хизмат тури<select value={form.service_mode} className={control} onChange={(e) => change("service_mode", e.target.value)}>
        <option value="ordinary">Оддий</option><option value="air">Ҳаво орқали</option>
      </select></label>
      <label className="text-sm">Тариф асоси<select className={control} value={form.billing_basis} onChange={(e) => change("billing_basis", e.target.value)}>
        <option value="weight_kg">Вазн (кг)</option><option value="volume_m3">Ҳажм (м³)</option>
        <option value="max_weight_or_volume">Вазн ёки ҳажм</option><option value="flat_parcel">Бир жўнатма</option>
      </select></label>
      <label className="text-sm">Валюта<select className={control} value={form.tariff_currency} onChange={(e) => change("tariff_currency", e.target.value)}>
        <option value="TJS">Сомони</option><option value="CNY">Юань</option><option value="USD">Доллар</option>
      </select></label>
      {(Object.keys(numerics) as (keyof typeof numerics)[]).map((field) => <label key={field} className="text-sm">{numerics[field]}
        <input required className={control} type="number" inputMode="numeric" min={1} max={field === "tariff_rate_minor" ? 100_000_000 : 365}
          value={form[field]} onChange={(e) => change(field, e.target.value)} />
      </label>)}
    </fieldset>
    {state && <p role="alert" className="text-sm">{state === "unknown" ? "Сақлаш тасдиқланмади. Шу маълумот билан қайта урининг."
      : state === "invalid" ? "Карго коди, тариф ва муддатларни текширинг." : "Қоралама сақланмади."}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" pending={busy} variant="primary">Қораламани сақлаш</Button>
      <Button type="button" onClick={() => { if (requestAdminLeave()) close(); }}>Бекор қилиш</Button>
    </div>
  </form>;
}
