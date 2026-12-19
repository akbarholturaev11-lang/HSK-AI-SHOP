// Step 11.2. A04.2 Cargo batch & parcel custody/quantity and tracking view (TJ + RU).
import React from "react";
import { BATCHES_ADMIN_COPY, type BatchesLocale } from "./copy";

export interface ParcelRowView {
  parcelId: string;
  batchCode: string;
  parcelCode: string;
  componentCode: string;
  affectedQty: number;
  requiredQty: number;
  attributableCostMinor: number;
  costCurrency: string;
  custodyState:
    | "booked"
    | "carrier_accepted"
    | "in_transit"
    | "arrived_unreleased"
    | "released_to_warehouse"
    | "held_disputed";
  bookedAt: string;
  acceptedAt?: string | null;
  dispatchedAt?: string | null;
  arrivedAt?: string | null;
  releasedAt?: string | null;
  trackingUpdatedAt?: string | null;
  schematicEtaAt?: string | null;
  schematicProgressPct: number;
  indeterminate: boolean;
}

export interface KitGroupView {
  orderRef: string;
  itemRef: string;
  kitStatus: "pending" | "arrived_pending_release" | "ready_for_handover" | "held_disputed";
  releasedQtyTotal: number;
  requiredQtyTotal: number;
  totalAttributableCostMinor: number;
  currency: string;
  parcels: readonly ParcelRowView[];
}

export interface A042BatchesParcelsProps {
  locale: BatchesLocale;
  kits: readonly KitGroupView[];
  onRecordAcceptance?: (parcelId: string) => void;
  onRecordArrival?: (parcelId: string) => void;
  onRecordRelease?: (parcelId: string) => void;
}

function formatMinor(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function A042BatchesParcels({
  locale,
  kits,
  onRecordAcceptance,
  onRecordArrival,
  onRecordRelease,
}: A042BatchesParcelsProps): React.ReactElement {
  const c = BATCHES_ADMIN_COPY[locale];

  return (
    <section data-screen="A04.2">
      <header>
        <h1>{c.title}</h1>
        <p>{c.subtitle}</p>
        <p data-testid="not-gps-note">{c.notGpsNote}</p>
      </header>

      <ul>
        {kits.map((kit) => {
          const kitStatusText =
            kit.kitStatus === "ready_for_handover"
              ? c.kitStatusReady
              : kit.kitStatus === "arrived_pending_release"
                ? c.kitStatusArrivedPendingRelease
                : kit.kitStatus === "held_disputed"
                  ? c.kitStatusDisputed
                  : c.kitStatusPending;

          return (
            <li
              key={`${kit.orderRef}:${kit.itemRef}`}
              data-order-ref={kit.orderRef}
              data-kit-status={kit.kitStatus}
            >
              <h2>{`${c.orderLabel}: ${kit.orderRef} · ${kit.itemRef}`}</h2>
              <p data-testid="kit-status">{kitStatusText}</p>
              <p>
                {`${c.qtyProgressLabel}: ${kit.releasedQtyTotal}/${kit.requiredQtyTotal} · ${c.costLabel}: ${formatMinor(kit.totalAttributableCostMinor, kit.currency)}`}
              </p>
              {kit.kitStatus === "arrived_pending_release" ? (
                <p data-note="arrived-not-ready">{c.arrivedNotReadyNote}</p>
              ) : null}

              <ul>
                {kit.parcels.map((p) => {
                  const isBookedOnly = !p.acceptedAt && !p.dispatchedAt && !p.arrivedAt && !p.releasedAt;
                  return (
                    <li key={p.parcelId} data-parcel-id={p.parcelId} data-custody={p.custodyState}>
                      <p>
                        {`${c.batchLabel}: ${p.batchCode} · ${c.parcelLabel}: ${p.parcelCode} · ${c.componentLabel}: ${p.componentCode} (${p.affectedQty}/${p.requiredQty}) · ${formatMinor(p.attributableCostMinor, p.costCurrency)}`}
                      </p>
                      <p data-testid="parcel-timestamps">
                        {`${c.bookedAtLabel}: ${p.bookedAt} | ${c.acceptedAtLabel}: ${p.acceptedAt ?? "-"} | ${c.dispatchedAtLabel}: ${p.dispatchedAt ?? "-"} | ${c.arrivedAtLabel}: ${p.arrivedAt ?? "-"} | ${c.releasedAtLabel}: ${p.releasedAt ?? "-"} | ${c.trackingUpdatedLabel}: ${p.trackingUpdatedAt ?? "-"}`}
                      </p>
                      {isBookedOnly ? <p data-note="booking-only">{c.bookingNotAcceptanceNote}</p> : null}

                      <div data-testid="schematic-tracking" data-is-gps="false">
                        <span>{`${c.schematicEtaLabel}: ${p.schematicEtaAt ?? "-"} (${p.schematicProgressPct}%)`}</span>
                        {p.indeterminate && !p.arrivedAt ? (
                          <p role="alert" data-status="eta_indeterminate">
                            {c.etaUncertaintyBanner}
                          </p>
                        ) : null}
                      </div>

                      <div>
                        {!p.acceptedAt ? (
                          <button type="button" onClick={() => onRecordAcceptance?.(p.parcelId)}>
                            {c.recordAcceptanceButton}
                          </button>
                        ) : null}
                        {!p.arrivedAt ? (
                          <button type="button" onClick={() => onRecordArrival?.(p.parcelId)}>
                            {c.recordArrivalButton}
                          </button>
                        ) : null}
                        {p.arrivedAt && !p.releasedAt ? (
                          <button type="button" onClick={() => onRecordRelease?.(p.parcelId)}>
                            {c.recordReleaseButton}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
