// Step 11.2. A04.2 Cargo batches, parcel custody/quantity & schematic tracking UI tests (TJ + RU).
import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  A042BatchesParcels,
  BATCHES_ADMIN_COPY,
  type KitGroupView,
} from "../src/admin/batches";

const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

const SAMPLE_KITS: KitGroupView[] = [
  {
    orderRef: "ORD-KIT-1",
    itemRef: "ITEM-DRILL-SET",
    kitStatus: "pending",
    releasedQtyTotal: 1,
    requiredQtyTotal: 2,
    totalAttributableCostMinor: 40_00,
    currency: "TJS",
    parcels: [
      {
        parcelId: "cp_1",
        batchCode: "YW-2026-001",
        parcelCode: "PCL-001-A",
        componentCode: "drill_body",
        affectedQty: 1,
        requiredQty: 1,
        attributableCostMinor: 25_00,
        costCurrency: "TJS",
        custodyState: "released_to_warehouse",
        bookedAt: "2026-12-19T08:00:00Z",
        acceptedAt: "2026-12-19T12:00:00Z",
        dispatchedAt: "2026-12-20T09:00:00Z",
        arrivedAt: "2026-12-29T10:00:00Z",
        releasedAt: "2026-12-29T15:00:00Z",
        schematicEtaAt: "2026-12-27T18:00:00Z",
        schematicProgressPct: 100,
        indeterminate: false,
      },
      {
        parcelId: "cp_2",
        batchCode: "YW-2026-001",
        parcelCode: "PCL-001-B",
        componentCode: "battery_pack",
        affectedQty: 1,
        requiredQty: 1,
        attributableCostMinor: 15_00,
        costCurrency: "TJS",
        custodyState: "in_transit",
        bookedAt: "2026-12-19T08:00:00Z",
        acceptedAt: "2026-12-19T12:00:00Z",
        dispatchedAt: "2026-12-20T09:00:00Z",
        schematicEtaAt: "2026-12-27T18:00:00Z",
        schematicProgressPct: 95,
        indeterminate: true,
      },
    ],
  },
];

describe("Step 11.2 A04.2 Batches & Parcels UI", () => {
  it("renders TJ and RU copy cleanly with zero Uzbek characters, keeping 1-of-2 kit pending and labeling schematic ETA uncertainty (not GPS)", () => {
    const htmlTj = renderToString(<A042BatchesParcels locale="tj" kits={SAMPLE_KITS} />);
    const htmlRu = renderToString(<A042BatchesParcels locale="ru" kits={SAMPLE_KITS} />);

    expect(htmlTj).not.toMatch(UZBEK_RE);
    expect(htmlRu).not.toMatch(UZBEK_RE);

    expect(htmlTj).toContain('data-kit-status="pending"');
    expect(htmlTj).toContain(BATCHES_ADMIN_COPY.tj.kitStatusPending);
    expect(htmlTj).toContain(BATCHES_ADMIN_COPY.tj.etaUncertaintyBanner);
    expect(htmlTj).toContain('data-is-gps="false"');

    expect(htmlRu).toContain(BATCHES_ADMIN_COPY.ru.kitStatusPending);
    expect(htmlRu).toContain(BATCHES_ADMIN_COPY.ru.etaUncertaintyBanner);
    expect(htmlRu).toContain("40.00 TJS");
    expect(htmlRu).toContain("95%");
  });

  it("shows booking-not-acceptance note for booked-only parcels and arrived-not-ready note before release", () => {
    const bookedAndArrived: KitGroupView[] = [
      {
        orderRef: "ORD-REL-2",
        itemRef: "ITEM-WATCH",
        kitStatus: "arrived_pending_release",
        releasedQtyTotal: 0,
        requiredQtyTotal: 1,
        totalAttributableCostMinor: 20_00,
        currency: "TJS",
        parcels: [
          {
            parcelId: "cp_booked",
            batchCode: "YW-2026-002",
            parcelCode: "PCL-002",
            componentCode: "main",
            affectedQty: 1,
            requiredQty: 1,
            attributableCostMinor: 20_00,
            costCurrency: "TJS",
            custodyState: "booked",
            bookedAt: "2026-12-19T08:00:00Z",
            schematicProgressPct: 5,
            indeterminate: false,
          },
        ],
      },
    ];
    const html = renderToString(<A042BatchesParcels locale="ru" kits={bookedAndArrived} />);
    expect(html).toContain(BATCHES_ADMIN_COPY.ru.bookingNotAcceptanceNote);
    expect(html).toContain(BATCHES_ADMIN_COPY.ru.arrivedNotReadyNote);
  });
});
