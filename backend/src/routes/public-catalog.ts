// Step 6.2 & 6.3: Public catalog routes (GET /api/v1/catalog/home, GET /api/v1/catalog/search).
// Worldwide public browsing without sign-in or IP blocking (S01.01, S04.01a, S04.01b).
import { Hono } from "hono";
import type { PublicSearchSort } from "@hsk-ai-shop/shared";
import { isBotOrPrefetch, productViewVisitorSeed, recordProductView } from "../analytics/product-view";
import {
  getPublicProductDetail,
  listHomeCatalog,
  listPublicComplementaryProducts,
  publicMediaKey,
  searchPublicCatalog,
} from "../catalog/list";
import { publicChannels, type LaklakLinkPolicy, type Surface } from "../catalog/offers";
import { publicVideoFile, videoResponse } from "../media/video";
import { fail, type AppContext, type AppEnv } from "../http";

const CATEGORY_SLUG = /^[a-z][a-z0-9-]{1,47}$/;
const PRODUCT_SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const VIDEO_FILE = /^(vid_[A-Za-z0-9_-]{22})\.mp4$/;
const MEDIA_FILE = /^(med_[A-Za-z0-9_-]{22})\.webp$/;
const SORTS: readonly PublicSearchSort[] = ["relevance", "price_asc", "price_desc"];

function parseNonNegInt(raw: string | undefined): number | null | "invalid" {
  if (raw === undefined || raw === "") return null;
  if (!/^\d{1,7}$/.test(raw)) return "invalid";
  return Number.parseInt(raw, 10);
}

function catalogSurface(c: AppContext): Surface | "invalid" {
  const param = c.req.query("surface");
  return param === undefined || param === "shop" ? "shop" : param === "parent" ? "parent" : "invalid";
}

function catalogOptions(c: AppContext, surface: Surface, allowGuestLaklak = true): {
  surface: Surface;
  flags: Readonly<Record<string, boolean>>;
  laklakLinks?: LaklakLinkPolicy;
  gallery: boolean;
} {
  const config = c.get("config");
  const gallery = surface === "shop" && c.req.query("view") === "gallery";
  return surface === "shop" && allowGuestLaklak
    ? { surface, gallery, ...publicChannels(config) }
    : { surface, gallery, flags: config.releaseFlags };
}

export const publicCatalog = new Hono<AppEnv>();

publicCatalog.get("/home", async (c) => {
  const categoryParam = c.req.query("category");
  if (categoryParam !== undefined && categoryParam !== "" && !CATEGORY_SLUG.test(categoryParam)) {
    return fail(c, "invalid_request");
  }
  const surface = catalogSurface(c);
  if (surface === "invalid") return fail(c, "invalid_request");

  const data = await listHomeCatalog(c.env.SHOP_DB, {
    ...catalogOptions(c, surface),
    category: categoryParam && categoryParam !== "" ? categoryParam : null,
  });

  return c.json(data, 200);
});

publicCatalog.all("/home", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

publicCatalog.get("/search", async (c) => {
  const q = c.req.query("q") ?? "";
  if (q.length > 160) return fail(c, "invalid_request");

  const surface = catalogSurface(c);
  if (surface === "invalid") return fail(c, "invalid_request");
  const modeParam = c.req.query("mode");
  if (modeParam !== undefined && modeParam !== "laklak" && modeParam !== "china") {
    return fail(c, "invalid_request");
  }
  const categoryParam = c.req.query("category");
  if (categoryParam !== undefined && categoryParam !== "" && !CATEGORY_SLUG.test(categoryParam)) {
    return fail(c, "invalid_request");
  }
  const minPrice = parseNonNegInt(c.req.query("min_price_tjs"));
  const maxPrice = parseNonNegInt(c.req.query("max_price_tjs"));
  if (minPrice === "invalid" || maxPrice === "invalid") return fail(c, "invalid_request");
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) return fail(c, "invalid_request");

  const inStockParam = c.req.query("in_stock_only");
  if (inStockParam !== undefined && inStockParam !== "" && inStockParam !== "true" && inStockParam !== "false") {
    return fail(c, "invalid_request");
  }
  const sortParam = c.req.query("sort");
  if (sortParam !== undefined && sortParam !== "" && !SORTS.includes(sortParam as PublicSearchSort)) {
    return fail(c, "invalid_request");
  }

  const data = await searchPublicCatalog(c.env.SHOP_DB, {
    ...catalogOptions(c, surface, modeParam !== "china"),
    mode: modeParam === "china" ? "china" : "laklak",
    query: q,
    category: categoryParam && categoryParam !== "" ? categoryParam : null,
    minPriceTjs: minPrice,
    maxPriceTjs: maxPrice,
    inStockOnly: inStockParam === "true",
    sort: sortParam && SORTS.includes(sortParam as PublicSearchSort) ? (sortParam as PublicSearchSort) : "relevance",
  });

  return c.json(data, 200);
});

publicCatalog.all("/search", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Read-only incremental public publication feed. No private sources, costs,
// stock, owner metadata or unpublished product details are exposed.
publicCatalog.get("/publication-feed", async (c) => {
  const raw = c.req.query("after") ?? "0";
  if (!/^(0|[1-9][0-9]{0,14})$/.test(raw)) return fail(c, "invalid_request");
  const after = Number(raw);
  const rows = (await c.env.SHOP_DB.prepare(
    `SELECT e.seq, p.id AS product_id, p.slug, p.title_ru, p.title_tj
     FROM kantent_product_publications e JOIN products p ON p.id = e.product_id
     WHERE e.seq > ? AND p.status = 'PUBLISHED' AND p.scope = 'educational'
     ORDER BY e.seq LIMIT 21`,
  ).bind(after).all<{ seq: number; product_id: string; slug: string; title_ru: string; title_tj: string }>()).results;
  const products = rows.slice(0, 20);
  return c.json({
    version: 1,
    products,
    cursor: products.at(-1)?.seq ?? after,
    more: rows.length > 20,
  }, 200, { "Cache-Control": "no-store" });
});
publicCatalog.all("/publication-feed", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

publicCatalog.get("/products/:slug", async (c) => {
  const slug = c.req.param("slug");
  if (!PRODUCT_SLUG.test(slug)) return fail(c, "invalid_request");

  const surface = catalogSurface(c);
  if (surface === "invalid") return fail(c, "invalid_request");

  const data = await getPublicProductDetail(c.env.SHOP_DB, slug, {
    ...catalogOptions(c, surface),
  });
  if (data === null) return fail(c, "not_found");

  if (surface === "shop" && !isBotOrPrefetch(c.req.raw.headers)) {
    let ctx: Pick<ExecutionContext, "waitUntil"> | null;
    try {
      ctx = c.executionCtx;
    } catch {
      ctx = null;
    }
    if (ctx !== null) {
      const seed = productViewVisitorSeed(c.req.raw.headers);
      ctx.waitUntil(
        recordProductView(c.env.SHOP_DB, {
          productId: data.product_id,
          surface: "web",
          visitorSeed: seed,
        }).catch(() => undefined),
      );
    }
  }

  return c.json(data, 200);
});

publicCatalog.all("/products/:slug", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

publicCatalog.get("/products/:slug/complementary", async (c) => {
  const slug = c.req.param("slug");
  if (!PRODUCT_SLUG.test(slug)) return fail(c, "invalid_request");

  const surface = catalogSurface(c);
  if (surface === "invalid") return fail(c, "invalid_request");

  const result = await listPublicComplementaryProducts(c.env.SHOP_DB, slug, {
    ...catalogOptions(c, surface),
  });
  return c.json(result, 200);
});

publicCatalog.all("/products/:slug/complementary", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Existing guest URL emitted by products, catalog cards and Favorites, and by
// HSK AI, which shows the photo on its own origin. Another photo has another
// id, so a copy may be cached, as with the video below.
//
// The store of pictures is far from the buyer and adds up to half a second. The
// bytes of one id never change, so the edge next to the buyer keeps a copy.
// Whether the picture may be shown is still asked every time, side by side.
publicCatalog.get("/media/:file", async (c) => {
  const id = MEDIA_FILE.exec(c.req.param("file"))?.[1];
  if (id === undefined) return fail(c, "not_found");
  const nearby = typeof caches === "undefined" ? null : caches.default;
  const place = `${c.get("config").origin}/api/v1/catalog/media-copy/${id}`;
  const [key, copy] = await Promise.all([
    publicMediaKey(c.env.SHOP_DB, id, catalogOptions(c, "shop")),
    nearby?.match(place).catch(() => undefined),
  ]);
  if (key === null) return fail(c, "not_found");
  let bytes = await copy?.arrayBuffer();
  if (bytes === undefined) {
    const object = await c.env.SHOP_MEDIA.get(key);
    if (object === null) return fail(c, "not_found");
    bytes = await object.arrayBuffer();
    if (nearby !== null) {
      // A copy that could not be kept only costs the next buyer the same wait.
      c.executionCtx.waitUntil(nearby.put(place, new Response(bytes.slice(0), {
        headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=2592000" },
      })).catch(() => undefined));
    }
  }
  c.set("sharedCache", true);
  return new Response(bytes, {
    headers: {
      "Content-Type": "image/webp",
      "Content-Security-Policy": "sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
});

publicCatalog.all("/media/:file", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// PLAN S12.04g. The approved product video, played by HSK AI on its own origin
// straight from here. Another file has another id, so a copy may be cached.
publicCatalog.get("/video/:file", async (c) => {
  const id = VIDEO_FILE.exec(c.req.param("file"))?.[1];
  if (id === undefined) return fail(c, "not_found");
  const file = await publicVideoFile(c.env.SHOP_DB, id, catalogOptions(c, "shop"));
  const response = file === null ? null : await videoResponse(c.env.SHOP_MEDIA, file, c.req.raw, {
    "Cache-Control": "public, max-age=3600",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  if (response === null) return fail(c, "not_found");
  c.set("sharedCache", true);
  return response;
});

publicCatalog.all("/video/:file", (c) => fail(c, "method_not_allowed", { Allow: "GET, HEAD" }));
