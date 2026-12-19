// Agent-permitted catalog, intake, media, source-cost, and scoped website
// publication routes, mounted under /api/v1/agent (authenticated agent Bearer
// credentials only). Every handler delegates to the exact same domain services
// as routes/owner.ts, so POLICY scope (catalog.prepare), automation pause,
// idempotency, and revision fencing are enforced uniformly.
import { Hono } from "hono";
import {
  bindSkuMediaRequestSchema,
  createOfferRequestSchema,
  OPERATION_KEY_HEADER,
  operationKeySchema,
  publishWebsiteOfferRequestSchema,
  resumeIntakeRequestSchema,
  submitIntakeRequestSchema,
} from "@hsk-ai-shop/shared";
import { createOffer, type CatalogDenial } from "../catalog";
import { getAdminProduct, listAdminProducts } from "../catalog/admin";
import { createD1PricePolicy, publishWebsiteOffer } from "../catalog/publication";
import {
  getIntakeDraft,
  listIntakeDrafts,
  resumeIntake,
  searchIntakeProducts,
  submitIntake,
  type IntakeDenial,
} from "../intake";
import { bindSkuMedia, listSkuMedia, type MediaDenial } from "../media";
import { selectVerifiedSourceCost } from "../pricing/source";
import { fail, jsonBody, type AppContext, type AppEnv } from "../http";

export const agentCatalog = new Hono<AppEnv>();

function catalogError(c: AppContext, outcome: CatalogDenial) {
  switch (outcome) {
    case "unauthorized":
    case "revoked":
      return fail(c, "unauthorized");
    case "forbidden":
      return fail(c, "forbidden");
    case "not_found":
      return fail(c, "not_found");
    case "invalid_request":
      return fail(c, "invalid_request");
    case "paused":
      return fail(c, "paused");
    case "key_reused":
      return fail(c, "operation_key_reused");
    case "conflict":
      return fail(c, "revision_conflict");
    case "duplicate":
    case "not_publishable":
      return fail(c, "state_conflict");
  }
}

function intakeError(c: AppContext, outcome: IntakeDenial) {
  if (outcome === "invalid_state") return fail(c, "state_conflict");
  return catalogError(c, outcome);
}

function mediaError(c: AppContext, outcome: MediaDenial) {
  return catalogError(c, outcome);
}

agentCatalog.get("/products", async (c) => {
  const r = await listAdminProducts(c.env.SHOP_DB, c.get("principal"));
  if (r.outcome !== "ok") return catalogError(c, r.outcome);
  return c.json({ products: r.products }, 200);
});

agentCatalog.get("/products/:id", async (c) => {
  const r = await getAdminProduct(c.env.SHOP_DB, c.get("principal"), c.req.param("id"));
  if (r.outcome !== "ok") return catalogError(c, r.outcome);
  return c.json({ product: r.product }, 200);
});

agentCatalog.post("/offers", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = createOfferRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const r = await createOffer(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    skuId: body.data.sku_id,
    channel: body.data.channel,
  });
  if (r.outcome === "applied") return c.json({ offer_id: r.offerId }, 201);
  if (r.outcome === "replayed") return c.json({ offer_id: r.offerId }, 200);
  return catalogError(c, r.outcome);
});

agentCatalog.post("/offers/:id/publish", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = publishWebsiteOfferRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await publishWebsiteOffer(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    offerId: c.req.param("id"),
    expectedRevision: d.expected_revision,
    pricePolicy: createD1PricePolicy(c.env.SHOP_DB),
    ...(d.dry_run === undefined ? {} : { dryRun: d.dry_run }),
    ...(d.dispatch_social === undefined ? {} : { dispatchSocial: d.dispatch_social }),
    ...(d.enhancer === undefined ? {} : { enhancer: d.enhancer }),
  });
  if (r.outcome === "published" || r.outcome === "replayed") return c.json({ receipt: r.receipt }, 200);
  if (r.outcome === "dry_run") return c.json({ evaluation: r.evaluation }, 200);
  if (r.outcome === "blocked") return c.json({ blocked: true, evaluation: r.evaluation }, 409);
  return catalogError(c, r.outcome);
});

agentCatalog.get("/intake/search", async (c) => {
  const r = await searchIntakeProducts(c.env.SHOP_DB, c.get("principal"), c.req.query("q"));
  if (r.outcome !== "ok") return intakeError(c, r.outcome);
  return c.json({ products: r.products }, 200);
});

agentCatalog.get("/intake", async (c) => {
  const r = await listIntakeDrafts(c.env.SHOP_DB, c.get("principal"));
  if (r.outcome !== "ok") return intakeError(c, r.outcome);
  return c.json({ drafts: r.drafts }, 200);
});

agentCatalog.post("/intake", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = submitIntakeRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await submitIntake(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    channel: d.channel,
    productId: d.product_id,
    query: d.query,
    sourceUrl: d.source_url,
    provider: d.provider,
    listingRef: d.listing_ref,
    exactVariantRef: d.exact_variant_ref,
    packQty: d.pack_qty,
    attributes: d.attributes,
    barcode: d.barcode,
    priceMinor: d.price_minor,
    currency: d.currency,
    priceBasis: d.price_basis,
    cargoCostMinor: d.cargo_cost_minor,
    availabilityState: d.availability_state,
    availableQty: d.available_qty,
    evidenceIds: d.evidence_ids,
    observedAt: d.observed_at,
  });
  if (r.outcome === "created") return c.json({ draft: r.draft }, 201);
  if (r.outcome === "updated" || r.outcome === "replayed") return c.json({ draft: r.draft }, 200);
  return intakeError(c, r.outcome);
});

agentCatalog.get("/intake/:id", async (c) => {
  const r = await getIntakeDraft(c.env.SHOP_DB, c.get("principal"), c.req.param("id"));
  if (r.outcome !== "ok") return intakeError(c, r.outcome);
  return c.json({ draft: r.draft }, 200);
});

agentCatalog.post("/intake/:id/resume", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = resumeIntakeRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await resumeIntake(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    jobId: c.req.param("id"),
    expectedRevision: d.expected_revision,
    channel: d.channel,
    productId: d.product_id,
    query: d.query,
    sourceUrl: d.source_url,
    provider: d.provider,
    listingRef: d.listing_ref,
    exactVariantRef: d.exact_variant_ref,
    packQty: d.pack_qty,
    attributes: d.attributes,
    barcode: d.barcode,
    priceMinor: d.price_minor,
    currency: d.currency,
    priceBasis: d.price_basis,
    cargoCostMinor: d.cargo_cost_minor,
    availabilityState: d.availability_state,
    availableQty: d.available_qty,
    evidenceIds: d.evidence_ids,
    observedAt: d.observed_at,
  });
  if (r.outcome === "created" || r.outcome === "updated" || r.outcome === "replayed") {
    return c.json({ draft: r.draft }, 200);
  }
  return intakeError(c, r.outcome);
});

agentCatalog.get("/skus/:skuId/media", async (c) => {
  const r = await listSkuMedia(c.env.SHOP_DB, c.get("principal"), c.req.param("skuId"));
  if (r.outcome !== "ok") return mediaError(c, r.outcome);
  return c.json({ media: r.media }, 200);
});

agentCatalog.post("/media", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = bindSkuMediaRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await bindSkuMedia(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    skuId: d.sku_id,
    evidenceId: d.evidence_id,
    sourceId: d.source_id,
    rightsState: d.rights_state,
    rightsNote: d.rights_note,
    exactColor: d.exact_color,
    altTj: d.alt_tj,
    altRu: d.alt_ru,
    sortOrder: d.sort_order,
  });
  if (r.outcome === "applied") return c.json({ media: r.media }, 201);
  if (r.outcome === "replayed") return c.json({ media: r.media }, 200);
  return mediaError(c, r.outcome);
});

agentCatalog.get("/skus/:skuId/cost", async (c) => {
  const principal = c.get("principal");
  if (!principal.scopes.includes("catalog.prepare")) return fail(c, "forbidden");
  const rawQty = c.req.query("quantity") ?? "1";
  if (!/^[1-9][0-9]{0,6}$/.test(rawQty)) return fail(c, "invalid_request");
  const quantity = Number.parseInt(rawQty, 10);
  const currency = c.req.query("currency");
  const r = await selectVerifiedSourceCost(c.env.SHOP_DB, {
    skuId: c.req.param("skuId"),
    quantity,
    ...(currency === undefined ? {} : { currency }),
  });
  if (r.outcome !== "ok") {
    return fail(c, r.outcome === "not_found" ? "not_found" : "invalid_request");
  }
  return c.json({ cost: r.selection }, 200);
});
