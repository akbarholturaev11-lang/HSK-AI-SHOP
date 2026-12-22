// Step 14.3. A03.1 Single owner actionable queue UI (PLAN S11.03a, S07.03a).
import { Button } from "../../ui/Button";
import type { OwnerCustomRequestQueue } from "@hsk-ai-shop/shared";
import { BlockMessage } from "../../ui/Card";
import { QUEUE_COPY, type QueueLang } from "./copy";

export interface QueueCardItem {
  actionableId: string;
  category: "payment_confirm" | "procurement_buy" | "exception_reconcile";
  urgency: "critical" | "high" | "normal";
  createdAt: string;
  title: string;
  domainHandlerId: string;
  lastFailureReason: string | null;
}

const REQUEST_COPY = {
  tj: {
    title: "Дархостҳои ҷустуҷӯи мол", noMatch: "Дар дархостҳои боршуда натиҷа нест.",
    empty: "Дархостҳои кушода ҳоло нестанд.", quantity: "Миқдор", received: "Дархост қабул шуд",
    quotePending: "Пешниҳод ҳоло омода нест", prepare: "Омода кардани вазифаи ҷустуҷӯ",
    prepared: "Вазифа омода шуд. Ҷустуҷӯ ҳоло оғоз нашудааст.", unavailable: "Омода кардани вазифа ҳоло дастрас нест.",
    recheckNotice: "Натиҷа ҳоло тасдиқ нашуд.", retryNotice: "Вазифа ҳоло ҳамчун омода тасдиқ нашуд.",
    retry: "Такрор", recheck: "Санҷидани ҳолат", limited: "50 дархости аввалини кушода нишон дода шудааст.",
  },
  ru: {
    title: "Запросы на подбор", noMatch: "В загруженных запросах совпадений нет.",
    empty: "Открытых запросов пока нет.", quantity: "Количество", received: "Запрос получен",
    quotePending: "Предложение ещё не выдано", prepare: "Подготовить задачу поиска",
    prepared: "Задача подготовлена. Поиск ещё не запущен.", unavailable: "Подготовка задачи пока недоступна.",
    recheckNotice: "Результат пока не подтверждён.", retryNotice: "Готовность задачи пока не подтверждена.",
    retry: "Повторить", recheck: "Проверить статус", limited: "Показаны 50 самых ранних открытых запросов.",
  },
  uz: {
    title: "Товар қидириш сўровлари", noMatch: "Юкланган сўровлардан топилмади.",
    empty: "Ҳозир очиқ сўровлар йўқ.", quantity: "Миқдор", received: "Сўров қабул қилинган",
    quotePending: "Таклиф ҳали берилмаган", prepare: "Қидирув вазифасини тайёрлаш",
    prepared: "Вазифа тайёр. Қидирув ҳали бошланмаган.", unavailable: "Вазифани тайёрлаш ҳозир мумкин эмас.",
    recheckNotice: "Натижа ҳали тасдиқланмади.", retryNotice: "Вазифа ҳали тайёр деб тасдиқланмади.",
    retry: "Қайта уриниш", recheck: "Ҳолатни текшириш", limited: "Энг аввалги 50 та очиқ сўров кўрсатилган.",
  },
} as const;

export interface A031ActionQueueProps {
  lang: QueueLang;
  uzbek?: boolean;
  items: readonly QueueCardItem[];
  onExecute?: (actionableId: string, domainHandlerId: string) => Promise<void>;
  customQueue?: OwnerCustomRequestQueue;
  onPrepareSourcing?: (ref: string) => Promise<void>;
  preparingRef?: string | null;
  sourcingRecovery?: (ref: string) => "retry" | "recheck" | undefined;
  requestsFiltered?: boolean;
}

export function A031ActionQueue({ lang, uzbek = false, items, onExecute, customQueue, onPrepareSourcing, preparingRef, sourcingRecovery, requestsFiltered = false }: A031ActionQueueProps) {
  const c = QUEUE_COPY[lang];
  const t = REQUEST_COPY[uzbek ? "uz" : lang];

  function catLabel(cat: QueueCardItem["category"]): string {
    if (cat === "payment_confirm") return c.catPayment;
    if (cat === "procurement_buy") return c.catProcurement;
    return c.catException;
  }

  function urgencyLabel(u: QueueCardItem["urgency"]): string {
    if (u === "critical") return c.urgencyCritical;
    if (u === "high") return c.urgencyHigh;
    return c.urgencyNormal;
  }

  return (
    <section className="space-y-4">
      {!customQueue && <header>
        <h2 className="text-lg font-semibold text-ink">{c.title}</h2>
        <p className="text-sm text-ink-secondary">{c.subtitle}</p>
      </header>}

      {items.length === 0 ? (
        customQueue ? null : <BlockMessage text={c.empty} />
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li
              key={item.actionableId}
              className="rounded-lg border border-divider bg-paper-raised p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium text-ink">
                  {item.title} · <span className="text-ink-secondary">{catLabel(item.category)}</span>
                </div>
                <span className="text-xs font-medium text-ink-secondary">
                  {urgencyLabel(item.urgency)} · {item.createdAt}
                </span>
              </div>

              {item.lastFailureReason ? (
                <BlockMessage text={`${c.retryPrefix} ${item.lastFailureReason}`} />
              ) : null}

              {onExecute && <Button
                type="button"
                onClick={() => onExecute(item.actionableId, item.domainHandlerId)}
              >
                {c.btnExecute}
              </Button>}
            </li>
          ))}
        </ul>
      )}
      {customQueue && <section data-testid="owner-custom-requests" aria-label={t.title}>
        <h3 className="mb-2 font-semibold">{t.title}</h3>
        {customQueue.requests.length === 0
          ? <BlockMessage text={requestsFiltered ? t.noMatch : t.empty} />
          : <ul className="space-y-2">{customQueue.requests.map((request) => {
            const recovery = sourcingRecovery?.(request.public_ref);
            return <li key={request.public_ref} className="rounded-lg border border-divider bg-paper-raised p-4">
              <p className="font-medium text-ink">{request.text}</p>
              <p className="text-sm text-ink-secondary">{request.public_ref} · {t.quantity}: {request.quantity}</p>
              <p className="text-sm text-ink-secondary">
                {request.status === "inquiry_submitted" ? t.received : t.quotePending}
                {" · "}<time dateTime={request.created_at}>{request.created_at}</time>
              </p>
              {request.sourcing !== "pending" && <p className="text-sm text-ink-secondary" role="status">
                {request.sourcing === "prepared" ? t.prepared : t.unavailable}
              </p>}
              {request.sourcing === "pending" && onPrepareSourcing && <>
                {recovery && <p className="text-sm text-ink-secondary" role="status">
                  {recovery === "retry" ? t.retryNotice : t.recheckNotice}
                </p>}
                <Button type="button" pending={preparingRef === request.public_ref} disabled={preparingRef != null}
                  onClick={() => onPrepareSourcing(request.public_ref)}>
                  {recovery === "retry" ? t.retry : recovery === "recheck" ? t.recheck : t.prepare}
                </Button>
              </>}
            </li>;
          })}</ul>}
        {customQueue.has_more && <p className="mt-2 text-sm text-ink-secondary">{t.limited}</p>}
      </section>}
    </section>
  );
}
