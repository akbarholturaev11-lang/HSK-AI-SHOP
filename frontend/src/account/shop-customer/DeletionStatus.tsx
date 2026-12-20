import { useEffect, useState } from "react";
import { z } from "zod";
import type { Lang } from "../../locales";
import { withCustomerReadDeadline } from "../customerRead";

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
    noRequest: "Дархости несткунӣ сабт нашудааст.",
    unavailable: "Ҳолати дархостро санҷида натавонистем.",
    loading: "Ҳолати дархост бор мешавад…", retry: "Боз кӯшиш кунед",
    requested: "Санаи дархост", orders: "Фармоишҳо", returns: "Баргардонӣ", help: "Кумак",
    blocked: "Пешниҳоди дархости нав дар ин ҷо дастрас нест.",
  },
  ru: {
    accepted: "Запрос принят", progress: "Запрос рассматривается",
    checking: "Аккаунт SHOP ограничен. Статус запроса проверяется.",
    obligations: "Остались открытые заказы или другие обязательства. Нужные разделы доступны.",
    noRequest: "Запрос на удаление не зарегистрирован.",
    unavailable: "Не удалось проверить состояние запроса.",
    loading: "Загрузка статуса запроса…", retry: "Повторить",
    requested: "Дата запроса", orders: "Заказы", returns: "Возвраты", help: "Поддержка",
    blocked: "Отправить новый запрос здесь пока нельзя.",
  },
} as const;

export function DeletionStatus({ lang, owner, navigate }: {
  lang: Lang; owner: string; navigate: (route: Recovery) => void;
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
  if (view.status === "none") return <><p role="status" className="rounded-md bg-card-surface p-4">{t.noRequest}</p>
    <p className="mt-3 text-sm text-ink-secondary">{t.blocked}</p></>;
  return <section className="pb-8" data-shop-deletion-receipt>
    <div className="min-h-40 rounded-md bg-jade-soft p-5 text-center">
      <svg className="mx-auto size-10 text-jade-ink" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m5 12 4 4L19 6" /></svg>
      <h2 className="mt-4 text-[23px] font-semibold text-ink">{t.accepted}</h2>
      <p className="mt-1 text-sm text-jade-ink">{t.progress}</p>
    </div>
    <p className="mt-6 text-sm leading-5">{view.open_obligations ? t.obligations : t.checking}</p>
    <p className="mt-4 text-sm text-ink-secondary">{t.requested}:{" "}
      <time dateTime={view.requested_at}>{new Intl.DateTimeFormat(lang === "ru" ? "ru-RU" : "tg-TJ", { dateStyle: "medium", timeZone: "Asia/Dushanbe" }).format(new Date(view.requested_at))}</time>
    </p>
    <div className="mt-6 divide-y divide-divider">
      {([["/orders", t.orders], ["/returns", t.returns], ["/support", t.help]] as const).map(([path, label]) =>
        <button key={path} type="button" onClick={() => navigate(path)} className="flex min-h-14 w-full items-center justify-between text-left font-semibold">
          {label}<span aria-hidden="true">›</span>
        </button>)}
    </div>
  </section>;
}
