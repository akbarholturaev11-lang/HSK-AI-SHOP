// Step 16.7: Owner HTTP routes for A07.4 deterministic daily/weekly/monthly
// reports, resource/quota checks, and owner Telegram-only alerts.
import { Hono } from "hono";
import { OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import { readOwnerWorkTime } from "../finance/owner-time";
import { reviewedReportPeriod } from "./owner-report-period";
import { evaluateApprovedRevisionExperiment } from "./experiments";
import { shopCampaignOutcomes } from "./campaign-outcomes";
import { canReadAnalytics } from "../analytics/events";
import {
  listOwnerAlerts,
  registerOwnerTelegramChannel,
  reviewOwnerAlert,
  type OwnerAlertState,
} from "./alerts";
import {
  generateDeterministicReport,
  listLatestQuotaSnapshots,
  recordResourceQuotaCheck,
  type GenerateReportInput,
  type RecordQuotaCheckInput,
} from "./reports";
import { isOwner } from "../auth/owner-guard";

const ReportGenerateSchema = z.object({
  grain: z.enum(["daily", "weekly", "monthly"]),
  periodKey: z.string().min(7).max(16),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  timezone: z.string().min(3).max(64).optional(),
  missingSources: z.array(z.string().min(1).max(64)).optional(),
  financialInputsComplete: z.boolean().optional(),
  knownCostsTjsMinor: z.number().int().min(0).optional(),
});

const ChannelSchema = z.object({
  telegramChatId: z.string().min(3).max(64),
  quietStartHourLocal: z.number().int().min(0).max(23).optional(),
  quietEndHourLocal: z.number().int().min(0).max(23).optional(),
});

const QuotaSchema = z.object({
  resourceKind: z.enum([
    "worker_requests",
    "d1_storage",
    "d1_reads",
    "r2_storage",
    "job_queue",
    "agent_health",
    "backup_freshness",
  ]),
  measuredValue: z.number().min(0).nullable(),
  limitValue: z.number().positive().nullable(),
  unit: z.string().min(1).max(32),
  proposedRemedy: z.string().max(400).nullable().optional(),
  estimatedUpgradeCostUsd: z.number().min(0).nullable().optional(),
});

export const ownerReports = new Hono<AppEnv>();

ownerReports.get("/campaign-outcomes/:id", async c => {
  if (!canReadAnalytics(c.get("principal"))) return fail(c, "forbidden");
  const id = c.req.param("id");
  if (!/^exp_[a-zA-Z0-9_-]{6,60}$/.test(id)) return fail(c, "invalid_request");
  const result = await shopCampaignOutcomes(c.env.SHOP_DB, id);
  if (!result) return fail(c, "not_found");
  return c.json(result, 200, {"Cache-Control":"private, no-store"});
});

ownerReports.get("/experiments", async (c) => {
  if (!isOwner(c.get("principal"))) return fail(c, "forbidden");
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT id, experiment_kind, material_id, baseline_revision, variant_revision,
            hypothesis, baseline_start, baseline_end, variant_start, variant_end,
            bounded_cost_tjs_minor, outcome_status, limitations_note, next_adjustment,
            evaluated_at
     FROM marketing_experiments
     ORDER BY evaluated_at DESC, id DESC LIMIT 50`,
  ).all();
  return c.json({ experiments: rows.results }, 200, { "Cache-Control": "private, no-store" });
});

ownerReports.get("/telegram-channel", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const row = await c.env.SHOP_DB.prepare(
    `SELECT id, telegram_chat_id, verified, quiet_start_hour_local, quiet_end_hour_local,
            timezone, active, updated_at
     FROM owner_alert_channels
     WHERE owner_ref = ? AND channel = 'telegram'
     LIMIT 1`,
  )
    .bind(p.ref)
    .first<{
      id: string;
      telegram_chat_id: string;
      verified: number;
      quiet_start_hour_local: number;
      quiet_end_hour_local: number;
      timezone: string;
      active: number;
      updated_at: string;
    }>();
  if (!row) {
    return c.json({ channel: null }, 200, { "Cache-Control": "private, no-store" });
  }
  const suffix = row.telegram_chat_id.slice(-4);
  return c.json(
    {
      channel: {
        id: row.id,
        chat_hint: `***${suffix}`,
        verified: row.verified === 1,
        quiet_start_hour_local: row.quiet_start_hour_local,
        quiet_end_hour_local: row.quiet_end_hour_local,
        timezone: row.timezone,
        active: row.active === 1,
        updated_at: row.updated_at,
      },
    },
    200,
    { "Cache-Control": "private, no-store" },
  );
});

ownerReports.post("/generate", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ReportGenerateSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request");

  const d = parsed.data;
  const input: GenerateReportInput = {
    grain: d.grain,
    periodKey: d.periodKey,
    periodStart: d.periodStart,
    periodEnd: d.periodEnd,
    ...(d.timezone !== undefined ? { timezone: d.timezone } : {}),
    ...(d.missingSources !== undefined ? { missingSources: d.missingSources } : {}),
    ...(d.financialInputsComplete !== undefined
      ? { financialInputsComplete: d.financialInputsComplete }
      : {}),
    ...(d.knownCostsTjsMinor !== undefined ? { knownCostsTjsMinor: d.knownCostsTjsMinor } : {}),
  };

  const report = await generateDeterministicReport(c.env.SHOP_DB, input);
  return c.json({ report }, 200);
});

// Only the calendar day and grain come from the Admin UI. Financial input
// completeness and costs cannot be overridden from this screen.
ownerReports.post("/generate-reviewed",async(c)=>{
  const p=c.get("principal");
  if(!isOwner(p))return fail(c,"forbidden");
  const parsed=z.object({grain:z.enum(["daily","weekly","monthly"]),date:z.string().length(10)}).strict()
    .safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return fail(c,"invalid_request");
  const period=reviewedReportPeriod(parsed.data.grain,parsed.data.date);
  if(!period)return fail(c,"invalid_request");
  // Attach only the requesting direct owner's work log, never to the
  // shared/generated snapshot, Telegram/report workers, or finance exports.
  // The immutable source version is selected for the exact same week.
  const work=period.grain==="weekly"?await readOwnerWorkTime(c.env.SHOP_DB,p,period.periodKey):null;
  const time=work?.outcome==="ok"?work.value:null;
  const report=await generateDeterministicReport(c.env.SHOP_DB,period);
  return c.json({report:{period_key:report.periodKey,grain:report.grain,completeness:report.completeness,
    generated_at:report.generatedAt,sales:report.facts.sales,...(period.grain==="weekly"?{owner_work_time:{
      source_version:time?.version||null,worked_minutes:time?.worked_minutes??null,
      hourly_value_tjs_minor:time?.hourly_value_tjs_minor??null,time_cost_tjs_minor:time?.time_cost_tjs_minor??null,
      economic_profit_tjs_minor:null,is_cash_expense:false,
    }}:{})}},200,{"Cache-Control":"private, no-store"});
});

ownerReports.get("/quotas", async (c) => {
  const quotas = await listLatestQuotaSnapshots(c.env.SHOP_DB);
  return c.json({ quotas }, 200);
});

ownerReports.post("/quotas", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = QuotaSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request");

  const d = parsed.data;
  const input: RecordQuotaCheckInput = {
    resourceKind: d.resourceKind,
    measuredValue: d.measuredValue,
    limitValue: d.limitValue,
    unit: d.unit,
    ...(d.proposedRemedy !== undefined ? { proposedRemedy: d.proposedRemedy } : {}),
    ...(d.estimatedUpgradeCostUsd !== undefined
      ? { estimatedUpgradeCostUsd: d.estimatedUpgradeCostUsd }
      : {}),
  };
  const quota = await recordResourceQuotaCheck(c.env.SHOP_DB, input);
  return c.json({ quota }, 201);
});

ownerReports.post("/telegram-channel", async (c) => {
  const principal = c.get("principal");
  const body = await c.req.json().catch(() => null);
  const parsed = ChannelSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request");

  const channel = await registerOwnerTelegramChannel(c.env.SHOP_DB, {
    ownerRef: principal.ref,
    telegramChatId: parsed.data.telegramChatId,
    ...(parsed.data.quietStartHourLocal !== undefined
      ? { quietStartHourLocal: parsed.data.quietStartHourLocal }
      : {}),
    ...(parsed.data.quietEndHourLocal !== undefined
      ? { quietEndHourLocal: parsed.data.quietEndHourLocal }
      : {}),
  });
  return c.json({ channel }, 200);
});

ownerReports.get("/alerts", async (c) => {
  const stateParam = c.req.query("state");
  const validStates = new Set<OwnerAlertState>(["OPEN", "ACKNOWLEDGED", "RESOLVED"]);
  const alerts = await listOwnerAlerts(
    c.env.SHOP_DB,
    stateParam && validStates.has(stateParam as OwnerAlertState)
      ? { state: stateParam as OwnerAlertState }
      : undefined,
  );
  return c.json({ alerts }, 200);
});

for (const decision of ["acknowledge", "resolve"] as const) {
  ownerReports.post(`/alerts/:id/${decision}`, async (c) => {
    const id = z.string().regex(/^alt_[A-Za-z0-9_-]{6,60}$/).safeParse(c.req.param("id"));
    const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
    const body = z.object({ expected_revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!id.success || !key.success || !body.success) return fail(c, "invalid_request");
    const alert = await reviewOwnerAlert(c.env.SHOP_DB, c.get("principal"), id.data, body.data.expected_revision, decision, key.data);
    if (alert.outcome === "applied" || alert.outcome === "replayed") {
      return c.json({ state: alert.state, revision: alert.revision }, 200);
    }
    return fail(c, alert.outcome);
  });
}

const ExperimentEvaluateSchema = z.object({
  experimentKind: z.string().min(3).max(64),
  materialId: z.string().min(6).max(64),
  baselineRevision: z.number().int().min(1),
  variantRevision: z.number().int().min(2),
  hypothesis: z.string().min(10).max(500),
  baselineStart: z.string().datetime(),
  baselineEnd: z.string().datetime(),
  variantStart: z.string().datetime(),
  variantEnd: z.string().datetime(),
  baselineCostTjsMinor: z.number().int().min(0).optional(),
  variantCostTjsMinor: z.number().int().min(0).optional(),
  ownerApprovalRef: z.string().max(128).nullable().optional(),
  autoSpendRequested: z.boolean().optional(),
  minSampleViews: z.number().int().min(1).optional(),
});

ownerReports.post("/experiments/evaluate", async (c) => {
  const principal = c.get("principal");
  const body = await c.req.json().catch(() => null);
  const parsed = ExperimentEvaluateSchema.safeParse(body);
  if (!parsed.success) return fail(c, "invalid_request");

  const d = parsed.data;
  const result = await evaluateApprovedRevisionExperiment(c.env.SHOP_DB, {
    experimentKind: d.experimentKind,
    materialId: d.materialId,
    baselineRevision: d.baselineRevision,
    variantRevision: d.variantRevision,
    hypothesis: d.hypothesis,
    baselineStart: d.baselineStart,
    baselineEnd: d.baselineEnd,
    variantStart: d.variantStart,
    variantEnd: d.variantEnd,
    actor: principal.ref,
    ...(d.baselineCostTjsMinor !== undefined ? { baselineCostTjsMinor: d.baselineCostTjsMinor } : {}),
    ...(d.variantCostTjsMinor !== undefined ? { variantCostTjsMinor: d.variantCostTjsMinor } : {}),
    ...(d.ownerApprovalRef !== undefined ? { ownerApprovalRef: d.ownerApprovalRef } : {}),
    ...(d.autoSpendRequested !== undefined ? { autoSpendRequested: d.autoSpendRequested } : {}),
    ...(d.minSampleViews !== undefined ? { minSampleViews: d.minSampleViews } : {}),
  });
  if (!result.ok) return c.json(result, 422);
  return c.json(result, 201);
});
