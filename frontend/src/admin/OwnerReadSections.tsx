// Reuses the standalone owner's session. Fetch only while the selected section
// is mounted; do not cache a prior owner response across section visits.
import { ownerCustomRequestQueueSchema, ownerLakLakSnapshotSchema } from "@hsk-ai-shop/shared";
import { useEffect, useState } from "react";
import type { ZodType } from "zod";
import type { Lang } from "./access/copy";
import { newOperationKey } from "./access/api";
import { LakLakFinanceEvidence } from "./finance/LakLakFinanceEvidence";
import { LakLakReadOnlySnapshot } from "./marketplace/LakLakEvidencePanel";
import { A031ActionQueue } from "./queue/A031ActionQueue";

const LAKLAK_SUMMARY_PATH = "/api/v1/owner/marketplace/laklak/summary";

type ReadState<T> = { status: "loading" } | { status: "failed"; offline: boolean; timeout?: true } | { status: "ready"; data: T };

export function useOwnerRead<T>(path: string, schema: ZodType<T>, timeoutMs?: number): ReadState<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; attempt: number; state: ReadState<T> }>();
  useEffect(() => {
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      if (timeoutMs !== undefined) deadline = setTimeout(() => {
        if (controller.signal.aborted) return;
        setResult({ path, attempt, state: { status: "failed", offline: !navigator.onLine, timeout: true } });
        controller.abort();
      }, timeoutMs);
      try {
        const response = await fetch(path, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("owner_read_failed");
        const data = schema.parse(await response.json());
        if (!controller.signal.aborted) setResult({ path, attempt, state: { status: "ready", data } });
      } catch {
        if (!controller.signal.aborted) setResult({ path, attempt, state: { status: "failed", offline: !navigator.onLine } });
      } finally {
        clearTimeout(deadline);
      }
    });
    return () => { clearTimeout(deadline); controller.abort(); };
  }, [attempt, path, schema, timeoutMs]);
  const state: ReadState<T> = result?.path === path && result.attempt === attempt ? result.state : { status: "loading" };
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

export function OwnerReadMessage({ lang, state, rows = 3 }: {
  lang: Lang; state: { status: "loading" } | { status: "failed"; offline: boolean; timeout?: true; retry: () => void }; rows?: number;
}) {
  const ru = lang === "ru";
  return state.status === "failed"
    ? <div role="alert" className="flex min-h-20 flex-wrap items-center justify-between gap-3 rounded-xl bg-card-surface px-4 py-3">
        <span>{state.offline ? (ru ? "Нет подключения к интернету." : "Ба интернет пайваст нестед.") : (state.timeout ? (ru ? "Источник не ответил вовремя." : "Манбаъ сари вақт ҷавоб надод.") : (ru ? "Не удалось загрузить данные." : "Маълумот бор нашуд."))}</span>
        <button type="button" onClick={state.retry} className="min-h-11 rounded-lg px-3 font-semibold text-cinnabar-dark">{ru ? "Повторить" : "Такрор"}</button>
      </div>
    : <div role="status" aria-label={ru ? "Загрузка…" : "Боргирӣ…"} className="divide-y divide-divider">{Array.from({ length: rows }, (_, index) =>
      <div key={index} aria-hidden="true" className="flex min-h-20 items-center gap-6 px-2">
        <span className="h-5 w-1/3 animate-pulse rounded-md bg-card-surface motion-reduce:animate-none" />
        <span className="h-5 w-1/4 animate-pulse rounded-md bg-card-surface motion-reduce:animate-none" />
        <span className="ml-auto h-7 w-1/5 animate-pulse rounded-full bg-card-surface motion-reduce:animate-none" />
      </div>)}</div>;
}

export function LiveLakLakSnapshot({ lang }: { lang: Lang }) {
  const state = useOwnerRead(LAKLAK_SUMMARY_PATH, ownerLakLakSnapshotSchema);
  return state.status === "ready"
    ? <LakLakReadOnlySnapshot lang={lang} snapshot={state.data} />
    : <OwnerReadMessage lang={lang} state={state} />;
}

export function LiveCustomRequestQueue({ lang, query = "" }: { lang: Lang; query?: string }) {
  const path = "/api/v1/owner/queue/custom-requests";
  const state = useOwnerRead(path, ownerCustomRequestQueueSchema);
  const [prepared, setPrepared] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function prepare(ref: string) {
    if (busy !== null) return;
    setBusy(ref);
    setFailed(false);
    try {
      const result = await fetch(`${path}/${encodeURIComponent(ref)}/prepare`, {
        method: "POST", credentials: "same-origin", headers: { "Idempotency-Key": newOperationKey() },
      });
      if (!result.ok) throw new Error("prepare_failed");
      setPrepared((old) => new Set([...old, ref]));
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }
  return state.status === "ready"
    ? <>
      {failed && <p role="alert">{lang === "ru" ? "Не удалось подготовить задачу." : "Вазифа омода нашуд."}</p>}
      <A031ActionQueue lang={lang} items={[]} preparingRef={busy} onPrepareSourcing={prepare} requestsFiltered={query.trim() !== ""}
        customQueue={{ ...state.data, requests: state.data.requests.filter((item) => !query.trim() || item.public_ref.toLowerCase().includes(query.trim().toLowerCase()) || item.text.toLowerCase().includes(query.trim().toLowerCase())).map((request) =>
          prepared.has(request.public_ref) ? { ...request, sourcing: "prepared" } : request) }} />
    </>
    : <OwnerReadMessage lang={lang} state={state} rows={4} />;
}

export function LiveFinanceEvidence({ lang }: { lang: Lang }) {
  const state = useOwnerRead(LAKLAK_SUMMARY_PATH, ownerLakLakSnapshotSchema);
  return <LakLakFinanceEvidence lang={lang} state={state.status} snapshot={state.status === "ready" ? state.data : null} />;
}
