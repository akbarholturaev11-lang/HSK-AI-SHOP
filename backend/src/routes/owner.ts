import { changeReviewedReceivingMethod, readReceivingPolicy } from "../payments/owner-receiving-activation";
// Step 3.2. Owner routes: who is signed in, pause controls and step-up.
// Reached only through the owner group guard in index.ts (session cookie of
// kind owner, same-origin writes).
import { Hono } from "hono";
import { z } from "zod";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import {
  bindSkuMediaRequestSchema,
  configureSourceMonitorRequestSchema,
  createOfferRequestSchema,
  editOfferRequestSchema,
  OPERATION_KEY_HEADER,
  operationKeySchema,
  ownerCreateProductDraftRequestSchema,
  ownerEditProductTextRequestSchema,
  ownerResolveVariantRequestSchema,
  pauseScopeSchema,
  pauseStateSchema,
  ownerPublishWebsiteOfferRequestSchema,
  resumeIntakeRequestSchema,
  reviewSkuMediaRequestSchema,
  scheduleSourceChecksRequestSchema,
  setPauseRequestSchema,
  submitIntakeRequestSchema,
  type PauseState,
} from "@hsk-ai-shop/shared";
import { PANEL_APPROVED, STEP_UP_HEADER, isOwner, panelApproval } from "../auth/owner-guard";
import { actorLabel, authorize, POLICY } from "../auth/policy";
import { exchangeStepUpAssertion } from "../auth/bridge";
import { beginStepUp, finishStepUp, payloadHash } from "../auth/operator";
import { createOffer, createProduct, editProductText, resolveSku } from "../catalog";
import { editOffer, getAdminProduct, listAdminProducts } from "../catalog/admin";
import { createD1PricePolicy, publishWebsiteOffer } from "../catalog/publication";
import {
  getIntakeDraft,
  listIntakeDrafts,
  resumeIntake,
  searchIntakeProducts,
  submitIntake,
} from "../intake";
import {
  bindSkuMedia,
  listSkuMedia,
  readApprovedMediaWebp,
  reviewSkuMedia,
} from "../media";
import { ownerVideo } from "./owner-video";
import { catalogError, intakeError, mediaError } from "./errors";
import { ownerAgentAccess } from "./owner-agent-access";
import { ownerMcpOAuth } from "./mcp-oauth";
import { ownerRead } from "./owner-read";
import { ownerCarrierDirectory } from "./owner-carrier-directory";
import { ownerLogistics } from "./owner-logistics";
import { ownerCatalogJobs } from "./owner-catalog-jobs";
import { ownerCommerce } from "./owner-commerce";
import { ownerSupport } from "./owner-support";
import {
  configureSourceMonitoring,
  scheduleDueSourceChecks,
  selectVerifiedSourceCost,
  type SourceMonitorDenial,
} from "../pricing/source";
import { runUpdate, storedResult } from "../operations";
import { loadEvidence } from "../evidence/store";
import { quarantinedSql } from "../recovery/gates";
import { fail, isCeremonyResponse, jsonBody, type AppContext, type AppEnv } from "../http";
import { createReceivingMethod } from "../payments/instructions";
import { computeAvailableCapacity, updateFinanceSettings } from "../finance/capacity";
import { BANK_RATES, updateBankRates } from "../pricing/bank-rates";
import { recordVerifiedFxRate } from "../pricing/quote";
import { readOverview } from "../overview";
import { bundleComposition, setBundleComposition } from "../catalog/bundles";
import { freezeDisputedLot, postStockLot, reviewedStockLotEligible } from "../stock/lots";
import { computePotentialKits, packPhysicalKits } from "../stock/packing";
import { suggestReplenishment } from "../stock/replenish";
import { createLakLakCommissionProfile, ingestLakLakFact } from "../laklak";


export const owner = new Hono<AppEnv>();
owner.route("/", ownerRead);
owner.route("/", ownerAgentAccess);
owner.route("/", ownerMcpOAuth);
owner.route("/", ownerCarrierDirectory);
owner.route("/", ownerLogistics);
owner.route("/", ownerCatalogJobs);
owner.route("/", ownerCommerce);
owner.route("/", ownerVideo);
owner.route("/", ownerSupport);

function rp(c: AppContext) {
  const { origin, rpId } = c.get("config");
  return { origin, rpId };
}

owner.get("/me", async (c) => {
  const p = c.get("principal");
  const row = await c.env.SHOP_DB
    .prepare("SELECT display_name FROM operators WHERE id = ?")
    .bind(p.ref)
    .first<{ display_name: string }>();
  return c.json({ display_name: row?.display_name ?? null, session_expires_at: p.expiresAt }, 200);
});

// Step 4.5. A01.1 overview: four sections and the one owner queue.
owner.get("/overview", async (c) => c.json(await readOverview(c.env.SHOP_DB), 200));

interface PauseRow {
  id: string;
  active: number;
  revision: number;
  reason: string | null;
  changed_at: string | null;
}

function toState(r: PauseRow): PauseState {
  return {
    scope: pauseScopeSchema.parse(r.id),
    active: r.active === 1,
    revision: r.revision,
    reason: r.reason,
    changed_at: r.changed_at,
  };
}

async function pauseRow(db: D1Database, scope: string): Promise<PauseRow | null> {
  return db
    .prepare("SELECT id, active, revision, reason, changed_at FROM shop_pauses WHERE id = ?")
    .bind(scope)
    .first<PauseRow>();
}

owner.get("/pauses", async (c) => {
  const rows = await c.env.SHOP_DB
    .prepare("SELECT id, active, revision, reason, changed_at FROM shop_pauses ORDER BY id")
    .all<PauseRow>();
  return c.json({ pauses: rows.results.map(toState) }, 200);
});

// Pause is immediate. Resume (active false) needs a step-up receipt for this
// exact request, because it reopens new commitments (S11.06a revalidation).
owner.post("/pauses/:scope", async (c) => {
  const scope = pauseScopeSchema.safeParse(c.req.param("scope"));
  if (!scope.success) return fail(c, "not_found");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const raw = await jsonBody(c);
  const body = setPauseRequestSchema.safeParse(raw);
  if (!body.success) return fail(c, "invalid_request");
  const principal = c.get("principal");
  const { expected_revision, ...fields } = body.data;
  const decision = authorize(principal, {
    action: "shop.set_pause",
    resource: { type: "pause" },
    fields: Object.keys(fields),
    operationKey: key.data,
    expectedRevision: expected_revision,
  });
  if (!decision.allow) return fail(c, decision.code);

  const hash = await payloadHash("shop.set_pause", scope.data, body.data);
  const receipt = c.req.header(STEP_UP_HEADER);
  if (!body.data.active && receipt === undefined) return fail(c, "step_up_required");

  const now = new Date().toISOString();
  const after: PauseState = {
    scope: scope.data,
    active: body.data.active,
    revision: expected_revision + 1,
    reason: body.data.reason ?? null,
    changed_at: now,
  };
  const result = await runUpdate(c.env.SHOP_DB, {
    table: "shop_pauses",
    id: scope.data,
    expectedRevision: expected_revision,
    operation: { key: key.data, actor: actorLabel(principal), action: "shop.set_pause", payloadHash: hash },
    credentialId: principal.credentialId,
    ...(body.data.active ? {} : { stepUpReceiptId: receipt as string }),
    set: {
      active: body.data.active ? 1 : 0,
      reason: body.data.reason ?? null,
      changed_by: actorLabel(principal),
      changed_at: now,
    },
    resourceType: "pause",
    audit: { scope: scope.data, active: body.data.active ? 1 : 0 },
    events: [{ type: "shop.pause_changed", payload: { scope: scope.data, active: body.data.active ? 1 : 0 } }],
    result: after,
  });
  switch (result.outcome) {
    case "applied":
    case "replayed": {
      // A retry gets the result of the first call, not the current row.
      const first = storedResult(result, (v) => pauseStateSchema.parse(v));
      if (first !== null) return c.json(first, 200);
      const row = await pauseRow(c.env.SHOP_DB, scope.data);
      return row === null ? fail(c, "not_found") : c.json(toState(row), 200);
    }
    case "conflict":
      return (await pauseRow(c.env.SHOP_DB, scope.data)) === null
        ? fail(c, "not_found")
        : fail(c, "revision_conflict");
    case "key_reused":
      return fail(c, "operation_key_reused");
    case "revoked":
      return fail(c, "unauthorized");
    case "step_up_required":
      return fail(c, "step_up_required");
    case "paused":
      return fail(c, "paused");
  }
});

// Actions that can carry a step-up receipt: every rule marked stepUp, resuming
// a pause, and what the admin panel confirms with a passkey.
const STEP_UP_ACTIONS = new Set<string>([
  ...Object.entries(POLICY)
    .filter(([, rule]) => "stepUp" in rule && rule.stepUp)
    .map(([action]) => action),
  "shop.set_pause",
  ...PANEL_APPROVED,
]);

owner.post("/step-up/options", async (c) => {
  const body = (await jsonBody(c)) as { action?: unknown; resource_id?: unknown; body?: unknown } | undefined;
  if (
    !body ||
    Object.keys(body).length !== 3 ||
    typeof body.action !== "string" ||
    !STEP_UP_ACTIONS.has(body.action) ||
    typeof body.resource_id !== "string" ||
    body.resource_id.length === 0 ||
    body.resource_id.length > 128 ||
    typeof body.body !== "object" ||
    body.body === null
  ) {
    return fail(c, "invalid_request");
  }
  const hash = await payloadHash(body.action, body.resource_id, body.body);
  const options = await beginStepUp(c.env.SHOP_DB, rp(c), c.get("principal"), body.action, hash);
  if (options === null) return fail(c, "forbidden");
  return c.json({ public_key: options }, 200);
});

owner.post("/step-up/verify", async (c) => {
  const body = (await jsonBody(c)) as { response?: unknown } | undefined;
  if (!body || Object.keys(body).length !== 1 || !isCeremonyResponse(body.response)) {
    return fail(c, "invalid_request");
  }
  const receipt = await finishStepUp(c.env.SHOP_DB, rp(c), c.get("principal"), body.response as AuthenticationResponseJSON);
  if (receipt === null) return fail(c, "step_up_required");
  return c.json({ receipt_id: receipt.receiptId, expires_at: receipt.expiresAt }, 200);
});

// Step 4.5 (register decision #5). Parent admin passkey step-up carried as a
// signed EdDSA assertion bound to the exact Shop action and payload hash.
owner.post("/step-up/bridge", async (c) => {
  const bridge = c.get("config").bridge;
  if (bridge === null) return fail(c, "not_found");
  const principal = c.get("principal");
  if (principal.via !== "bridge") return fail(c, "forbidden");
  const body = (await jsonBody(c, 4096)) as { assertion?: unknown } | undefined;
  if (!body || Object.keys(body).length !== 1 || typeof body.assertion !== "string") {
    return fail(c, "invalid_request");
  }
  const receipt = await exchangeStepUpAssertion(c.env.SHOP_DB, bridge, principal, body.assertion, STEP_UP_ACTIONS);
  if (receipt.outcome !== "issued") return fail(c, "step_up_required");
  return c.json({ receipt_id: receipt.receiptId, expires_at: receipt.expiresAt }, 200);
});

// Step 4.6. A02.1 product list and A02.2 offer editor on the same domain
// services (usable by both Shop owner sessions and the parent admin bridge).

owner.get("/products", async (c) => {
  const r = await listAdminProducts(c.env.SHOP_DB, c.get("principal"));
  if (r.outcome !== "ok") return catalogError(c, r.outcome);
  return c.json({ products: r.products, categories: r.categories }, 200);
});

// The owner opens an empty product editor using the existing private draft
// operation. Sources, SKU, offers and publication are separate existing actions.
owner.post("/products", async (c) => {
  const principal = c.get("principal");
  if (!isOwner(principal)) return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const input = ownerCreateProductDraftRequestSchema.safeParse(await jsonBody(c, 36_864));
  if (!input.success) return fail(c, "invalid_request");
  const d = input.data;
  const result = await createProduct(c.env.SHOP_DB, principal, {
    key: key.data, slug: d.slug, titleTj: d.title_tj, titleRu: d.title_ru,
    scope: "educational", categories: d.categories,
    ...(d.description_tj ? { descriptionTj: d.description_tj } : {}),
    ...(d.description_ru ? { descriptionRu: d.description_ru } : {}),
  });
  if (result.outcome === "applied" || result.outcome === "replayed") {
    return c.json({ product_id: result.productId }, result.outcome === "applied" ? 201 : 200);
  }
  return catalogError(c, result.outcome);
});

owner.get("/products/:id", async (c) => {
  const r = await getAdminProduct(c.env.SHOP_DB, c.get("principal"), c.req.param("id"));
  if (r.outcome !== "ok") return catalogError(c, r.outcome);
  return c.json({ product: r.product }, 200);
});

owner.post("/products/:id", async (c) => {
  const principal = c.get("principal");
  if (!isOwner(principal)) return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const input = ownerEditProductTextRequestSchema.safeParse(await jsonBody(c, 36_864));
  if (!key.success || !input.success) return fail(c, "invalid_request");
  const d = input.data;
  const r = await editProductText(c.env.SHOP_DB, principal, {
    key: key.data, productId: c.req.param("id"), expectedRevision: d.expected_revision, titleTj: d.title_tj, titleRu: d.title_ru,
    descriptionTj: d.description_tj, descriptionRu: d.description_ru, categories: d.categories,
  });
  if (r.outcome !== "applied" && r.outcome !== "replayed") return catalogError(c, r.outcome);
  return c.json({ product_id: c.req.param("id"), revision: r.revision }, 200);
});

// Exact SKU identity only: no offer, stock, cost, rights or publication.
owner.post("/products/:id/variants", async (c) => {
  const principal = c.get("principal");
  if (!isOwner(principal)) return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const productId = c.req.param("id");
  const input = ownerResolveVariantRequestSchema.safeParse(await jsonBody(c, 4096));
  if (!key.success || !/^prd_[A-Za-z0-9_-]{22}$/.test(productId) || !input.success) return fail(c, "invalid_request");
  const { attributes, pack_qty, barcode } = input.data;
  const defined = Object.fromEntries(Object.entries(attributes).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const result = await resolveSku(c.env.SHOP_DB, principal, {
    key: key.data, productId, attributes: defined, packQty: pack_qty, ...(barcode ? { barcode } : {}),
  });
  if (result.outcome === "created" || result.outcome === "matched" || result.outcome === "replayed") {
    return c.json({ sku_id: result.skuId, outcome: result.outcome }, result.outcome === "created" ? 201 : 200);
  }
  if (result.outcome === "needs_review") return fail(c, "state_conflict");
  return catalogError(c, result.outcome);
});

owner.post("/offers", async (c) => {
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

owner.post("/offers/:id", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = editOfferRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const d = body.data;
  if (d.status !== undefined && !(await panelApproval(c, "offer.set_status", c.req.param("id"), d))) return fail(c, "step_up_required");
  const r = await editOffer(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    offerId: c.req.param("id"),
    expectedRevision: d.expected_revision,
    status: d.status,
    priceTjsMinor: d.price_tjs_minor,
    availabilityState: d.availability_state,
    availableQty: d.available_qty,
    observedAt: d.observed_at,
    expiresAt: d.expires_at,
    etaMinDays: d.eta_min_days,
    etaMaxDays: d.eta_max_days,
    destinationRef: d.destination_ref,
    reason: d.reason,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({ offer: r.offer }, 200);
  return catalogError(c, r.outcome);
});

// Step 5.1. A02.3 verified owner intake (S06.02a, S06.06).

owner.get("/intake/search", async (c) => {
  const r = await searchIntakeProducts(c.env.SHOP_DB, c.get("principal"), c.req.query("q"));
  if (r.outcome !== "ok") return intakeError(c, r.outcome);
  return c.json({ products: r.products }, 200);
});

owner.get("/intake", async (c) => {
  const r = await listIntakeDrafts(c.env.SHOP_DB, c.get("principal"));
  if (r.outcome !== "ok") return intakeError(c, r.outcome);
  return c.json({ drafts: r.drafts }, 200);
});

owner.post("/intake", async (c) => {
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

owner.get("/intake/:id", async (c) => {
  const r = await getIntakeDraft(c.env.SHOP_DB, c.get("principal"), c.req.param("id"));
  if (r.outcome !== "ok") return intakeError(c, r.outcome);
  return c.json({ draft: r.draft }, 200);
});

owner.post("/intake/:id/resume", async (c) => {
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
  if (r.outcome === "created" || r.outcome === "updated" || r.outcome === "replayed") return c.json({ draft: r.draft }, 200);
  return intakeError(c, r.outcome);
});

// A06.5 uses the existing versioned bank registry, but this route can
// only prepare an inactive draft. No customer payment instruction can use it.
const receivingDraftSchema = z.object({
  bank_name: z.string().trim().min(2).max(120),
  recipient_name: z.string().trim().min(2).max(160),
  account_or_card: z.string().trim().min(8).max(80).regex(/^[A-Za-z0-9 .-]+$/),
}).strict();

owner.get("/receiving-methods", async (c) => {
  const { results } = await c.env.SHOP_DB.prepare(`SELECT m.id, m.bank_name, CASE WHEN length(m.account_or_card) > 4 THEN substr(m.account_or_card, -4) ELSE '' END AS suffix,
      m.active, m.verified, m.version, m.revision, a.valid_until AS permit_until, a.bank_authorization_ref IS NOT NULL AS permit_document
    FROM receiving_methods m LEFT JOIN receiving_method_approvals a ON a.receiving_method_id = m.id AND a.version = m.version
    ORDER BY m.updated_at DESC, m.id DESC LIMIT 21`).all<{
      id: string; bank_name: string; suffix: string; active: number; verified: number; version: number; revision: number; permit_until: string | null; permit_document: number;
    }>();
  // Asked for by the panel only: the Shop's own page keeps the answer it knows.
  const permit = c.req.query("include") === "permit";
  return c.json({ methods: results.slice(0, 20).map((item) => ({
    id: item.id, bank_name: item.bank_name, account_or_card: `•••• ${item.suffix}`, active: item.active === 1,
    verified: item.verified === 1, version: item.version, revision: item.revision, ...(permit ? { permit_until: item.permit_until, permit_document: item.permit_document === 1 } : {}),
  })), more: results.length > 20 }, 200, { "Cache-Control": "private, no-store" });
});

owner.post("/receiving-methods/drafts", async (c) => {
  const principal = c.get("principal");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = receivingDraftSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const receipt = c.req.header(STEP_UP_HEADER);
  if (!receipt) return fail(c, "step_up_required");
  const auth = authorize(principal, { action: "receiving.prepare_draft", resource: { type: "payment" },
    fields: Object.keys(body.data), operationKey: key.data });
  if (!auth.allow) return fail(c, auth.code);
  const r = await createReceivingMethod(c.env.SHOP_DB, principal, {
    key: key.data, bankName: body.data.bank_name, recipientName: body.data.recipient_name,
    accountOrCard: body.data.account_or_card, active: false, verified: false,
    ownerDraftApproval: { receipt, body: body.data },
  });
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({ version: r.version, inactive: true }, 200);
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  return fail(c, r.outcome);
});

// S08.05a / A06.5: the owner's budget, reserve and margin limits. Publishing a
// product needs a saved margin rule, so this is the one place that writes it.
const amount = z.number().int().nonnegative().max(1_000_000_000_000).nullable();
const marginBps = z.number().int().nonnegative().max(9_999);
const financeSettingsSchema = z.object({
  expected_version: z.number().int().nonnegative(),
  budget_tjs_minor: amount, protected_reserve_tjs_minor: amount,
  min_margin_bps: marginBps, target_margin_bps: marginBps,
}).strict().refine((v) => v.min_margin_bps <= v.target_margin_bps);

// Panel plan 3.4. How many somoni one yuan or dollar costs now. The Shop reads it
// from the banks (pricing/bank-rates.ts); the owner writes it, with a picture of
// where it was seen, only when no bank answers. A written one lives three days.
const RATE_LIFE_MS = 72 * 3_600_000;
const fxRateSchema = z.object({
  currency: z.enum(["CNY", "USD"]), rate_micros: z.number().int().min(10_000).max(1_000_000_000),
  evidence_ref: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/), observed_at: z.string().datetime({ offset: false }),
}).strict();
owner.get("/finance/rates", async (c) => {
  // Opening this screen is a look at the banks too, at most once a minute.
  if (c.get("config").bankRates) await updateBankRates(c.env.SHOP_DB);
  const rows = await c.env.SHOP_DB.prepare(`SELECT base_currency AS currency, rate_micros, observed_at, expires_at,
      CASE WHEN recorded_by = '${BANK_RATES}' THEN source_name END AS bank FROM fx_rates f
    WHERE NOT EXISTS (SELECT 1 FROM fx_rates n WHERE n.base_currency = f.base_currency AND (n.observed_at > f.observed_at OR (n.observed_at = f.observed_at AND n.id > f.id)))
    ORDER BY base_currency`).all();
  return c.json({ rates: rows.results }, 200, { "Cache-Control": "private, no-store" });
});
owner.post("/finance/rates", async (c) => {
  const principal = c.get("principal");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = fxRateSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const auth = authorize(principal, { action: "fx.record", resource: { type: "payment" }, operationKey: key.data });
  if (!auth.allow) return fail(c, auth.code);
  const v = body.data, seen = Date.parse(v.observed_at);
  if (seen > Date.now() + 60_000 || seen < Date.now() - RATE_LIFE_MS) return fail(c, "invalid_request");
  const proof = await loadEvidence(c.env.SHOP_DB, v.evidence_ref);
  if (proof?.kind !== "supplier_document" || proof.owner_kind !== "owner" || proof.owner_ref !== principal.ref) return fail(c, "invalid_request");
  const r = await recordVerifiedFxRate(c.env.SHOP_DB, principal, {
    requestId: key.data, baseCurrency: v.currency, rateMicros: v.rate_micros, sourceName: "owner", evidenceRef: v.evidence_ref,
    observedAt: v.observed_at, expiresAt: new Date(seen + RATE_LIFE_MS).toISOString(),
  });
  if (r.outcome === "ok") return c.json({ id: r.id }, 200, { "Cache-Control": "private, no-store" });
  return fail(c, r.outcome === "denied" ? "forbidden" : r.outcome === "conflict" ? "state_conflict" : "invalid_request");
});

owner.post("/finance/settings", async (c) => {
  const principal = c.get("principal");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = financeSettingsSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const receipt = c.req.header(STEP_UP_HEADER);
  if (!receipt) return fail(c, "step_up_required");
  const auth = authorize(principal, { action: "finance.settings_update", resource: { type: "payment" },
    fields: Object.keys(body.data), operationKey: key.data, expectedRevision: body.data.expected_version });
  if (!auth.allow) return fail(c, auth.code);
  const r = await updateFinanceSettings(c.env.SHOP_DB, principal, {
    key: key.data, expectedVersion: body.data.expected_version,
    budgetTjsMinor: body.data.budget_tjs_minor, protectedReserveTjsMinor: body.data.protected_reserve_tjs_minor,
    minMarginBps: body.data.min_margin_bps, targetMarginBps: body.data.target_margin_bps,
    effectiveAt: new Date().toISOString(), ownerApproval: { receipt, body: body.data },
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json({ version: r.settings.version }, 200, { "Cache-Control": "private, no-store" });
  }
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  return fail(c, r.outcome);
});

owner.get("/receiving-methods/activation-policy", async (c) => {
  return c.json({ policy: await readReceivingPolicy(c.env.SHOP_DB) }, 200, { "Cache-Control": "private, no-store" });
});

owner.post("/receiving-methods/:id/state", async (c) => {
  const id = z.string().regex(/^rm_[A-Za-z0-9_-]{10,60}$/).safeParse(c.req.param("id"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!id.success || !key.success) return fail(c, "invalid_request");
  // Opening an account spends its receipt inside the write; closing one has none there.
  const body = await jsonBody(c);
  if ((body as { state?: unknown } | undefined)?.state !== "active" &&
      !(await panelApproval(c, "receiving.deactivate_method", id.data, body))) return fail(c, "step_up_required");
  const r = await changeReviewedReceivingMethod(c.env.SHOP_DB, c.get("principal"), id.data, key.data, body, c.req.header(STEP_UP_HEADER));
  if (r.outcome === "saved") return c.json(r.method, 200, { "Cache-Control": "private, no-store" });
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  return fail(c, r.outcome);
});

// A02.4: exact Shop-owned stock and movements. Never substitute LakLak
// availability or another SKU's history for a missing physical ledger.
owner.get("/skus/:skuId/stock-ledger", async (c) => {
  const sku = z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/).safeParse(c.req.param("skuId"));
  if (!sku.success) return fail(c, "invalid_request");
  const found = await c.env.SHOP_DB.prepare("SELECT 1 AS present FROM skus WHERE id = ?").bind(sku.data).first();
  if (!found) return fail(c, "not_found");
  const summary = c.env.SHOP_DB.prepare(`WITH stock AS (
    SELECT l.*, EXISTS (SELECT 1 FROM evidence_objects e WHERE e.id = l.evidence_ref AND e.kind IN ('supplier_document', 'delivery_proof')
      AND NOT ${quarantinedSql("evidence", "e.id")}) AND ${reviewedStockLotEligible("l.id")} AS backed
    FROM stock_lots l WHERE l.sku = ? AND l.ownership_kind = 'shop_owned'
  ) SELECT COUNT(*) AS lots, COALESCE(SUM(CASE WHEN backed = 0 THEN 1 ELSE 0 END), 0) AS unsupported_lots,
    SUM(CASE WHEN custody_state = 'sellable' AND backed = 1 AND title_verified = 1 AND buyout_confirmed = 1 THEN qty_available ELSE 0 END) AS sellable,
    SUM(CASE WHEN backed = 1 THEN qty_reserved ELSE 0 END) AS reserved,
    SUM(CASE WHEN custody_state = 'inbound' AND backed = 1 THEN qty_initial - qty_consumed ELSE 0 END) AS inbound,
    SUM(CASE WHEN custody_state = 'damaged' AND backed = 1 THEN qty_initial - qty_consumed ELSE 0 END) AS damaged,
    SUM(CASE WHEN custody_state = 'disputed_frozen' AND backed = 1 THEN qty_available ELSE 0 END) AS disputed_frozen
    FROM stock`).bind(sku.data);
  const movements = c.env.SHOP_DB.prepare(`SELECT m.kind, m.qty, m.source_path, m.occurred_at, l.location
    FROM stock_movements m JOIN stock_lots l ON l.id = m.lot_id AND l.sku = m.sku
    WHERE m.sku = ? AND l.ownership_kind = 'shop_owned'
    ORDER BY m.occurred_at DESC, m.id DESC LIMIT 21`).bind(sku.data);
  const loans=c.env.SHOP_DB.prepare(`SELECT id,revision,qty_available AS quantity FROM stock_lots l
    WHERE sku=? AND ownership_kind='shop_owned' AND custody_state='sellable' AND qty_available>0
    ORDER BY l.intake_at DESC,l.id DESC LIMIT 20`).bind(sku.data);
  const [agg, entries, candidates] = await c.env.SHOP_DB.batch([summary,movements,loans]);
  const counts = agg?.results[0];
  if (!counts) return fail(c, "internal_error");
  const rows = entries?.results ?? [];
  return c.json({ counts, movements: rows.slice(0, 20), more: rows.length > 20, freeze_candidates:candidates?.results??[] }, 200, { "Cache-Control": "private, no-store" });
});

const skuStockIntake=z.object({
  title_evidence:z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),custody_evidence:z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
  quantity:z.number().int().min(1).max(1000),unit_cost_minor:z.number().int().min(1).max(100_000_000),
  currency:z.enum(["TJS","CNY","USD"]),intake_at:z.string().datetime(),confirmed_shop_title_and_actual_sellable_custody:z.literal(true),
}).strict();
owner.post("/skus/:skuId/stock-ledger/intake",async(c)=>{
  const p=c.get("principal");if(!isOwner(p))return fail(c,"forbidden");
  const id=z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/).safeParse(c.req.param("skuId"));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER)),body=skuStockIntake.safeParse(await jsonBody(c));
  if(!id.success||!key.success||!body.success)return fail(c,"invalid_request");
  if(!await c.env.SHOP_DB.prepare("SELECT 1 FROM skus WHERE id=?").bind(id.data).first())return fail(c,"not_found");
  const b=body.data;
  const r=await postStockLot(c.env.SHOP_DB,p,{key:key.data,sku:id.data,location:"dushanbe_warehouse",ownershipKind:"shop_owned",custodyState:"sellable",
    titleVerified:true,qty:b.quantity,unitCostMinor:b.unit_cost_minor,currency:b.currency,intakeAt:b.intake_at,
    evidenceRef:b.title_evidence,ownerCustodyProof:b.custody_evidence});
  if(r.outcome==="applied"||r.outcome==="replayed")return c.json({lot_id:r.lot.id,quantity:r.lot.qty_initial},200,{"Cache-Control":"private,no-store"});
  if(r.outcome==="blocked"||r.outcome==="duplicate_evidence"||r.outcome==="conflict")return fail(c,"state_conflict");
  if(r.outcome==="invalid")return fail(c,"invalid_request");
  if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
  if(r.outcome==="revoked")return fail(c,"unauthorized");
  if(r.outcome==="step_up_required")return fail(c,"forbidden");
  return fail(c,r.outcome);
});
owner.post("/skus/:skuId/stock-ledger/:lotId/freeze",async(c)=>{
  const p=c.get("principal");if(!isOwner(p))return fail(c,"forbidden");
  const id=z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/).safeParse(c.req.param("skuId"));
  const lot=z.string().regex(/^lot_[A-Za-z0-9_-]{8,60}$/).safeParse(c.req.param("lotId"));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body=z.object({expected_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1),
    evidence_ref:z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),confirmed_disputed_custody:z.literal(true)}).strict().safeParse(await jsonBody(c));
  if(!lot.success||!id.success||!key.success||!body.success)return fail(c,"invalid_request");
  const r=await freezeDisputedLot(c.env.SHOP_DB,p,{key:key.data,lotId:lot.data,expectedRevision:body.data.expected_revision,
    exactIncident:{sku:id.data,proof:body.data.evidence_ref}});
  if(r.outcome==="applied"||r.outcome==="replayed")return c.json({revision:r.lot.revision,status:"disputed_frozen"},200,{"Cache-Control":"private, no-store"});
  if(r.outcome==="conflict")return fail(c,"state_conflict");
  if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
  if(r.outcome==="revoked")return fail(c,"unauthorized");
  if(r.outcome==="step_up_required")return fail(c,"forbidden");
  return fail(c,r.outcome);
});

const skuIdParamSchema = z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/);

const bundleCompositionBodySchema = z.object({
  expected_revision: z.number().int().min(1),
  components: z.array(z.object({
    sku_id: skuIdParamSchema,
    quantity: z.number().int().min(1).max(1000),
  }).strict()).min(1).max(20),
}).strict();

const packKitsBodySchema = z.object({
  pack_key: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_.-]+$/),
  kit_qty: z.number().int().min(1).max(1000),
  location: z.enum(["dushanbe_warehouse", "china_warehouse"]),
  occurred_at: z.iso.datetime(),
  currency: z.enum(["TJS", "CNY", "USD"]).optional(),
}).strict();

// S06.01c: Kit composition, derived potential assembly (never physical stock),
// and physical kit packing history for one SKU.
owner.get("/skus/:skuId/bundle", async (c) => {
  const sku = skuIdParamSchema.safeParse(c.req.param("skuId"));
  if (!sku.success) return fail(c, "invalid_request");
  const row = await c.env.SHOP_DB
    .prepare("SELECT id, revision, bundle_version FROM skus WHERE id = ?")
    .bind(sku.data)
    .first<{ id: string; revision: number; bundle_version: number | null }>();
  if (!row) return fail(c, "not_found");

  const composition = await bundleComposition(c.env.SHOP_DB, sku.data);
  const potential = composition === null
    ? null
    : await computePotentialKits(
        c.env.SHOP_DB,
        {
          kitSku: sku.data,
          componentVersion: composition.version,
          components: composition.components.map((item) => ({ sku: item.skuId, qtyPerKit: item.quantity })),
        },
        new Date().toISOString(),
        "dushanbe_warehouse",
      );
  const packed = await c.env.SHOP_DB
    .prepare(
      `SELECT id, qty_initial, qty_available, unit_cost_minor, currency, location, intake_at, evidence_ref
       FROM stock_lots
       WHERE sku = ? AND ownership_kind = 'shop_owned' AND evidence_ref GLOB 'pack:*'
       ORDER BY intake_at DESC, id DESC LIMIT 10`,
    )
    .bind(sku.data)
    .all();

  return c.json(
    {
      sku_id: row.id,
      sku_revision: row.revision,
      composition,
      potential,
      pack_history: packed.results,
    },
    200,
    { "Cache-Control": "private, no-store" },
  );
});

owner.post("/skus/:skuId/bundle", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const sku = skuIdParamSchema.safeParse(c.req.param("skuId"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = bundleCompositionBodySchema.safeParse(await jsonBody(c));
  if (!sku.success || !key.success || !body.success) return fail(c, "invalid_request");

  const r = await setBundleComposition(c.env.SHOP_DB, p, {
    key: key.data,
    bundleSkuId: sku.data,
    expectedRevision: body.data.expected_revision,
    components: body.data.components.map((item) => ({ skuId: item.sku_id, quantity: item.quantity })),
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json({ revision: r.revision, version: r.version }, 200, { "Cache-Control": "private, no-store" });
  }
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "not_publishable" || r.outcome === "duplicate") return fail(c, "state_conflict");
  return fail(c, r.outcome);
});

// S06.01c: Atomic physical packing from authoritative bundle composition.
owner.post("/skus/:skuId/stock-ledger/pack", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const sku = skuIdParamSchema.safeParse(c.req.param("skuId"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = packKitsBodySchema.safeParse(await jsonBody(c));
  if (!sku.success || !key.success || !body.success) return fail(c, "invalid_request");

  const composition = await bundleComposition(c.env.SHOP_DB, sku.data);
  if (composition === null) return fail(c, "state_conflict");

  const b = body.data;
  const r = await packPhysicalKits(c.env.SHOP_DB, p, {
    key: key.data,
    packKey: b.pack_key,
    kitSku: sku.data,
    componentVersion: composition.version,
    kitQty: b.kit_qty,
    location: b.location,
    components: composition.components.map((item) => ({ sku: item.skuId, qtyPerKit: item.quantity })),
    occurredAt: b.occurred_at,
    ...(b.currency !== undefined ? { currency: b.currency } : {}),
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json(
      {
        kit_lot_id: r.kitLot.id,
        kit_qty: r.provenance.kitQty,
        unit_cost_minor: r.provenance.kitUnitCostMinor,
        cost_remainder_minor: r.provenance.costRemainderMinor,
        component_version: r.provenance.componentVersion,
        evidence_ref: r.provenance.evidenceRef,
        provenance: r.provenance,
      },
      200,
      { "Cache-Control": "private, no-store" },
    );
  }
  if (r.outcome === "insufficient_component") {
    return c.json(
      {
        error: { code: "state_conflict", message: "insufficient component stock" },
        missing_sku: r.missingSku,
        required_qty: r.requiredQty,
        available_qty: r.availableQty,
      },
      409,
    );
  }
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  if (r.outcome === "blocked" || r.outcome === "conflict") return fail(c, "state_conflict");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "step_up_required") return fail(c, "forbidden");
  return fail(c, r.outcome);
});

const parseOptionalInt = (raw: string | undefined, min: number, max: number): number | undefined | "invalid" => {
  if (raw === undefined || raw === "") return undefined;
  if (!/^\d{1,6}$/.test(raw)) return "invalid";
  const value = Number.parseInt(raw, 10);
  return value >= min && value <= max ? value : "invalid";
};

// S09.05a / S09.05b: Pure advisory replenishment suggestion from verified
// Shop-owned stock, 30-day verified net movements, and owner capacity.
// Never triggers automatic buying; principal-owned goods are excluded.
owner.get("/skus/:skuId/replenishment", async (c) => {
  const sku = skuIdParamSchema.safeParse(c.req.param("skuId"));
  if (!sku.success) return fail(c, "invalid_request");
  const leadDays = parseOptionalInt(c.req.query("lead_days"), 1, 180);
  const safetyDays = parseOptionalInt(c.req.query("safety_days"), 0, 90);
  const reviewDays = parseOptionalInt(c.req.query("review_days"), 1, 90);
  const moqUnits = parseOptionalInt(c.req.query("moq_units"), 1, 10_000);
  if (leadDays === "invalid" || safetyDays === "invalid" || reviewDays === "invalid" || moqUnits === "invalid") {
    return fail(c, "invalid_request");
  }

  const found = await c.env.SHOP_DB.prepare("SELECT 1 AS present FROM skus WHERE id = ?").bind(sku.data).first();
  if (!found) return fail(c, "not_found");

  const now = new Date();
  const windowStart = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const [lotAgg, moveAgg, latestCost] = await c.env.SHOP_DB.batch<Record<string, unknown>>([
    c.env.SHOP_DB.prepare(
      `SELECT
         COUNT(*) AS lots,
         MIN(intake_at) AS earliest_intake_at,
         COALESCE(SUM(CASE WHEN custody_state = 'sellable' AND title_verified = 1 AND buyout_confirmed = 1 THEN qty_available ELSE 0 END), 0) AS sellable,
         COALESCE(SUM(CASE WHEN custody_state = 'inbound' THEN qty_initial - qty_consumed ELSE 0 END), 0) AS inbound
       FROM stock_lots
       WHERE sku = ? AND ownership_kind = 'shop_owned' AND ${reviewedStockLotEligible("stock_lots.id")}`,
    ).bind(sku.data),
    c.env.SHOP_DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN m.kind = 'consume' THEN m.qty WHEN m.kind = 'return_restore' THEN -m.qty ELSE 0 END), 0) AS net_units
       FROM stock_movements m
       JOIN stock_lots l ON l.id = m.lot_id AND l.sku = m.sku
       WHERE m.sku = ? AND l.ownership_kind = 'shop_owned' AND m.occurred_at >= ? AND ${reviewedStockLotEligible("l.id")}`,
    ).bind(sku.data, windowStart),
    c.env.SHOP_DB.prepare(
      `SELECT unit_cost_minor FROM stock_lots
       WHERE sku = ? AND ownership_kind = 'shop_owned' AND currency = 'TJS' AND ${reviewedStockLotEligible("stock_lots.id")}
       ORDER BY intake_at DESC, id DESC LIMIT 1`,
    ).bind(sku.data),
  ]);

  const lotRow = lotAgg?.results[0] as { lots: number; earliest_intake_at: string | null; sellable: number; inbound: number } | undefined;
  const moveRow = moveAgg?.results[0] as { net_units: number } | undefined;
  const costRow = latestCost?.results[0] as { unit_cost_minor: number } | undefined;

  const hasLots = (lotRow?.lots ?? 0) > 0 && typeof lotRow?.earliest_intake_at === "string";
  const observedDays = hasLots && lotRow?.earliest_intake_at
    ? Math.min(30, Math.floor((now.getTime() - Date.parse(lotRow.earliest_intake_at)) / 86_400_000))
    : 0;
  const inStockDays = observedDays >= 1 ? observedDays : null;
  const verifiedNetUnits = hasLots ? Math.max(0, Number(moveRow?.net_units ?? 0)) : null;

  const capacity = await computeAvailableCapacity(c.env.SHOP_DB);
  const suggestion = suggestReplenishment({
    sku: sku.data,
    verifiedNetUnits,
    inStockDays,
    sellableQty: hasLots ? Number(lotRow?.sellable ?? 0) : null,
    confirmedInboundQty: hasLots ? Number(lotRow?.inbound ?? 0) : null,
    ...(leadDays !== undefined ? { leadDays } : {}),
    ...(safetyDays !== undefined ? { safetyDays } : {}),
    ...(reviewDays !== undefined ? { reviewDays } : {}),
    ...(moqUnits !== undefined ? { moqUnits } : {}),
    ...(typeof costRow?.unit_cost_minor === "number" ? { unitLandedCostMinor: costRow.unit_cost_minor } : {}),
    ...(capacity.funding_ready ? { availableCapacityMinor: capacity.available_tjs_minor } : {}),
  });

  return c.json(
    { sku_id: sku.data, observed_window_days: 30, suggestion },
    200,
    { "Cache-Control": "private, no-store" },
  );
});

// Step 5.2. SKU media provenance, rights and approved square 1:1 WebP (S06.05a).

owner.get("/skus/:skuId/media", async (c) => {
  const r = await listSkuMedia(c.env.SHOP_DB, c.get("principal"), c.req.param("skuId"));
  if (r.outcome !== "ok") return mediaError(c, r.outcome);
  return c.json({ media: r.media }, 200);
});

// Product-card evidence attachment never sets rights, clears a block, or publishes an image.
const cardMediaDraftSchema = bindSkuMediaRequestSchema.pick({ evidence_id: true, alt_tj: true, alt_ru: true }).strict();
owner.post("/skus/:skuId/media", async (c) => {
  const principal = c.get("principal");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const sku = z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/).safeParse(c.req.param("skuId"));
  const body = cardMediaDraftSchema.safeParse(await jsonBody(c));
  if (!key.success || !sku.success || !body.success) return fail(c, "invalid_request");
  const ev = await loadEvidence(c.env.SHOP_DB, body.data.evidence_id);
  if (!ev || ev.owner_kind !== "owner" || ev.owner_ref !== principal.ref || ev.kind !== "listing_capture" ||
      !["image/jpeg", "image/png", "image/webp"].includes(ev.content_type)) return fail(c, "not_found");
  const r = await bindSkuMedia(c.env.SHOP_DB, principal, {
    key: key.data, skuId: sku.data, evidenceId: ev.id, rightsState: "UNKNOWN",
    ...(body.data.alt_tj ? { altTj: body.data.alt_tj } : {}),
    ...(body.data.alt_ru ? { altRu: body.data.alt_ru } : {}),
  });
  if (r.outcome === "applied") return c.json({ media: r.media }, 201);
  if (r.outcome === "replayed") return c.json({ media: r.media }, 200);
  return mediaError(c, r.outcome);
});

owner.post("/media", async (c) => {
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

owner.post("/media/:id/review", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = reviewSkuMediaRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await reviewSkuMedia(c.env.SHOP_DB, c.env.SHOP_MEDIA, c.get("principal"), {
    key: key.data,
    mediaId: c.req.param("id"),
    expectedRevision: d.expected_revision,
    rightsState: d.rights_state,
    rightsNote: d.rights_note,
    accuracyState: d.accuracy_state,
    accuracyBlocker: d.accuracy_blocker,
    exactColor: d.exact_color,
    altTj: d.alt_tj,
    altRu: d.alt_ru,
    sortOrder: d.sort_order,
    squareEvidenceId: d.square_evidence_id,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({ media: r.media }, 200);
  return mediaError(c, r.outcome);
});

owner.get("/media/:id/webp", async (c) => {
  const webp = await readApprovedMediaWebp(c.env.SHOP_DB, c.env.SHOP_MEDIA, c.req.param("id"));
  if (webp === null) return fail(c, "not_found");
  const bytes = await webp.object.arrayBuffer();
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Content-Security-Policy": "sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      ETag: `"${webp.sha256}"`,
    },
  });
});

// Step 5.3. Verified non-discounted source costing and 12/24h monitoring (S06.04a, S01.04).
function sourceMonitorError(c: AppContext, outcome: SourceMonitorDenial) {
  if (outcome === "unsupported_source") return fail(c, "state_conflict");
  return catalogError(c, outcome);
}

owner.get("/skus/:skuId/cost", async (c) => {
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

owner.post("/sources/:id/monitor", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = configureSourceMonitorRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const r = await configureSourceMonitoring(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    sourceId: c.req.param("id"),
    expectedRevision: body.data.expected_revision,
    monitorIntervalHours: body.data.monitor_interval_hours,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json(
      {
        source_id: r.sourceId,
        monitor_interval_hours: r.monitorIntervalHours,
        revision: r.revision,
      },
      200,
    );
  }
  return sourceMonitorError(c, r.outcome);
});

owner.post("/sources/schedule-checks", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const raw = await jsonBody(c);
  const body = scheduleSourceChecksRequestSchema.safeParse(raw ?? {});
  if (!body.success) return fail(c, "invalid_request");
  const r = await scheduleDueSourceChecks(c.env.SHOP_DB, c.get("principal"), {
    keyPrefix: key.data,
    ...(body.data.only_when_needed === undefined ? {} : { onlyWhenNeeded: body.data.only_when_needed }),
    ...(body.data.sku_id === undefined ? {} : { skuId: body.data.sku_id }),
  });
  if (r.outcome !== "ok") {
    if (r.outcome === "unauthorized" || r.outcome === "revoked") return fail(c, "unauthorized");
    if (r.outcome === "forbidden") return fail(c, "forbidden");
    if (r.outcome === "paused") return fail(c, "paused");
    return fail(c, "invalid_request");
  }
  return c.json(
    {
      scheduled: r.scheduled,
      deduplicated: r.deduplicated,
      skipped_fresh: r.skipped_fresh,
      skipped_covered: r.skipped_covered,
      skipped_unsupported: r.skipped_unsupported,
      laklak_checks: r.laklak_checks,
    },
    200,
  );
});

// Step 5.4 + 10.4. Scoped autonomous website publication wired to D1 margin policy.
owner.post("/offers/:id/publish", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const body = ownerPublishWebsiteOfferRequestSchema.safeParse(await jsonBody(c));
  if (!body.success) return fail(c, "invalid_request");
  const d = body.data;
  if (d.dry_run !== true && !(await panelApproval(c, "offer.publish_website", c.req.param("id"), d))) return fail(c, "step_up_required");
  const r = await publishWebsiteOffer(c.env.SHOP_DB, c.get("principal"), {
    key: key.data,
    offerId: c.req.param("id"),
    expectedRevision: d.expected_revision,
    ...(d.expected_product_revision === undefined ? {} : { expectedProductRevision: d.expected_product_revision }),
    ...(d.expected_sku_revision === undefined ? {} : { expectedSkuRevision: d.expected_sku_revision }),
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

// Step 13.3. Manual LakLak marketplace evidence ingestion and effective-dated commission profiles.
const laklakFactKindSchema = z.enum(["intake", "listing", "stock", "sale", "return", "fee", "settlement"]);
const laklakFactBodySchema = z
  .object({
    fact_kind: laklakFactKindSchema,
    external_key: z.string().trim().min(2).max(120),
    channel: z.string().trim().min(2).max(60).optional(),
    sku: z.string().trim().min(1).max(64).nullable().optional(),
    lot_id: z.string().trim().min(1).max(64).nullable().optional(),
    qty: z.number().int().min(0).max(1_000_000).nullable().optional(),
    gross_amount_minor: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
    fee_amount_minor: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
    net_amount_minor: z.number().int().min(-100_000_000_000).max(100_000_000_000).nullable().optional(),
    currency: z.enum(["TJS"]).optional(),
    listing_url: z.string().trim().url().max(300).nullable().optional(),
    event_at: z.string().datetime(),
    evidence_ref: z.string().trim().min(3).max(160),
  })
  .strict();

const laklakCommissionBodySchema = z
  .object({
    profile_code: z.string().trim().min(2).max(64),
    category_key: z.string().trim().min(2).max(64),
    rate_bps: z.number().int().min(0).max(10000).nullable(),
    basis: z.enum(["gross_sale", "net_after_returns", "fixed_per_unit"]),
    effective_from: z.string().datetime(),
    effective_to: z.string().datetime().nullable().optional(),
    evidence_ref: z.string().trim().min(3).max(160),
  })
  .strict();

owner.get("/marketplace/laklak/facts", async (c) => {
  if (!isOwner(c.get("principal"))) return fail(c, "forbidden");
  const kindParam = c.req.query("kind");
  const skuParam = c.req.query("sku")?.trim() || undefined;
  const rawLimit = c.req.query("limit") ?? "50";
  if (!/^[1-9][0-9]{0,2}$/.test(rawLimit)) return fail(c, "invalid_request");
  const limit = Math.min(Number.parseInt(rawLimit, 10), 100);
  if (kindParam !== undefined && !laklakFactKindSchema.safeParse(kindParam).success) {
    return fail(c, "invalid_request");
  }
  const where: string[] = [];
  const binds: (string | number)[] = [];
  if (kindParam !== undefined) {
    where.push("fact_kind = ?");
    binds.push(kindParam);
  }
  if (skuParam !== undefined) {
    where.push("sku = ?");
    binds.push(skuParam);
  }
  const sql = `SELECT id, fact_kind, external_key, channel, sku, lot_id, qty,
       gross_amount_minor, fee_amount_minor, net_amount_minor, currency, listing_url,
       event_at, evidence_ref, revision, created_at
     FROM laklak_facts
     ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY event_at DESC, id DESC LIMIT ?`;
  const rows = await c.env.SHOP_DB.prepare(sql).bind(...binds, limit).all();
  return c.json({ facts: rows.results }, 200, { "Cache-Control": "private, no-store" });
});

owner.post("/marketplace/laklak/facts", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = laklakFactBodySchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await ingestLakLakFact(c.env.SHOP_DB, p, {
    key: key.data,
    factKind: d.fact_kind,
    externalKey: d.external_key,
    ...(d.channel !== undefined ? { channel: d.channel } : {}),
    ...(d.sku !== undefined ? { sku: d.sku } : {}),
    ...(d.lot_id !== undefined ? { lotId: d.lot_id } : {}),
    ...(d.qty !== undefined ? { qty: d.qty } : {}),
    ...(d.gross_amount_minor !== undefined ? { grossAmountMinor: d.gross_amount_minor } : {}),
    ...(d.fee_amount_minor !== undefined ? { feeAmountMinor: d.fee_amount_minor } : {}),
    ...(d.net_amount_minor !== undefined ? { netAmountMinor: d.net_amount_minor } : {}),
    ...(d.currency !== undefined ? { currency: d.currency } : {}),
    ...(d.listing_url !== undefined ? { listingUrl: d.listing_url } : {}),
    eventAt: d.event_at,
    evidenceRef: d.evidence_ref,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json(
      {
        fact: r.fact,
        duplicate: false,
        shop_checkout_triggered: r.shopCheckoutTriggered,
        external_marketplace_mutated: r.externalMarketplaceMutated,
      },
      r.outcome === "applied" ? 201 : 200,
      { "Cache-Control": "private, no-store" },
    );
  }
  if (r.outcome === "duplicate_external_key") {
    return c.json(
      {
        fact: r.existingFact,
        duplicate: true,
        shop_checkout_triggered: r.shopCheckoutTriggered,
        external_marketplace_mutated: r.externalMarketplaceMutated,
      },
      200,
      { "Cache-Control": "private, no-store" },
    );
  }
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});

owner.get("/marketplace/laklak/commission-profiles", async (c) => {
  if (!isOwner(c.get("principal"))) return fail(c, "forbidden");
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT id, profile_code, category_key, rate_bps, basis, effective_from, effective_to, evidence_ref, revision, created_at
     FROM laklak_commission_profiles
     ORDER BY effective_from DESC, id DESC LIMIT 50`,
  ).all();
  return c.json({ profiles: rows.results }, 200, { "Cache-Control": "private, no-store" });
});

owner.post("/marketplace/laklak/commission-profiles", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = laklakCommissionBodySchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  if (!(await panelApproval(c, "laklak.commission_profile", "laklak-commission-profile", d))) {
    return fail(c, "step_up_required");
  }
  const r = await createLakLakCommissionProfile(c.env.SHOP_DB, p, {
    key: key.data,
    profileCode: d.profile_code,
    categoryKey: d.category_key,
    rateBps: d.rate_bps,
    basis: d.basis,
    effectiveFrom: d.effective_from,
    ...(d.effective_to !== undefined ? { effectiveTo: d.effective_to } : {}),
    evidenceRef: d.evidence_ref,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json({ profile: r.profile }, r.outcome === "applied" ? 201 : 200, {
      "Cache-Control": "private, no-store",
    });
  }
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});
