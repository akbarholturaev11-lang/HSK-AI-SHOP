import { useCallback, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "./access/api";
import type { Lang } from "./access/copy";
import { useAdminLeaveGuard } from "./navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "./OwnerReadSections";
import { QuoteDraftEditor } from "./QuoteDraftEditor";
import { QuoteIssuance } from "./QuoteIssuance";

const state = z.enum(["held", "rejected"]);
const metadata = z.object({
  order_revision: z.number().int().positive(), quote_revision: z.number().int().nonnegative(),
  state: state.nullable(), can_hold: z.boolean(), can_reject: z.boolean(), can_edit_draft: z.boolean(),
}).strict();
const envelope = z.object({ decision: metadata }).strict();
const result = z.object({ order_revision: z.number().int().positive(), state }).strict();
const actions = {
  hold: "Вақтинча тўхтатиш",
  reject: "Сўровни рад этиш",
} as const;
const reasons = {
  source_unavailable: "Манба ёки товар топилмади",
  terms_unverified: "Шартлар ҳали тасдиқланмаган",
  unsupported_item: "Бу товарни буюртма қилиб бўлмайди",
} as const;
type Action = keyof typeof actions;
type Reason = keyof typeof reasons;
const labels = { held: "Таклиф вақтинча тўхтатилган.", rejected: "Сўров рад этилган." } as const;

export function QuoteOwnerActions({ reference, lang, onChanged }: { reference: string; lang: Lang; onChanged: () => void }) {
  const path = `/api/v1/owner/custom-commerce/quotes/${encodeURIComponent(reference)}/decision`;
  const read = useOwnerRead(path, envelope, 8_000);
  const [draftVersion, advanceDraft] = useState(0);
  if (read.status !== "ready") return <OwnerReadMessage state={read} lang={lang} uzbek rows={1} />;
  const value = read.data.decision;
  return <div className="mt-4 space-y-4" data-admin-no-snapshot>
    {value.can_edit_draft && <QuoteDraftEditor reference={reference} lang={lang} afterSaved={() => advanceDraft((v) => v + 1)} />}
    {(value.can_edit_draft || value.can_hold) && <QuoteIssuance key={draftVersion} reference={reference} lang={lang} after={() => { read.retry(); onChanged(); }} />}
    <QuoteDecisionForm key={`${reference}:${value.order_revision}`} path={path} initial={value} onRefresh={() => { read.retry(); onChanged(); }} />
  </div>;
}

function QuoteDecisionForm({ path, initial, onRefresh }: { path: string; initial: z.infer<typeof metadata>; onRefresh: () => void }) {
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState<Reason | "">("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<"failed" | "conflict" | "unknown" | null>(null);
  const lock = useRef(false);
  const retry = useRef<{ key: string; body: string } | null>(null);
  const canLeave = useCallback(() => !lock.current && (!action || window.confirm(
    feedback === "unknown" ? "Амал натижаси аниқ эмас. Қайта уринишни ташлаб чиқасизми?" : "Амални сақламасдан чиқасизми?")), [action, feedback]);
  useAdminLeaveGuard(action !== null || pending, canLeave);
  if (!initial.can_hold && !initial.can_reject && !initial.state) return null;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current || !action || !reason || feedback === "conflict") return;
    const body = JSON.stringify({ expected_order_revision: initial.order_revision, expected_quote_revision: initial.quote_revision,
      decision: action, reason_code: reason });
    if (feedback === "unknown" && retry.current?.body !== body) return;
    if (retry.current?.body !== body) retry.current = { key: newOperationKey(), body };
    lock.current = true;
    setPending(true);
    setFeedback(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16_000);
    try {
      const response = await fetch(path, {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: { Accept: "application/json", "Content-Type": "application/json", [OPERATION_KEY_HEADER]: retry.current.key }, body,
      });
      if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (response.status === 409) return setFeedback("conflict");
      if (response.status >= 500) throw new Error("unknown");
      if (!response.ok) return setFeedback("failed");
      const committed = result.parse(await response.json());
      if (committed.order_revision !== initial.order_revision + 1 || committed.state !== (action === "hold" ? "held" : "rejected")) throw new Error("unknown");
      retry.current = null;
      setAction(null);
      onRefresh();
    } catch { setFeedback("unknown"); }
    finally { clearTimeout(timer); lock.current = false; setPending(false); }
  }
  return <form onSubmit={(event) => void submit(event)} className="space-y-2" data-testid="owner-quote-decision">
    {initial.state && <p role="status">{labels[initial.state]}</p>}
    {!action ? <div className="flex flex-wrap gap-2">
      {initial.can_hold && <Button type="button" onClick={() => { setAction("hold"); setReason(""); }}>{actions.hold}</Button>}
      {initial.can_reject && <Button type="button" onClick={() => { setAction("reject"); setReason(""); }}>{actions.reject}</Button>}
    </div> : <>
      <p className="text-sm text-ink-secondary">{action === "reject" ? "Бу сўров ёпилади. Мижоз таклифни қабул қила олмайди." : "Бу версия кучини йўқотади. Сўровни кейин давом эттириш мумкин."}</p>
      <label className="block text-sm">Сабаб
        <select className="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base" value={reason} required
          disabled={pending || feedback === "conflict" || feedback === "unknown"} onChange={(event) => setReason(event.target.value as Reason | "")}>
          <option value="">Сабабни танланг</option>
          {(Object.keys(reasons) as Reason[]).filter((option) => action !== "reject" || option !== "terms_unverified")
            .map((option) => <option key={option} value={option}>{reasons[option]}</option>)}
        </select>
      </label>
      {feedback && <p role="alert">{feedback === "conflict" ? "Таклиф ўзгарган. Янги версияни очинг." :
        feedback === "unknown" ? "Амал тасдиқланмади. Шу маълумот билан қайта урининг." : "Амал бажарилмади."}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" pending={pending} disabled={!reason || feedback === "conflict"}>{feedback === "unknown" ? "Қайта уриниш" : actions[action]}</Button>
        {feedback === "conflict" ? <Button type="button" onClick={onRefresh}>Янги версияни очиш</Button>
          : <Button type="button" disabled={pending || feedback === "unknown"} onClick={() => { setAction(null); setFeedback(null); }}>Бекор қилиш</Button>}
      </div>
    </>}
  </form>;
}
