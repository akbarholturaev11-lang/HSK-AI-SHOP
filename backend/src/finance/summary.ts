// Step 14.2: D1-backed A06.1 verified Shop finance summary and owner-only
// redacted CSV export (PLAN S11.04a, S08.04b, S08.04c).
import { isOwner } from "../auth/owner-guard";
import type { Principal } from "../auth/policy";
import { quarantinedSql } from "../recovery/gates";
import type { LedgerDirection } from "./ledger";
import { readOwnerWorkTime } from "./owner-time";
import {
  buildA061FinanceReport,
  buildRedactedFinanceExport,
  type A061FinanceReport,
  type OwnerTimeInput,
  type RawExportRow,
  type ReportChannelFilter,
  type ReportPeriod,
  type VerifiedFinanceFact,
} from "./reports";

interface LedgerSummaryRow {
  id: string;
  direction: LedgerDirection;
  source_kind: string;
  category: string;
  entry_kind: "original" | "reversal" | "correction";
  signed_amount_minor: number;
  effective_at: string;
  proof_available: number;
}

export interface ShopOwnerWorkTimeSummary {
  readonly weeks_recorded: number;
  readonly worked_minutes: number;
  readonly hours: number;
  readonly time_cost_tjs_minor: number | null;
  readonly is_cash_expense: false;
}

export interface ShopFinanceSummaryResult {
  readonly report: A061FinanceReport;
  readonly from: string;
  readonly to: string;
  readonly days: 7 | 30 | 90 | null;
  readonly unverifiedProofCount: number;
  readonly sharedUnallocatedCostMinor: number | null;
  readonly ownerWorkTime: ShopOwnerWorkTimeSummary | null;
  readonly rawRows: RawExportRow[];
}

export function resolveFinancePeriodWindow(
  period: ReportPeriod,
  now = new Date(),
  days?: 7 | 30 | 90,
): { from: string; to: string } {
  if (days !== undefined) {
    // Match Dushanbe (UTC+5) day boundaries used by `/finance/shop-ledger` and
    // HSK AI's 30-day rolling management economics window (S08.04d).
    const dushanbe = new Date(now.getTime() + 5 * 3_600_000);
    dushanbe.setUTCHours(0, 0, 0, 0);
    const from = new Date(dushanbe.getTime() - 5 * 3_600_000 - (days - 1) * 86_400_000);
    return { from: from.toISOString(), to: now.toISOString() };
  }
  const fromDate = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      period === "month" ? 1 : now.getUTCDate() - (period === "week" ? 6 : 0),
    ),
  );
  return { from: fromDate.toISOString(), to: now.toISOString() };
}

function mondayIsoDushanbe(instantMs: number): string {
  const day = new Date(instantMs + 5 * 3_600_000);
  day.setUTCHours(0, 0, 0, 0);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

async function readWindowOwnerWorkTime(
  db: D1Database,
  principal: Principal,
  fromIso: string,
  toIso: string,
): Promise<ShopOwnerWorkTimeSummary | null> {
  if (!isOwner(principal)) return null;
  const fromMonday = mondayIsoDushanbe(Date.parse(fromIso));
  const toMonday = mondayIsoDushanbe(Date.parse(toIso));
  const rows = await db
    .prepare(
      `SELECT v.week_monday, v.worked_minutes, v.hourly_value_tjs_minor
       FROM shop_owner_work_time_versions v
       WHERE v.owner_ref = ?
         AND v.week_monday >= ?
         AND v.week_monday <= ?
         AND v.version = (
           SELECT MAX(v2.version) FROM shop_owner_work_time_versions v2
           WHERE v2.owner_ref = v.owner_ref AND v2.week_monday = v.week_monday
         )
       ORDER BY v.week_monday ASC`,
    )
    .bind(principal.ref, fromMonday, toMonday)
    .all<{ week_monday: string; worked_minutes: number; hourly_value_tjs_minor: number | null }>();

  if (rows.results.length === 0) {
    return { weeks_recorded: 0, worked_minutes: 0, hours: 0, time_cost_tjs_minor: 0, is_cash_expense: false };
  }
  let workedMinutes = 0;
  let costMinor = 0;
  let costUnknown = false;
  for (const row of rows.results) {
    workedMinutes += row.worked_minutes;
    if (row.hourly_value_tjs_minor === null) {
      costUnknown = true;
    } else {
      costMinor += Math.floor((row.worked_minutes * row.hourly_value_tjs_minor + 30) / 60);
    }
  }
  return {
    weeks_recorded: rows.results.length,
    worked_minutes: workedMinutes,
    hours: Math.round((workedMinutes / 60) * 100) / 100,
    time_cost_tjs_minor: costUnknown ? null : costMinor,
    is_cash_expense: false,
  };
}

function costContributionMinor(
  row: Pick<LedgerSummaryRow, "entry_kind" | "signed_amount_minor">,
): number {
  // Canonical ledger posts original expenses as positive (`+amount`) and
  // reversals/corrections as signed deltas (`-amount` reduces expense).
  // Legacy negative `original` expense rows still count as positive cost.
  return row.entry_kind === "original" ? Math.abs(row.signed_amount_minor) : row.signed_amount_minor;
}

function toVerifiedFact(row: LedgerSummaryRow, period: ReportPeriod): VerifiedFinanceFact {
  const amt = row.signed_amount_minor;
  const unverified = row.proof_available !== 1;
  const isRevenue = row.category === "recognized_revenue" || row.category === "agency_fee_revenue";
  const isCost =
    row.category === "cogs" ||
    row.category === "seller_freight_expense" ||
    row.category === "operating_expense";
  const isLiability =
    row.category === "customer_advance_liability" ||
    row.category === "agency_principal_liability" ||
    row.category === "refund_liability";

  return {
    id: row.id,
    direction: row.direction,
    period,
    recognizedRevenueMinor: !unverified && isRevenue ? amt : 0,
    recognizedCostMinor: unverified ? null : isCost ? costContributionMinor(row) : 0,
    cashDeltaMinor: !unverified && row.category === "cash" ? amt : 0,
    liabilityDeltaMinor: !unverified && isLiability ? amt : 0,
    receivableDeltaMinor: !unverified && row.category === "receivable" ? amt : 0,
    inventoryDeltaMinor: !unverified && row.category === "inventory" ? amt : 0,
  };
}

export async function queryVerifiedShopFinanceSummary(
  db: D1Database,
  principal: Principal,
  options: {
    period: ReportPeriod;
    days?: 7 | 30 | 90;
    channel: ReportChannelFilter;
    currency: "TJS" | "CNY" | "USD";
    includeDirectOwnerTime: boolean;
    now?: Date;
  },
): Promise<ShopFinanceSummaryResult> {
  const { from, to } = resolveFinancePeriodWindow(options.period, options.now, options.days);
  const query = await db
    .prepare(
      `SELECT l.id, l.direction, l.source_kind, l.category, l.entry_kind,
              l.signed_amount_minor, l.effective_at,
              CASE WHEN EXISTS (
                SELECT 1 FROM evidence_objects e
                WHERE e.id = l.evidence_ref
                  AND e.custom_reference_intent_key IS NULL
                  AND NOT ${quarantinedSql("evidence", "e.id")}
              ) THEN 1 ELSE 0 END AS proof_available
       FROM ledger_entries l
       WHERE l.currency = ?
         AND julianday(l.effective_at) >= julianday(?)
         AND julianday(l.effective_at) <= julianday(?)
       ORDER BY julianday(l.effective_at) DESC, l.id DESC
       LIMIT 2000`,
    )
    .bind(options.currency, from, to)
    .all<LedgerSummaryRow>();

  let unverifiedProofCount = 0;
  let sharedUnallocatedSum = 0;
  let sharedUnallocatedUnknown = false;
  const facts: VerifiedFinanceFact[] = [];
  const rawRows: RawExportRow[] = [];

  for (const row of query.results) {
    const isCost =
      row.category === "cogs" ||
      row.category === "seller_freight_expense" ||
      row.category === "operating_expense";
    if (row.proof_available !== 1) {
      unverifiedProofCount++;
      if (row.direction === "shared_unallocated") {
        sharedUnallocatedUnknown = true;
      }
    } else {
      if (row.direction === "shared_unallocated" && isCost) {
        sharedUnallocatedSum += costContributionMinor(row);
      }
      rawRows.push({
        factId: row.id,
        direction: row.direction,
        label: `${row.source_kind}:${row.category}:${row.entry_kind}`,
        amountMinor: row.signed_amount_minor,
      });
    }
    facts.push(toVerifiedFact(row, options.period));
  }

  let ownerTime: OwnerTimeInput | undefined;
  if (
    options.includeDirectOwnerTime &&
    options.days === undefined &&
    options.period === "week" &&
    options.currency === "TJS" &&
    isOwner(principal)
  ) {
    const work = await readOwnerWorkTime(db, principal);
    if (work.outcome === "ok" && work.value.worked_minutes !== null && work.value.hourly_value_tjs_minor !== null) {
      ownerTime = {
        actualHours: work.value.worked_minutes / 60,
        hourlyRateMinor: work.value.hourly_value_tjs_minor,
        alreadyIncludedInCosts: false,
      };
    }
  }

  const ownerWorkTime =
    options.includeDirectOwnerTime && options.currency === "TJS"
      ? await readWindowOwnerWorkTime(db, principal, from, to)
      : null;

  const report = buildA061FinanceReport({
    period: options.period,
    channel: options.channel,
    currency: options.currency,
    facts,
    ...(ownerTime ? { ownerTime } : {}),
  });

  return {
    report,
    from,
    to,
    days: options.days ?? null,
    unverifiedProofCount,
    sharedUnallocatedCostMinor: sharedUnallocatedUnknown ? null : sharedUnallocatedSum,
    ownerWorkTime,
    rawRows,
  };
}

function csvCell(value: string | number | boolean): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function formatRedactedFinanceCsv(
  principal: Principal,
  report: A061FinanceReport,
  rawRows: RawExportRow[],
): { ok: true; csv: string; rowCount: number } | { ok: false; outcome: "forbidden" } {
  const exported = buildRedactedFinanceExport(principal, report, rawRows);
  if (exported.outcome !== "ok") return { ok: false, outcome: "forbidden" };

  const header = ["fact_id", "direction", "label", "amount", "amount_minor", "currency", "period", "channel", "partial"];
  const lines = [
    header.join(","),
    ...exported.rows.map((r) =>
      [
        csvCell(r.factId),
        csvCell(r.direction),
        csvCell(r.label),
        csvCell((r.amountMinor / 100).toFixed(2)),
        csvCell(r.amountMinor),
        csvCell(report.currency),
        csvCell(exported.period),
        csvCell(exported.channel),
        csvCell(exported.partial),
      ].join(","),
    ),
  ];
  return { ok: true, csv: `${lines.join("\r\n")}\r\n`, rowCount: exported.rows.length };
}
