// Step 16.7: Owner HTTP routes for A07.4 deterministic daily/weekly/monthly
// reports, resource/quota checks, and owner Telegram-only alerts.
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import { evaluateApprovedRevisionExperiment } from "./experiments";
import {
  acknowledgeOwnerAlert,
  listOwnerAlerts,
  registerOwnerTelegramChannel,
  resolveOwnerAlert,
  type OwnerAlertState,
} from "./alerts";
import {
  generateDeterministicReport,
  listLatestQuotaSnapshots,
  recordResourceQuotaCheck,
  type GenerateReportInput,
  type RecordQuotaCheckInput,
} from "./reports";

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

ownerReports.post("/alerts/:id/acknowledge", async (c) => {
  const principal = c.get("principal");
  const alert = await acknowledgeOwnerAlert(c.env.SHOP_DB, c.req.param("id"), principal.ref);
  if (!alert) return fail(c, "not_found");
  return c.json({ alert }, 200);
});

ownerReports.post("/alerts/:id/resolve", async (c) => {
  const principal = c.get("principal");
  const alert = await resolveOwnerAlert(c.env.SHOP_DB, c.req.param("id"), principal.ref);
  if (!alert) return fail(c, "not_found");
  return c.json({ alert }, 200);
});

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
