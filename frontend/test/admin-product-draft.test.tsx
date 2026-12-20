import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { AdminSectionWorkspace } from "../src/admin/sections";
import { productDraftSlug } from "../src/admin/products/draftSlug";

it("uses the real in-place admin create control, not the existing-product intake search link", () => {
  const html = renderToString(<AdminSectionWorkspace sectionId="products" lang="ru" orderView={{ tab: "queue", query: "" }} />);
  expect(html).toContain("Янги товар");
  expect(html).toContain("<button");
  expect(html).toMatch(/<button[^>]*><span>Янги товар<\/span><\/button>/);
  expect(html).toMatch(/<a[^>]*href="\/admin\/intake"[^>]*>Қабул<\/a>/);
  expect(html).not.toContain("Новый товар");
});

it("derives a stable canonical catalog slug from the bilingual draft input", () => {
  expect(productDraftSlug(" Рабочая тетрадь HSK 4 !! ")).toBe("rabochaya-tetrad-hsk-4");
  expect(productDraftSlug("Дафтари машқи HSK 4")).toBe("daftari-mashqi-hsk-4");
  expect(productDraftSlug("  !!! ")).toBe("");
  expect(productDraftSlug("А".repeat(90))).toHaveLength(80);
});

it("only asks an active editor to veto a private section navigation", async () => {
  const { requestAdminLeave } = await import("../src/admin/navigation/leave");
  const original = globalThis.window;
  const events = new EventTarget();
  try {
    Object.defineProperty(globalThis, "window", { value: events, writable: true, configurable: true });
    const veto = (event: Event) => event.preventDefault();
    events.addEventListener("shop:admin-before-leave", veto);
    expect(requestAdminLeave()).toBe(false);
    events.removeEventListener("shop:admin-before-leave", veto);
    expect(requestAdminLeave()).toBe(true);
  } finally {
    if (original === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { value: original, writable: true, configurable: true });
  }
});
