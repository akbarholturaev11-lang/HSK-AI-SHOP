// PLAN S12.04g. The product card's video block for the owner.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminProductDetail } from "@hsk-ai-shop/shared";
import { fileSize, sentLine } from "../src/admin/products/ProductVideo";
import { ProductDetailView } from "../src/admin/products/ProductsView";

const product: AdminProductDetail = {
  id: `prd_${"a".repeat(22)}`, slug: "daftar", title_tj: "Дафтар", title_ru: "Тетрадь", description_tj: null, description_ru: null,
  scope: "educational", status: "PUBLISHED", categories: ["writing"], tags: [], revision: 1, updated_at: "2026-12-24T09:00:00.000Z", skus: [], pending_jobs: [],
};
const render = (over: Partial<AdminProductDetail> = {}, uzbek = true) => renderToStaticMarkup(
  <ProductDetailView product={{ ...product, ...over }} lang="ru" uzbek={uzbek} busyOffer={null} notices={{}} onBack={() => undefined}
    onReload={() => undefined} onSaveOffer={() => Promise.resolve()} />);

describe("product video block", () => {
  it("stands once in the owner's card of an educational product", () => {
    expect(render().match(/HSK AI учун ролик/g)).toHaveLength(1);
    expect(render({ scope: "custom" })).not.toContain("HSK AI учун ролик");
    expect(render({}, false)).not.toContain("HSK AI учун ролик");
  });

  it("says in plain words when the last snapshot went and how it ended", () => {
    const now = new Date("2026-12-24T20:30:00.000Z");
    expect(sentLine(null, now)).toBe("Ҳали юборилмаган");
    // 01:30 in Dushanbe is already the next day there.
    expect(sentLine({ at: "2026-12-24T19:05:00.000Z", outcome: "accepted" }, now)).toBe("Бугун 00:05 · қабул қилинди");
    const earlier = sentLine({ at: "2026-12-24T09:00:00.000Z", outcome: "rejected" }, now);
    expect(earlier).not.toContain("Бугун");
    expect(earlier).toContain("14:00 · рад этилди");
  });

  it("shows the size the owner knows from the phone", () => expect(fileSize(6_710_886)).toBe("6,4 МБ"));
});
