import { describe, expect, it } from "vitest";
import { getMarketingCopy, MARKETING_COPY } from "./i18n";

describe("16.2 Frontend A07.3 bilingual marketing copy (TJ primary, RU secondary)", () => {
  it("provides complete TJ and RU copy with zero Uzbek leakage", () => {
    const tg = getMarketingCopy("tg");
    const ru = getMarketingCopy("ru");

    expect(Object.keys(tg).sort()).toEqual(Object.keys(ru).sort());
    expect(Object.keys(tg.blockerLabels).sort()).toEqual(Object.keys(ru.blockerLabels).sort());

    const flat = [
      ...Object.values(MARKETING_COPY.tg).filter((v): v is string => typeof v === "string"),
      ...Object.values(MARKETING_COPY.ru).filter((v): v is string => typeof v === "string"),
      ...Object.values(MARKETING_COPY.tg.blockerLabels),
      ...Object.values(MARKETING_COPY.ru.blockerLabels),
    ].join(" ");
    expect(flat).not.toMatch(/Buyurtma|Mahsulot|Sotib oling|Rahmat|Obuna/);
  });
});
