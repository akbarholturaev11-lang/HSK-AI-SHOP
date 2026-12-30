// Owner continuation controls for unfinished marketing publications
// (resume_held, reconcile_confirmed, cancel) via POST .../publications/:id/continue.
import { useRef, useState, type FormEvent } from "react";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import type { Publication } from "./read";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

function continuationError(code: string | null): string {
  switch (code) {
    case "step_up_required":
      return "Қайта навбатга қўйиш учун passkey билан тасдиқлаш керак.";
    case "offer_out_of_stock":
      return "Товар қолдиғи йўқ. Аввал қолдиқни янгиланг.";
    case "offer_price_changed":
      return "Матндаги нарх ҳозирги нарх билан мос эмас.";
    case "automation_paused":
      return "Автоматика тўхтатилган. Аввал паузани ечинг.";
    case "invalid_request":
      return "Квитансия ёки пост ID форматини текширинг.";
    default:
      return "Амал бажарилмади. Ҳолатни янгилаб қайта урининг.";
  }
}

export interface PublicationActionsProps {
  readonly publication: Publication;
  readonly onUpdated: () => void;
}

export function PublicationActions({ publication: p, onUpdated }: PublicationActionsProps) {
  const [reconciling, setReconciling] = useState(false);
  const [receiptRef, setReceiptRef] = useState("");
  const [postId, setPostId] = useState("");
  const [postUrl, setPostUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  if (p.confirmed || p.state === "CANCELLED" || p.state === "DISPATCHING") return null;

  async function run(body: Record<string, unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/owner/marketing/publications/${encodeURIComponent(p.id)}/continue`, {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        const parsed = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        setError(parsed?.error?.code ?? `http_${String(res.status)}`);
        return;
      }
      setReconciling(false);
      onUpdated();
    } catch {
      setError("network");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function submitReconcile(e: FormEvent) {
    e.preventDefault();
    const url = postUrl.trim();
    void run({
      action: "reconcile_confirmed",
      zernio_receipt_ref: receiptRef.trim(),
      external_post_id: postId.trim(),
      ...(url.length > 0 ? { external_post_url: url } : {}),
    });
  }

  return (
    <div className="mt-2 space-y-2" data-testid={`publication-actions-${p.id}`}>
      {error && (
        <p role="alert" className="text-sm text-cinnabar-dark">
          {continuationError(error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(p.state === "HELD" || p.state === "BLOCKED") && (
          <Button type="button" variant="primary" pending={busy} onClick={() => void run({ action: "resume_held" })}>
            Қайта навбатга қўйиш
          </Button>
        )}
        {p.state === "UNKNOWN" && !reconciling && (
          <Button type="button" variant="primary" disabled={busy} onClick={() => setReconciling(true)}>
            Ташқи нашрни тасдиқлаш
          </Button>
        )}
        <Button type="button" disabled={busy} onClick={() => void run({ action: "cancel" })}>
          Бекор қилиш
        </Button>
      </div>
      {p.state === "UNKNOWN" && reconciling && (
        <form className="space-y-2 rounded-xl border border-divider p-3" onSubmit={submitReconcile}>
          <fieldset disabled={busy} className="grid gap-2">
            <label className="text-sm font-medium">
              Zernio квитансияси
              <input
                required
                maxLength={128}
                placeholder="zernio:..."
                className={field}
                value={receiptRef}
                onChange={(e) => setReceiptRef(e.target.value)}
              />
            </label>
            <label className="text-sm font-medium">
              Пост ID
              <input
                required
                maxLength={128}
                className={field}
                value={postId}
                onChange={(e) => setPostId(e.target.value)}
              />
            </label>
            <label className="text-sm font-medium">
              Пост ҳаволаси (ихтиёрий)
              <input
                type="url"
                maxLength={256}
                placeholder="https://..."
                className={field}
                value={postUrl}
                onChange={(e) => setPostUrl(e.target.value)}
              />
            </label>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" pending={busy}>
              Тасдиқлашни сақлаш
            </Button>
            <Button type="button" disabled={busy} onClick={() => setReconciling(false)}>
              Ёпиш
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
