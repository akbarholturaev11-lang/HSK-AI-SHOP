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

export interface A031ActionQueueProps {
  lang: QueueLang;
  items: readonly QueueCardItem[];
  onExecute?: (actionableId: string, domainHandlerId: string) => Promise<void>;
  customQueue?: OwnerCustomRequestQueue;
  onPrepareSourcing?: (ref: string) => Promise<void>;
  preparingRef?: string | null;
  requestsFiltered?: boolean;
}

export function A031ActionQueue({ lang, items, onExecute, customQueue, onPrepareSourcing, preparingRef, requestsFiltered = false }: A031ActionQueueProps) {
  const c = QUEUE_COPY[lang];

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
      {customQueue && <section data-testid="owner-custom-requests" aria-label={lang === "ru" ? "Запросы на подбор" : "Дархостҳои ҷустуҷӯи мол"}>
        <h3 className="mb-2 font-semibold">{lang === "ru" ? "Запросы на подбор" : "Дархостҳои ҷустуҷӯи мол"}</h3>
        {customQueue.requests.length === 0
          ? <BlockMessage text={requestsFiltered
            ? (lang === "ru" ? "В загруженных запросах совпадений нет." : "Дар дархостҳои боршуда натиҷа нест.")
            : (lang === "ru" ? "Открытых запросов пока нет." : "Дархостҳои кушода ҳоло нестанд.")} />
          : <ul className="space-y-2">{customQueue.requests.map((request) => (
            <li key={request.public_ref} className="rounded-lg border border-divider bg-paper-raised p-4">
              <p className="font-medium text-ink">{request.text}</p>
              <p className="text-sm text-ink-secondary">{request.public_ref} · {lang === "ru" ? "Количество" : "Миқдор"}: {request.quantity}</p>
              <p className="text-sm text-ink-secondary">
                {request.status === "inquiry_submitted"
                  ? lang === "ru" ? "Запрос получен" : "Дархост қабул шуд"
                  : lang === "ru" ? "Предложение ещё не выдано" : "Пешниҳод ҳоло омода нест"}
                {" · "}<time dateTime={request.created_at}>{request.created_at}</time>
              </p>
              {request.sourcing === "prepared" && <p className="text-sm text-ink-secondary">{lang === "ru" ? "Задача подготовлена. Поиск ещё не запущен." : "Вазифа омода шуд. Ҷустуҷӯ ҳоло оғоз нашудааст."}</p>}
              {request.sourcing === "pending" && onPrepareSourcing && <Button
                type="button" disabled={preparingRef != null} onClick={() => onPrepareSourcing(request.public_ref)}
              >{lang === "ru" ? "Подготовить задачу поиска" : "Омода кардани вазифаи ҷустуҷӯ"}</Button>}

            </li>
          ))}</ul>}
        {customQueue.has_more && <p className="mt-2 text-sm text-ink-secondary">
          {lang === "ru" ? "Показаны 50 самых ранних открытых запросов." : "50 дархости аввалини кушода нишон дода шудааст."}
        </p>}
      </section>}
    </section>
  );
}
