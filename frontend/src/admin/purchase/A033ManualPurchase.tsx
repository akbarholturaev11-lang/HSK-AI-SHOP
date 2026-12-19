// Step 11.1. A03.3 Exact source comparison & owner-only manual purchase view (TJ + RU).
import React from "react";
import { PURCHASE_ADMIN_COPY, type PurchaseLocale } from "./copy";

export type PurchaseAttemptStatusView =
  | "none"
  | "in_progress"
  | "outcome_unknown"
  | "confirmed_purchased"
  | "cancelled_before_purchase";

export interface PreparedSourceView {
  id: string;
  supplierName: string;
  sourceRef: string;
  unitCostMinor: number;
  currency: string;
  revalidatedAt: string;
}

export interface PurchaseTaskView {
  taskId: string;
  orderRef: string;
  contractKind: "salam" | "custom_agency";
  exactVariant: string;
  quantity: number;
  approvedCeilingMinor: number;
  ceilingCurrency: string;
  cargoInstructions: string;
  sources: readonly PreparedSourceView[];
  attemptStatus: PurchaseAttemptStatusView;
  externalOrderId?: string | null;
  actualCostMinor?: number | null;
  actualCurrency?: string | null;
  actualQty?: number | null;
  purchasedAt?: string | null;
  hasPriceDiscrepancy?: boolean;
  customerPaidTjsMinor?: number;
  agencyFeeEarnedTjsMinor?: number;
  unusedPrincipalOwedTjsMinor?: number;
}

export interface A033ManualPurchaseProps {
  locale: PurchaseLocale;
  actorRole: "owner" | "agent";
  tasks: readonly PurchaseTaskView[];
  onRevalidateSource?: (taskId: string) => void;
  onStartPurchase?: (taskId: string) => void;
  onMarkTimeoutUnknown?: (taskId: string) => void;
  onConfirmPurchase?: (taskId: string) => void;
  onCancelBeforePurchase?: (taskId: string) => void;
}

function formatMinor(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function A033ManualPurchase({
  locale,
  actorRole,
  tasks,
  onRevalidateSource,
  onStartPurchase,
  onMarkTimeoutUnknown,
  onConfirmPurchase,
  onCancelBeforePurchase,
}: A033ManualPurchaseProps): React.ReactElement {
  const c = PURCHASE_ADMIN_COPY[locale];
  const isOwner = actorRole === "owner";

  return (
    <section data-screen="A03.3" data-actor-role={actorRole}>
      <header>
        <h1>{c.title}</h1>
        <p>{c.subtitle}</p>
        <p data-testid="agent-prep-note">{c.agentPrepNote}</p>
        {!isOwner ? (
          <p role="status" data-testid="owner-spend-only-note">
            {c.ownerSpendOnlyNote}
          </p>
        ) : null}
      </header>

      <ul>
        {tasks.map((task) => {
          const statusLabel =
            task.attemptStatus === "none"
              ? c.statusNone
              : task.attemptStatus === "in_progress"
                ? c.statusInProgress
                : task.attemptStatus === "outcome_unknown"
                  ? c.statusOutcomeUnknown
                  : task.attemptStatus === "confirmed_purchased"
                    ? c.statusConfirmed
                    : c.statusCancelled;

          const contractLabel =
            task.contractKind === "salam" ? c.contractSalam : c.contractCustomAgency;

          const secondBuyBlocked =
            task.attemptStatus === "in_progress" ||
            task.attemptStatus === "outcome_unknown" ||
            task.attemptStatus === "confirmed_purchased";

          return (
            <li key={task.taskId} data-task-id={task.taskId} data-attempt-status={task.attemptStatus}>
              <h2>{`${c.orderLabel}: ${task.orderRef} (${contractLabel})`}</h2>
              <p>{`${c.variantLabel}: ${task.exactVariant} · ${c.quantityLabel}: ${task.quantity}`}</p>
              <p>{`${c.ceilingLabel}: ${formatMinor(task.approvedCeilingMinor, task.ceilingCurrency)}`}</p>
              <p>{`${c.cargoInstructionsLabel}: ${task.cargoInstructions}`}</p>
              <p data-testid="attempt-status">{statusLabel}</p>

              {task.attemptStatus === "outcome_unknown" ? (
                <p role="alert" data-status="outcome_unknown">
                  {c.timeoutUnknownBanner}
                </p>
              ) : null}

              <div data-testid="prepared-sources">
                <h3>{c.sourcesHeading}</h3>
                <ul>
                  {task.sources.map((src) => (
                    <li key={src.id}>
                      {`${src.supplierName} · ${src.sourceRef} · ${formatMinor(src.unitCostMinor, src.currency)} · ${src.revalidatedAt}`}
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => onRevalidateSource?.(task.taskId)}>
                  {c.revalidateSourceButton}
                </button>
              </div>

              {task.attemptStatus === "confirmed_purchased" ? (
                <div data-testid="actual-purchase-facts">
                  <p>{`${c.externalOrderLabel}: ${task.externalOrderId ?? "-"}`}</p>
                  <p>
                    {`${c.actualCostLabel}: ${
                      task.actualCostMinor != null && task.actualCurrency != null
                        ? formatMinor(task.actualCostMinor, task.actualCurrency)
                        : "-"
                    } · ${c.actualQtyLabel}: ${task.actualQty ?? "-"} · ${c.purchasedAtLabel}: ${task.purchasedAt ?? "-"}`}
                  </p>
                  {task.hasPriceDiscrepancy ? <p data-note="discrepancy">{c.discrepancyNote}</p> : null}
                  {task.contractKind === "custom_agency" && task.customerPaidTjsMinor != null ? (
                    <div data-testid="agency-settlement">
                      <span>{`${c.customerPaidLabel}: ${formatMinor(task.customerPaidTjsMinor, "TJS")}`}</span>
                      {" | "}
                      <span>{`${c.agencyFeeEarnedLabel}: ${formatMinor(task.agencyFeeEarnedTjsMinor ?? 0, "TJS")}`}</span>
                      {" | "}
                      <span>{`${c.unusedPrincipalOwedLabel}: ${formatMinor(task.unusedPrincipalOwedTjsMinor ?? 0, "TJS")}`}</span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {task.attemptStatus === "cancelled_before_purchase" ? (
                <div data-testid="cancelled-settlement">
                  <p>{c.cancelReturnFullNote}</p>
                  {task.customerPaidTjsMinor != null ? (
                    <p>{`${c.unusedPrincipalOwedLabel}: ${formatMinor(task.unusedPrincipalOwedTjsMinor ?? task.customerPaidTjsMinor, "TJS")}`}</p>
                  ) : null}
                </div>
              ) : null}

              {isOwner ? (
                <div data-testid="owner-purchase-controls">
                  {!secondBuyBlocked && task.attemptStatus !== "cancelled_before_purchase" ? (
                    <button
                      type="button"
                      data-action="start-purchase"
                      onClick={() => onStartPurchase?.(task.taskId)}
                    >
                      {c.startPurchaseButton}
                    </button>
                  ) : null}
                  {task.attemptStatus === "in_progress" ? (
                    <button
                      type="button"
                      data-action="mark-unknown"
                      onClick={() => onMarkTimeoutUnknown?.(task.taskId)}
                    >
                      {c.markTimeoutUnknownButton}
                    </button>
                  ) : null}
                  {task.attemptStatus === "in_progress" || task.attemptStatus === "outcome_unknown" ? (
                    <button
                      type="button"
                      data-action="confirm-purchase"
                      onClick={() => onConfirmPurchase?.(task.taskId)}
                    >
                      {c.confirmPurchaseButton}
                    </button>
                  ) : null}
                  {task.attemptStatus === "none" ||
                  task.attemptStatus === "in_progress" ||
                  task.attemptStatus === "outcome_unknown" ? (
                    <button
                      type="button"
                      data-action="cancel-purchase"
                      onClick={() => onCancelBeforePurchase?.(task.taskId)}
                    >
                      {c.cancelBeforePurchaseButton}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
