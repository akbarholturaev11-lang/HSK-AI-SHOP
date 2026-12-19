// Step 16.6: Owner HTTP routes for A07.1 demand & evidence dashboard and
// A07.2 eligible complementary recommendations (no secondary personalization control).
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import {
  getDemandDashboardEvidence,
  linkComplementaryProduct,
  rankComplementaryRecommendations,
  recordRecommendationExclusion,
  type DemandDashboardQuery,
  type RankRecommendationsInput,
  type RecordExclusionInput,
} from "./ranking";

const LinkSchema = z.object({
  sourceProductId: z.string().min(4).max(64),
  complementaryProductId: z.string().min(4).max(64),
  relationKind: z.enum([
    "workbook_pair",
    "writing_practice",
    "flashcards_pair",
    "audio_companion",
    "study_bundle_addon",
  ]),
});

const ExclusionSchema = z.object({
  actorHash: z.string().min(8).max(64),
  productId: z.string().min(4).max(64).nullable(),
  exclusionKind: z.enum([
    "dismissed",
    "privacy_opt_out",
    "already_purchased",
    "replenishment_cooldown",
  ]),
  expiresAt: z.string().datetime().nullable().optional(),
});

const RankSchema = z.object({
  sourceProductId: z.string().min(4).max(64),
  placement: z.enum(["product_detail", "post_purchase", "catalog_browse", "checkout"]),
  actorHash: z.string().min(8).max(64).optional(),
  eligibilityState: z.enum(["eligible", "unknown"]).optional(),
  privacyOptOut: z.boolean().optional(),
  allowedChannels: z.array(z.enum(["laklak", "china"])).optional(),
  signal: z.object({
    viewCount: z.number().int().min(0),
    savedOrReturned: z.boolean().optional(),
    hasDirectRequest: z.boolean().optional(),
    hasCheckoutStarted: z.boolean().optional(),
    hasPendingPayment: z.boolean().optional(),
    hasExternalClick: z.boolean().optional(),
    hasVerifiedSale: z.boolean().optional(),
  }),
  limit: z.number().int().min(1).max(5).optional(),
});

export const ownerRecommendations = new Hono<AppEnv>();

ownerRecommendations.get("/demand", async (c) => {
  const periodStart = c.req.query("periodStart");
  const periodEnd = c.req.query("periodEnd");
  if (!periodStart || !periodEnd) return fail(c, "invalid_request");

  const sourceRef = c.req.query("sourceRef");
  const searchSourceStatusRaw = c.req.query("searchSourceStatus");
  const query: DemandDashboardQuery = {
    periodStart,
    periodEnd,
    searchSourceStatus: searchSourceStatusRaw === "unavailable" ? "unavailable" : "ok",
    ...(sourceRef ? { sourceRef } : {}),
  };

  const evidence = await getDemandDashboardEvidence(c.env.SHOP_DB, query);
  return c.json(evidence, 200);
});

ownerRecommendations.post("/complementary", async (c) => {
  const principal = c.get("principal");
  const body = await c.req.json().catch(() => null);
  const parsed = LinkSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request");
  if (parsed.data.sourceProductId === parsed.data.complementaryProductId) {
    return fail(c, "invalid_request");
  }

  const operationKey =
    c.req.header("Idempotency-Key") ?? `complementary_${crypto.randomUUID().slice(0, 12)}`;
  const link = await linkComplementaryProduct(c.env.SHOP_DB, {
    ...parsed.data,
    actor: principal.ref,
    operationKey,
  });
  return c.json({ link }, 201);
});

ownerRecommendations.post("/exclusions", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ExclusionSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request");

  const input: RecordExclusionInput = {
    actorHash: parsed.data.actorHash,
    productId: parsed.data.productId,
    exclusionKind: parsed.data.exclusionKind,
    ...(parsed.data.expiresAt !== undefined ? { expiresAt: parsed.data.expiresAt } : {}),
  };
  const exclusion = await recordRecommendationExclusion(c.env.SHOP_DB, input);
  return c.json({ exclusion }, 201);
});

ownerRecommendations.post("/rank", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = RankSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request");

  const d = parsed.data;
  const rankInput: RankRecommendationsInput = {
    sourceProductId: d.sourceProductId,
    placement: d.placement,
    signal: {
      viewCount: d.signal.viewCount,
      ...(d.signal.savedOrReturned !== undefined ? { savedOrReturned: d.signal.savedOrReturned } : {}),
      ...(d.signal.hasDirectRequest !== undefined ? { hasDirectRequest: d.signal.hasDirectRequest } : {}),
      ...(d.signal.hasCheckoutStarted !== undefined ? { hasCheckoutStarted: d.signal.hasCheckoutStarted } : {}),
      ...(d.signal.hasPendingPayment !== undefined ? { hasPendingPayment: d.signal.hasPendingPayment } : {}),
      ...(d.signal.hasExternalClick !== undefined ? { hasExternalClick: d.signal.hasExternalClick } : {}),
      ...(d.signal.hasVerifiedSale !== undefined ? { hasVerifiedSale: d.signal.hasVerifiedSale } : {}),
    },
    ...(d.actorHash !== undefined ? { actorHash: d.actorHash } : {}),
    ...(d.eligibilityState !== undefined ? { eligibilityState: d.eligibilityState } : {}),
    ...(d.privacyOptOut !== undefined ? { privacyOptOut: d.privacyOptOut } : {}),
    ...(d.allowedChannels !== undefined ? { allowedChannels: d.allowedChannels } : {}),
    ...(d.limit !== undefined ? { limit: d.limit } : {}),
  };

  const result = await rankComplementaryRecommendations(c.env.SHOP_DB, rankInput);
  return c.json(result, 200);
});
