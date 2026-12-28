import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const form = readFileSync(new URL("../src/catalog/order-entry/CustomRequestDraftView.tsx", import.meta.url), "utf8");

describe("fields on a phone", () => {
  it("are never under 16px, or an iPhone zooms the page in", () => {
    expect(css).toMatch(/@media \(width < 64rem\) \{\s*:is\(input[^{]*select, textarea\) \{\s*font-size: max\(1rem, 1em\);/);
  });

  it("show a two-line hint whole in the request form", () => {
    const areas = form.match(/<textarea[\s\S]*?\/>/g) ?? [];
    expect(areas).toHaveLength(2);
    for (const area of areas) expect(area).toContain("min-h-18");
  });

  it("are not covered by the order button while the buyer types", () => {
    expect(css).toMatch(/form:has\([^{]*:focus\) \.form-action-bar \{ position: static;/);
    expect(form).toContain('className="form-action-bar fixed');
  });
});
