import { describe, expect, it } from "vitest";
import { getQrCopy, QR_COPY } from "./i18n";

describe("16.1 Frontend Q01.1 & Q01.2 bilingual copy (TJ primary, RU secondary)", () => {
  it("provides complete Tajik and Russian copy without Uzbek leakage", () => {
    const tg = getQrCopy("tg");
    const ru = getQrCopy("ru");

    expect(Object.keys(tg).sort()).toEqual(Object.keys(ru).sort());
    for (const [k, v] of Object.entries(tg)) {
      expect(v.trim().length, `tg.${k} must be non-empty`).toBeGreaterThan(0);
    }
    for (const [k, v] of Object.entries(ru)) {
      expect(v.trim().length, `ru.${k} must be non-empty`).toBeGreaterThan(0);
    }

    const allText = [...Object.values(QR_COPY.tg), ...Object.values(QR_COPY.ru)].join(" ");
    expect(allText).not.toMatch(/Buyurtma|Mahsulot|Sotib oling|Rahmat|Katalogga/);
    // Explicit disclosure that scanning does not grant entitlement
    expect(tg.noEntitlementNote).toContain("фаъол намекунад");
    expect(ru.noEntitlementNote).toContain("не активирует");
  });
});
