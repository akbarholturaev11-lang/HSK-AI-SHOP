// Step 16.5: Owner HTTP routes for abandonment feedback feature switch,
// episode inspection/suppression, and S12.03c customer need insights.
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import {
  getFeedbackConfig,
  getFeedbackEpisode,
  recordCustomerNeedInsight,
  recordFeedbackReply,
  setFeedbackEnabled,
  suppressFeedbackEpisode,
} from "./episodes";

const toggleSchema = z.object({ enabled: z.boolean() }).strict();

const replySchema = z
  .object({
    reply_category: z.enum([
      "price_unclear",
      "delivery_time",
      "stock_or_variant",
      "payment_method",
      "changed_mind",
      "other",
    ]),
    reply_note: z.string().max(500).nullable().optional(),
  })
  .strict();

const suppressSchema = z
  .object({
    reason: z.enum([
      "completed_purchase",
      "payment_pending_or_uncertain",
      "opted_out",
      "account_deleted",
      "channel_blocked",
    ]),
  })
  .strict();

const insightSchema = z
  .object({
    evidence_kind: z.enum(["observed_behavior", "voluntary_motivation", "hypothesis"]),
    topic: z.string().min(3).max(120),
    summary: z.string().min(5).max(1000),
    sample_size: z.number().int().min(0),
    contradictory_signals: z.boolean().optional(),
    limitations_note: z.string().max(500).nullable().optional(),
    proposed_action: z.string().max(400).nullable().optional(),
  })
  .strict();

export const ownerFeedback = new Hono<AppEnv>();

ownerFeedback.get("/config", async (c) => {
  if (c.get("principal").kind !== "owner") return fail(c, "forbidden");
  const config = await getFeedbackConfig(c.env.SHOP_DB);
  return c.json({ config }, 200, { "Cache-Control": "private, no-store" });
});

ownerFeedback.get("/episodes", async (c) => {
  if (c.get("principal").kind !== "owner") return fail(c, "forbidden");
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT id, purchase_kind, channel, locale, state, stop_reason,
            attempts_sent, reply_category, abandoned_at, expires_at
     FROM abandonment_feedback_episodes
     ORDER BY created_at DESC, id DESC LIMIT 30`,
  ).all();
  return c.json({ episodes: rows.results }, 200, { "Cache-Control": "private, no-store" });
});

ownerFeedback.get("/insights", async (c) => {
  if (c.get("principal").kind !== "owner") return fail(c, "forbidden");
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT id, evidence_kind, topic, summary, sample_size, is_small_sample,
            contradictory_signals, limitations_note, proposed_action, created_at
     FROM customer_need_insights
     ORDER BY created_at DESC, id DESC LIMIT 50`,
  ).all();
  return c.json({ insights: rows.results }, 200, { "Cache-Control": "private, no-store" });
});

ownerFeedback.patch("/config", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = toggleSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const config = await setFeedbackEnabled(c.env.SHOP_DB, c.get("principal"), parsed.data.enabled);
  if (!config) return fail(c, "forbidden");
  return c.json({ config }, 200);
});

ownerFeedback.get("/episodes/:id", async (c) => {
  if (c.get("principal").kind !== "owner") return fail(c, "forbidden");
  const episode = await getFeedbackEpisode(c.env.SHOP_DB, c.req.param("id"));
  if (!episode) return fail(c, "not_found");
  return c.json({ episode }, 200);
});

ownerFeedback.post("/episodes/:id/reply", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = replySchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const episode = await recordFeedbackReply(c.env.SHOP_DB, {
    episodeId: c.req.param("id"),
    replyCategory: parsed.data.reply_category,
    ...(parsed.data.reply_note !== undefined ? { replyNote: parsed.data.reply_note } : {}),
  });
  if (!episode) return fail(c, "not_found");
  return c.json({ episode }, 200);
});

ownerFeedback.post("/episodes/:id/suppress", async (c) => {
  if (c.get("principal").kind !== "owner") return fail(c, "forbidden");
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = suppressSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const episode = await suppressFeedbackEpisode(c.env.SHOP_DB, c.req.param("id"), parsed.data.reason);
  if (!episode) return fail(c, "not_found");
  return c.json({ episode }, 200);
});

ownerFeedback.post("/insights", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = insightSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  const res = await recordCustomerNeedInsight(c.env.SHOP_DB, c.get("principal"), {
    evidenceKind: d.evidence_kind,
    topic: d.topic,
    summary: d.summary,
    sampleSize: d.sample_size,
    ...(d.contradictory_signals !== undefined ? { contradictorySignals: d.contradictory_signals } : {}),
    ...(d.limitations_note !== undefined ? { limitationsNote: d.limitations_note } : {}),
    ...(d.proposed_action !== undefined ? { proposedAction: d.proposed_action } : {}),
  });
  if (res.outcome === "created") return c.json({ insight: res.insight }, 201);
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  return fail(c, "invalid_request");
});
