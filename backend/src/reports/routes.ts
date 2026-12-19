// Step 16.7: Owner HTTP routes for A07.4 deterministic daily/weekly/monthly
// reports, resource/quota checks, and owner Telegram-only alerts.
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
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
