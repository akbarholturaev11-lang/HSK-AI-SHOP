import { useEffect, useState, type FormEvent } from "react";
import { customerSupportListSchema, type CustomerSupportCase, type CustomerSupportList } from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../../account/customerRead";
import { createCustomerWriter } from "../../account/customerWrite";
import type { Lang } from "../../locales";
import { formatDushanbeDate } from "../../locales/dushanbe-time";

const COPY = {
  tj: {
    label: "Паёми шумо", hint: "Рақами корт, парол ё рамзи тасдиқро нанависед.", send: "Фиристодан", sending: "Фиристода мешавад…",
    order: "Фармоиш", sent: "Паём фиристода шуд. Ҷавоб дар ҳамин ҷо ва дар «Паёмҳо» меояд.",
    short: "Саволро нависед.", conflict: "Шумо 10 саволи кушода доред. Ҷавоби онҳоро интизор шавед.",
    lost: "Фиристодан тасдиқ нашуд. Боз пахш кунед: паём ду бор сабт намешавад.",
    signedOut: "Аввал ба ҳисоб ворид шавед.", refused: "Паём фиристода нашуд. Матнро санҷед.",
    mine: "Саволҳои шумо", reply: "Ҷавоби мағоза", loading: "Саволҳои шумо бор мешаванд…",
    failed: "Саволҳои шумо бор нашуданд.", retry: "Боз кӯшиш кунед",
    status: { open: "Интизори ҷавоб", in_progress: "Дида баромада мешавад", resolved: "Ҳал шуд" },
  },
  ru: {
    label: "Ваше сообщение", hint: "Не пишите номер карты, пароль или код подтверждения.", send: "Отправить", sending: "Отправка…",
    order: "Заказ", sent: "Сообщение отправлено. Ответ придёт сюда и в «Сообщения».",
    short: "Напишите вопрос.", conflict: "У вас 10 открытых вопросов. Дождитесь ответа на них.",
    lost: "Отправка не подтверждена. Нажмите ещё раз: сообщение не сохранится дважды.",
    signedOut: "Сначала войдите в аккаунт.", refused: "Сообщение не отправлено. Проверьте текст.",
    mine: "Ваши вопросы", reply: "Ответ магазина", loading: "Загрузка ваших вопросов…",
    failed: "Не удалось загрузить ваши вопросы.", retry: "Повторить",
    status: { open: "Ждёт ответа", in_progress: "В работе", resolved: "Решён" },
  },
} as const;

const browserFetch: typeof fetch = (...args) => fetch(...args);
export async function readSupportCases(signal: AbortSignal, fetcher: typeof fetch = browserFetch): Promise<CustomerSupportList> {
  return withCustomerReadDeadline(signal, async (bounded) => {
    const response = await fetcher("/api/v1/customer/support", { credentials: "same-origin", cache: "no-store", signal: bounded });
    if (!response.ok) throw new Error("support_unavailable");
    return customerSupportListSchema.parse(await response.json());
  });
}

export function SupportCaseList({ lang, cases }: { lang: Lang; cases: readonly CustomerSupportCase[] }) {
  const t = COPY[lang];
  if (cases.length === 0) return null;
  return <section className="mt-8" aria-labelledby="shop-support-mine">
    <h2 id="shop-support-mine" className="mb-3 text-[22px] font-semibold leading-[29px]">{t.mine}</h2>
    <ul className="grid gap-3">{cases.map((item) => <li key={item.id} data-support-case={item.status} className="rounded-[16px] border border-divider p-4">
      <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] text-ink-secondary">
        <span><time dateTime={item.created_at}>{formatDushanbeDate(item.created_at, lang)}</time>{item.order_ref && ` · ${item.order_ref}`}</span>
        <span className={item.status === "resolved" ? "font-medium text-jade-ink" : "font-medium"}>{t.status[item.status]}</span>
      </p>
      <p className="mt-2 whitespace-pre-wrap text-[15px] leading-[22px] [overflow-wrap:anywhere]">{item.message}</p>
      {item.reply && <div className="mt-3 rounded-md bg-card-surface p-3">
        <p className="text-[13px] font-semibold">{t.reply}</p>
        <p className="mt-1 whitespace-pre-wrap text-[15px] leading-[22px] [overflow-wrap:anywhere]">{item.reply}</p>
      </div>}
    </li>)}</ul>
  </section>;
}

type Notice = "sent" | "short" | "conflict" | "lost" | "signedOut" | "refused";

/** Mount with a key per signed-in owner: neither the draft nor the list may
 * reach the next account on this device. */
export function SupportMessages({ lang, orderRef, fetcher = browserFetch }: { lang: Lang; orderRef?: string | undefined; fetcher?: typeof fetch }) {
  const t = COPY[lang];
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<{ reload: number; cases?: readonly CustomerSupportCase[] }>();
  const [write] = useState(() => createCustomerWriter(fetcher));
  useEffect(() => {
    const controller = new AbortController();
    const start = setTimeout(() => void readSupportCases(controller.signal, fetcher)
      .then(({ cases }) => { if (!controller.signal.aborted) setList({ reload, cases }); })
      .catch(() => { if (!controller.signal.aborted) setList((old) => ({ reload, ...(old?.cases ? { cases: old.cases } : {}) })); }), 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [reload, fetcher]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const text = message.trim();
    if (text.length < 2) return setNotice("short");
    setBusy(true); setNotice(undefined);
    const result = await write("POST", "support", { message: text, ...(orderRef ? { order_ref: orderRef } : {}) });
    setBusy(false);
    if (result.kind === "done") { setMessage(""); setReload((n) => n + 1); }
    setNotice(result.kind === "done" ? "sent" : result.kind === "conflict" ? "conflict" : result.kind === "unknown" ? "lost"
      : result.kind === "signed-out" ? "signedOut" : "refused");
  };
  const wrong = notice !== undefined && notice !== "sent";
  return <>
    <form onSubmit={(event) => void send(event)} className="mt-4 rounded-[16px] border border-divider p-4" noValidate>
      <label htmlFor="shop-support-message" className="block text-sm font-semibold">{t.label}</label>
      {orderRef && <p className="mt-1 text-[13px] text-ink-secondary">{t.order}: {orderRef}</p>}
      <textarea id="shop-support-message" value={message} maxLength={2000} rows={4} disabled={busy} aria-invalid={notice === "short" || notice === "refused"}
        aria-describedby="shop-support-hint shop-support-notice" onChange={(event) => { setMessage(event.target.value); if (notice) setNotice(undefined); }}
        className="mt-2 block w-full resize-y rounded-md border border-divider bg-paper-raised px-3 py-2.5 text-[16px] leading-6 text-ink" />
      <p id="shop-support-hint" className="mt-1.5 text-xs leading-4 text-ink-secondary">{t.hint}</p>
      <button type="submit" disabled={busy} aria-busy={busy || undefined}
        className="mt-3 min-h-12 w-full rounded-md bg-cinnabar-dark text-[16px] font-semibold text-paper-raised disabled:opacity-60">{busy ? t.sending : t.send}</button>
      <p id="shop-support-notice" role={wrong ? "alert" : "status"} className={`text-sm leading-5 ${notice ? "mt-3" : ""} ${wrong ? "text-cinnabar-dark" : "text-jade-ink"}`}>{notice && t[notice]}</p>
    </form>
    {list?.cases ? <SupportCaseList lang={lang} cases={list.cases} /> : list?.reload !== reload
      ? <p role="status" className="mt-4 text-sm text-ink-secondary">{t.loading}</p>
      : <p role="alert" className="mt-4 text-sm text-ink-secondary">{t.failed}
        <button type="button" onClick={() => setReload((n) => n + 1)} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></p>}
  </>;
}
