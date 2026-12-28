import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../vite.config";
import { createPublicReadCache } from "../src/catalog/public-read";
import { takeFirstData } from "../src/catalog/first-data";

afterEach(() => { vi.unstubAllGlobals(); });

function page(url: string, text: string) {
  let node: object | null = { dataset: { url }, textContent: text, remove: () => { node = null; } };
  vi.stubGlobal("document", { getElementById: () => node });
}

describe("the data a page brings along", () => {
  it("is used once and only for its own address", () => {
    page("/api/v1/catalog/home?surface=shop", '{"a":1}');
    expect(takeFirstData("/api/v1/catalog/home?category=books&surface=shop")).toBeUndefined();
    expect(takeFirstData("/api/v1/catalog/home?surface=shop")).toEqual({ a: 1 });
    expect(takeFirstData("/api/v1/catalog/home?surface=shop")).toBeUndefined();
  });

  it("falls back to asking the server when it is damaged", () => {
    page("/x", "{");
    expect(takeFirstData("/x")).toBeUndefined();
  });

  it("is a normal cached answer: fresh for a while, then read again", async () => {
    let now = 0;
    const load = vi.fn(() => Promise.resolve("later"));
    const cache = createPublicReadCache<string>(1_000, 12, () => now, { key: "", data: "first" });
    expect(await cache.read("", load)).toBe("first");
    now = 2_000;
    expect(await cache.read("", load)).toBe("later");
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("the built page", () => {
  const plugin = (config.plugins ?? []).flat().find((item) => item && "name" in item && item.name === "stylesheet-never-blocks");
  const hook = (plugin as unknown as { transformIndexHtml: { handler(html: string): string } }).transformIndexHtml;

  it("fetches its stylesheet ahead without letting it hold back the first drawing", () => {
    const html = hook.handler('<head><link rel="stylesheet" href="/assets/a.css"></head><body><div id="root"></div></body>');
    expect(html).toContain('<link rel="preload" as="style" id="shop-styles" href="/assets/a.css">');
    expect(html).not.toContain('rel="stylesheet"');
  });

  it("refuses a page it does not know", () => {
    expect(() => hook.handler('<div id="root"></div>')).toThrow("first paint");
  });
});
