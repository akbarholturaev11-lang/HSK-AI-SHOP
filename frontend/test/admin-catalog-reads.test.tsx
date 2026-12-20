import { expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { parseStorefrontRoute } from "../src/App";
import { AdminSectionWorkspace } from "../src/admin/sections";
import { ownerSkuMediaPath } from "../src/admin/queue-record";

const orderView = { tab: "queue", query: "" } as const;
it("uses a validated exact SKU reference and does not infer the media of another product", () => {
  const ref = "sku_0123456789abcdefghijkl";
  const path = ownerSkuMediaPath(ref);
  expect(path).toBe(`/admin/media?record=${ref}`);
  expect(parseStorefrontRoute(path ?? "")).toMatchObject({ kind: "admin", path });
  expect(parseStorefrontRoute("/admin/media?record=prd_0123456789abcdefghijkl")).toMatchObject({ path: "/admin/media" });
  expect(parseStorefrontRoute(`${path}&record=${ref}`)).toMatchObject({ path: "/admin/media" });
  expect(ownerSkuMediaPath("bad/ref")).toBeUndefined();
});
it("shows the actual read-side catalog helpers with no fake media, print or stock actions", () => {
  const html = renderToString(<>{(["intake", "media", "product-codes", "marketplace"] as const).map(id =>
    <AdminSectionWorkspace key={id} sectionId={id} orderView={orderView} lang="ru" />)}</>);
  expect(html).toContain("Товар қабул қилиш");
  expect(html).toContain("товар турини танланг");
  expect(html).toContain("QR расмини чоп этиш ҳали уланмаган");
  expect(html).toContain("Жонли қолдиқ ёки жами захира эмас.");
  expect(html).not.toMatch(/Создать WebP|Печать этикеток|Пополнение|aria-disabled="true"/);
});
