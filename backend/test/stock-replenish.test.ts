// Step 13.4. Replenishment suggestion formulas, MOQ/capacity/margin constraints,
// zero-observed-days unknown handling, and optional first-shipment tests (S09.05a, S09.05b).
import { describe, expect, it } from "vitest";
import { suggestReplenishment } from "../src/stock/replenish";

describe("Step 13.4 — Replenishment suggestions & constraints", () => {
  it("computes ROP 37, target 44, and raw suggestion 24 for 10 net units over 10 days, 15 sellable, 5 inbound", () => {
    const res = suggestReplenishment({
      sku: "HSK1-BOOK",
      verifiedNetUnits: 10,
      inStockDays: 10,
      sellableQty: 15,
      confirmedInboundQty: 5,
    });

    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.dailyDemand).toBe(1);
    expect(res.ropUnits).toBe(37);
    expect(res.targetUnits).toBe(44);
    expect(res.positionUnits).toBe(20);
    expect(res.rawSuggestionQty).toBe(24);
    expect(res.boundedSuggestionQty).toBe(24);
    expect(res.belowRop).toBe(true);
    expect(res.principalGoodsExcluded).toBe(true);
    expect(res.initialKitOptional).toBe(true);
    expect(res.autoBuyTriggered).toBe(false);
  });

  it("returns unknown when observed in-stock days is 0 or inputs are missing (never invents a purchase)", () => {
    const zeroDays = suggestReplenishment({
      sku: "HSK-NEW",
      verifiedNetUnits: 0,
      inStockDays: 0,
      sellableQty: 0,
      confirmedInboundQty: 0,
    });
    expect(zeroDays.status).toBe("unknown");
    expect(zeroDays.rawSuggestionQty).toBeNull();
    expect(zeroDays.boundedSuggestionQty).toBeNull();
    expect(zeroDays.autoBuyTriggered).toBe(false);

    const missingStock = suggestReplenishment({
      sku: "HSK-UNK",
      verifiedNetUnits: 10,
      inStockDays: 10,
      sellableQty: null,
      confirmedInboundQty: 0,
    });
    expect(missingStock.status).toBe("unknown");
  });

  it("applies MOQ, owner capacity, undeducted reservations, margin floor, and keeps initial kit optional", () => {
    // 24 raw + 4 undeducted reservations => position 16 => raw 28; MOQ 30 raises to 30; capacity allows 10 (< MOQ 30) => 0
    const capBlocked = suggestReplenishment({
      sku: "HSK2-KIT",
      verifiedNetUnits: 10,
      inStockDays: 10,
      sellableQty: 15,
      confirmedInboundQty: 5,
      undeductedReservationsQty: 4,
      moqUnits: 30,
      unitLandedCostMinor: 1000,
      availableCapacityMinor: 10000,
      isInitialKit: true,
    });
    expect(capBlocked.status).toBe("ok");
    if (capBlocked.status !== "ok") return;
    expect(capBlocked.rawSuggestionQty).toBe(28);
    expect(capBlocked.boundedSuggestionQty).toBe(0);
    expect(capBlocked.constraintNotes).toContain("initial_kit_optional");
    expect(capBlocked.constraintNotes).toContain("below_moq_after_capacity_cap");

    // Margin below floor blocks suggestion cleanly
    const marginBlocked = suggestReplenishment({
      sku: "HSK2-LOW",
      verifiedNetUnits: 10,
      inStockDays: 10,
      sellableQty: 15,
      confirmedInboundQty: 5,
      meetsMarginPolicy: false,
    });
    expect(marginBlocked.status).toBe("ok");
    if (marginBlocked.status !== "ok") return;
    expect(marginBlocked.rawSuggestionQty).toBe(24);
    expect(marginBlocked.boundedSuggestionQty).toBe(0);
    expect(marginBlocked.constraintNotes).toContain("blocked_margin_below_floor");
  });
});
