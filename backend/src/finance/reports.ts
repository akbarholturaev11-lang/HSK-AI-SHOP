// Step 14.2. A06.1 Finance dashboard report on verified facts by channel & period,
// optional owner time economics (deducted once), denominator-guarded metrics,
// and owner-only redacted/safe-cell exports (S11.04a, S08.04b, S08.04c).
import type { Principal } from "../auth/policy";
import type { FinanceDirection } from "./allocation";

export type ReportPeriod = "today" | "week" | "month";
export type ReportChannelFilter =
  | "all"
  | "laklak"
  | "china_aggregate"
  | "china_catalog"
  | "custom_agency";

export interface VerifiedFinanceFact {
  id: string;
  direction: FinanceDirection;
  period: ReportPeriod;
  recognizedRevenueMinor: number;
  /** Null when actual cost is unknown (marks report partial; never replaced with 0). */
  recognizedCostMinor: number | null;
  /** Verified variable costs and selling fees not already deducted from net recognized revenue. Fixed overhead excluded. Missing is unknown. */
  attributableVariableCostMinor?: number | null;
  cashDeltaMinor: number;
  liabilityDeltaMinor: number;
  receivableDeltaMinor: number;
  inventoryDeltaMinor: number;
}

export interface OwnerTimeInput {
  /** Explicit 0 is valid; null means unknown. */
  actualHours: number | null;
  /** Owner-set hourly value in minor units; explicit 0 is valid; null means unknown. */
  hourlyRateMinor: number | null;
  /** True when owner time/salary is already included in recognized costs (prevents double deduction). */
  alreadyIncludedInCosts?: boolean;
  /** Present only for verified actual owner hours attributable to this exact report window and channel, without shared time duplication. */
  matchedContributionScope?: { period: ReportPeriod; channel: ReportChannelFilter };
}

export interface FinanceMetricsInput {
  marketingSpendMinor?: number | null;
  firstTimePayingCustomers?: number | null;
  investmentDenominatorMinor?: number | null;
  fixedCostsMinor?: number | null;
  unitContributionMinor?: number | null;
}

export interface BuildA061ReportInput {
  period: ReportPeriod;
  channel: ReportChannelFilter;
  currency?: string;
  facts: VerifiedFinanceFact[];
  ownerTime?: OwnerTimeInput;
  metrics?: FinanceMetricsInput;
}

export interface A061FinanceReport {
  period: ReportPeriod;
  channel: ReportChannelFilter;
  currency: string;
  factCount: number;
  partial: boolean;
  recognizedRevenueMinor: number;
  recognizedCostMinor: number | null;
  netProfitMinor: number | null;
  ownerTimeCostMinor: number | null;
  ownerTimeDeductedMinor: number;
  economicProfitMinor: number | null;
  contributionPerOwnerHourMinor: number | null;
  cashBalanceMinor: number;
  liabilitiesMinor: number;
  receivablesMinor: number;
  inventoryValueMinor: number;
  metrics: {
    cacMinor: number | null;
    roiBps: number | null;
    breakEvenUnits: number | null;
  };
}

function matchesChannel(direction: FinanceDirection, filter: ReportChannelFilter): boolean {
  if (filter === "all") return true;
  if (filter === "china_aggregate") {
    return direction === "china_catalog" || direction === "custom_agency";
  }
  return direction === filter;
}

function contributionPerMatchedHour(input: BuildA061ReportInput, facts: VerifiedFinanceFact[], currency: string): number | null {
  const time = input.ownerTime;
  const scope = time?.matchedContributionScope;
  const hours = time?.actualHours;
  if (currency !== "TJS" || !scope || scope.period !== input.period || scope.channel !== input.channel ||
      typeof hours !== "number" || !Number.isFinite(hours) || hours <= 0 || facts.length === 0) return null;

  const accounted = new Map<string, { direction: FinanceDirection; revenue: number; variableCost: number }>();
  let contribution = 0;
  for (const { id, direction, recognizedRevenueMinor: revenue, attributableVariableCostMinor: variableCost } of facts) {
    if (!id.trim() || !Number.isSafeInteger(revenue) || typeof variableCost !== "number" || !Number.isSafeInteger(variableCost)) return null;
    const previous = accounted.get(id);
    if (previous) {
      if (previous.direction !== direction || previous.revenue !== revenue || previous.variableCost !== variableCost) return null;
      continue;
    }
    accounted.set(id, { direction, revenue, variableCost });
    const delta = revenue - variableCost;
    if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(contribution + delta)) return null;
    contribution += delta;
  }
  const rounded = Math.round(contribution / hours);
  return Number.isSafeInteger(rounded) ? rounded || 0 : null;
}

/**
 * Builds the A06.1 finance report strictly from verified facts filtered by channel & period:
 * - Separates recognized profit from cash, liabilities, receivables, and inventory.
 * - Includes optional owner time ONCE (only deducted if not already included in costs).
 * - Missing/zero denominators yield `null` (unavailable) — never invented metrics.
 */
export function buildA061FinanceReport(input: BuildA061ReportInput): A061FinanceReport {
  const matched = input.facts.filter(
    (f) => f.period === input.period && matchesChannel(f.direction, input.channel),
  );

  let recognizedRevenueMinor = 0;
  let recognizedCostSum = 0;
  let hasUnknownCost = false;
  let cashBalanceMinor = 0;
  let liabilitiesMinor = 0;
  let receivablesMinor = 0;
  let inventoryValueMinor = 0;

  for (const f of matched) {
    recognizedRevenueMinor += f.recognizedRevenueMinor;
    if (f.recognizedCostMinor === null) {
      hasUnknownCost = true;
    } else {
      recognizedCostSum += f.recognizedCostMinor;
    }
    cashBalanceMinor += f.cashDeltaMinor;
    liabilitiesMinor += f.liabilityDeltaMinor;
    receivablesMinor += f.receivableDeltaMinor;
    inventoryValueMinor += f.inventoryDeltaMinor;
  }

  const recognizedCostMinor = hasUnknownCost ? null : recognizedCostSum;
  const netProfitMinor =
    recognizedCostMinor === null ? null : recognizedRevenueMinor - recognizedCostMinor;

  // Owner time economics (S08.04b): explicit 0 is valid; null is unknown; deduct ONCE only if absent from costs
  let ownerTimeCostMinor: number | null = null;
  let ownerTimeDeductedMinor = 0;
  let economicProfitMinor: number | null = null;

  if (
    input.ownerTime &&
    input.ownerTime.actualHours !== null &&
    input.ownerTime.hourlyRateMinor !== null &&
    input.ownerTime.actualHours >= 0 &&
    input.ownerTime.hourlyRateMinor >= 0
  ) {
    ownerTimeCostMinor = Math.round(input.ownerTime.actualHours * input.ownerTime.hourlyRateMinor);
    ownerTimeDeductedMinor =
      input.ownerTime.alreadyIncludedInCosts === true ? 0 : ownerTimeCostMinor;
    economicProfitMinor =
      netProfitMinor === null ? null : netProfitMinor - ownerTimeDeductedMinor;
  }

  // Metric definitions (S08.04c): missing or zero denominator => null (unavailable)
  const m = input.metrics;
  const cacMinor =
    m &&
    typeof m.marketingSpendMinor === "number" &&
    typeof m.firstTimePayingCustomers === "number" &&
    m.firstTimePayingCustomers > 0
      ? Math.round(m.marketingSpendMinor / m.firstTimePayingCustomers)
      : null;

  const roiBps =
    m &&
    typeof m.investmentDenominatorMinor === "number" &&
    m.investmentDenominatorMinor > 0 &&
    netProfitMinor !== null
      ? Math.round((netProfitMinor * 10000) / m.investmentDenominatorMinor)
      : null;

  const breakEvenUnits =
    m &&
    typeof m.fixedCostsMinor === "number" &&
    m.fixedCostsMinor >= 0 &&
    typeof m.unitContributionMinor === "number" &&
    m.unitContributionMinor > 0
      ? Math.ceil(m.fixedCostsMinor / m.unitContributionMinor)
      : null;

  const currency = input.currency?.trim() || "TJS";
  return {
    period: input.period,
    channel: input.channel,
    currency,
    factCount: matched.length,
    partial: hasUnknownCost,
    recognizedRevenueMinor,
    recognizedCostMinor,
    netProfitMinor,
    ownerTimeCostMinor,
    ownerTimeDeductedMinor,
    economicProfitMinor,
    contributionPerOwnerHourMinor: contributionPerMatchedHour(input, matched, currency),
    cashBalanceMinor,
    liabilitiesMinor,
    receivablesMinor,
    inventoryValueMinor,
    metrics: {
      cacMinor,
      roiBps,
      breakEvenUnits,
    },
  };
}

export interface RawExportRow {
  factId: string;
  direction: FinanceDirection;
  label: string;
  amountMinor: number;
  customerPhone?: string;
  privateDestination?: string;
  cardNumber?: string;
  email?: string;
}

export interface RedactedExportRow {
  factId: string;
  direction: FinanceDirection;
  label: string;
  amountMinor: number;
  sensitiveFieldsRedacted: true;
}

export type FinanceExportResult =
  | {
      outcome: "ok";
      period: ReportPeriod;
      channel: ReportChannelFilter;
      partial: boolean;
      rows: RedactedExportRow[];
    }
  | { outcome: "forbidden" };

/** Sanitizes spreadsheet formula-injection prefixes (=, +, -, @) for safe XLSX/CSV cells. */
export function sanitizeSpreadsheetCell(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * Owner-only authorized finance export:
 * - Strips all sensitive personal/payment fields (phone, private destination, card, email).
 * - Sanitizes spreadsheet cells against formula injection.
 */
export function buildRedactedFinanceExport(
  principal: Principal,
  report: A061FinanceReport,
  rawRows: RawExportRow[],
): FinanceExportResult {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const rows: RedactedExportRow[] = rawRows
    .filter((r) => matchesChannel(r.direction, report.channel))
    .map((r) => ({
      factId: sanitizeSpreadsheetCell(r.factId),
      direction: r.direction,
      label: sanitizeSpreadsheetCell(r.label),
      amountMinor: r.amountMinor,
      sensitiveFieldsRedacted: true,
    }));

  return {
    outcome: "ok",
    period: report.period,
    channel: report.channel,
    partial: report.partial,
    rows,
  };
}
