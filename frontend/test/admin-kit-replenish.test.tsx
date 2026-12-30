import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  KitPackingCard,
  ReplenishmentCard,
  bundleReadSchema,
  replenishmentReadSchema,
} from "../src/admin/products/KitPackingAndReplenishment";

describe("Admin kit packing & replenishment advisory UI", () => {
  it("renders kit composition, potential assembly disclaimer, pack trigger, and physical pack history", () => {
    const bundle = bundleReadSchema.parse({
      sku_id: "sku_kit_000000000000000001",
      sku_revision: 2,
      composition: {
        bundleSkuId: "sku_kit_000000000000000001",
        version: 1,
        components: [
          { skuId: "sku_comp_a_000000000000001", quantity: 2 },
          { skuId: "sku_comp_b_000000000000001", quantity: 1 },
        ],
      },
      potential: {
        potentialAssemblyKits: 3,
        isPhysicalStock: false,
        sellableAsMarketplaceKit: false,
        componentFreeUnits: {
          sku_comp_a_000000000000001: 7,
          sku_comp_b_000000000000001: 4,
        },
      },
      pack_history: [
        {
          id: "lot_pack_1",
          qty_initial: 2,
          qty_available: 2,
          unit_cost_minor: 5000,
          currency: "TJS",
          location: "dushanbe_warehouse",
          intake_at: "2026-12-20T10:00:00.000Z",
          evidence_ref: "pack:pk_1:v1",
        },
      ],
    });
    const html = renderToStaticMarkup(<KitPackingCard data={bundle} onPacked={() => undefined} />);
    expect(html).toContain("Тўплам таркиби (v1)");
    expect(html).toContain("Потенциал йиғиш");
    expect(html).toContain("жисмоний омбор қолдиғи эмас");
    expect(html).toContain("Тўплам комплектлаш");
    expect(html).toContain("pack:pk_1:v1");

    const nonKit = renderToStaticMarkup(
      <KitPackingCard
        data={bundleReadSchema.parse({ sku_id: "sku_plain_1", sku_revision: 1, composition: null, potential: null, pack_history: [] })}
        onPacked={() => undefined}
      />,
    );
    expect(nonKit).toBe("");
  });

  it("renders both unknown and bounded replenishment advisory without auto-buy", () => {
    const unknown = renderToStaticMarkup(
      <ReplenishmentCard
        data={replenishmentReadSchema.parse({
          sku_id: "sku_1",
          observed_window_days: 30,
          suggestion: {
            status: "unknown",
            sku: "sku_1",
            reason: "zero_or_unknown_in_stock_days",
            rawSuggestionQty: null,
            boundedSuggestionQty: null,
            principalGoodsExcluded: true,
            autoBuyTriggered: false,
          },
        })}
      />,
    );
    expect(unknown).toContain("Автоматик харид йўқ");

    const ok = renderToStaticMarkup(
      <ReplenishmentCard
        data={replenishmentReadSchema.parse({
          sku_id: "sku_1",
          observed_window_days: 30,
          suggestion: {
            status: "ok",
            sku: "sku_1",
            dailyDemand: 1,
            leadDays: 30,
            safetyDays: 7,
            reviewDays: 7,
            ropUnits: 37,
            targetUnits: 44,
            positionUnits: 20,
            rawSuggestionQty: 24,
            boundedSuggestionQty: 18,
            belowRop: true,
            constraintNotes: ["capped_by_owner_capacity"],
            principalGoodsExcluded: true,
            autoBuyTriggered: false,
          },
        })}
      />,
    );
    expect(ok).toContain("37 дона");
    expect(ok).toContain("44 дона");
    expect(ok).toContain("18 дона");
    expect(ok).toContain("Эганинг бўш маблағи билан чекланди");
    expect(ok).toContain("Автоматик харид амалга оширилмайди");
  });
});
