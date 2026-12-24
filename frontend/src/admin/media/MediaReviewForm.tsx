// S06.05a: the owner compares the photo with the product, confirms the right to
// use it and publishes exactly the square shown here, or blocks it.
import { useEffect, useRef, useState } from "react";
import { evidenceRecordSchema, OPERATION_KEY_HEADER, skuMediaSchema, type ReviewSkuMediaRequest, type SkuMedia } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { squareWebp } from "./squareWebp";

type Blocker = NonNullable<ReviewSkuMediaRequest["accuracy_blocker"]>;
const blockers: Record<Blocker, string> = {
  color_mismatch: "Ранг мос эмас", accessory_added: "Ортиқча буюм бор", qty_mismatch: "Миқдор мос эмас",
  spec_mismatch: "Хусусият мос эмас", ai_altered_content: "Расм мазмуни ўзгартирилган",
};

async function ownerFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init, signal: AbortSignal.timeout(30_000) });
  if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  return response;
}

async function readPhoto(evidenceId: string): Promise<Blob> {
  const ticket = await ownerFetch(`/api/v1/owner/evidence/${encodeURIComponent(evidenceId)}/ticket`, { method: "POST" });
  if (!ticket.ok) throw new Error("ticket");
  const { token } = z.object({ token: z.string().min(1) }).parse(await ticket.json());
  const file = await ownerFetch(`/api/v1/owner/evidence/content/${encodeURIComponent(token)}`);
  if (!file.ok) throw new Error("photo");
  return file.blob();
}

export function MediaReviewForm({ item, done, close }: { item: SkuMedia; done: (approved: boolean) => void; close: () => void }) {
  const [square, setSquare] = useState<{ blob: Blob; url: string }>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [form, setForm] = useState({ rights: "", tj: item.alt_tj ?? "", ru: item.alt_ru ?? "", same: false, blocker: "" });
  const [busy, setBusy] = useState<"approve" | "block" | null>(null);
  const [notice, setNotice] = useState("");
  // Retries of the same decision reuse the uploaded square and the same keys.
  const work = useRef<{ upload: string; square?: string; review?: { body: string; key: string } }>({ upload: newOperationKey() });

  useEffect(() => {
    let live = true, url = "";
    readPhoto(item.evidence_id).then(squareWebp).then((blob) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      setSquare({ blob, url });
    }).catch(() => { if (live) setLoadFailed(true); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [item.evidence_id, attempt]);

  async function send(kind: "approve" | "block") {
    const approve = kind === "approve";
    if (busy || (approve && !square)) return;
    setBusy(kind);
    setNotice("");
    try {
      if (approve && square && !work.current.square) {
        const upload = await ownerFetch("/api/v1/owner/evidence?kind=listing_capture", {
          method: "POST", body: square.blob, headers: { "Content-Type": "image/webp", [OPERATION_KEY_HEADER]: work.current.upload },
        });
        if (!upload.ok) throw new Error("upload");
        work.current.square = evidenceRecordSchema.parse(await upload.json()).id;
      }
      const body = JSON.stringify((approve ? {
        expected_revision: item.revision, rights_state: form.rights as "VERIFIED_OWNED" | "VERIFIED_SUPPLIER_LICENSE", accuracy_state: "APPROVED",
        accuracy_blocker: null, alt_tj: form.tj.trim(), alt_ru: form.ru.trim(), square_evidence_id: work.current.square,
      } : {
        expected_revision: item.revision, rights_state: item.rights_state, accuracy_state: "MISMATCHED", accuracy_blocker: form.blocker as Blocker,
      }) satisfies ReviewSkuMediaRequest);
      if (work.current.review?.body !== body) work.current.review = { body, key: newOperationKey() };
      const response = await ownerFetch(`/api/v1/owner/media/${encodeURIComponent(item.id)}/review`, {
        method: "POST", body, headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: work.current.review.key },
      });
      if (response.status === 409) { setNotice("Бу расм бошқа ойнада ўзгарган. Рўйхатни янгиланг."); return; }
      if (!response.ok) throw new Error("review");
      z.object({ media: skuMediaSchema }).parse(await response.json());
      done(approve);
    } catch {
      setNotice("Сақлаш тасдиқланмади. Шу тугмани қайта босинг.");
    } finally {
      setBusy(null);
    }
  }

  const input = "mt-1 min-h-11 w-full rounded-lg border border-ink-secondary bg-paper px-3 text-base";
  const ready = square !== undefined && form.rights !== "" && form.tj.trim() !== "" && form.ru.trim() !== "" && form.same;
  return <form className="mt-3 space-y-3 border-t border-divider pt-3" data-testid="owner-media-review"
    onSubmit={(event) => { event.preventDefault(); if (ready) void send("approve"); }}>
    {square ? <figure>
      <img src={square.url} alt="Мижозга кўринадиган расм" className="aspect-square w-full max-w-64 rounded-xl border border-divider" />
      <figcaption className="mt-1 text-sm text-ink-secondary">Мижоз расмни айнан шундай кўради.</figcaption>
    </figure> : loadFailed ? <div role="alert" className="text-sm">Расмни очиб бўлмади.
      <button type="button" className="ml-2 min-h-11 font-semibold text-cinnabar-dark" onClick={() => { setLoadFailed(false); setAttempt((n) => n + 1); }}>Қайта уриниш</button>
    </div> : <p role="status" className="text-sm">Расм тайёрланмоқда…</p>}
    <fieldset disabled={busy !== null} className="grid gap-3">
      <label className="text-sm">Фойдаланиш ҳуқуқи
        <select className={input} value={form.rights} onChange={(e) => setForm({ ...form, rights: e.target.value })}>
          <option value="">Танланг</option>
          <option value="VERIFIED_OWNED">Расм ўзимизники</option>
          <option value="VERIFIED_SUPPLIER_LICENSE">Етказиб берувчи рухсат берган</option>
        </select>
      </label>
      <label className="text-sm">Расм тавсифи (тожикча)
        <input className={input} lang="tg" maxLength={240} value={form.tj} onChange={(e) => setForm({ ...form, tj: e.target.value })} />
      </label>
      <label className="text-sm">Расм тавсифи (русча)
        <input className={input} lang="ru" maxLength={240} value={form.ru} onChange={(e) => setForm({ ...form, ru: e.target.value })} />
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 shrink-0 accent-cinnabar-dark" checked={form.same} onChange={(e) => setForm({ ...form, same: e.target.checked })} />
        Расм айнан шу товар турини кўрсатади, ортиқча буюм йўқ
      </label>
      <Button type="submit" variant="primary" pending={busy === "approve"} disabled={!ready}>Расмни тасдиқлаш</Button>
      <label className="text-sm">Ёки рад этиш сабаби
        <select className={input} value={form.blocker} onChange={(e) => setForm({ ...form, blocker: e.target.value })}>
          <option value="">Танланг</option>
          {Object.entries(blockers).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button pending={busy === "block"} disabled={form.blocker === ""} onClick={() => void send("block")}>Расмни ёпиш</Button>
        <Button onClick={close}>Бекор қилиш</Button>
      </div>
    </fieldset>
    {notice && <p role="alert" className="text-sm font-semibold text-cinnabar-dark">{notice}</p>}
  </form>;
}
