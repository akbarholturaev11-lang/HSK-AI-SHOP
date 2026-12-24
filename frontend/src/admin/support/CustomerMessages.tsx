// S04.01k: buyers' messages from the site and the bot. The answer reaches the
// buyer on the site's help page; an Inbox notice tells them it is there.
import { useCallback, useEffect, useRef, useState } from "react";
import { OPERATION_KEY_HEADER, ownerSupportCaseSchema, ownerSupportListSchema, type OwnerSupportAnswer, type OwnerSupportCase, type OwnerSupportList } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";

type View = "open" | "resolved";
const STATUS = { open: "Янги", in_progress: "Кўрилмоқда", resolved: "Ҳал қилинган" } as const;
const clock = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Dushanbe" });

async function ownerFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api/v1/owner/support${path}`, { credentials: "same-origin", cache: "no-store", ...init, signal: init.signal ?? AbortSignal.timeout(15_000) });
  if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
  return response;
}

export function CustomerMessageCard({ item, onSaved, onConflict }: { item: OwnerSupportCase; onSaved: (status: OwnerSupportCase["status"]) => void; onConflict: () => void }) {
  const [reply, setReply] = useState(item.reply ?? "");
  const [busy, setBusy] = useState<OwnerSupportCase["status"]>();
  const [notice, setNotice] = useState("");
  const last = useRef<{ body: string; key: string }>(undefined);
  const text = reply.trim();
  const changed = text !== (item.reply ?? "");
  useAdminLeaveGuard(changed || busy !== undefined, useCallback(() => window.confirm("Юборилмаган жавоб бор. Сақламасдан чиқасизми?"), []));
  const send = async (status: OwnerSupportCase["status"]) => {
    if (busy) return;
    const body = JSON.stringify({ expected_revision: item.revision, status, ...(changed ? { reply: text } : {}) } satisfies OwnerSupportAnswer);
    if (last.current?.body !== body) last.current = { body, key: newOperationKey() };
    setBusy(status); setNotice("");
    try {
      const response = await ownerFetch(`/${encodeURIComponent(item.id)}`, { method: "POST", body,
        headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: last.current.key } });
      if (response.status === 409) return onConflict();
      if (!response.ok) throw new Error("support");
      onSaved(z.object({ case: ownerSupportCaseSchema }).parse(await response.json()).case.status);
    } catch {
      setNotice("Сақлаш тасдиқланмади. Шу тугмани қайта босинг, жавоб икки марта кетмайди.");
    } finally {
      setBusy(undefined);
    }
  };
  const done = item.status === "resolved";
  return <li className="rounded-2xl bg-paper-raised p-4 sm:p-5" data-support-case={item.id}>
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-secondary">
      <strong className="font-semibold text-ink">{STATUS[item.status]}</strong>
      <time dateTime={item.created_at}>{clock.format(new Date(item.created_at))}</time>
      <span>{item.channel === "telegram" ? "Telegram бот" : "Сайт"}</span>
      {item.order_ref && <span>Буюртма {item.order_ref}</span>}
      {item.customer_status !== "active" && <span>{item.customer_status === "deleted" ? "Ҳисоб ўчирилган" : "Ҳисоб ўчирилиш навбатида"}</span>}
    </p>
    <p className="mt-2 whitespace-pre-wrap text-[15px] leading-6 [overflow-wrap:anywhere]">{item.message}</p>
    {item.customer_status === "deleted" ? <p className="mt-3 text-sm text-ink-secondary">Жавоб етиб бормайди: мижоз ҳисоби ўчирилган.</p> :
      <label className="mt-3 block text-sm font-semibold">Жавоб (тожикча ёки русча)
        <textarea value={reply} maxLength={2000} rows={3} disabled={busy !== undefined} onChange={(event) => { setReply(event.target.value); setNotice(""); }}
          className="mt-1 block w-full rounded-lg border border-ink-secondary bg-paper px-3 py-2 text-base font-normal" />
      </label>}
    {item.replied_at && <p className="mt-1 text-xs text-ink-secondary">Охирги жавоб: {clock.format(new Date(item.replied_at))}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      {done ? <>
        <Button variant="primary" pending={busy === "resolved"} disabled={!changed || text.length < 2} onClick={() => void send("resolved")}>Янги жавобни юбориш</Button>
        <Button pending={busy === "in_progress"} onClick={() => void send("in_progress")}>Қайта очиш</Button>
      </> : <>
        <Button variant="primary" pending={busy === "resolved"} disabled={changed && text.length < 2} onClick={() => void send("resolved")}>{changed ? "Жавоб бериб ёпиш" : "Ёпиш"}</Button>
        <Button pending={busy === "in_progress"} disabled={changed ? text.length < 2 : item.status === "in_progress"} onClick={() => void send("in_progress")}>{changed ? "Жавоб бериб очиқ қолдириш" : "Кўрилмоқда деб белгилаш"}</Button>
      </>}
    </div>
    {notice && <p role="alert" className="mt-2 text-sm font-semibold text-cinnabar-dark">{notice}</p>}
  </li>;
}

export function CustomerMessages() {
  const [view, select] = useState<View>("open");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<{ view: View; revision: number; data?: OwnerSupportList }>();
  useEffect(() => {
    const controller = new AbortController();
    const start = setTimeout(() => void ownerFetch(`?view=${view}`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("support");
      return ownerSupportListSchema.parse(await response.json());
    }).then((data) => { if (!controller.signal.aborted) setResult({ view, revision, data }); },
      () => { if (!controller.signal.aborted) setResult({ view, revision }); }), 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [view, revision]);
  const current = result?.view === view && result.revision === revision ? result : undefined;
  const reload = (message: string) => { setNotice(message); setRevision((n) => n + 1); };
  return <section data-testid="customer-messages" lang="uz-Cyrl" className="mx-auto max-w-[860px] pb-10 pt-6" aria-busy={!current || undefined}>
    <h1 className="text-[26px] font-bold leading-9">Мижоз хатлари</h1>
    <p className="mt-1 text-sm leading-5 text-ink-secondary">Мижоз жавобни сайтдаги «Кумак» бўлимида ўқийди, «Паёмҳо»га эса хабар тушади. Карта рақами, парол ёки код сўраманг.</p>
    <div role="group" aria-label="Хатлар ҳолати" className="mt-4 flex gap-2">
      {([["open", "Очиқ"], ["resolved", "Ёпилган"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={view === id}
        onClick={() => { select(id); setNotice(""); }} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${view === id ? "bg-cinnabar-soft text-cinnabar-dark" : "bg-paper-raised text-ink"}`}>
        {label}{id === "open" && current?.data ? ` · ${current.data.open_count}` : ""}</button>)}
    </div>
    {notice && <p role="status" className="mt-3 rounded-xl bg-paper-raised px-4 py-3 text-sm font-semibold">{notice}</p>}
    {!current ? <div role="status" className="mt-4 h-40 animate-pulse rounded-2xl bg-paper-raised motion-reduce:animate-none"><span className="sr-only">Юкланяпти…</span></div>
      : !current.data ? <p role="alert" className="mt-4 rounded-2xl bg-paper-raised p-4">Хатлар юкланмади.
        <button type="button" onClick={() => reload("")} className="ml-2 min-h-11 font-semibold text-cinnabar-dark">Қайта уриниш</button></p>
      : current.data.cases.length === 0 ? <p role="status" className="mt-4 rounded-2xl bg-paper-raised p-4">{view === "open" ? "Жавоб кутаётган хат йўқ." : "Ёпилган хат йўқ."}</p>
      : <ul className="mt-4 grid gap-3">{current.data.cases.map((item) => <CustomerMessageCard key={`${item.id}:${item.revision}`} item={item}
        onSaved={(status) => reload(status === "resolved" ? "Сақланди. Хат ёпилди." : "Сақланди. Хат очиқ қолди.")}
        onConflict={() => reload("Бу хат бошқа ойнада ўзгарган. Рўйхат янгиланди, жавобни қайта текширинг.")} />)}</ul>}
    {current?.data?.has_more && <p className="mt-3 text-sm text-ink-secondary">{view === "open" ? "Энг эски 50 та хат кўрсатилди. Уларни ёпсангиз, кейингилари чиқади." : "Охирги 50 та хат кўрсатилди."}</p>}
  </section>;
}
