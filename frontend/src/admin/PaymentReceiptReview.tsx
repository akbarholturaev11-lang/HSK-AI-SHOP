import { useEffect, useRef, useState } from "react";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "./access/api";
import type { Lang } from "./access/copy";
import { OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";

const reasons = {
  unreadable_image: "Расмни ўқиб бўлмайди",
  amount_mismatch: "Сумма мос эмас",
  wrong_account: "Ҳисоб мос эмас",
  missing_reference: "Банк амали рақами йўқ",
  duplicate_screenshot: "Такрорий чек",
  not_found_in_bank_yet: "Ҳозирча банкда топилмади",
} as const;
const reason = z.enum(Object.keys(reasons) as [keyof typeof reasons, ...(keyof typeof reasons)[]]);
const paymentReceipt = z.object({
  id: z.string().regex(/^prs_[a-zA-Z0-9_-]{10,60}$/),
  revision: z.number().int().positive(), status: z.enum(["pending_owner_verification", "verified_credited", "rejected"]),
  submitted_at: z.string(), evidence_id: z.string().regex(/^ev_[a-zA-Z0-9_-]{10,60}$/).nullable(),
  reason_code: reason.nullable(),
});
const schema = z.object({ receipts: z.array(paymentReceipt).max(20), more: z.boolean() }).strict();
type Receipt = z.infer<typeof paymentReceipt>;
const status = {
  pending_owner_verification: "Чек кўриб чиқилади", verified_credited: "Банк тушумига боғланган", rejected: "Чек рад этилган",
} as const;
const ticketSchema = z.object({ token: z.string().regex(/^evt_[A-Za-z0-9_-]{43}$/) });

async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, { ...init, cache: "no-store", credentials: "same-origin" });
  if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  return response;
}

export function PaymentReceiptReview({ lang, reference }: { lang: Lang; reference: string }) {
  const path = `/api/v1/owner/custom-commerce/payments/${encodeURIComponent(reference)}/receipts`;
  const state = useOwnerRead(path, schema, 8_000);
  const [saved, setSaved] = useState(false);
  return <section className="mt-4 space-y-3" data-testid="exact-payment-receipts" data-private-evidence>
    <h3 className="font-semibold">Мижоз юборган чеклар</h3>
    <p className="text-sm text-ink-secondary">Чек расми банк тушумини тасдиқламайди. Чекни рад этиш буюртмани бекор қилмайди.</p>
    {saved && <p role="status">Чек бўйича қарор сақланди.</p>}
    {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={2} uzbek /> :
      state.data.receipts.length === 0 ? <p role="status" className="text-sm">Бу буюртмага чек келмаган.</p> :
      <ol className="grid gap-3">{state.data.receipts.map((value) => <ReceiptCard key={value.id} path={path} entry={value}
        saved={() => { setSaved(true); state.retry(); }} />)}</ol>}
    {state.status === "ready" && state.data.more && <p className="text-sm text-ink-secondary">Энг сўнгги 20 та чек кўрсатилди.</p>}
  </section>;
}

function ReceiptCard({ path, entry, saved }: { path: string; entry: Receipt; saved: () => void }) {
  const [selected, setSelected] = useState("");
  const [outcome, setOutcome] = useState<"unknown" | "conflict" | "failed" | null>(null);
  const [working, setWorking] = useState(false);
  const change = useRef<{ reason: string; key: string } | null>(null);
  const pending = useRef(false);
  const [openState, setOpenState] = useState<"loading" | "failed" | null>(null);
  const [image, setImage] = useState<string>();
  const preview = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => {
    controller.current?.abort();
    if (preview.current) URL.revokeObjectURL(preview.current);
  }, []);

  async function open() {
    if (!entry.evidence_id || controller.current) return;
    const active = new AbortController();
    controller.current = active;
    setOpenState("loading");
    const timer = setTimeout(() => active.abort(), 12_000);
    try {
      const ticket = await request(`/api/v1/owner/evidence/${entry.evidence_id}/ticket`, { method: "POST", signal: active.signal });
      if (!ticket.ok) throw Error("ticket");
      const { token } = ticketSchema.parse(await ticket.json());
      const file = await request(`/api/v1/owner/evidence/content/${token}`, { signal: active.signal });
      const type = file.headers.get("content-type")?.split(";", 1)[0];
      if (!file.ok || !type || !["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(type)) throw Error("file");
      const blob = await file.blob();
      if (active.signal.aborted || blob.size === 0 || blob.size > 10 * 1024 * 1024) throw Error("file");
      const url = URL.createObjectURL(blob);
      if (type === "application/pdf") {
        const a = document.createElement("a"); a.href = url; a.download = "chek.pdf";
        document.body.append(a);
        try { a.click(); } finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      } else {
        if (preview.current) URL.revokeObjectURL(preview.current);
        preview.current = url; setImage(url);
      }
      setOpenState(null);
    } catch { if (controller.current === active) setOpenState("failed"); }
    finally { clearTimeout(timer); if (controller.current === active) controller.current = null; }
  }
  async function reject() {
    const picked = reason.safeParse(selected);
    if (!picked.success || pending.current || outcome === "conflict") return;
    if (change.current?.reason !== picked.data) change.current = { reason: picked.data, key: newOperationKey() };
    const active = new AbortController();
    const timer = setTimeout(() => active.abort(), 16_000);
    pending.current = true; setWorking(true); setOutcome(null);
    try {
      const response = await request(`${path}/${entry.id}/reject`, {
        method: "POST", signal: active.signal,
        headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: change.current.key },
        body: JSON.stringify({ expected_revision: entry.revision, reason_code: picked.data }),
      });
      if (response.status === 409) { setOutcome("conflict"); return; }
      if (response.status >= 500) throw Error("unknown");
      if (!response.ok) { setOutcome("failed"); return; }
      const value = z.object({ receipt_id: z.literal(entry.id), proof_of_no_funds: z.literal(false), cancelled: z.literal(false) }).safeParse(await response.json());
      if (!value.success) throw Error("bad");
      saved();
    } catch { setOutcome("unknown"); }
    finally { clearTimeout(timer); pending.current = false; setWorking(false); }
  }
  return <li className="space-y-2 rounded-xl border border-divider p-3">
    <p className="text-sm font-semibold">{status[entry.status]}</p>
    {entry.reason_code && <p className="text-sm text-ink-secondary">{reasons[entry.reason_code]}</p>}
    {entry.evidence_id && <div>
      <Button type="button" pending={openState === "loading"} onClick={() => void open()}>Чек файлини очиш</Button>
      {openState === "failed" && <p role="alert" className="mt-2 text-sm">Чек файлини очиб бўлмади.</p>}
      {image && <img src={image} alt="Мижоз юборган чек" className="mt-3 max-h-72 max-w-full object-contain" />}
    </div>}
    {entry.status === "pending_owner_verification" && <div className="grid gap-2">
      <label className="text-sm">Рад этиш сабаби
        <select value={selected} onChange={(e) => setSelected(e.target.value)}
          disabled={working || outcome === "unknown" || outcome === "conflict"}
          className="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base">
          <option value="">Сабабни танланг</option>
          {Object.entries(reasons).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
      </label>
      <Button type="button" pending={working} disabled={!selected || outcome === "conflict"} onClick={() => void reject()}>Чекни рад этиш</Button>
      {outcome && <p role="alert" className="text-sm">{outcome === "unknown" ? "Натижа тасдиқланмади. Шу сабаб билан қайта урининг."
        : outcome === "conflict" ? "Чек ҳолати ўзгарган. Саҳифани қайта очинг." : "Қарор сақланмади."}</p>}
    </div>}
  </li>;
}
