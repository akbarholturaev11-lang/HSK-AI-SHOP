// Reuses the standalone owner's session. Fetch only while the selected section
// is mounted; do not cache a prior owner response across section visits.
import { ownerCustomRequestQueueSchema } from "@hsk-ai-shop/shared";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { ZodType } from "zod";
import type { Lang } from "./access/copy";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "./access/api";

import { A031ActionQueue } from "./queue/A031ActionQueue";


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
        if (!response.ok) {
          if (response.status === 401 && !controller.signal.aborted) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
          throw new Error("owner_read_failed");
        }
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

export function OwnerReadMessage({ lang, state, rows = 3, uzbek = false }: {
  lang: Lang; state: { status: "loading" } | { status: "failed"; offline: boolean; timeout?: true; retry: () => void }; rows?: number; uzbek?: boolean;
}) {
  const ru = lang === "ru";
  return state.status === "failed"
    ? <div role="alert" className="flex min-h-20 flex-wrap items-center justify-between gap-3 rounded-xl bg-card-surface px-4 py-3">
        <span>{uzbek ? state.offline ? "Интернетга уланмаган." : state.timeout ? "Манба ўз вақтида жавоб бермади." : "Маълумот юкланмади." : state.offline ? (ru ? "Нет подключения к интернету." : "Ба интернет пайваст нестед.") : (state.timeout ? (ru ? "Источник не ответил вовремя." : "Манбаъ сари вақт ҷавоб надод.") : (ru ? "Не удалось загрузить данные." : "Маълумот бор нашуд."))}</span>
        <button type="button" onClick={state.retry} className="min-h-11 rounded-lg px-3 font-semibold text-cinnabar-dark">{uzbek ? "Қайта уриниш" : ru ? "Повторить" : "Такрор"}</button>
      </div>
    : <div role="status" aria-label={uzbek ? "Юкланяпти…" : ru ? "Загрузка…" : "Боргирӣ…"} className="divide-y divide-divider">{Array.from({ length: rows }, (_, index) =>
      <div key={index} aria-hidden="true" className="flex min-h-20 items-center gap-6 px-2">
        <span className="h-5 w-1/3 animate-pulse rounded-md bg-card-surface motion-reduce:animate-none" />
        <span className="h-5 w-1/4 animate-pulse rounded-md bg-card-surface motion-reduce:animate-none" />
        <span className="ml-auto h-7 w-1/5 animate-pulse rounded-full bg-card-surface motion-reduce:animate-none" />
      </div>)}</div>;
}

const sourcingPrepared = z.strictObject({ sourcing: z.literal("prepared") });
type SourcingAttempt =
  | { phase: "retry" | "recheck"; key: string }
  | { phase: "prepared" | "not_available" };

export function LiveCustomRequestQueue({ lang, query = "", uzbek = false }: { lang: Lang; query?: string; uzbek?: boolean }) {
  const path = "/api/v1/owner/queue/custom-requests";
  const state = useOwnerRead(path, ownerCustomRequestQueueSchema);
  const [attempts, setAttempts] = useState<ReadonlyMap<string, SourcingAttempt>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function prepare(ref: string) {
    if (active.current !== null) return;
    const prior = attempts.get(ref);
    if (prior?.phase === "prepared" || prior?.phase === "not_available") return;
    const key = prior && "key" in prior ? prior.key : newOperationKey();
    const controller = new AbortController();
    const { signal } = controller;
    const init = { credentials: "same-origin", cache: "no-store", signal } as const;
    const store = (value: SourcingAttempt) => {
      if (!signal.aborted) setAttempts((old) => new Map(old).set(ref, value));
    };
    const expired = (response: Response) => {
      if (response.status !== 401) return false;
      if (!signal.aborted) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      return true;
    };
    active.current = controller;
    setBusy(ref);
    try {
      if (prior?.phase !== "recheck") {
        try {
          const response = await fetch(`${path}/${encodeURIComponent(ref)}/prepare`, {
            ...init, method: "POST", headers: { Accept: "application/json", "Idempotency-Key": key },
          });
          if (expired(response)) return;
          if (response.ok && sourcingPrepared.safeParse(await response.json()).success) {
            store({ phase: "prepared" });
            return;
          }
        } catch {
          // A lost/malformed response says nothing about the recorded effect.
        }
      }
      if (signal.aborted) return;

      // One read of the existing owner projection. The exact row, not a
      // successful HTTP status or absence from a limited list, is authoritative.
      try {
        const response = await fetch(path, { ...init, headers: { Accept: "application/json" } });
        if (expired(response)) return;
        if (response.ok) {
          const { requests } = ownerCustomRequestQueueSchema.parse(await response.json());
          const matching = requests.filter((item) => item.public_ref === ref);
          const row = matching.length === 1 ? matching[0] : undefined;
          if (row) {
            store(row.sourcing === "pending" ? { phase: "retry", key } : { phase: row.sourcing });
            return;
          }
        }
      } catch {
        // Keep the key; the next explicit check is still read-only.
      }
      store({ phase: "recheck", key });
    } finally {
      active.current = null;
      if (!signal.aborted) setBusy(null);
    }
  }
  const needle = query.trim().toLowerCase();
  return state.status === "ready"
    ? <A031ActionQueue lang={lang} uzbek={uzbek} items={[]} preparingRef={busy} onPrepareSourcing={prepare}
        requestsFiltered={needle !== ""} sourcingRecovery={(ref) => {
          const phase = attempts.get(ref)?.phase;
          return phase === "retry" || phase === "recheck" ? phase : undefined;
        }}
        customQueue={{ ...state.data, requests: state.data.requests.filter((item) =>
          !needle || item.public_ref.toLowerCase().includes(needle) || item.text.toLowerCase().includes(needle)).map((request) => {
          const phase = attempts.get(request.public_ref)?.phase;
          return phase === "prepared" || phase === "not_available" ? { ...request, sourcing: phase } : request;
        }) }} />
    : <OwnerReadMessage lang={lang} state={state} rows={4} uzbek={uzbek} />;
}
