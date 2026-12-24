import { useEffect, useState } from "react";
import { z } from "zod";
import type { Lang } from "../../locales";
import { formatDushanbeDate } from "../../locales/dushanbe-time";
import { withCustomerReadDeadline } from "../customerRead";
import { createCustomerWriter } from "../customerWrite";

const viewSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pending"), requested_at: z.iso.datetime(), open_obligations: z.boolean() }).strict(),
  z.object({ status: z.literal("none") }).strict(),
  z.object({ status: z.literal("unavailable") }).strict(),
]);
type Status = z.infer<typeof viewSchema>;
type Recovery = "/orders" | "/returns" | "/support";
const copy = {
  tj: {
    accepted: "Дархост қабул шуд", progress: "Дархост дар санҷиш аст",
    checking: "Ҳисоби SHOP дар ҳолати маҳдуд аст. Дархост санҷида мешавад.",
    obligations: "Фармоишҳо ё дигар уҳдадориҳои кушода ҳанӯз вуҷуд доранд. Бахшҳои зарурӣ дастрасанд.",
    unavailable: "Ҳолати дархостро санҷида натавонистем.",
    loading: "Ҳолати дархост бор мешавад…", retry: "Боз кӯшиш кунед",
    requested: "Санаи дархост", orders: "Фармоишҳо", returns: "Баргардонӣ", help: "Кумак",
    what: "Суроғаҳо, писандидаҳо, паёмҳо ва пешнависҳои шумо дар SHOP нест мешаванд. Дархостҳои пардохтнашуда бекор мешаванд. Сабти хариди пардохтшуда мувофиқи қонун мемонад.",
    wait: "Агар фармоиш, баргардонӣ ё пули кушода бошад, ҳисоб то анҷоми он маҳдуд мешавад ва баъд нест карда мешавад.",
    confirm: "Мефаҳмам: ҳисоби SHOP-ро барқарор кардан мумкин нест.", submit: "Ҳисоби SHOP-ро нест кардан", sending: "Фиристода мешавад…",
    tick: "Аввал қайд кунед, ки мефаҳмед.", failed: "Дархост тасдиқ нашуд. Боз кӯшиш кунед.",
  },
  ru: {
    accepted: "Запрос принят", progress: "Запрос рассматривается",
    checking: "Аккаунт SHOP ограничен. Статус запроса проверяется.",
    obligations: "Остались открытые заказы или другие обязательства. Нужные разделы доступны.",
    unavailable: "Не удалось проверить состояние запроса.",
    loading: "Загрузка статуса запроса…", retry: "Повторить",
    requested: "Дата запроса", orders: "Заказы", returns: "Возвраты", help: "Поддержка",
    what: "Ваши адреса, избранное, сообщения и черновики в SHOP будут удалены. Неоплаченные запросы отменятся. Записи об оплаченных покупках хранятся по закону.",
    wait: "Если есть открытый заказ, возврат или деньги в пути, аккаунт будет ограничен до их завершения, а затем удалён.",
    confirm: "Понимаю: аккаунт SHOP нельзя восстановить.", submit: "Удалить аккаунт SHOP", sending: "Отправка…",
    tick: "Сначала отметьте, что понимаете.", failed: "Запрос не подтверждён. Попробуйте снова.",
  },
} as const;

function DeletionRequest({ lang, onPending, onDeleted }: { lang: Lang; onPending: () => void; onDeleted: () => void }) {
  const t = copy[lang];
  const [agreed, agree] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "tick" | "failed">("idle");
  const [write] = useState(() => createCustomerWriter());
  const submit = () => {
    if (state === "busy") return;
    if (!agreed) return setState("tick");
    setState("busy");
    void write("POST", "settings/deletion", { confirmed: true }).then((result) => {
      // The session ends with the account, so a repeated request is answered as signed out.
      if (result.kind === "signed-out") return onDeleted();
      const status = result.kind === "done" ? z.object({ status: z.enum(["completed", "pending"]) }).safeParse(result.data) : undefined;
      if (!status?.success) return setState("failed");
      if (status.data.status === "completed") onDeleted(); else onPending();
    });
  };
  return <section className="pb-8 text-[15px] leading-[22px]">
    <p>{t.what}</p><p className="mt-3">{t.wait}</p>
    <label className="mt-5 flex min-h-11 cursor-pointer items-start gap-3">
      <input type="checkbox" checked={agreed} disabled={state === "busy"} aria-invalid={state === "tick"} aria-describedby="shop-deletion-notice"
        onChange={(event) => { agree(event.target.checked); setState("idle"); }} className="mt-0.5 size-5 shrink-0 accent-cinnabar-dark" />{t.confirm}</label>
    <button type="button" disabled={state === "busy"} aria-busy={state === "busy" || undefined} onClick={submit}
      className="mt-4 min-h-12 w-full rounded-md border border-cinnabar-dark font-semibold text-cinnabar-dark disabled:opacity-60">{state === "busy" ? t.sending : t.submit}</button>
    <p id="shop-deletion-notice" role={state === "tick" || state === "failed" ? "alert" : undefined} className="mt-2 text-sm text-cinnabar-dark">
      {state === "tick" ? t.tick : state === "failed" ? t.failed : ""}</p>
  </section>;
}

export function DeletionStatus({ lang, owner, navigate, onDeleted }: {
  lang: Lang; owner: string; navigate: (route: Recovery) => void; onDeleted: () => void;
}) {
  const t = copy[lang];
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ owner: string; attempt: number; value: Status }>();
  useEffect(() => {
    const controller = new AbortController();
    const start = setTimeout(() => { void withCustomerReadDeadline(controller.signal, async (signal) => {
      const response = await fetch("/api/v1/customer/settings/deletion-status", { credentials: "same-origin", cache: "no-store", signal });
      if (!response.ok) throw new Error("deletion_status_unavailable");
      return viewSchema.parse(await response.json());
    }).then((value) => {
      if (!controller.signal.aborted) setResult({ owner, attempt, value });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ owner, attempt, value: { status: "unavailable" } });
    }); }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [owner, attempt]);
  const view = result?.owner === owner && result.attempt === attempt ? result.value : undefined;
  if (!view) return <div role="status" aria-busy="true" className="min-h-40 rounded-md bg-card-surface p-4 motion-safe:animate-pulse"><span className="sr-only">{t.loading}</span></div>;
  if (view.status === "unavailable") return <div role="alert" className="min-h-28 rounded-md bg-card-surface p-4">
    <p>{t.unavailable}</p><button type="button" onClick={() => retry((n) => n + 1)} className="min-h-11 text-cinnabar-dark">{t.retry}</button>
  </div>;
  if (view.status === "none") return <DeletionRequest lang={lang} onPending={() => retry((n) => n + 1)} onDeleted={onDeleted} />;
  return <section className="pb-8" data-shop-deletion-receipt>
    <div className="min-h-40 rounded-md bg-jade-soft p-5 text-center">
      <svg className="mx-auto size-10 text-jade-ink" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m5 12 4 4L19 6" /></svg>
      <h2 className="mt-4 text-[23px] font-semibold text-ink">{t.accepted}</h2>
      <p className="mt-1 text-sm text-jade-ink">{t.progress}</p>
    </div>
    <p className="mt-6 text-sm leading-5">{view.open_obligations ? t.obligations : t.checking}</p>
    <p className="mt-4 text-sm text-ink-secondary">{t.requested}:{" "}
      <time dateTime={view.requested_at}>{formatDushanbeDate(view.requested_at, lang)}</time>
    </p>
    <div className="mt-6 divide-y divide-divider">
      {([["/orders", t.orders], ["/returns", t.returns], ["/support", t.help]] as const).map(([path, label]) =>
        <button key={path} type="button" onClick={() => navigate(path)} className="flex min-h-14 w-full items-center justify-between text-left font-semibold">
          {label}<span aria-hidden="true">›</span>
        </button>)}
    </div>
  </section>;
}
