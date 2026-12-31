// Step 16.4: Owner HTTP routes for canonical analytics facts, verified demand,
// isolated learner cohorts, and idempotent period rebuilds.
import { readFunnelSources } from "./funnel-sources";
import { VERIFIED_PRODUCT_VIEW_PREFIX } from "./product-view";
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import {
  canReadAnalytics,
  canWriteAnalytics,
  getPeriodAggregate,
  getVerifiedDemandSummary,
  PARENT_LEARNING_EVENT_KINDS,
  rebuildPeriodAggregate,
  recordCanonicalEvent,
  SHOP_COMMERCE_EVENT_KINDS,
} from "./events";

const ALL_EVENT_KINDS = [...SHOP_COMMERCE_EVENT_KINDS, ...PARENT_LEARNING_EVENT_KINDS] as const;

const recordEventSchema = z
  .object({
    event_kind: z.enum(ALL_EVENT_KINDS),
    cohort_domain: z.enum(["shop_commerce", "parent_learning"]),
    surface: z.enum([
      "web",
      "telegram_miniapp",
      "telegram_bot",
      "qr_print",
      "instagram",
      "telegram_channel",
      "laklak_external",
      "parent_app",
      "unknown",
    ]),
    direction: z
      .enum(["laklak_local", "china_agency", "educational_books", "parent_bridge", "unknown"])
      .optional(),
    dedupe_scope: z.enum([
      "campaign",
      "source",
      "first_entry",
      "actual_sale",
      "cohort_milestone",
      "channel_readiness",
    ]),
    dedupe_key: z.string().min(8).max(160),
    actor_hash: z.string().min(8).max(64).nullable().optional(),
    campaign_ref: z.string().max(80).nullable().optional(),
    source_ref: z.string().max(80).nullable().optional(),
    public_link_id: z.string().max(64).nullable().optional(),
    material_id: z.string().max(64).nullable().optional(),
    publication_id: z.string().max(64).nullable().optional(),
    product_id: z.string().max(64).nullable().optional(),
    order_ref: z.string().max(80).nullable().optional(),
    amount_tjs_minor: z.number().int().min(0).nullable().optional(),
    agency_fee_tjs_minor: z.number().int().min(0).nullable().optional(),
    cohort_group: z.string().max(64).nullable().optional(),
    exposure_mode: z.enum(["assigned", "exposed", "observational"]).nullable().optional(),
    observed_at: z.string().datetime().optional(),
  })
  .strict();

const rebuildSchema = z
  .object({
    grain: z.enum(["daily", "weekly", "monthly"]),
    period_key: z.string().min(7).max(16),
    period_start: z.string().datetime(),
    period_end: z.string().datetime(),
    cohort_domain: z.enum(["shop_commerce", "parent_learning"]),
    timezone: z.string().min(3).max(64).optional(),
    source_coverage: z
      .object({
        shop_canonical_events_available: z.boolean().optional(),
        laklak_verified_sales_available: z.boolean().optional(),
        telegram_channel_metrics_available: z.boolean().optional(),
        parent_learning_feed_available: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const ownerAnalytics = new Hono<AppEnv>();
const sourceWindow=z.object({from:z.string().datetime(),until:z.string().datetime()}).strict();
ownerAnalytics.get("/funnel-sources",async c=>{
  if(!canReadAnalytics(c.get("principal")))return fail(c,"forbidden");
  const parsed=sourceWindow.safeParse(c.req.query());
  if(!parsed.success||Date.parse(parsed.data.from)>=Date.parse(parsed.data.until)||Date.parse(parsed.data.until)>Date.now())return fail(c,"invalid_request");
  return c.json(await readFunnelSources(c.env.SHOP_DB,parsed.data.from,parsed.data.until),200,{"Cache-Control":"private, no-store"});
});


ownerAnalytics.post("/events", async (c) => {
  if (!canWriteAnalytics(c.get("principal"))) return fail(c, "forbidden");
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = recordEventSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  if (d.dedupe_key.startsWith(VERIFIED_PRODUCT_VIEW_PREFIX)) return fail(c, "invalid_request");
  const res = await recordCanonicalEvent(c.env.SHOP_DB, {
    eventKind: d.event_kind,
    cohortDomain: d.cohort_domain,
    surface: d.surface,
    ...(d.direction !== undefined ? { direction: d.direction } : {}),
    dedupeScope: d.dedupe_scope,
    dedupeKey: d.dedupe_key,
    ...(d.actor_hash !== undefined ? { actorHash: d.actor_hash } : {}),
    ...(d.campaign_ref !== undefined ? { campaignRef: d.campaign_ref } : {}),
    ...(d.source_ref !== undefined ? { sourceRef: d.source_ref } : {}),
    ...(d.public_link_id !== undefined ? { publicLinkId: d.public_link_id } : {}),
    ...(d.material_id !== undefined ? { materialId: d.material_id } : {}),
    ...(d.publication_id !== undefined ? { publicationId: d.publication_id } : {}),
    ...(d.product_id !== undefined ? { productId: d.product_id } : {}),
    ...(d.order_ref !== undefined ? { orderRef: d.order_ref } : {}),
    ...(d.amount_tjs_minor !== undefined ? { amountTjsMinor: d.amount_tjs_minor } : {}),
    ...(d.agency_fee_tjs_minor !== undefined ? { agencyFeeTjsMinor: d.agency_fee_tjs_minor } : {}),
    ...(d.cohort_group !== undefined ? { cohortGroup: d.cohort_group } : {}),
    ...(d.exposure_mode !== undefined ? { exposureMode: d.exposure_mode } : {}),
    ...(d.observed_at !== undefined ? { observedAt: d.observed_at } : {}),
  });
  if (res.outcome === "recorded") return c.json({ outcome: "recorded", event_id: res.eventId }, 201);
  if (res.outcome === "duplicate") return c.json({ outcome: "duplicate" }, 200);
  return fail(c, "invalid_request");
});

ownerAnalytics.post("/aggregates/rebuild", async (c) => {
  if (!canWriteAnalytics(c.get("principal"))) return fail(c, "forbidden");
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = rebuildSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  const sc = d.source_coverage;
  const aggregate = await rebuildPeriodAggregate(c.env.SHOP_DB, {
    grain: d.grain,
    periodKey: d.period_key,
    periodStart: d.period_start,
    periodEnd: d.period_end,
    cohortDomain: d.cohort_domain,
    ...(d.timezone !== undefined ? { timezone: d.timezone } : {}),
    ...(sc !== undefined
      ? {
          sourceCoverage: {
            ...(sc.shop_canonical_events_available !== undefined
              ? { shopCanonicalEventsAvailable: sc.shop_canonical_events_available }
              : {}),
            ...(sc.laklak_verified_sales_available !== undefined
              ? { laklakVerifiedSalesAvailable: sc.laklak_verified_sales_available }
              : {}),
            ...(sc.telegram_channel_metrics_available !== undefined
              ? { telegramChannelMetricsAvailable: sc.telegram_channel_metrics_available }
              : {}),
            ...(sc.parent_learning_feed_available !== undefined
              ? { parentLearningFeedAvailable: sc.parent_learning_feed_available }
              : {}),
          },
        }
      : {}),
  });
  return c.json({ aggregate }, 200);
});

ownerAnalytics.get("/aggregates", async (c) => {
  if (!canReadAnalytics(c.get("principal"))) return fail(c, "forbidden");
  const grain = c.req.query("grain");
  const periodKey = c.req.query("period_key");
  const cohortDomain = c.req.query("cohort_domain") ?? "shop_commerce";
  if (
    (grain !== "daily" && grain !== "weekly" && grain !== "monthly") ||
    !periodKey ||
    (cohortDomain !== "shop_commerce" && cohortDomain !== "parent_learning")
  ) {
    return fail(c, "invalid_request");
  }
  const aggregate = await getPeriodAggregate(c.env.SHOP_DB, {
    grain,
    periodKey,
    cohortDomain,
  });
  if (!aggregate) return fail(c, "not_found");
  return c.json({ aggregate }, 200);
});

ownerAnalytics.get("/demand", async (c) => {
  if (!canReadAnalytics(c.get("principal"))) return fail(c, "forbidden");
  const periodStart = c.req.query("period_start");
  const periodEnd = c.req.query("period_end");
  const sourceRef = c.req.query("source_ref");
  if (!periodStart || !periodEnd) return fail(c, "invalid_request");
  const demand = await getVerifiedDemandSummary(c.env.SHOP_DB, {
    periodStart,
    periodEnd,
    ...(sourceRef ? { sourceRef } : {}),
  });
  return c.json({ demand }, 200);
});
