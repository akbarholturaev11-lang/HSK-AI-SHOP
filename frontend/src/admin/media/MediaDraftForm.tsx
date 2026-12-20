import { useCallback, useRef, useState, type FormEvent } from "react";
import { evidenceRecordSchema, OPERATION_KEY_HEADER, skuMediaSchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { requestAdminLeave, useAdminLeaveGuard } from "../navigation/leave";

const formats = ["image/jpeg", "image/png", "image/webp"] as const;
const maxBytes = 10 * 1024 * 1024;
const responseSchema = z.object({ media: skuMediaSchema }).strict();
type Attempt = { upload: string; attach: string; evidenceId?: string };

async function sameOriginPost(path: string, type: string, body: BodyInit, key: string): Promise<Response> {
  const response = await fetch(path, {
    method: "POST", credentials: "same-origin", cache: "no-store", body,
    headers: { Accept: "application/json", "Content-Type": type, [OPERATION_KEY_HEADER]: key },
  });
  if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  return response;
}

export function MediaDraftForm({ sku, close, saved }: { sku: string; close: () => void; saved: () => void }) {
  const [file, setFile] = useState<File>();
  const [alts, setAlts] = useState({ tj: "", ru: "" });
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState("");
  const attempt = useRef<Attempt | undefined>(undefined);
  const inFlight = useRef(false);
  const dirty = Boolean(file || alts.tj || alts.ru);
  const allowLeave = useCallback(() => {
    if (inFlight.current) { setNotice("Сақлаш тугамади. Шу ерда кутинг."); return false; }
    return !dirty || window.confirm(locked ? "Сақлаш натижаси ноаниқ. Шу файлни ташлаб чиқасизми?" : "Расмни бириктирмасдан чиқасизми?");
  }, [dirty, locked]);
  useAdminLeaveGuard(dirty || busy || locked, allowLeave);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!file || inFlight.current) return;
    if (!formats.some((type) => file.type === type) || file.size === 0 || file.size > maxBytes) {
      setNotice("Сиғими 10 МБдан ошмаган PNG, JPG ёки WebP расм танланг."); return;
    }
    const work = attempt.current ??= { upload: newOperationKey(), attach: newOperationKey() };
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    let definitiveFailure = false;
    try {
      if (!work.evidenceId) {
        const upload = await sameOriginPost("/api/v1/owner/evidence?kind=listing_capture", file.type, file, work.upload);
        if (!upload.ok) { definitiveFailure = [400, 413, 415].includes(upload.status); throw new Error("upload"); }
        const evidence = evidenceRecordSchema.parse(await upload.json());
        if (evidence.kind !== "listing_capture" || evidence.content_type !== file.type) throw new Error("upload_mismatch");
        work.evidenceId = evidence.id;
      }
      const body = {
        evidence_id: work.evidenceId,
        ...(alts.tj.trim() ? { alt_tj: alts.tj.trim() } : {}),
        ...(alts.ru.trim() ? { alt_ru: alts.ru.trim() } : {}),
      };
      const bound = await sameOriginPost(`/api/v1/owner/skus/${encodeURIComponent(sku)}/media`, "application/json", JSON.stringify(body), work.attach);
      if (!bound.ok) throw new Error("bind");
      const { media } = responseSchema.parse(await bound.json());
      if (media.sku_id !== sku || media.evidence_id !== work.evidenceId || media.rights_state !== "UNKNOWN" ||
          media.accuracy_state !== "PENDING" || media.public_renderable) throw new Error("bind_mismatch");
      saved();
    } catch {
      if (definitiveFailure) attempt.current = undefined;
      else setLocked(true);
      setNotice(definitiveFailure ? "Файл қабул қилинмади. Формат ва ўлчамини текширинг."
        : "Бириктириш тасдиқланмади. Шу файл билан қайта урининг.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const input = "mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base";
  return <form onSubmit={(event) => void save(event)} data-admin-no-snapshot data-testid="owner-private-media-form"
    className="mb-4 space-y-3 rounded-xl border border-divider p-4">
    <h2 className="font-semibold">Расм далилини қўшиш</h2>
    <p className="text-sm text-ink-secondary">Чоп этилмайди. Фойдаланиш ҳуқуқи ва товарга мослик алоҳида текширилади.</p>
    <fieldset disabled={busy || locked} className="grid gap-2 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">Расм файли
        <input className={input} type="file" accept={formats.join(",")} required onChange={(e) => { setFile(e.target.files?.[0]); setNotice(""); }} />
      </label>
      <label className="text-sm">Расм тавсифи (тожикча)
        <input className={input} value={alts.tj} maxLength={240} onChange={(e) => setAlts({ ...alts, tj: e.target.value })} />
      </label>
      <label className="text-sm">Расм тавсифи (русча)
        <input className={input} value={alts.ru} maxLength={240} onChange={(e) => setAlts({ ...alts, ru: e.target.value })} />
      </label>
    </fieldset>
    {notice && <p role="alert" className="text-sm text-cinnabar-dark">{notice}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" pending={busy} variant="primary">Расмни бириктириш</Button>
      <Button type="button" onClick={() => { if (requestAdminLeave()) close(); }}>Бекор қилиш</Button>
    </div>
  </form>;
}
