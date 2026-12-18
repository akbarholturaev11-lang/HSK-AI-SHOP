// Step 6.2: Public catalog routes (GET /api/v1/catalog/home).
// Worldwide public browsing without sign-in or IP blocking (S01.01, S04.01a).
import { Hono } from "hono";
import { listHomeCatalog } from "../catalog/list";
import { fail, type AppEnv } from "../http";

const CATEGORY_SLUG = /^[a-z][a-z0-9-]{1,47}$/;

export const publicCatalog = new Hono<AppEnv>();

publicCatalog.get("/home", async (c) => {
  const categoryParam = c.req.query("category");
  if (categoryParam !== undefined && categoryParam !== "" && !CATEGORY_SLUG.test(categoryParam)) {
    return fail(c, "invalid_request");
  }
  const surfaceParam = c.req.query("surface");
  if (surfaceParam !== undefined && surfaceParam !== "shop" && surfaceParam !== "parent") {
    return fail(c, "invalid_request");
  }

  const data = await listHomeCatalog(c.env.SHOP_DB, {
    flags: c.get("config").releaseFlags,
    surface: surfaceParam === "parent" ? "parent" : "shop",
    category: categoryParam && categoryParam !== "" ? categoryParam : null,
  });

  return c.json(data, 200);
});

publicCatalog.all("/home", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
