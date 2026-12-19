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

type ReadState<T> = { status: "loading" } | { status: "failed" } | { status: "ready"; data: T };

export function useOwnerRead<T>(path: string, schema: ZodType<T>): ReadState<T> {
  const [state, setState] = useState<ReadState<T>>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    }).then(async (response) => {
      if (!response.ok) throw new Error("owner_read_failed");
      const data = schema.parse(await response.json());
      if (!controller.signal.aborted) setState({ status: "ready", data });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ status: "failed" });
    });
    return () => controller.abort();
  }, [path, schema]);
  return state;
}

function ReadMessage({ lang, failed }: { lang: Lang; failed: boolean }) {
  return failed
    ? <p role="alert">{lang === "ru" ? "Не удалось загрузить данные." : "Маълумот бор нашуд."}</p>
    : <p role="status">{lang === "ru" ? "Загрузка…" : "Боргирӣ…"}</p>;
}

export function LiveLakLakSnapshot({ lang }: { lang: Lang }) {
  const state = useOwnerRead(LAKLAK_SUMMARY_PATH, ownerLakLakSnapshotSchema);
  return state.status === "ready"
    ? <LakLakReadOnlySnapshot lang={lang} snapshot={state.data} />
    : <ReadMessage lang={lang} failed={state.status === "failed"} />;
}

export function LiveCustomRequestQueue({ lang }: { lang: Lang }) {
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
      <A031ActionQueue lang={lang} items={[]} preparingRef={busy} onPrepareSourcing={prepare}
        customQueue={{ ...state.data, requests: state.data.requests.map((request) =>
          prepared.has(request.public_ref) ? { ...request, sourcing: "prepared" } : request) }} />
    </>
    : <ReadMessage lang={lang} failed={state.status === "failed"} />;
}

export function LiveFinanceEvidence({ lang }: { lang: Lang }) {
  const state = useOwnerRead(LAKLAK_SUMMARY_PATH, ownerLakLakSnapshotSchema);
  return <LakLakFinanceEvidence lang={lang} state={state.status} snapshot={state.status === "ready" ? state.data : null} />;
}
