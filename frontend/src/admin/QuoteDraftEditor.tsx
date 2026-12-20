import { useCallback, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "./access/api";
import type { Lang } from "./access/copy";
import { requestAdminLeave, useAdminLeaveGuard } from "./navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";

const money = z.number().int().nonnegative().nullable();
const draftSchema = z.object({
  order_revision: z.number().int(), draft_revision: z.number().int().nonnegative(),
  shipping_estimate_minor: money, service_fee_minor: money, tentative_total_minor: money, expiry_hours: z.number().int().min(1).max(720),
});
const envelope = z.object({ draft: draftSchema.nullable() }).strict();

export function QuoteDraftEditor({ reference, lang, afterSaved }: { reference: string; lang: Lang; afterSaved?: () => void }) {
  const path = `/api/v1/owner/custom-commerce/quotes/${encodeURIComponent(reference)}/draft`;
  const state = useOwnerRead(path, envelope, 8_000);
  const [done, setDone] = useState(false);
  if (state.status !== "ready") return <OwnerReadMessage lang={lang} state={state} uzbek rows={2} />;
  if (!state.data.draft) return <p>Бу буюртма учун янги қоралама очилмайди.</p>;
  return <DraftForm key={state.data.draft.draft_revision} path={path} initial={state.data.draft} done={done}
    onSaved={() => { setDone(true); state.retry(); afterSaved?.(); }} onReload={() => { setDone(false); state.retry(); }} />;
}

function DraftForm({ path, initial, done, onSaved, onReload }: {
  path: string; initial: z.infer<typeof draftSchema>; done: boolean; onSaved: () => void; onReload: () => void;
}) {
  const fields = {
    shipping_estimate_minor: "Омборга етказиш тахмини (дирам)",
    service_fee_minor: "Хизмат ҳақи (дирам)",
    tentative_total_minor: "Дастлабки жами сумма (дирам)",
    expiry_hours: "Амал қилиш муддати (соат)",
  } as const;
  const init = {
    shipping_estimate_minor: initial.shipping_estimate_minor?.toString() ?? "",
    service_fee_minor: initial.service_fee_minor?.toString() ?? "",
    tentative_total_minor: initial.tentative_total_minor?.toString() ?? "",
    expiry_hours: String(initial.expiry_hours),
  };
  const [form, setForm] = useState(init);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<"failed" | "conflict" | "invalid" | "unknown" | null>(null);
  const inFlight = useRef(false);
  const last = useRef<{ key: string; body: string } | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(init);
  const canLeave = useCallback(() => !inFlight.current &&
    (!dirty || window.confirm(notice === "unknown" ? "Сақлаш натижаси ноаниқ. Қайта уринишни ташлаб чиқасизми?" : "Қораламани сақламасдан чиқасизми?")),
  [dirty, notice]);
  useAdminLeaveGuard(dirty || saving || notice === "unknown", canLeave);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || !dirty || notice === "conflict") return;
    const integer = (value: string) => value === "" ? null : /^\d+$/.test(value) ? Number(value) : NaN;
    const values = {
      expected_order_revision: initial.order_revision, expected_draft_revision: initial.draft_revision,
      shipping_estimate_minor: integer(form.shipping_estimate_minor), service_fee_minor: integer(form.service_fee_minor),
      tentative_total_minor: integer(form.tentative_total_minor), expiry_hours: integer(form.expiry_hours),
    };
    if (Object.values(values).some((value) => value !== null && (!Number.isSafeInteger(value) || value > 100_000_000)) ||
        values.expiry_hours === null || values.expiry_hours < 1 || values.expiry_hours > 720) { setNotice("invalid"); return; }
    const body = JSON.stringify(values);
    if (notice === "unknown" && last.current?.body !== body) return;
    if (last.current?.body !== body) last.current = { key: newOperationKey(), body };
    inFlight.current = true;
    setSaving(true);
    setNotice(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16_000);
    try {
      const response = await fetch(path, {
        method: "POST", credentials: "same-origin", cache: "no-store", body, signal: controller.signal,
        headers: { Accept: "application/json", "Content-Type": "application/json", [OPERATION_KEY_HEADER]: last.current.key },
      });
      if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (response.status === 409) { setNotice("conflict"); return; }
      if (response.status >= 500) throw new Error("unknown");
      if (!response.ok) { setNotice(response.status === 400 ? "invalid" : "failed"); return; }
      const result = z.object({ draft_revision: z.literal(initial.draft_revision + 1) }).safeParse(await response.json());
      if (!result.success) throw new Error("unknown");
      onSaved();
    } catch { setNotice("unknown"); }
    finally { clearTimeout(timer); inFlight.current = false; setSaving(false); }
  }
  const alerts = {
    failed: "Қоралама сақланмади.", conflict: "Қоралама ёки буюртма ўзгарган. Янги версияни очинг.",
    invalid: "Сумма ва муддатни текширинг.", unknown: "Сақлаш тасдиқланмади. Шу маълумот билан қайта урининг.",
  } as const;
  return <form onSubmit={(event) => void save(event)} data-admin-no-snapshot data-testid="owner-quote-draft-editor" className="space-y-3">
    <h3 className="font-semibold">Нарх таклифи қораламаси</h3>
    <p className="text-ink-secondary">Фақат ички қоралама. Мижозга юборилмайди ва тўловни очмайди.</p>
    <fieldset disabled={saving || notice === "unknown" || notice === "conflict"} className="grid gap-2 lg:grid-cols-2">
      {(Object.keys(fields) as (keyof typeof fields)[]).map((field) => <label key={field} className="text-sm">{fields[field]}
        <input className="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base"
          type="number" inputMode="numeric" min={field === "expiry_hours" ? 1 : 0} max={field === "expiry_hours" ? 720 : 100_000_000}
          required={field === "expiry_hours"} value={form[field]} onChange={(e) => {
            setForm({ ...form, [field]: e.target.value }); setNotice(null);
          }} />
      </label>)}
    </fieldset>
    {notice && <p role="alert">{alerts[notice]}</p>}
    {done && !dirty && <p role="status">Ички қоралама сақланди.</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="primary" pending={saving} disabled={!dirty || notice === "conflict"}>Қораламани сақлаш</Button>
      {notice === "conflict" && <Button type="button" onClick={() => { if (requestAdminLeave()) onReload(); }}>Янги версияни очиш</Button>}
    </div>
  </form>;
}
