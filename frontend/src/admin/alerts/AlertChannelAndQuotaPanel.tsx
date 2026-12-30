// Step 16.7: Uzbek Cyrillic admin controls for owner Telegram-only alert
// channel configuration and manual resource quota check snapshots (S16.03a, S16.04a).
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

export const telegramChannelReadSchema = z.object({
  channel: z
    .object({
      id: z.string(),
      chat_hint: z.string(),
      verified: z.boolean(),
      quiet_start_hour_local: z.number().int(),
      quiet_end_hour_local: z.number().int(),
      timezone: z.string(),
      active: z.boolean(),
      updated_at: z.string(),
    })
    .nullable(),
});

export type TelegramAlertChannelData = z.infer<typeof telegramChannelReadSchema>["channel"];

const QUOTA_KINDS = [
  { id: "worker_requests", label: "Worker сўровлари", unit: "requests/day" },
  { id: "d1_storage", label: "D1 хотираси", unit: "MB" },
  { id: "d1_reads", label: "D1 ўқишлари", unit: "rows/day" },
  { id: "r2_storage", label: "R2 жойи", unit: "MB" },
  { id: "job_queue", label: "Вазифалар навбати", unit: "jobs" },
  { id: "agent_health", label: "Агент ҳолати", unit: "pct" },
  { id: "backup_freshness", label: "Захира нусхаси", unit: "hours" },
] as const;

export function OwnerTelegramChannelView({
  channel,
  onSaved,
}: {
  readonly channel: TelegramAlertChannelData;
  readonly onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [chatId, setChatId] = useState("");
  const [quietStart, setQuietStart] = useState(String(channel?.quiet_start_hour_local ?? 22));
  const [quietEnd, setQuietEnd] = useState(String(channel?.quiet_end_hour_local ?? 9));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/reports/telegram-channel", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          telegramChatId: chatId.trim(),
          quietStartHourLocal: Number.parseInt(quietStart, 10),
          quietEndHourLocal: Number.parseInt(quietEnd, 10),
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Telegram чат созламасини сақлаб бўлмади.");
        return;
      }
      setNotice("Эга огоҳлантириш Telegram канали янгиланди.");
      setChatId("");
      setOpen(false);
      onSaved();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <div data-testid="owner-telegram-channel-panel" className="mt-4 rounded-xl border border-divider bg-paper p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong>Эга огоҳлантириш канали (фақат Telegram)</strong>
          <p className="text-xs text-ink-secondary">
            {channel
              ? `Уланган чат: ${channel.chat_hint} · Сокин соатлар: ${channel.quiet_start_hour_local}:00–${channel.quiet_end_hour_local}:00 (${channel.timezone})`
              : "Ҳали созланмаган. Мижоз Push ёки Inbox’га юборилмайди."}
          </p>
        </div>
        {!open && (
          <Button type="button" onClick={() => { setOpen(true); setError(null); setNotice(null); }}>
            {channel ? "Канални янгилаш" : "Telegram чат улаш"}
          </Button>
        )}
      </div>
      {notice && <p role="status" className="mt-2 text-xs font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-xs font-medium text-cinnabar-dark">{error}</p>}
      {open && (
        <form onSubmit={(e) => void save(e)} className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block font-medium">
            Telegram Chat ID
            <input type="text" required minLength={3} maxLength={64} value={chatId} onChange={(e) => setChatId(e.target.value)} className={field} />
          </label>
          <label className="block font-medium">
            Сокин вақт боши (0–23)
            <input type="number" min={0} max={23} required value={quietStart} onChange={(e) => setQuietStart(e.target.value)} className={field} />
          </label>
          <label className="block font-medium">
            Сокин вақт охири (0–23)
            <input type="number" min={0} max={23} required value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} className={field} />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-3">
            <Button type="submit" variant="primary" disabled={busy}>Сақлаш</Button>
            <Button type="button" disabled={busy} onClick={() => setOpen(false)}>Бекор қилиш</Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function OwnerTelegramChannelPanel() {
  const state = useOwnerRead("/api/v1/owner/reports/telegram-channel", telegramChannelReadSchema, 8_000);
  if (state.status === "ready") {
    return <OwnerTelegramChannelView channel={state.data.channel} onSaved={state.retry} />;
  }
  if (state.status === "failed") return <OwnerReadMessage lang="tj" uzbek state={state} rows={1} />;
  return null;
}

export function RecordQuotaCheckControl({ onRecorded }: { readonly onRecorded: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<(typeof QUOTA_KINDS)[number]["id"]>("d1_storage");
  const [measured, setMeasured] = useState("");
  const [limit, setLimit] = useState("");
  const [remedy, setRemedy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);

  const selected = QUOTA_KINDS.find((q) => q.id === kind) ?? QUOTA_KINDS[0];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const mVal = measured.trim() === "" ? null : Number(measured);
    const lVal = limit.trim() === "" ? null : Number(limit);
    if ((mVal !== null && (!Number.isFinite(mVal) || mVal < 0)) || (lVal !== null && (!Number.isFinite(lVal) || lVal <= 0))) {
      setError("Ўлчов ва лимит қийматларини тўғри киритинг.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/reports/quotas", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          resourceKind: kind,
          measuredValue: mVal,
          limitValue: lVal,
          unit: selected.unit,
          proposedRemedy: remedy.trim() || null,
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Квота текширувини сақлаб бўлмади.");
        return;
      }
      setNotice("Ресурс текшируви қайд этилди.");
      setMeasured("");
      setLimit("");
      setRemedy("");
      setOpen(false);
      onRecorded();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <div data-testid="quota-check-control" className="mt-3 px-2">
      {!open && (
        <Button type="button" onClick={() => { setOpen(true); setError(null); setNotice(null); }}>
          Ресурс текширувини қайд этиш
        </Button>
      )}
      {notice && <p role="status" className="mt-2 text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-cinnabar-dark">{error}</p>}
      {open && (
        <form onSubmit={(e) => void submit(e)} className="mt-2 grid gap-3 rounded-xl border border-divider bg-paper p-4 text-sm sm:grid-cols-2">
          <label className="block font-medium">
            Ресурс
            <select className={field} value={kind} onChange={(e) => setKind(e.target.value as (typeof QUOTA_KINDS)[number]["id"])}>
              {QUOTA_KINDS.map((q) => (
                <option key={q.id} value={q.id}>{q.label}</option>
              ))}
            </select>
          </label>
          <label className="block font-medium">
            Жорий ўлчов ({selected.unit}, номаълум бўлса бўш)
            <input type="text" inputMode="decimal" value={measured} onChange={(e) => setMeasured(e.target.value)} className={field} />
          </label>
          <label className="block font-medium">
            Лимит ({selected.unit}, номаълум бўлса бўш)
            <input type="text" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} className={field} />
          </label>
          <label className="block font-medium">
            Таклиф этилган чора (ихтиёрий)
            <input type="text" maxLength={400} value={remedy} onChange={(e) => setRemedy(e.target.value)} className={field} />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy}>Қайд этиш</Button>
            <Button type="button" disabled={busy} onClick={() => setOpen(false)}>Бекор қилиш</Button>
          </div>
        </form>
      )}
    </div>
  );
}
