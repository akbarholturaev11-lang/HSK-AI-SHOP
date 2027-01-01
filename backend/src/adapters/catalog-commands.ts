// S13.02b. The catalog commands an agent may run, shared by the REST routes
// (routes/agent-catalog.ts) and the Remote MCP tools (mcp.ts), so both accept
// the same input, call the same domain service and refuse the same way.
import {
  CATALOG_COMMANDS,
  operationKeySchema,
  type CatalogCommandArgs,
  type CatalogCommandName,
  type ErrorCode,
  type SubmitIntakeRequest,
} from "@hsk-ai-shop/shared";
import { authorize, type Principal } from "../auth/policy";
import { createOffer, createProduct, type CatalogDenial } from "../catalog";
import { getAdminProduct, listAdminProducts } from "../catalog/admin";
import { createD1PricePolicy, loadOfferContext, publishWebsiteOffer } from "../catalog/publication";
import { observeSource, readSource, type SourceTerms } from "../catalog/sources";
import { saveProduct } from "../catalog/save-product";
import { listAgentPosts, saveAgentPost } from "../marketing/agent-post";
import { listOrderWork, prepareQuote, readOrderWork } from "../orders/agent-work";
import { recordCargo } from "../procurement/paid-order";
import { getIntakeDraft, listIntakeDrafts, resumeIntake, searchIntakeProducts, submitIntake } from "../intake";
import { bindSkuMedia, listSkuMedia } from "../media";
import { scheduleDueSourceChecks, selectVerifiedSourceCost } from "../pricing/source";
import { catalogErrorCode } from "../routes/errors";

export interface CatalogCommandInput {
  operationKey?: string | undefined;
  body: unknown;
}

// reason says which rule of a source update refused; blocked is a refused
// publication with the full evaluation.
export type CatalogCommandOutcome =
  | { ok: true; status: 200 | 201; body: Record<string, unknown> }
  | { ok: false; code: ErrorCode; fields?: string[]; reason?: string; blocked?: unknown };

const ok = (body: Record<string, unknown>, status: 200 | 201 = 200): CatalogCommandOutcome => ({ ok: true, status, body });
const fail = (code: ErrorCode, extra: { fields?: string[]; reason?: string; blocked?: unknown } = {}): CatalogCommandOutcome => ({ ok: false, code, ...extra });
const denied = (outcome: CatalogDenial | "invalid_state"): CatalogCommandOutcome =>
  fail(outcome === "invalid_state" ? "state_conflict" : catalogErrorCode(outcome));

// Names of the refused fields, never their values.
export function issueFields(issues: readonly { path: PropertyKey[]; code?: string; keys?: string[] }[]): string[] {
  const names = issues.flatMap((issue) => {
    const at = issue.path.map(String).join(".");
    return issue.code === "unrecognized_keys" ? (issue.keys ?? []).map((k) => (at === "" ? k : `${at}.${k}`)) : [at === "" ? "body" : at];
  });
  return [...new Set(names)].map((n) => n.slice(0, 80)).slice(0, 12);
}

const intakeFields = (d: SubmitIntakeRequest) => ({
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

type Terms = CatalogCommandArgs<"source.observe">["terms"];
const sourceTerms = (t: Terms): SourceTerms => ({
  verifiedUrl: t.verified_url,
  originCountry: t.origin_country,
  ...(t.origin_region === undefined ? {} : { originRegion: t.origin_region }),
  ...(t.price_minor === undefined ? {} : { priceMinor: t.price_minor }),
  ...(t.price_basis === undefined ? {} : { priceBasis: t.price_basis }),
  ...(t.temporary_coupon_price_minor === undefined ? {} : { temporaryCouponPriceMinor: t.temporary_coupon_price_minor }),
  ...(t.currency === undefined ? {} : { currency: t.currency }),
  ...(t.moq === undefined ? {} : { moq: t.moq }),
  ...(t.availability === undefined ? {} : { availability: t.availability }),
  ...(t.qty === undefined ? {} : { qty: t.qty }),
  ...(t.weight_g === undefined ? {} : { weightG: t.weight_g }),
  ...(t.dimensions === undefined ? {} : { dimensions: t.dimensions }),
  ...(t.quality_notes === undefined ? {} : { qualityNotes: t.quality_notes }),
});

// Where approved photos are kept, and the address the website answers on.
export interface CatalogContext {
  media: R2Bucket;
  origin: string;
  // Looks at the banks' rates right before a sum is worked out from them.
  freshRates?: () => Promise<void>;
  // Panel plan 4.3: stays false unless marketing.posts + Zernio key are set.
  marketingPostsEnabled?: boolean;
}
type Run<N extends CatalogCommandName> = (db: D1Database, p: Principal, d: CatalogCommandArgs<N>, key: string, ctx: CatalogContext) => Promise<CatalogCommandOutcome>;

const RUN: { [N in CatalogCommandName]: Run<N> } = {
  "product.list": async (db, p) => {
    const r = await listAdminProducts(db, p);
    return r.outcome === "ok" ? ok({ products: r.products }) : denied(r.outcome);
  },
  "product.get": async (db, p, d) => {
    const r = await getAdminProduct(db, p, d.product_id);
    return r.outcome === "ok" ? ok({ product: r.product }) : denied(r.outcome);
  },
  "product.save": async (db, p, d, key, ctx) => {
    if (d.china !== undefined) await ctx.freshRates?.();
    const r = await saveProduct(db, p, key, d, ctx);
    return r.outcome === "ok" ? ok({ ...r.saved }) : denied(r.outcome);
  },
  "order.list": async (db, p) => {
    const r = await listOrderWork(db, p);
    return r.outcome === "ok" ? ok({ orders: r.orders }) : fail(r.outcome);
  },
  "order.get": async (db, p, d) => {
    const r = await readOrderWork(db, p, d.order_ref);
    return r.outcome === "ok" ? ok({ order: r.order }) : fail(r.outcome);
  },
  "order.save": async (db, p, d, key, ctx) => {
    if ((d.quote === undefined) === (d.cargo === undefined)) return fail("invalid_request", { fields: ["quote", "cargo"] });
    if (d.quote !== undefined) {
      if (d.quote.currency !== "TJS") await ctx.freshRates?.();
      const r = await prepareQuote(db, p, d.order_ref, key, d.quote);
      if (r.outcome === "saved") return ok({ order_ref: d.order_ref, quote: r.quote, waits_for_owner: ["send_quote"] });
      return r.outcome === "state_conflict" ? fail("state_conflict", { reason: r.reason }) : fail(r.outcome);
    }
    const r = await recordCargo(db, p, d.order_ref, key, d.cargo as NonNullable<typeof d.cargo>);
    if (r.outcome !== "saved") return fail(r.outcome);
    return ok({ ...r.payload, ...(r.payload.stage === "warehouse" ? { waits_for_owner: ["hand_over"] } : {}) });
  },
  "post.list": async (db, p, _d, _key, ctx) => {
    const r = await listAgentPosts(db, p, ctx.marketingPostsEnabled === true);
    return r.outcome === "ok" ? ok({ ...r.data }) : fail(r.outcome);
  },
  "post.save": async (db, p, d, key, ctx) => {
    const r = await saveAgentPost(db, p, key, d, { marketingPostsEnabled: ctx.marketingPostsEnabled === true });
    return r.outcome === "ok" ? ok({ ...r.data }) : fail(r.outcome);
  },
  "product.draft": async (db, p, d, key) => {
    const r = await createProduct(db, p, { key, slug: d.slug, titleTj: d.title_tj, titleRu: d.title_ru, scope: "educational", categories: d.categories });
    return r.outcome === "applied" || r.outcome === "replayed" ? ok({ product_id: r.productId }, r.outcome === "applied" ? 201 : 200) : denied(r.outcome);
  },
  "offer.create": async (db, p, d, key) => {
    const r = await createOffer(db, p, { key, skuId: d.sku_id, channel: d.channel });
    return r.outcome === "applied" || r.outcome === "replayed" ? ok({ offer_id: r.offerId }, r.outcome === "applied" ? 201 : 200) : denied(r.outcome);
  },
  "offer.preview": async (db, p, d) => {
    if (p.kind !== "agent" || !p.scopes.includes("catalog.prepare")) return fail("forbidden");
    const row = await loadOfferContext(db, d.offer_id);
    if (!row) return fail("not_found");
    // Fixed true, not caller-controlled: use exactly the live checks, including
    // owner hold and today's limit, but never reach the publication journal.
    const r = await publishWebsiteOffer(db, p, {
      key: "read-only-offer-preview", offerId: row.offer_id,
      expectedRevision: row.offer_revision, dryRun: true, pricePolicy: createD1PricePolicy(db),
    });
    if (r.outcome === "dry_run") return ok({ evaluation: r.evaluation, revision: row.offer_revision,
      changed: false, ...(row.offer_channel === "laklak" ? { listing_url: row.offer_destination_ref } : {}) });
    if (r.outcome === "conflict" || r.outcome === "not_found" || r.outcome === "forbidden" || r.outcome === "unauthorized") return denied(r.outcome);
    return fail("state_conflict");
  },
  "offer.publish": async (db, p, d, key) => {
    const r = await publishWebsiteOffer(db, p, {
      key,
      offerId: d.offer_id,
      expectedRevision: d.expected_revision,
      pricePolicy: createD1PricePolicy(db),
      ...(d.dry_run === undefined ? {} : { dryRun: d.dry_run }),
      ...(d.dispatch_social === undefined ? {} : { dispatchSocial: d.dispatch_social }),
      ...(d.enhancer === undefined ? {} : { enhancer: d.enhancer }),
    });
    if (r.outcome === "published" || r.outcome === "replayed") return ok({ receipt: r.receipt });
    if (r.outcome === "dry_run") return ok({ evaluation: r.evaluation });
    if (r.outcome === "blocked") return fail("state_conflict", { blocked: r.evaluation });
    return denied(r.outcome);
  },
  "intake.search": async (db, p, d) => {
    const r = await searchIntakeProducts(db, p, d.q);
    return r.outcome === "ok" ? ok({ products: r.products }) : denied(r.outcome);
  },
  "intake.list": async (db, p) => {
    const r = await listIntakeDrafts(db, p);
    return r.outcome === "ok" ? ok({ drafts: r.drafts }) : denied(r.outcome);
  },
  "intake.get": async (db, p, d) => {
    const r = await getIntakeDraft(db, p, d.job_id);
    return r.outcome === "ok" ? ok({ draft: r.draft }) : denied(r.outcome);
  },
  "intake.submit": async (db, p, d, key) => {
    const r = await submitIntake(db, p, { key, ...intakeFields(d) });
    if (r.outcome === "created") return ok({ draft: r.draft }, 201);
    return r.outcome === "updated" || r.outcome === "replayed" ? ok({ draft: r.draft }) : denied(r.outcome);
  },
  "intake.resume": async (db, p, d, key) => {
    const r = await resumeIntake(db, p, { key, jobId: d.job_id, expectedRevision: d.expected_revision, ...intakeFields(d) });
    return r.outcome === "created" || r.outcome === "updated" || r.outcome === "replayed" ? ok({ draft: r.draft }) : denied(r.outcome);
  },
  "media.list": async (db, p, d) => {
    const r = await listSkuMedia(db, p, d.sku_id);
    return r.outcome === "ok" ? ok({ media: r.media }) : denied(r.outcome);
  },
  "media.bind": async (db, p, d, key) => {
    const r = await bindSkuMedia(db, p, {
      key,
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
    return r.outcome === "applied" || r.outcome === "replayed" ? ok({ media: r.media }, r.outcome === "applied" ? 201 : 200) : denied(r.outcome);
  },
  "source.get": async (db, p, d) => {
    const decision = authorize(p, { action: "source.read", resource: { type: "source" } });
    if (!decision.allow) return denied(decision.code);
    const source = await readSource(db, d.source_id);
    return source === null ? denied("not_found") : ok({ source });
  },
  "source.observe": async (db, p, d, key) => {
    const r = await observeSource(db, p, {
      key,
      sourceId: d.source_id,
      expectedRevision: d.expected_revision,
      packQty: d.pack_qty,
      attributes: d.attributes,
      terms: sourceTerms(d.terms),
      observation: { evidenceRef: d.evidence_id, observedAt: new Date(d.observed_at), ...(d.expires_at === undefined ? {} : { expiresAt: new Date(d.expires_at) }) },
    });
    if (r.outcome === "applied" || r.outcome === "replayed") {
      return ok({ source_id: d.source_id, revision: r.revision, material_revision: r.materialRevision, changed: r.changed });
    }
    return r.outcome === "variant_mismatch" || r.outcome === "source_taken" || r.outcome === "stale_observation"
      ? fail("state_conflict", { reason: r.outcome })
      : denied(r.outcome);
  },
  "source.schedule_checks": async (db, p, d, key) => {
    const r = await scheduleDueSourceChecks(db, p, {
      keyPrefix: key,
      ...(d.only_when_needed === undefined ? {} : { onlyWhenNeeded: d.only_when_needed }),
      ...(d.sku_id === undefined ? {} : { skuId: d.sku_id }),
    });
    if (r.outcome !== "ok") return fail(r.outcome === "revoked" ? "unauthorized" : r.outcome);
    return ok({ scheduled: r.scheduled, deduplicated: r.deduplicated, skipped_fresh: r.skipped_fresh, skipped_covered: r.skipped_covered, skipped_unsupported: r.skipped_unsupported, laklak_checks: r.laklak_checks });
  },
  "source.cost": async (db, p, d) => {
    if (!p.scopes.includes("catalog.prepare")) return fail("forbidden");
    const r = await selectVerifiedSourceCost(db, { skuId: d.sku_id, quantity: d.quantity ?? 1, ...(d.currency === undefined ? {} : { currency: d.currency }) });
    return r.outcome === "ok" ? ok({ cost: r.selection }) : fail(r.outcome === "not_found" ? "not_found" : "invalid_request");
  },
};

export async function runCatalogCommand(db: D1Database, principal: Principal, command: CatalogCommandName, input: CatalogCommandInput, ctx: CatalogContext): Promise<CatalogCommandOutcome> {
  const spec = CATALOG_COMMANDS[command];
  let key = "";
  if (spec.write) {
    const parsed = operationKeySchema.safeParse(input.operationKey);
    if (!parsed.success) return fail("invalid_request", { fields: ["operation_key"] });
    key = parsed.data;
  }
  const args = spec.args.safeParse(input.body);
  if (!args.success) return fail("invalid_request", { fields: issueFields(args.error.issues) });
  return (RUN[command] as Run<CatalogCommandName>)(db, principal, args.data as never, key, ctx);
}
