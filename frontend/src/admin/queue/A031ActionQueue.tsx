// Step 14.3. A03.1 Single owner actionable queue UI (PLAN S11.03a, S07.03a).
import { Button } from "../../ui/Button";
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
  onExecute: (actionableId: string, domainHandlerId: string) => Promise<void>;
}

export function A031ActionQueue({ lang, items, onExecute }: A031ActionQueueProps) {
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
      <header>
        <h2 className="text-lg font-semibold text-ink">{c.title}</h2>
        <p className="text-sm text-muted">{c.subtitle}</p>
      </header>

      {items.length === 0 ? (
        <BlockMessage text={c.empty} />
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li
              key={item.actionableId}
              className="rounded-lg border border-border bg-surface p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium text-ink">
                  {item.title} · <span className="text-muted">{catLabel(item.category)}</span>
                </div>
                <span className="text-xs font-medium text-muted">
                  {urgencyLabel(item.urgency)} · {item.createdAt}
                </span>
              </div>

              {item.lastFailureReason ? (
                <BlockMessage text={`${c.retryPrefix} ${item.lastFailureReason}`} />
              ) : null}

              <Button
                type="button"
                onClick={() => onExecute(item.actionableId, item.domainHandlerId)}
              >
                {c.btnExecute}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
