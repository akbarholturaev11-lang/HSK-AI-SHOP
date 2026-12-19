import { withCustomerReadDeadline } from "../customerRead";
import { useEffect, useState, type ReactNode } from "react";
import { customerReturnsSchema, type CustomerReturn, type CustomerReturns } from "@hsk-ai-shop/shared";
import { formatTjs, type Lang } from "../../locales";
import { Button, ListRowSkeleton } from "../../ui";

const COPY = {
  tj: {
    active: "Фаъол", history: "Таърих", empty: "Дар ин бахш ҳоло муроҷиат нест.", error: "Муроҷиатҳо бор нашуданд.",
    retry: "Аз нав кӯшиш кардан", open: "Кушодан", back: "Ба рӯйхат", request: "Дархости баргардонӣ",
    support: "Кумак", needHelp: "Барои кушодани муроҷиати нав ба бахши «Кумак» гузаред.",
    reason: "Сабаб", amount: "Маблағи воқеан баргардонидашуда", order: "Фармоиш", more: "50 муроҷиати охирин нишон дода мешаванд.",
    state: { active: "Дар баррасӣ", refunded: "Баргардонида шуд", closed: "Пӯшида шуд", verification_pending: "Баргардонии маблағ дар санҷиш" },
    reasons: { cancel_before_purchase: "Бекоркунӣ пеш аз харид", delay_or_non_delivery: "Таъхир ё нарасидан", defect_or_damaged: "Нуқсон ё осеб", wrong_or_missing_item: "Моли нодуруст ё нопурра", other_lawful_remedy: "Сабаби дигар" },
  },
  ru: {
    active: "Активные", history: "История", empty: "В этом разделе пока нет обращений.", error: "Не удалось загрузить обращения.",
    retry: "Повторить", open: "Открыть", back: "К списку", request: "Запрос на возврат",
    support: "Поддержка", needHelp: "Чтобы открыть новое обращение, перейдите в раздел «Поддержка».",
    reason: "Причина", amount: "Фактически возвращено", order: "Заказ", more: "Показаны последние 50 обращений.",
    state: { active: "На рассмотрении", refunded: "Возвращено", closed: "Закрыто", verification_pending: "Возврат проверяется" },
    reasons: { cancel_before_purchase: "Отмена до закупки", delay_or_non_delivery: "Задержка или недоставка", defect_or_damaged: "Дефект или повреждение", wrong_or_missing_item: "Не тот товар или неполный заказ", other_lawful_remedy: "Другая причина" },
  },
} as const;
type Tab = "active" | "history";
type Failure = { kind: "error" };
type Ready = { kind: "ready"; data: CustomerReturns };
type Copy = typeof COPY[Lang];

export function ReturnHistory({ lang, onSupport, recommendations }: { lang: Lang; onSupport: () => void; recommendations?: ReactNode }) {
  const t = COPY[lang];
  const [tab, selectTab] = useState<Tab>("active");
  const [opened, selectCase] = useState<string | null>(null);
  const [cache, setCache] = useState<Partial<Record<Tab, Failure | Ready>>>({});
  const saved = cache[tab];

  useEffect(() => {
    if (saved) return;
    const controller = new AbortController();
    const start = setTimeout(() => {
      void withCustomerReadDeadline(controller.signal, async (signal) => {
          const r = await fetch(`/api/v1/customer/returns?tab=${tab}`, { credentials: "same-origin", cache: "no-store", signal });
          if (!r.ok) throw new Error("returns_unavailable");
          return customerReturnsSchema.parse(await r.json());
        }).then((data) => {
          if (!controller.signal.aborted) setCache((prev) => ({ ...prev, [tab]: { kind: "ready", data } }));
        }).catch(() => {
          if (!controller.signal.aborted) setCache((prev) => ({ ...prev, [tab]: { kind: "error" } }));
        });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [saved, tab]);

  const activeCase = saved?.kind === "ready" ? saved.data.cases.find((item) => item.case_ref === opened) : undefined;
  if (activeCase) return <section data-testid="shop-return-detail">
    <Button onClick={() => selectCase(null)}>{t.back}</Button>
    <div className="mt-4"><ReturnCard lang={lang} item={activeCase} t={t} /></div>
    <p className="mt-4 rounded-md bg-card-surface p-4 text-sm">{t.needHelp}</p>
    <Button className="mt-4" onClick={onSupport}>{t.support}</Button>
  </section>;
  return <section data-testid="shop-return-history">
    <nav aria-label={t.request} className="mb-6 grid grid-cols-2 gap-2">
      {(["active", "history"] as const).map((key) => <button type="button" key={key} aria-current={tab === key ? "page" : undefined}
        onClick={() => { selectTab(key); selectCase(null); }} className={`min-h-11 rounded-full text-sm font-semibold ${tab === key ? "bg-cinnabar-dark text-paper-raised" : "bg-card-surface text-ink"}`}>{t[key]}</button>)}
    </nav>
    {!saved ? <ListRowSkeleton rows={2} lang={lang} />
      : saved.kind === "error" ? <div className="rounded-[16px] bg-card-surface p-4"><p role="alert">{t.error}</p>
        <Button className="mt-3" onClick={() => setCache((prev) => { return Object.fromEntries(Object.entries(prev).filter(([key]) => key !== tab)); })}>{t.retry}</Button>
      </div> : saved.data.cases.length > 0 ? <div className="space-y-3">
        {saved.data.cases.map((item) => <ReturnCard key={item.case_ref} lang={lang} item={item} t={t} open={() => selectCase(item.case_ref)} />)}
        {saved.data.has_more && <p className="text-sm text-ink-secondary">{t.more}</p>}
      </div> : <p className="rounded-[16px] bg-card-surface p-4 text-sm text-ink-secondary" role="status">{t.empty}</p>}
    <p className="mt-5 text-sm text-ink-secondary">{t.needHelp}</p>
    <Button className="mt-3" onClick={onSupport}>{t.support}</Button>
    {recommendations}
  </section>;
}

function ReturnCard({ lang, item, t, open }: { lang: Lang; item: CustomerReturn; t: Copy; open?: () => void }) {
  return <article className="rounded-[16px] bg-card-surface p-4.5">
    <div className="flex flex-wrap justify-between gap-2 text-sm text-ink-secondary">
      <span>{t.order} {item.order_ref}</span><span className="rounded-full bg-paper-raised px-3 py-1 text-xs">{t.state[item.status]}</span>
    </div>
    <h2 className="mt-2 break-words font-semibold">{lang === "ru" ? item.title_ru : item.title_tj} · {item.quantity}</h2>
    <p className="mt-2 text-sm text-ink-secondary">{t.reason}: {t.reasons[item.reason]}</p>
    {item.verified_refund_tjs_minor !== null && <p className="mt-2 text-sm font-semibold">{t.amount}: {formatTjs(item.verified_refund_tjs_minor)}</p>}
    {open && <Button className="mt-3" onClick={open}>{t.open}</Button>}
  </article>;
}
