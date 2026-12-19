import { describe, expect, it } from "vitest";
import { DEMAND_COPY } from "./i18n";
import { formatPriceTjs } from "./DemandAndRecommendationsPanel";

describe("admin demand & recommendations i18n (Step 16.6)", () => {
  it("provides Tajik (primary) and Russian (secondary) copy with no secondary personalization control", () => {
    expect(Object.keys(DEMAND_COPY).sort()).toEqual(["ru", "tg"]);
    expect(DEMAND_COPY.tg.unknownSearchNotStockout).toContain("тамомшавии мол");
    expect(DEMAND_COPY.ru.unknownSearchNotStockout).toContain("отсутствием товара");
    expect(DEMAND_COPY.tg.signalTierLabel.weak_single_view).toContain("талаботи тасдиқшуда нест");
    expect(DEMAND_COPY.ru.signalTierLabel.weak_single_view).toContain("не подтверждённый спрос");
    expect(DEMAND_COPY.tg.noSecondaryControlNotice.length).toBeGreaterThan(10);
    expect(DEMAND_COPY.ru.noSecondaryControlNotice.length).toBeGreaterThan(10);
  });

  it("formats TJS minor units deterministically", () => {
    expect(formatPriceTjs(12500)).toBe("125.00 TJS");
    expect(formatPriceTjs(0)).toBe("0.00 TJS");
  });
});
