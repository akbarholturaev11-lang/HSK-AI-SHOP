import { expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { parseStorefrontRoute } from "../src/App";
import { OfferEditorCard } from "../src/admin/products/ProductsView";
import { UZ_PRODUCTS_COPY } from "../src/admin/products/copy";
import { AdminSectionWorkspace } from "../src/admin/sections";
import { ownerProductCodesPath, ownerSkuMediaPath } from "../src/admin/queue-record";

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
it("shows the unscoped registry without pretending media, print or stock actions are eligible", () => {
  const html = renderToString(<>{(["intake", "media", "product-codes", "marketplace"] as const).map(id =>
    <AdminSectionWorkspace key={id} sectionId={id} orderView={orderView} lang="ru" />)}</>);
  expect(html).toContain("Товар қабул қилиш");
  expect(html).toContain("товар турини танланг");
  expect(html).toContain("Товар кодлари");
  expect(html).not.toMatch(/Олд томонни юклаш|Расм далилини қўшиш|Қолдиқ ҳаракати/);
  expect(html).toContain("Жонли қолдиқ ёки жами захира эмас.");
  expect(html).not.toMatch(/Создать WebP|Печать этикеток|Пополнение|aria-disabled="true"/);
});


it("uses a validated exact product reference for its canonical QR registry", () => {
  const ref = "prd_0123456789abcdefghijkl";
  const path = ownerProductCodesPath(ref);
  expect(path).toBe(`/admin/product-codes?record=${ref}`);
  expect(parseStorefrontRoute(path ?? "")).toMatchObject({ kind: "admin", path });
  expect(parseStorefrontRoute(`${path}&record=${ref}`)).toMatchObject({ path: "/admin/product-codes" });
  expect(parseStorefrontRoute("/admin/product-codes?record=sku_0123456789abcdefghijkl")).toMatchObject({ path: "/admin/product-codes" });
});

it("offers only a take-down for a published offer and says when customers no longer see its price", () => {
  const html = renderToString(<OfferEditorCard offer={{
    id: "ofr_0123456789abcdefghijkl", sku_id: "sku_0123456789abcdefghijkl", channel: "laklak", status: "PUBLISHED",
    price_tjs_minor: 4500, availability_state: "in_stock", available_qty: 5,
    observed_at: null, expires_at: null, fresh: false, eta_min_days: null, eta_max_days: null,
    destination_ref: "https://laklak.tj/tg/products/10000001", revision: 4, updated_at: "2026-12-20T10:00:00.000Z",
  }} copy={UZ_PRODUCTS_COPY} onSave={async () => { throw new Error("not editable"); }} busy={false} notice={null} uzbek />);
  expect(html).toContain("Сотувдан олиб, ўзгартириш");
  expect(html).toContain("Мижозга нарх ва ҳавола кўринмаяпти");
  expect(html).toContain("https://laklak.tj/tg/products/10000001");
  expect(html).not.toMatch(/<form|<input|<select|href=/);
  expect(html.match(/<button/g)).toHaveLength(1);
});
