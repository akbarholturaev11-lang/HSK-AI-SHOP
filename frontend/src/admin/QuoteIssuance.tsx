import { useCallback, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "./access/api";
import type { Lang } from "./access/copy";
import { useAdminLeaveGuard } from "./navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";

const positive = z.number().int().positive();
const routes = z.object({ policy_version: positive, coverage_id: z.string(), coverage_revision: positive,
  carrier_version: positive, delivery_locality_id: z.string(), locality_link_revision: positive,
  pickup_point_name: z.string(), locality_tj: z.string(), locality_ru: z.string(),
  supplier_tjs_minor: positive, freight_tjs_minor: positive, freight_mode: z.enum(["carrier_direct","entrusted_agency_funds"]) }).strict();
const issuance = z.object({ order_revision: positive, quote_revision: z.number().int().nonnegative(), draft_revision: positive,
  source_review: z.string().nullable(), source_url: z.string().nullish(), exact_variant_spec: z.string().nullish(),
  supplier_evidence_ref: z.string().nullish(), by_agent: z.boolean().optional(), has_amounts: z.boolean(), pricing_unconfirmed: z.boolean(), routes: z.array(routes).max(20) }).strict();
const envelope = z.object({ issuance: issuance.nullable() }).strict();
const forms = { url: "", variant: "", currency: "CNY", unit: "", stock: "", grams: "", cm3: "", observed: "", until: "", goods: false, checked: false };
const input = "mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-2.5 text-base";

async function request(path: string, body: BodyInit, key: string, type: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(path, { method: "POST", credentials: "same-origin", cache: "no-store", body, signal: controller.signal,
      headers: { "Content-Type": type, [OPERATION_KEY_HEADER]: key, Accept: "application/json" } });
    if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
    if (response.status >= 500) throw new Error("unconfirmed");
    return response.ok ? await response.json() as unknown : null;
  } finally { clearTimeout(timer); }
}

export function QuoteIssuance({ reference, lang, after }: { reference: string; lang: Lang; after: () => void }) {
  const path = `/api/v1/owner/custom-commerce/quotes/${encodeURIComponent(reference)}/issuance`;
  const read = useOwnerRead(path, envelope, 8_000);
  if (read.status !== "ready") return <OwnerReadMessage state={read} lang={lang} uzbek rows={1} />;
  if (!read.data.issuance) return null;
  const item = read.data.issuance;
  return <Issue key={JSON.stringify([reference,item.draft_revision,item.order_revision,item.source_review])} path={path}
    item={item} refresh={read.retry} onIssued={after} />;
}

function Issue({ path, item, refresh, onIssued }: { path: string; item: z.infer<typeof issuance>; refresh: () => void; onIssued: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(forms);
  const [file, setFile] = useState<File | null>(null);
  const [choice, setChoice] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<"invalid" | "blocked" | "unknown" | null>(null);
  const lock = useRef(false);
  const sent = useRef<{ key: string; json: string } | null>(null);
  const doc = useRef<{ file: File; key: string; evidence: string | null } | null>(null);
  const canLeave = useCallback(() => !lock.current && ((!open && notice !== "unknown") || window.confirm(
    notice === "unknown" ? "Амал натижаси аниқ эмас. Қайта уринишни ташлаб чиқасизми?" : "Далилни сақламасдан чиқасизми?")), [open, notice]);
  useAdminLeaveGuard(open || pending || notice === "unknown", canLeave);
  const route = choice !== "" ? item.routes[Number(choice)] : item.routes.length === 1 ? item.routes[0] : undefined;
  const exact = { expected_order_revision: item.order_revision, expected_draft_revision: item.draft_revision };
  async function saveSource(event: FormEvent) {
    event.preventDefault();
    if (lock.current || !file || !form.checked || !form.goods) return;
    const observed = new Date(form.observed), until = new Date(form.until);
    const unit = Number(form.unit), stock = Number(form.stock), grams = form.grams === "" ? null : Number(form.grams), cm3 = form.cm3 === "" ? null : Number(form.cm3);
    if (file.size > 10 * 1024 * 1024 || ![unit, stock].every((n) => Number.isSafeInteger(n) && n > 0) || unit > 100_000_000 || stock > 1000 ||
        ![grams,cm3].every((n) => n === null || (Number.isSafeInteger(n) && n > 0)) || !Number.isFinite(observed.getTime()) || !Number.isFinite(until.getTime()) || observed >= until) return setNotice("invalid");
    lock.current = true; setPending(true); setNotice(null);
    try {
      if (doc.current?.file !== file) doc.current = { file, key: newOperationKey(), evidence: null };
      if (!doc.current.evidence) {
        const uploaded = await request("/api/v1/owner/evidence?kind=supplier_document", file, doc.current.key, file.type);
        if (!uploaded) return setNotice("invalid");
        doc.current.evidence = evidenceRecordSchema.parse(uploaded).id;
      }
      const json = JSON.stringify({ ...exact, evidence_ref: doc.current.evidence, source_unit_cost_minor: unit, source_currency: form.currency,
        available_quantity: stock, ...(grams === null ? {} : { parcel_grams: grams }), ...(cm3 === null ? {} : { parcel_cm3: cm3 }), observed_at: observed.toISOString(), valid_until: until.toISOString(),
        source_url: form.url.trim(), exact_variant_spec: form.variant.trim(), exact_non_discounted_source_reviewed: true, goods_and_shipment_terms_reviewed: true });
      if (sent.current?.json !== json) sent.current = { key: newOperationKey(), json };
      const response = await request(`${path}/source`, json, sent.current.key, "application/json");
      if (!response) return setNotice("blocked");
      z.object({ source_review: z.string().min(1) }).parse(response);
      setOpen(false); refresh();
    } catch { setNotice("unknown"); }
    finally { lock.current = false; setPending(false); }
  }
  async function sendQuote() {
    if (lock.current || !route || !item.source_review || !item.has_amounts || notice === "blocked") return;
    const json = JSON.stringify({ ...exact, expected_quote_revision: item.quote_revision, source_review: item.source_review,
      policy_version: route.policy_version, coverage_id: route.coverage_id, coverage_revision: route.coverage_revision,
      carrier_version: route.carrier_version, delivery_locality_id: route.delivery_locality_id, locality_link_revision: route.locality_link_revision });
    if (notice === "unknown" && sent.current?.json !== json) return;
    if (sent.current?.json !== json) sent.current = { key: newOperationKey(), json };
    lock.current = true; setPending(true); setNotice(null);
    try {
      const response = await request(path, json, sent.current.key, "application/json");
      if (!response) return setNotice("blocked");
      z.object({ quote_revision: z.literal(item.quote_revision + 1) }).parse(response);
      onIssued();
    } catch { setNotice("unknown"); }
    finally { lock.current = false; setPending(false); }
  }
  const froze = pending || notice === "unknown" || notice === "blocked";
  return <section className="space-y-2" data-testid="owner-quote-issuance" data-admin-no-snapshot>
    <h3 className="font-semibold">Таклифни юбориш</h3>
    {notice && <p role="alert">{notice === "unknown" ? "Амал натижаси аниқ эмас. Ўша маълумот билан қайта урининг." :
      notice === "invalid" ? "Файл, нарх ёки муддатни текширинг." : "Таклиф ёки далил ўзгарган. Янгидан текширинг."}</p>}
    {notice === "blocked" && <Button type="button" onClick={refresh}>Янгидан текшириш</Button>}
    {!item.source_review && !open && <Button type="button" onClick={() => setOpen(true)}>Манба далилини текшириш</Button>}
    {open && <form className="space-y-2" onSubmit={(event) => void saveSource(event)}>
      <fieldset disabled={froze} className="grid gap-2 lg:grid-cols-2">
        <label className="lg:col-span-2">Таъминотчи далили<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required className={input}
          onChange={(event) => { setFile(event.target.files?.[0] ?? null); setNotice(null); }} /></label>
        <label className="lg:col-span-2">Сотувчи саҳифаси<input type="url" required pattern="https://.+" maxLength={500} placeholder="https://" className={input} value={form.url}
          onChange={(e) => setForm({ ...form, url: e.target.value })} /></label>
        <label className="lg:col-span-2">Аниқ тури (ранги, ўлчами, тўплами)<input required maxLength={240} className={input} value={form.variant}
          onChange={(e) => setForm({ ...form, variant: e.target.value })} /></label>
        <label>Дона нархи (кичик бирликда)<input inputMode="numeric" type="number" required min="1" max="100000000" className={input} value={form.unit}
          onChange={(e) => setForm({ ...form, unit: e.target.value })} /></label>
        <label>Валюта<select className={input} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
          <option>CNY</option><option>TJS</option><option>USD</option></select></label>
        <label>Мавжуд дона<input inputMode="numeric" type="number" required min="1" max="1000" className={input} value={form.stock}
          onChange={(e) => setForm({ ...form, stock: e.target.value })} /></label>
        <label>Тасдиқланган жўнатма оғирлиги (г)<input inputMode="numeric" type="number" min="1" className={input} value={form.grams}
          onChange={(e) => setForm({ ...form, grams: e.target.value })} /></label>
        <label>Тасдиқланган жўнатма ҳажми (см³)<input inputMode="numeric" type="number" min="1" className={input} value={form.cm3}
          onChange={(e) => setForm({ ...form, cm3: e.target.value })} /></label>
        <label>Текширилган вақт<input type="datetime-local" required className={input} value={form.observed}
          onChange={(e) => setForm({ ...form, observed: e.target.value })} /></label>
        <label>Манба амал қиладиган муддат<input type="datetime-local" required className={input} value={form.until}
          onChange={(e) => setForm({ ...form, until: e.target.value })} /></label>
        <label className="flex gap-2 lg:col-span-2"><input type="checkbox" required checked={form.checked} onChange={(e) => setForm({ ...form, checked: e.target.checked })} />Айнан шу товарнинг чегирмасиз нархи ва қолдиғини текширдим</label>
        <label className="flex gap-2 lg:col-span-2"><input type="checkbox" required checked={form.goods} onChange={(e) => setForm({ ...form, goods: e.target.checked })} />Товар ва олиб келиш шартларини текширдим</label>
      </fieldset>
      <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" pending={pending} disabled={notice === "blocked" || !file || !form.checked || !form.goods}>
        {notice === "unknown" ? "Қайта уриниш" : "Далилни сақлаш"}</Button>
        <Button type="button" disabled={froze} onClick={() => setOpen(false)}>Бекор қилиш</Button></div>
    </form>}
    {item.source_review && <>
      <p className="text-sm text-ink-secondary">Манба далили текширилган.</p>
      {!item.has_amounts && <p>Хизмат ҳақи, етказиш ва жами суммани тўлдиринг.</p>}
      {item.routes.length === 0 ? <p>{item.pricing_unconfirmed ? "Курс, етказиш тарифи ёки жами сумма далилга мос келмади." : "Тасдиқланган шартлар ва етказиш йўли ҳали топилмади."}</p> : <label className="block">Олиб кетиш жойи
        <select className={input} value={choice || (item.routes.length === 1 ? "0" : "")} disabled={froze} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Жойни танланг</option>
          {item.routes.map((r, index) => <option key={`${r.coverage_id}:${r.delivery_locality_id}`} value={index}>{r.locality_tj} · {r.pickup_point_name}</option>)}
        </select></label>}
      {route && <p className="text-sm text-ink-secondary">Товар: {(route.supplier_tjs_minor / 100).toFixed(2)} TJS · Карго: {(route.freight_tjs_minor / 100).toFixed(2)} TJS
        {route.freight_mode === "carrier_direct" ? " (каргога алоҳида)" : " (буюртма суммасига кирган)"}</p>}
      <Button type="button" variant="primary" pending={pending} disabled={!route || !item.has_amounts || notice === "blocked"} onClick={() => void sendQuote()}>
        {notice === "unknown" ? "Қайта уриниш" : "Таклифни юбориш"}</Button>
    </>}
  </section>;
}
