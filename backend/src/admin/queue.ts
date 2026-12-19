// Step 14.3. A03.1 Single owner actionable queue projection (PLAN S11.03a, S07.03a).
// Read-model projection only — never a second financial authority. Every action
// routes through its canonical domain handler, retains the item on failure, and
// advances at most once on success.
import type { Principal } from "../auth/policy";

export type OwnerActionCategory =
  | "payment_confirm"
  | "procurement_buy"
  | "exception_reconcile";

export type QueueUrgency = "critical" | "high" | "normal";

export type CanonicalDomainHandlerId =
  | "payments.reconcile"
  | "procurement.record_purchase"
  | "refunds.confirm_transfer"
  | "cases.resolve_exception";

export interface QueueIngestEvent {
  actionableId: string;
  category: OwnerActionCategory;
  urgency: QueueUrgency;
  occurredAt: string;
  title: string;
  domainHandlerId: CanonicalDomainHandlerId;
  entityRef: string;
}

export interface OwnerActionableItem {
  actionableId: string;
  category: OwnerActionCategory;
  urgency: QueueUrgency;
  createdAt: string;
  lastEventAt: string;
  eventCount: number;
  title: string;
  domainHandlerId: CanonicalDomainHandlerId;
  entityRef: string;
  status: "open" | "completed";
  completedAt: string | null;
  lastFailureReason: string | null;
  readonly isSecondFinancialAuthority: false;
}

export type DomainHandlerOutcome = { ok: true } | { ok: false; reason: string };

export type ExecuteQueueActionResult =
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "invalid_handler" }
  | { outcome: "already_completed" }
  | { outcome: "retained_on_failure"; reason: string }
  | { outcome: "completed"; item: OwnerActionableItem };

const URGENCY_RANK: Record<QueueUrgency, number> = {
  critical: 0,
  high: 1,
  normal: 2,
};

export class OwnerActionQueue {
  private readonly items = new Map<string, OwnerActionableItem>();

  /** Project a domain event into the single owner queue (deduplicated by actionableId). */
  ingest(event: QueueIngestEvent): OwnerActionableItem {
    const existing = this.items.get(event.actionableId);
    if (existing) {
      existing.eventCount += 1;
      existing.lastEventAt = event.occurredAt;
      if (URGENCY_RANK[event.urgency] < URGENCY_RANK[existing.urgency]) {
        existing.urgency = event.urgency;
      }
      return existing;
    }

    const created: OwnerActionableItem = {
      actionableId: event.actionableId,
      category: event.category,
      urgency: event.urgency,
      createdAt: event.occurredAt,
      lastEventAt: event.occurredAt,
      eventCount: 1,
      title: event.title,
      domainHandlerId: event.domainHandlerId,
      entityRef: event.entityRef,
      status: "open",
      completedAt: null,
      lastFailureReason: null,
      isSecondFinancialAuthority: false,
    };
    this.items.set(event.actionableId, created);
    return created;
  }

  /** Return open actionable items ordered by urgency (critical > high > normal), then oldest first. */
  listOpen(): OwnerActionableItem[] {
    const open: OwnerActionableItem[] = [];
    for (const item of this.items.values()) {
      if (item.status === "open") {
        open.push(item);
      }
    }
    return open.sort((a, b) => {
      const urg = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
      if (urg !== 0) return urg;
      const age = a.createdAt.localeCompare(b.createdAt);
      if (age !== 0) return age;
      return a.actionableId.localeCompare(b.actionableId);
    });
  }

  get(actionableId: string): OwnerActionableItem | undefined {
    return this.items.get(actionableId);
  }

  /** Execute an owner-only action through its bound canonical domain handler. */
  async execute(
    actionableId: string,
    actor: Principal,
    handlerId: CanonicalDomainHandlerId,
    runHandler: (item: OwnerActionableItem) => Promise<DomainHandlerOutcome>,
    nowIso: string = new Date().toISOString(),
  ): Promise<ExecuteQueueActionResult> {
    if (actor.kind !== "owner") {
      return { outcome: "forbidden" };
    }

    const item = this.items.get(actionableId);
    if (!item) {
      return { outcome: "not_found" };
    }

    if (item.domainHandlerId !== handlerId) {
      return { outcome: "invalid_handler" };
    }

    if (item.status === "completed") {
      return { outcome: "already_completed" };
    }

    const res = await runHandler(item);
    if (!res.ok) {
      item.lastFailureReason = res.reason;
      return { outcome: "retained_on_failure", reason: res.reason };
    }

    item.status = "completed";
    item.completedAt = nowIso;
    item.lastFailureReason = null;
    return { outcome: "completed", item };
  }
}
