import { useCallback, useRef, useState, type FormEvent } from "react";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";

export function TrackingEditor({ path, initial, revision, saved }: { path: string; initial: string | null; revision: number; saved: () => void }) {
  const [tracking, setTracking] = useState(initial ?? "");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<"unknown" | "conflict" | "invalid" | null>(null);
  const busy = useRef(false);
  const attempt = useRef<{ code: string; stamp: string; key: string } | null>(null);
  const dirty = tracking.trim() !== (initial ?? "");
  const canLeave = useCallback(() => !busy.current && (!dirty || window.confirm("Кузатув рақамини сақламасдан чиқасизми?")), [dirty]);
  useAdminLeaveGuard(dirty || pending, canLeave);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy.current || !dirty || result === "conflict") return;
    const code = tracking.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{1,79}$/.test(code)) { setResult("invalid"); return; }
    if (attempt.current?.code !== code) attempt.current = { code, stamp: new Date().toISOString(), key: newOperationKey() };
    busy.current = true; setPending(true); setResult(null);
    try {
      const response = await fetch(path, { method: "POST", cache: "no-store", credentials: "same-origin",
        headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: attempt.current.key },
        body: JSON.stringify({ expected_revision: revision, tracking_code: code, observed_at: attempt.current.stamp }),
      });
      if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (response.status === 409) { setResult("conflict"); return; }
      if (response.status === 400) { setResult("invalid"); return; }
      if (!response.ok) throw Error("unavailable");
      z.object({ revision: z.literal(revision + 1) }).parse(await response.json());
      saved();
    } catch { setResult("unknown"); }
    finally { busy.current = false; setPending(false); }
  }
  return <form className="mt-3 space-y-2 rounded-xl border border-divider p-3" onSubmit={(event) => void send(event)}
    data-admin-no-snapshot data-testid="parcel-tracking-editor">
    <label className="text-sm">Каргодаги кузатув рақами
      <input className="mt-1 min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base"
        value={tracking} maxLength={80} disabled={pending || result === "unknown" || result === "conflict"}
        onChange={(e) => { setTracking(e.target.value); setResult(null); }} />
    </label>
    <p className="text-sm text-ink-secondary">Фақат кузатув рақами ўзгаради. Қабул ёки топшириш тасдиқланмайди.</p>
    {result && <p role="alert" className="text-sm">{result === "invalid" ? "Кузатув рақамини текширинг."
      : result === "conflict" ? "Жўнатма ёки далил ўзгарган. Тафсилотни қайта очинг." : "Сақлаш тасдиқланмади. Шу рақам билан қайта урининг."}</p>}
    <Button type="submit" pending={pending} disabled={!dirty || result === "conflict"}>Кузатув рақамини сақлаш</Button>
  </form>;
}
