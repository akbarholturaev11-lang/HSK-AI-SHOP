import { useState } from "react";
import type { AdminSourceSummary } from "@hsk-ai-shop/shared";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";

const INTERVALS: readonly { label: string; value: 12 | 24 | null }[] = [
  { label: "Ўчиқ", value: null },
  { label: "24 соат", value: 24 },
  { label: "12 соат", value: 12 },
];

export function SourceMonitorControls({
  skuId,
  sources,
  onReload,
}: {
  skuId: string;
  sources: readonly AdminSourceSummary[];
  onReload: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function setMonitor(source: AdminSourceSummary, hours: 12 | 24 | null) {
    if (busyId !== null) return;
    setBusyId(source.id);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch(`/api/v1/owner/sources/${encodeURIComponent(source.id)}/monitor`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          [OPERATION_KEY_HEADER]: newOperationKey(),
        },
        body: JSON.stringify({
          expected_revision: source.revision,
          monitor_interval_hours: hours,
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Кузатув оралиғини сақлаб бўлмади.");
        return;
      }
      setStatus(hours ? `Манба ҳар ${hours} соатда текшириладиган қилиб сақланди.` : "Автоматик кузатув ўчирилди.");
      onReload();
    } catch {
      setError("Тармоқ хатоси юз берди.");
    } finally {
      setBusyId(null);
    }
  }

  async function scheduleNow() {
    if (scheduling) return;
    setScheduling(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/v1/owner/sources/schedule-checks", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          [OPERATION_KEY_HEADER]: newOperationKey(),
        },
        body: JSON.stringify({ sku_id: skuId }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Текширув вазифасини навбатга қўйиб бўлмади.");
        return;
      }
      const body = (await res.json()) as { scheduled?: number; deduplicated?: number; skipped_fresh?: number };
      setStatus(
        `Агент навбати: янги ${body.scheduled ?? 0}, мавжуд ${body.deduplicated ?? 0}, янгиланган (свежий) ${body.skipped_fresh ?? 0}.`,
      );
      onReload();
    } catch {
      setError("Тармоқ хатоси юз берди.");
    } finally {
      setScheduling(false);
    }
  }

  return (
    <div className="mt-3 space-y-2.5" data-testid={`sku-source-monitors-${skuId}`} data-admin-no-snapshot>
      {status && (
        <p role="status" className="rounded-xl bg-jade-soft p-2.5 text-xs font-semibold text-jade-ink">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-cinnabar-soft p-2.5 text-xs font-semibold text-cinnabar-dark">
          {error}
        </p>
      )}
      <ul className="space-y-2 text-sm">
        {sources.map((src) => {
          const current = src.monitor_interval_hours ?? null;
          return (
            <li
              key={src.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2.5"
            >
              <div className="min-w-0">
                <strong className="uppercase">{src.provider}</strong> ·{" "}
                <span className="text-ink-secondary">
                  {src.price_minor !== null && src.currency ? `${(src.price_minor / 100).toFixed(2)} ${src.currency}` : "Нархсиз"}
                </span>
                <span className="block text-xs text-ink-secondary">
                  {src.usable ? "Тасдиқланган" : "Қайта текшириш керак"} · v{src.revision}
                </span>
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label={`${src.provider} кузатув оралиғи`}>
                {INTERVALS.map((opt) => {
                  const active = current === opt.value;
                  const unverifiedBlocked = opt.value !== null && src.verification_state !== "VERIFIED";
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      disabled={busyId !== null || unverifiedBlocked}
                      title={unverifiedBlocked ? "Аввал манба тасдиқланиши керак" : undefined}
                      aria-pressed={active}
                      onClick={() => void setMonitor(src, opt.value)}
                      className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold disabled:opacity-50 ${
                        active ? "bg-ink text-paper-raised" : "bg-card-surface text-ink"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <Button type="button" pending={scheduling} onClick={() => void scheduleNow()}>
        Ҳозир текширишга бериш
      </Button>
    </div>
  );
}
