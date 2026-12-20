import { useRef, useState } from "react";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";

export function AlertDecision({ id, revision, state, done }: { id: string; revision: number; state: "OPEN" | "ACKNOWLEDGED" | "RESOLVED"; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef<string | undefined>(undefined);
  const pending = useRef(false);
  if (state === "RESOLVED") return null;
  const action = state === "OPEN" ? "acknowledge" : "resolve";
  const expected = state === "OPEN" ? "ACKNOWLEDGED" : "RESOLVED";
  async function submit() {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    key.current ??= newOperationKey();
    try {
      const response = await fetch(`/api/v1/owner/reports/alerts/${encodeURIComponent(id)}/${action}`, {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key.current },
        body: JSON.stringify({ expected_revision: revision }),
      });
      if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (response.status === 409) { done(); return; }
      if (!response.ok) throw Error("unavailable");
      z.object({ state: z.literal(expected), revision: z.literal(revision + 1) }).parse(await response.json());
      done();
    } catch { setError("Ўзгариш тасдиқланмади. Қайта урининг."); }
    finally { pending.current = false; setBusy(false); }
  }
  return <div className="mt-1" data-admin-no-snapshot>
    <Button type="button" pending={busy} onClick={() => void submit()}>{state === "OPEN" ? "Кўрилди" : "Ҳал қилинди"}</Button>
    {error && <p role="alert" className="text-xs">{error}</p>}
  </div>;
}
