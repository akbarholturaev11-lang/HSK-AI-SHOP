// Step 14.2: D1-backed A06.1 verified Shop finance summary and owner-only
// redacted CSV export (PLAN S11.04a, S08.04b, S08.04c).
import { isOwner } from "../auth/owner-guard";
import type { Principal } from "../auth/policy";
import { quarantinedSql } from "../recovery/gates";
import type { FinanceDirection } from "./allocation";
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
  direction: FinanceDirection;
  source_kind: string;
  category: string;
  entry_kind: "original" | "reversal" | "correction";
  signed_amount_minor: number;
  effective_at: string;
  proof_available: number;
}

export interface ShopFinanceSummaryResult {
  readonly report: A061FinanceReport;
  readonly from: string;
  readonly to: string;
  readonly unverifiedProofCount: number;
  readonly rawRows: RawExportRow[];
}

export function resolveFinancePeriodWindow(period: ReportPeriod, now = new Date()): { from: string; to: string } {
  const fromDate = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      period === "month" ? 1 : now.getUTCDate() - (period === "week" ? 6 : 0),
    ),
  );
  return { from: fromDate.toISOString(), to: now.toISOString() };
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
    recognizedCostMinor: unverified ? null : isCost ? Math.abs(amt) : 0,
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
    channel: ReportChannelFilter;
    currency: "TJS" | "CNY" | "USD";
    includeDirectOwnerTime: boolean;
    now?: Date;
  },
): Promise<ShopFinanceSummaryResult> {
  const { from, to } = resolveFinancePeriodWindow(options.period, options.now);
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
  const facts: VerifiedFinanceFact[] = [];
  const rawRows: RawExportRow[] = [];

  for (const row of query.results) {
    if (row.proof_available !== 1) {
      unverifiedProofCount++;
    } else {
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

  const report = buildA061FinanceReport({
    period: options.period,
    channel: options.channel,
    currency: options.currency,
    facts,
    ...(ownerTime ? { ownerTime } : {}),
  });

  return { report, from, to, unverifiedProofCount, rawRows };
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
