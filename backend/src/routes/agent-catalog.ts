// Agent-permitted catalog, intake, media, source and scoped website
// publication routes, mounted under /api/v1/agent (authenticated agent Bearer
// credentials only). Every handler only reads the request and hands it to the
// shared command layer, which the MCP adapter uses too, so POLICY scope
// (catalog.prepare), automation pause, idempotency, and revision fencing are
// the same on both and the same as in routes/owner.ts.
import { Hono } from "hono";
import { CATALOG_COMMANDS, OPERATION_KEY_HEADER, type CatalogCommandName } from "@hsk-ai-shop/shared";
import { runCatalogCommand } from "../adapters/catalog-commands";
import { updateBankRates } from "../pricing/bank-rates";
import { fail, jsonBody, type AppContext, type AppEnv } from "../http";

export const agentCatalog = new Hono<AppEnv>();

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// Path and query values are named by the route; a write also has a JSON body.
async function run(c: AppContext, command: CatalogCommandName, named: Record<string, unknown> = {}) {
  let body: unknown = {};
  if (CATALOG_COMMANDS[command].write) {
    body = await jsonBody(c);
    // A name the path already gives may not be repeated in the body.
    if (!isObject(body) || Object.keys(named).some((k) => k in (body as object))) return fail(c, "invalid_request");
  }
  const r = await runCatalogCommand(c.env.SHOP_DB, c.get("principal"), command, {
    operationKey: c.req.header(OPERATION_KEY_HEADER),
    body: { ...(body as Record<string, unknown>), ...named },
  }, { media: c.env.SHOP_MEDIA, origin: c.get("config").origin, marketingPostsEnabled: c.get("config").marketingPostsEnabled, ...(c.get("config").bankRates ? { freshRates: () => updateBankRates(c.env.SHOP_DB) } : {}) });
  if (r.ok) return c.json(r.body, r.status);
  if (r.blocked !== undefined) return c.json({ blocked: true, evaluation: r.blocked }, 409);
  return fail(c, r.code);
}

const query = (c: AppContext, name: string) => {
  const value = c.req.query(name);
  return value === undefined ? {} : { [name]: value };
};

agentCatalog.get("/products", (c) => run(c, "product.list"));
agentCatalog.post("/products/save", (c) => run(c, "product.save"));
agentCatalog.get("/products/:id", (c) => run(c, "product.get", { product_id: c.req.param("id") }));
agentCatalog.post("/offers", (c) => run(c, "offer.create"));
agentCatalog.post("/offers/:id/publish", (c) => run(c, "offer.publish", { offer_id: c.req.param("id") }));
agentCatalog.get("/intake/search", (c) => run(c, "intake.search", query(c, "q")));
agentCatalog.get("/intake", (c) => run(c, "intake.list"));
agentCatalog.post("/intake", (c) => run(c, "intake.submit"));
agentCatalog.get("/intake/:id", (c) => run(c, "intake.get", { job_id: c.req.param("id") }));
agentCatalog.post("/intake/:id/resume", (c) => run(c, "intake.resume", { job_id: c.req.param("id") }));
agentCatalog.get("/skus/:skuId/media", (c) => run(c, "media.list", { sku_id: c.req.param("skuId") }));
agentCatalog.post("/media", (c) => run(c, "media.bind"));
agentCatalog.get("/skus/:skuId/cost", (c) => {
  const quantity = c.req.query("quantity") ?? "1";
  if (!/^[1-9][0-9]{0,6}$/.test(quantity)) return fail(c, "invalid_request");
  return run(c, "source.cost", { sku_id: c.req.param("skuId"), quantity: Number.parseInt(quantity, 10), ...query(c, "currency") });
});
agentCatalog.post("/sources/schedule-checks", (c) => run(c, "source.schedule_checks"));
agentCatalog.get("/sources/:id", (c) => run(c, "source.get", { source_id: c.req.param("id") }));
agentCatalog.post("/sources/:id/observe", (c) => run(c, "source.observe", { source_id: c.req.param("id") }));
