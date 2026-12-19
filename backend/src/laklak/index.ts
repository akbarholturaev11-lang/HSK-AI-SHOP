// Step 13.3. Verified manual LakLak marketplace fact ingestion under stable external keys,
// effective-dated commission profiles, and receivable/profit reconciliation without Shop
// checkout or external marketplace mutation (PLAN L686-691, L755; S07.04a).
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runCreate } from "../operations";

export type LakLakFactKind =
  | "intake"
  | "listing"
  | "stock"
  | "sale"
  | "return"
  | "fee"
  | "settlement";

export type LakLakCommissionBasis = "gross_sale" | "net_after_returns" | "fixed_per_unit";

export interface LakLakCommissionProfileRow {
  id: string;
  profile_code: string;
  category_key: string;
  rate_bps: number | null;
  basis: LakLakCommissionBasis;
  effective_from: string;
  effective_to: string | null;
  evidence_ref: string;
  actor_ref: string;
  revision: number;
  last_operation_key: string;
}

export interface LakLakFactRow {
  id: string;
  fact_kind: LakLakFactKind;
  external_key: string;
  channel: string;
  sku: string | null;
  lot_id: string | null;
  qty: number | null;
  gross_amount_minor: number | null;
  fee_amount_minor: number | null;
  net_amount_minor: number | null;
  currency: string;
  listing_url: string | null;
  event_at: string;
  evidence_ref: string;
  actor_ref: string;
  revision: number;
  last_operation_key: string;
}

function isValidIso(s: string): boolean {
  return !Number.isNaN(Date.parse(s));
}

export interface IngestLakLakFactInput {
  key: string;
  factKind: LakLakFactKind;
  externalKey: string;
  channel?: string;
  sku?: string | null;
  lotId?: string | null;
  /** Actual 0 is distinct from null/undefined (unknown). */
  qty?: number | null;
  grossAmountMinor?: number | null;
  /** Leave null/undefined when statement fee is unknown (never fabricate 0). */
  feeAmountMinor?: number | null;
  netAmountMinor?: number | null;
  currency?: string;
  listingUrl?: string | null;
  eventAt: string;
  evidenceRef: string;
}

export type IngestLakLakFactResult =
  | {
      outcome: "applied" | "replayed";
      fact: LakLakFactRow;
      shopCheckoutTriggered: false;
      externalMarketplaceMutated: false;
    }
  | {
      outcome: "duplicate_external_key";
      existingFact: LakLakFactRow;
      shopCheckoutTriggered: false;
      externalMarketplaceMutated: false;
    }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Ingests a verified manual LakLak marketplace fact under a stable external key:
 * - Duplicate `(factKind, externalKey)` imports ONCE (`duplicate_external_key`).
 * - Preserves original channel and marketplace `eventAt`.
 * - Never triggers Shop checkout or mutates external LakLak state.
 */
export async function ingestLakLakFact(
  db: D1Database,
  principal: Principal,
  input: IngestLakLakFactInput,
): Promise<IngestLakLakFactResult> {
  if (principal.kind !== "owner" && principal.kind !== "agent") {
    return { outcome: "forbidden" };
  }

  const externalKey = input.externalKey.trim();
  const evidenceRef = input.evidenceRef.trim();
  const channel = input.channel?.trim() || "laklak_manual";

  if (
    externalKey.length < 2 ||
    evidenceRef.length < 3 ||
    !isValidIso(input.eventAt) ||
    (input.qty !== undefined &&
      input.qty !== null &&
      (!Number.isSafeInteger(input.qty) || input.qty < 0)) ||
    (input.grossAmountMinor !== undefined &&
      input.grossAmountMinor !== null &&
      (!Number.isSafeInteger(input.grossAmountMinor) || input.grossAmountMinor < 0)) ||
    (input.feeAmountMinor !== undefined &&
      input.feeAmountMinor !== null &&
      (!Number.isSafeInteger(input.feeAmountMinor) || input.feeAmountMinor < 0))
  ) {
    return { outcome: "invalid", reason: "invalid_laklak_fact_fields" };
  }

  const existing = await db
    .prepare("SELECT * FROM laklak_facts WHERE fact_kind = ? AND external_key = ?")
    .bind(input.factKind, externalKey)
    .first<LakLakFactRow>();
  if (existing !== null) {
    return {
      outcome: "duplicate_external_key",
      existingFact: existing,
      shopCheckoutTriggered: false,
      externalMarketplaceMutated: false,
    };
  }

  const id = `llf_${(
    await digestToken(`llf:${input.factKind}:${externalKey}`)
  ).slice(0, 20)}`;
  const payloadHash = await digestToken(JSON.stringify(["laklak.fact_ingest", input]));

  const res = await runCreate(db, {
    table: "laklak_facts",
    id,
    resourceType: "laklak",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "laklak.fact_ingest",
      payloadHash,
    },
    values: {
      fact_kind: input.factKind,
      external_key: externalKey,
      channel,
      sku: input.sku?.trim() || null,
      lot_id: input.lotId?.trim() || null,
      qty: input.qty ?? null,
      gross_amount_minor: input.grossAmountMinor ?? null,
      fee_amount_minor: input.feeAmountMinor ?? null,
      net_amount_minor: input.netAmountMinor ?? null,
      currency: input.currency?.trim() || "TJS",
      listing_url: input.listingUrl?.trim() || null,
      event_at: input.eventAt,
      evidence_ref: evidenceRef,
      actor_ref: principal.ref,
    },
    audit: { kind: input.factKind, channel },
    result: { id },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const fact = await db
      .prepare("SELECT * FROM laklak_facts WHERE id = ?")
      .bind(id)
      .first<LakLakFactRow>();
    if (fact === null) return { outcome: "conflict" };
    return {
      outcome: res.outcome,
      fact,
      shopCheckoutTriggered: false,
      externalMarketplaceMutated: false,
    };
  }
  return { outcome: res.outcome };
}

export interface CreateCommissionProfileInput {
  key: string;
  profileCode: string;
  categoryKey: string;
  rateBps: number | null;
  basis: LakLakCommissionBasis;
  effectiveFrom: string;
  effectiveTo?: string | null;
  evidenceRef: string;
}

export type CreateCommissionProfileResult =
  | { outcome: "applied" | "replayed"; profile: LakLakCommissionProfileRow }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/** Owner-only appends a new effective-dated commission profile version (preserves history). */
export async function createLakLakCommissionProfile(
  db: D1Database,
  principal: Principal,
  input: CreateCommissionProfileInput,
): Promise<CreateCommissionProfileResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (
    input.profileCode.trim().length < 2 ||
    input.categoryKey.trim().length < 2 ||
    input.evidenceRef.trim().length < 3 ||
    !isValidIso(input.effectiveFrom) ||
    (input.rateBps !== null &&
      (!Number.isSafeInteger(input.rateBps) || input.rateBps < 0 || input.rateBps > 10000))
  ) {
    return { outcome: "invalid", reason: "invalid_commission_profile" };
  }

  const id = `llcp_${(
    await digestToken(`llcp:${input.profileCode.trim()}:${input.effectiveFrom}`)
  ).slice(0, 19)}`;
  const payloadHash = await digestToken(JSON.stringify(["laklak.commission_profile", input]));

  const res = await runCreate(db, {
    table: "laklak_commission_profiles",
    id,
    resourceType: "laklak",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "laklak.commission_profile",
      payloadHash,
    },
    values: {
      profile_code: input.profileCode.trim(),
      category_key: input.categoryKey.trim(),
      rate_bps: input.rateBps,
      basis: input.basis,
      effective_from: input.effectiveFrom,
      effective_to: input.effectiveTo ?? null,
      evidence_ref: input.evidenceRef.trim(),
      actor_ref: principal.ref,
    },
    audit: { rate_bps: input.rateBps ?? -1 },
    result: { id },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const profile = await db
      .prepare("SELECT * FROM laklak_commission_profiles WHERE id = ?")
      .bind(id)
      .first<LakLakCommissionProfileRow>();
    if (profile === null) return { outcome: "conflict" };
    return { outcome: res.outcome, profile };
  }
  return { outcome: res.outcome };
}

export interface LakLakReconciliationSummary {
  saleCount: number;
  returnCount: number;
  settlementCount: number;
  totalGrossSalesMinor: number;
  totalReturnsMinor: number;
  totalKnownFeesMinor: number;
  totalSettlementsMinor: number;
  /** True when at least one sale has no verified fee (null); profit remains pending. */
  hasUnknownFee: boolean;
  profitStatus: "reconciled" | "pending_unknown_fee";
  /** Null when unknown fee prevents exact net receivable calculation. */
  receivableOutstandingMinor: number | null;
  latestStockProjection: {
    qty: number | null;
    eventAt: string | null;
    isUnknown: boolean;
  };
}

export interface LakLakProfitAndReceivable {
  hasUnknownFee: boolean;
  profitStatus: "reconciled" | "pending_unknown_fee";
  receivableOutstandingMinor: number | null;
}

/** Shared reconciliation rule used by both D1 LakLak ledger and A06.1 admin summary. */
export function computeLakLakReconciliationStatus(
  hasUnknownFee: boolean,
  rawNetReceivableMinor: number,
): LakLakProfitAndReceivable {
  return {
    hasUnknownFee,
    profitStatus: hasUnknownFee ? "pending_unknown_fee" : "reconciled",
    receivableOutstandingMinor: hasUnknownFee ? null : Math.max(0, rawNetReceivableMinor),
  };
}

/**
 * Reconciles ingested LakLak facts:
 * - Payouts (`settlement`) reduce receivable without creating a second sale.
 * - Unknown fee (`fee_amount_minor === null` on a sale with no covering `fee` fact)
 *   leaves profit as `"pending_unknown_fee"` rather than inventing 0 fee.
 * - Distinguishes verified stock `0` from unknown (`null`).
 */
export async function getLakLakReconciliationSummary(
  db: D1Database,
  sku?: string,
): Promise<LakLakReconciliationSummary> {
  const rows = sku
    ? await db
        .prepare("SELECT * FROM laklak_facts WHERE sku = ? OR sku IS NULL ORDER BY event_at ASC")
        .bind(sku.trim())
        .all<LakLakFactRow>()
    : await db.prepare("SELECT * FROM laklak_facts ORDER BY event_at ASC").all<LakLakFactRow>();

  let saleCount = 0;
  let returnCount = 0;
  let settlementCount = 0;
  let totalGrossSalesMinor = 0;
  let totalReturnsMinor = 0;
  let totalKnownFeesMinor = 0;
  let totalSettlementsMinor = 0;
  let salesWithMissingFee = 0;
  let standaloneFeeFacts = 0;

  let latestStockQty: number | null = null;
  let latestStockEventAt: string | null = null;

  for (const r of rows.results) {
    switch (r.fact_kind) {
      case "sale": {
        saleCount += 1;
        totalGrossSalesMinor += r.gross_amount_minor ?? 0;
        if (r.fee_amount_minor === null) {
          salesWithMissingFee += 1;
        } else {
          totalKnownFeesMinor += r.fee_amount_minor;
        }
        break;
      }
      case "return": {
        returnCount += 1;
        totalReturnsMinor += r.gross_amount_minor ?? 0;
        break;
      }
      case "fee": {
        standaloneFeeFacts += 1;
        totalKnownFeesMinor += r.fee_amount_minor ?? r.gross_amount_minor ?? 0;
        break;
      }
      case "settlement": {
        settlementCount += 1;
        totalSettlementsMinor += r.net_amount_minor ?? r.gross_amount_minor ?? 0;
        break;
      }
      case "stock": {
        if (latestStockEventAt === null || r.event_at >= latestStockEventAt) {
          latestStockQty = r.qty;
          latestStockEventAt = r.event_at;
        }
        break;
      }
      default:
        break;
    }
  }

  const status = computeLakLakReconciliationStatus(
    salesWithMissingFee > 0 && standaloneFeeFacts === 0,
    totalGrossSalesMinor - totalReturnsMinor - totalKnownFeesMinor - totalSettlementsMinor,
  );

  return {
    saleCount,
    returnCount,
    settlementCount,
    totalGrossSalesMinor,
    totalReturnsMinor,
    totalKnownFeesMinor,
    totalSettlementsMinor,
    hasUnknownFee: status.hasUnknownFee,
    profitStatus: status.profitStatus,
    receivableOutstandingMinor: status.receivableOutstandingMinor,
    latestStockProjection: {
      qty: latestStockQty,
      eventAt: latestStockEventAt,
      isUnknown: latestStockQty === null,
    },
  };
}
