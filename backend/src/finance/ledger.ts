// Step 10.1. Append-only financial ledger (PLAN S08.04a, S08.04e, L495;
// migration 0040_finance_ledger.sql).
//
// Core invariants:
// - Posted rows are immutable (enforced by SQLite BEFORE UPDATE/DELETE triggers).
// - Mistakes are fixed only by linked reversal or correction rows with actor,
//   reason and verified evidence; a correction/reversal is never a cash
//   transfer or fictitious refund (is_cash_movement = 0).
// - Customer advances increase cash + customer_advance_liability, NEVER
//   recognized revenue.
// - Agency principal funds stay separate from earned agency fee revenue.
// - LakLak payout settles receivable into cash, NEVER creates a second sale.
// - Carrier-direct optional fees paid to the driver are informational only and
//   never enter cash, revenue, expense or liability totals.
// - Negative contribution / net profit is preserved truthfully.
// - Only active owner principals may post or correct financial ledger entries.

import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import type { DependentInsert } from "../db";
import { runCreate, storedResult } from "../operations";
import { quarantinedSql } from "../recovery/gates";

export const LEDGER_CURRENCIES = ["TJS", "CNY", "USD"] as const;
export type LedgerCurrency = (typeof LEDGER_CURRENCIES)[number];

export const LEDGER_DIRECTIONS = [
  "laklak",
  "china_catalog",
  "custom_agency",
  "shared_unallocated",
] as const;
export type LedgerDirection = (typeof LEDGER_DIRECTIONS)[number];

export const LEDGER_SOURCE_KINDS = [
  "bank_receipt",
  "customer_advance",
  "salam_sale",
  "agency_principal",
  "agency_fee",
  "supplier_purchase",
  "salam_freight",
  "cargo_expense",
  "packaging_expense",
  "marketplace_fee",
  "operating_expense",
  "laklak_sale",
  "laklak_settlement",
  "refund_transfer",
  "buyout_acquisition",
  "supplier_recovery",
  "carrier_direct_info",
  "adjustment",
] as const;
export type LedgerSourceKind = (typeof LEDGER_SOURCE_KINDS)[number];

export const LEDGER_CATEGORIES = [
  "cash",
  "customer_advance_liability",
  "agency_principal_liability",
  "agency_principal_expense",
  "inventory",
  "receivable",
  "recognized_revenue",
  "agency_fee_revenue",
  "cogs",
  "seller_freight_expense",
  "operating_expense",
  "refund_liability",
  "supplier_recovery",
  "informational",
] as const;
export type LedgerCategory = (typeof LEDGER_CATEGORIES)[number];

export type AccountingEffect = "increase" | "decrease" | "informational";
export type LedgerEntryKind = "original" | "reversal" | "correction";

export interface LedgerEntryRow {
  id: string;
  posting_key: string;
  journal_group: string | null;
  direction: LedgerDirection;
  source_kind: LedgerSourceKind;
  source_ref: string;
  category: LedgerCategory;
  accounting_effect: AccountingEffect;
  signed_amount_minor: number;
  currency: LedgerCurrency;
  entry_kind: LedgerEntryKind;
  is_cash_movement: number;
  correction_of_id: string | null;
  correction_reason: string | null;
  order_id: string | null;
  sku_id: string | null;
  evidence_ref: string;
  actor_ref: string;
  effective_at: string;
  recorded_at: string;
  revision: number;
  last_operation_key: string;
}

export interface PostLedgerInput {
  key: string;
  postingKey?: string;
  journalGroup?: string;
  direction: LedgerDirection;
  sourceKind: LedgerSourceKind;
  sourceRef: string;
  category: LedgerCategory;
  signedAmountMinor: number;
  currency: LedgerCurrency;
  isCashMovement?: boolean;
  orderId?: string;
  skuId?: string;
  evidenceRef: string;
  effectiveAt: string;
}

export interface PostPairInput {
  key: string;
  direction: LedgerDirection;
  sourceRef: string;
  amountMinor: number;
  currency: LedgerCurrency;
  orderId?: string;
  skuId?: string;
  evidenceRef: string;
  effectiveAt: string;
}

export interface CorrectLedgerInput {
  key: string;
  originalEntryId: string;
  kind: "reversal" | "correction";
  /** Required for "correction"; ignored/computed as -original for "reversal". */
  signedAmountMinor?: number;
  reason: string;
  evidenceRef: string;
  effectiveAt: string;
}

export type PostLedgerResult =
  | { outcome: "applied"; entryId: string; linkedEntryId?: string; journalGroup?: string }
  | { outcome: "replayed"; entryId: string; linkedEntryId?: string; journalGroup?: string }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "evidence_missing" }
  | { outcome: "not_found" }
  | { outcome: "already_reversed" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

export interface LedgerSummaryFilter {
  currency: LedgerCurrency;
  direction?: LedgerDirection;
  fromEffectiveAt?: string;
  toEffectiveAt?: string;
  /** Optional owner-read confidence check. Never changes the accounting totals. */
  capacityEvidenceAsOf?: string;
}

export interface LedgerSummary {
  currency: LedgerCurrency;
  direction: LedgerDirection | "all";
  cash_minor: number;
  has_recorded_cash_movement: boolean;
  has_unusable_capacity_evidence: boolean;
  actual_cash_inflows_minor: number;
  actual_cash_outflows_minor: number;
  customer_advances_liability_minor: number;
  agency_principal_liability_minor: number;
  agency_principal_expenses_minor: number;
  refund_liability_minor: number;
  receivables_minor: number;
  inventory_minor: number;
  retail_revenue_minor: number;
  agency_fee_revenue_minor: number;
  recognized_revenue_minor: number;
  cogs_minor: number;
  seller_freight_minor: number;
  operating_expenses_minor: number;
  supplier_recoveries_minor: number;
  contribution_profit_minor: number;
  net_profit_minor: number;
  informational_carrier_fees_minor: number;
  total_entry_count: number;
  reversal_count: number;
  correction_count: number;
}

function isNonZeroSafeInt(n: number): boolean {
  return Number.isSafeInteger(n) && n !== 0;
}

function isPositiveSafeInt(n: number): boolean {
  return Number.isSafeInteger(n) && n > 0;
}

function isIsoInstant(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(s) && !Number.isNaN(Date.parse(s));
}

function deriveEffect(category: LedgerCategory, signedAmountMinor: number): AccountingEffect {
  if (category === "informational") return "informational";
  return signedAmountMinor > 0 ? "increase" : "decrease";
}

function makeLedgerId(hashHex: string): string {
  return `led_${hashHex.slice(0, 24)}`;
}

async function evidenceExists(db: D1Database, evidenceRef: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS ok FROM evidence_objects WHERE id = ? AND custom_reference_intent_key IS NULL")
    .bind(evidenceRef)
    .first<{ ok: number }>();
  return row !== null;
}

function parseStoredPost(v: unknown): { entryId: string; linkedEntryId?: string; journalGroup?: string } {
  const obj = v as Record<string, unknown>;
  return {
    entryId: String(obj.entryId),
    ...(typeof obj.linkedEntryId === "string" ? { linkedEntryId: obj.linkedEntryId } : {}),
    ...(typeof obj.journalGroup === "string" ? { journalGroup: obj.journalGroup } : {}),
  };
}

export async function postLedgerEntry(
  db: D1Database,
  principal: Principal,
  input: PostLedgerInput,
): Promise<PostLedgerResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!isNonZeroSafeInt(input.signedAmountMinor)) return { outcome: "invalid", reason: "amount_must_be_nonzero_integer" };
  if (!isIsoInstant(input.effectiveAt)) return { outcome: "invalid", reason: "invalid_effective_at" };
  if (input.sourceRef.trim().length === 0 || input.sourceRef.length > 128) {
    return { outcome: "invalid", reason: "invalid_source_ref" };
  }
  if (!(await evidenceExists(db, input.evidenceRef))) return { outcome: "evidence_missing" };

  const postingKey = input.postingKey ?? input.key;
  const isCashMovement = input.category === "informational" ? 0 : (input.isCashMovement ?? (input.category === "cash")) ? 1 : 0;
  const effect = deriveEffect(input.category, input.signedAmountMinor);
  const payloadHash = await digestToken(
    JSON.stringify([
      "ledger.post",
      postingKey,
      input.journalGroup ?? null,
      input.direction,
      input.sourceKind,
      input.sourceRef,
      input.category,
      input.signedAmountMinor,
      input.currency,
      isCashMovement,
      input.orderId ?? null,
      input.skuId ?? null,
      input.evidenceRef,
      input.effectiveAt,
    ]),
  );
  const entryId = makeLedgerId(await digestToken(`led:${postingKey}`));

  const res = await runCreate(db, {
    table: "ledger_entries",
    id: entryId,
    resourceType: "payment",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "ledger.post",
      payloadHash,
    },
    values: {
      posting_key: postingKey,
      journal_group: input.journalGroup ?? null,
      direction: input.direction,
      source_kind: input.sourceKind,
      source_ref: input.sourceRef,
      category: input.category,
      accounting_effect: effect,
      signed_amount_minor: input.signedAmountMinor,
      currency: input.currency,
      entry_kind: "original",
      is_cash_movement: isCashMovement,
      correction_of_id: null,
      correction_reason: null,
      order_id: input.orderId ?? null,
      sku_id: input.skuId ?? null,
      evidence_ref: input.evidenceRef,
      actor_ref: principal.ref,
      effective_at: input.effectiveAt,
    },
    audit: {
      category: input.category,
      direction: input.direction,
      currency: input.currency.toLowerCase(),
      amount_minor: input.signedAmountMinor,
    },
    result: { entryId, ...(input.journalGroup ? { journalGroup: input.journalGroup } : {}) },
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", entryId, ...(input.journalGroup ? { journalGroup: input.journalGroup } : {}) };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, parseStoredPost);
    return { outcome: "replayed", entryId: prev?.entryId ?? res.id, ...(prev?.journalGroup ? { journalGroup: prev.journalGroup } : {}) };
  }
  return { outcome: res.outcome };
}

async function postBalancedPair(
  db: D1Database,
  principal: Principal,
  params: {
    key: string;
    direction: LedgerDirection;
    sourceKind: LedgerSourceKind;
    sourceRef: string;
    primaryCategory: LedgerCategory;
    primarySignedMinor: number;
    primaryIsCash: boolean;
    secondaryCategory: LedgerCategory;
    secondarySignedMinor: number;
    secondaryIsCash: boolean;
    currency: LedgerCurrency;
    orderId?: string;
    skuId?: string;
    evidenceRef: string;
    effectiveAt: string;
  },
): Promise<PostLedgerResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!isNonZeroSafeInt(params.primarySignedMinor) || !isNonZeroSafeInt(params.secondarySignedMinor)) {
    return { outcome: "invalid", reason: "amount_must_be_nonzero_integer" };
  }
  if (!isIsoInstant(params.effectiveAt)) return { outcome: "invalid", reason: "invalid_effective_at" };
  if (params.sourceRef.trim().length === 0 || params.sourceRef.length > 128) {
    return { outcome: "invalid", reason: "invalid_source_ref" };
  }
  if (!(await evidenceExists(db, params.evidenceRef))) return { outcome: "evidence_missing" };

  const journalGroup = `jgrp_${(await digestToken(`jgrp:${params.key}`)).slice(0, 20)}`;
  const primaryPostingKey = `${params.key}:1`;
  const secondaryPostingKey = `${params.key}:2`;
  const primaryId = makeLedgerId(await digestToken(`led:${primaryPostingKey}`));
  const secondaryId = makeLedgerId(await digestToken(`led:${secondaryPostingKey}`));

  const payloadHash = await digestToken(
    JSON.stringify([
      "ledger.post_pair",
      params.direction,
      params.sourceKind,
      params.sourceRef,
      params.primaryCategory,
      params.primarySignedMinor,
      params.secondaryCategory,
      params.secondarySignedMinor,
      params.currency,
      params.orderId ?? null,
      params.skuId ?? null,
      params.evidenceRef,
      params.effectiveAt,
    ]),
  );

  const secondaryRow: DependentInsert = {
    table: "ledger_entries",
    values: {
      id: secondaryId,
      posting_key: secondaryPostingKey,
      journal_group: journalGroup,
      direction: params.direction,
      source_kind: params.sourceKind,
      source_ref: params.sourceRef,
      category: params.secondaryCategory,
      accounting_effect: deriveEffect(params.secondaryCategory, params.secondarySignedMinor),
      signed_amount_minor: params.secondarySignedMinor,
      currency: params.currency,
      entry_kind: "original",
      is_cash_movement: params.secondaryIsCash ? 1 : 0,
      correction_of_id: null,
      correction_reason: null,
      order_id: params.orderId ?? null,
      sku_id: params.skuId ?? null,
      evidence_ref: params.evidenceRef,
      actor_ref: principal.ref,
      effective_at: params.effectiveAt,
      revision: 1,
      last_operation_key: params.key,
    },
  };

  const res = await runCreate(db, {
    table: "ledger_entries",
    id: primaryId,
    resourceType: "payment",
    credentialId: principal.credentialId,
    operation: {
      key: params.key,
      actor: principal.ref,
      action: "ledger.post",
      payloadHash,
    },
    values: {
      posting_key: primaryPostingKey,
      journal_group: journalGroup,
      direction: params.direction,
      source_kind: params.sourceKind,
      source_ref: params.sourceRef,
      category: params.primaryCategory,
      accounting_effect: deriveEffect(params.primaryCategory, params.primarySignedMinor),
      signed_amount_minor: params.primarySignedMinor,
      currency: params.currency,
      entry_kind: "original",
      is_cash_movement: params.primaryIsCash ? 1 : 0,
      correction_of_id: null,
      correction_reason: null,
      order_id: params.orderId ?? null,
      sku_id: params.skuId ?? null,
      evidence_ref: params.evidenceRef,
      actor_ref: principal.ref,
      effective_at: params.effectiveAt,
    },
    rows: [secondaryRow],
    audit: {
      category: params.primaryCategory,
      direction: params.direction,
      currency: params.currency.toLowerCase(),
      amount_minor: params.primarySignedMinor,
    },
    result: { entryId: primaryId, linkedEntryId: secondaryId, journalGroup },
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", entryId: primaryId, linkedEntryId: secondaryId, journalGroup };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, parseStoredPost);
    return {
      outcome: "replayed",
      entryId: prev?.entryId ?? res.id,
      ...(prev?.linkedEntryId ? { linkedEntryId: prev.linkedEntryId } : {}),
      ...(prev?.journalGroup ? { journalGroup: prev.journalGroup } : {}),
    };
  }
  return { outcome: res.outcome };
}

/**
 * Customer advance (S08.04a): increases actual cash AND customer advance
 * liability in one atomic batch. Never creates recognized revenue or profit.
 */
export function postCustomerAdvance(
  db: D1Database,
  principal: Principal,
  input: PostPairInput,
): Promise<PostLedgerResult> {
  if (!isPositiveSafeInt(input.amountMinor)) {
    return Promise.resolve({ outcome: "invalid", reason: "advance_amount_must_be_positive" });
  }
  return postBalancedPair(db, principal, {
    key: input.key,
    direction: input.direction,
    sourceKind: "customer_advance",
    sourceRef: input.sourceRef,
    primaryCategory: "cash",
    primarySignedMinor: input.amountMinor,
    primaryIsCash: true,
    secondaryCategory: "customer_advance_liability",
    secondarySignedMinor: input.amountMinor,
    secondaryIsCash: false,
    currency: input.currency,
    ...(input.orderId ? { orderId: input.orderId } : {}),
    ...(input.skuId ? { skuId: input.skuId } : {}),
    evidenceRef: input.evidenceRef,
    effectiveAt: input.effectiveAt,
  });
}

/**
 * Custom agency entrusted principal funds (S08.04a): increases cash +
 * agency_principal_liability, strictly separated from Shop retail revenue and
 * earned agency fee.
 */
export function postAgencyPrincipalReceipt(
  db: D1Database,
  principal: Principal,
  input: Omit<PostPairInput, "direction">,
): Promise<PostLedgerResult> {
  if (!isPositiveSafeInt(input.amountMinor)) {
    return Promise.resolve({ outcome: "invalid", reason: "principal_amount_must_be_positive" });
  }
  return postBalancedPair(db, principal, {
    key: input.key,
    direction: "custom_agency",
    sourceKind: "agency_principal",
    sourceRef: input.sourceRef,
    primaryCategory: "cash",
    primarySignedMinor: input.amountMinor,
    primaryIsCash: true,
    secondaryCategory: "agency_principal_liability",
    secondarySignedMinor: input.amountMinor,
    secondaryIsCash: false,
    currency: input.currency,
    ...(input.orderId ? { orderId: input.orderId } : {}),
    ...(input.skuId ? { skuId: input.skuId } : {}),
    evidenceRef: input.evidenceRef,
    effectiveAt: input.effectiveAt,
  });
}

/**
 * LakLak payout settlement (S08.04a): converts pending receivable into actual
 * bank cash. Never creates a second sale or extra recognized revenue.
 */
export function postLakLakSettlement(
  db: D1Database,
  principal: Principal,
  input: Omit<PostPairInput, "direction">,
): Promise<PostLedgerResult> {
  if (!isPositiveSafeInt(input.amountMinor)) {
    return Promise.resolve({ outcome: "invalid", reason: "settlement_amount_must_be_positive" });
  }
  return postBalancedPair(db, principal, {
    key: input.key,
    direction: "laklak",
    sourceKind: "laklak_settlement",
    sourceRef: input.sourceRef,
    primaryCategory: "cash",
    primarySignedMinor: input.amountMinor,
    primaryIsCash: true,
    secondaryCategory: "receivable",
    secondarySignedMinor: -input.amountMinor,
    secondaryIsCash: false,
    currency: input.currency,
    ...(input.orderId ? { orderId: input.orderId } : {}),
    ...(input.skuId ? { skuId: input.skuId } : {}),
    evidenceRef: input.evidenceRef,
    effectiveAt: input.effectiveAt,
  });
}

/**
 * Carrier-direct optional delivery fee paid directly by customer to driver
 * (S07.01f / S08.04a): informational only; never enters cash, revenue,
 * expense or liability.
 */
export function postCarrierDirectFeeInfo(
  db: D1Database,
  principal: Principal,
  input: PostPairInput,
): Promise<PostLedgerResult> {
  if (!isPositiveSafeInt(input.amountMinor)) {
    return Promise.resolve({ outcome: "invalid", reason: "informational_amount_must_be_positive" });
  }
  return postLedgerEntry(db, principal, {
    key: input.key,
    direction: input.direction,
    sourceKind: "carrier_direct_info",
    sourceRef: input.sourceRef,
    category: "informational",
    signedAmountMinor: input.amountMinor,
    currency: input.currency,
    isCashMovement: false,
    ...(input.orderId ? { orderId: input.orderId } : {}),
    ...(input.skuId ? { skuId: input.skuId } : {}),
    evidenceRef: input.evidenceRef,
    effectiveAt: input.effectiveAt,
  });
}

/**
 * Append-only reversal or correcting adjustment (S08.04e).
 * Preserves the original entry intact, links via correction_of_id, records
 * actor/reason/evidence, is idempotent on replay, and sets is_cash_movement=0
 * so a correction is never miscounted as a real cash transfer or refund.
 */
export async function correctLedgerEntry(
  db: D1Database,
  principal: Principal,
  input: CorrectLedgerInput,
): Promise<PostLedgerResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 240) {
    return { outcome: "invalid", reason: "invalid_correction_reason" };
  }
  if (!isIsoInstant(input.effectiveAt)) return { outcome: "invalid", reason: "invalid_effective_at" };
  if (!(await evidenceExists(db, input.evidenceRef))) return { outcome: "evidence_missing" };

  const original = await db
    .prepare("SELECT * FROM ledger_entries WHERE id = ?")
    .bind(input.originalEntryId)
    .first<LedgerEntryRow>();
  if (original === null) return { outcome: "not_found" };
  if (original.entry_kind === "reversal") {
    return { outcome: "invalid", reason: "cannot_correct_reversal" };
  }

  const signedAmount =
    input.kind === "reversal" ? -original.signed_amount_minor : input.signedAmountMinor;
  if (signedAmount === undefined || !isNonZeroSafeInt(signedAmount)) {
    return { outcome: "invalid", reason: "correction_amount_must_be_nonzero_integer" };
  }

  const postingKey = input.key;
  const entryId = makeLedgerId(await digestToken(`led:${postingKey}`));
  const payloadHash = await digestToken(
    JSON.stringify([
      "ledger.correct",
      input.originalEntryId,
      input.kind,
      signedAmount,
      reason,
      input.evidenceRef,
      input.effectiveAt,
    ]),
  );

  // Check replay before enforcing single-reversal guard, so replaying the
  // winning reversal key cleanly returns "replayed" instead of "already_reversed".
  const existingReplay = await db
    .prepare("SELECT payload_hash, actor, action, resource_type, resource_id, expected_revision, result FROM operation_journal WHERE operation_key = ?")
    .bind(input.key)
    .first<{
      payload_hash: string;
      actor: string;
      action: string;
      resource_type: string;
      resource_id: string;
      expected_revision: number;
      result: string | null;
    }>();
  if (existingReplay !== null) {
    const same =
      existingReplay.payload_hash === payloadHash &&
      existingReplay.actor === principal.ref &&
      existingReplay.action === "ledger.correct" &&
      existingReplay.resource_type === "ledger_entries" &&
      existingReplay.expected_revision === 0;
    if (!same) return { outcome: "key_reused" };
    const prev = existingReplay.result ? parseStoredPost(JSON.parse(existingReplay.result) as unknown) : null;
    return { outcome: "replayed", entryId: prev?.entryId ?? existingReplay.resource_id };
  }

  if (input.kind === "reversal") {
    const priorReversal = await db
      .prepare("SELECT 1 AS ok FROM ledger_entries WHERE correction_of_id = ? AND entry_kind = 'reversal'")
      .bind(original.id)
      .first<{ ok: number }>();
    if (priorReversal !== null) return { outcome: "already_reversed" };
  }

  const res = await runCreate(db, {
    table: "ledger_entries",
    id: entryId,
    resourceType: "payment",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "ledger.correct",
      payloadHash,
    },
    values: {
      posting_key: postingKey,
      journal_group: original.journal_group,
      direction: original.direction,
      source_kind: "adjustment",
      source_ref: original.source_ref,
      category: original.category,
      accounting_effect: deriveEffect(original.category, signedAmount),
      signed_amount_minor: signedAmount,
      currency: original.currency,
      entry_kind: input.kind,
      is_cash_movement: 0,
      correction_of_id: original.id,
      correction_reason: reason,
      order_id: original.order_id,
      sku_id: original.sku_id,
      evidence_ref: input.evidenceRef,
      actor_ref: principal.ref,
      effective_at: input.effectiveAt,
    },
    audit: {
      kind: input.kind,
      category: original.category,
      currency: original.currency.toLowerCase(),
      amount_minor: signedAmount,
    },
    result: { entryId },
  });

  if (res.outcome === "applied") return { outcome: "applied", entryId };
  if (res.outcome === "replayed") {
    const prev = storedResult(res, parseStoredPost);
    return { outcome: "replayed", entryId: prev?.entryId ?? res.id };
  }
  return { outcome: res.outcome };
}

export async function getLedgerHistory(
  db: D1Database,
  originalEntryId: string,
): Promise<{ original: LedgerEntryRow | null; adjustments: LedgerEntryRow[]; effectiveAmountMinor: number | null }> {
  const original = await db
    .prepare("SELECT * FROM ledger_entries WHERE id = ?")
    .bind(originalEntryId)
    .first<LedgerEntryRow>();
  if (original === null) return { original: null, adjustments: [], effectiveAmountMinor: null };
  const adjustments = (
    await db
      .prepare("SELECT * FROM ledger_entries WHERE correction_of_id = ? ORDER BY recorded_at ASC, id ASC")
      .bind(originalEntryId)
      .all<LedgerEntryRow>()
  ).results;
  const effectiveAmountMinor = adjustments.reduce((acc, row) => acc + row.signed_amount_minor, original.signed_amount_minor);
  return { original, adjustments, effectiveAmountMinor };
}

export async function summarizeLedger(
  db: D1Database,
  filter: LedgerSummaryFilter,
): Promise<LedgerSummary> {
  const clauses = ["currency = ?"];
  const params: (string | number)[] = [filter.currency];
  if (filter.direction !== undefined) {
    clauses.push("direction = ?");
    params.push(filter.direction);
  }
  if (filter.fromEffectiveAt !== undefined) {
    clauses.push("effective_at >= ?");
    params.push(filter.fromEffectiveAt);
  }
  if (filter.toEffectiveAt !== undefined) {
    clauses.push("effective_at <= ?");
    params.push(filter.toEffectiveAt);
  }

  // Keep the canonical records and amount formula intact. A requested owner
  // snapshot can withhold its claim if any amount used for B lacks current proof.
  const asOf = filter.capacityEvidenceAsOf;
  const evidenceCheck = asOf === undefined ? "" : `,
    CASE WHEN l.category IN ('cash','customer_advance_liability','agency_principal_liability','refund_liability')
      AND NOT (COALESCE(julianday(l.effective_at) <= julianday(?), 0)
        AND EXISTS (SELECT 1 FROM evidence_objects e WHERE e.id=l.evidence_ref AND e.custom_reference_intent_key IS NULL AND NOT ${quarantinedSql("evidence", "e.id")}))
      THEN 1 ELSE 0 END AS unusable_capacity_evidence`;
  const rows = (
    await db
      .prepare(`SELECT category, signed_amount_minor, entry_kind, is_cash_movement${evidenceCheck}
        FROM ledger_entries l WHERE ${clauses.join(" AND ")}`)
      .bind(...(asOf === undefined ? [] : [asOf]), ...params)
      .all<Pick<LedgerEntryRow, "category" | "signed_amount_minor" | "entry_kind" | "is_cash_movement"> & {
        unusable_capacity_evidence?: number;
      }>()
  ).results;

  const summary: LedgerSummary = {
    currency: filter.currency,
    direction: filter.direction ?? "all",
    cash_minor: 0,
    has_recorded_cash_movement: false,
    has_unusable_capacity_evidence: false,
    actual_cash_inflows_minor: 0,
    actual_cash_outflows_minor: 0,
    customer_advances_liability_minor: 0,
    agency_principal_liability_minor: 0,
    agency_principal_expenses_minor: 0,
    refund_liability_minor: 0,
    receivables_minor: 0,
    inventory_minor: 0,
    retail_revenue_minor: 0,
    agency_fee_revenue_minor: 0,
    recognized_revenue_minor: 0,
    cogs_minor: 0,
    seller_freight_minor: 0,
    operating_expenses_minor: 0,
    supplier_recoveries_minor: 0,
    contribution_profit_minor: 0,
    net_profit_minor: 0,
    informational_carrier_fees_minor: 0,
    total_entry_count: rows.length,
    reversal_count: 0,
    correction_count: 0,
  };

  for (const r of rows) {
    if (r.unusable_capacity_evidence === 1) summary.has_unusable_capacity_evidence = true;
    if (r.entry_kind === "reversal") summary.reversal_count += 1;
    if (r.entry_kind === "correction") summary.correction_count += 1;
    if (r.is_cash_movement === 1) {
      if (r.signed_amount_minor > 0) summary.actual_cash_inflows_minor += r.signed_amount_minor;
      else summary.actual_cash_outflows_minor += -r.signed_amount_minor;
    }

    switch (r.category) {
      case "cash":
        summary.cash_minor += r.signed_amount_minor;
        if (r.entry_kind === "original" && r.is_cash_movement === 1) summary.has_recorded_cash_movement = true;
        break;
      case "customer_advance_liability":
        summary.customer_advances_liability_minor += r.signed_amount_minor;
        break;
      case "agency_principal_liability":
        summary.agency_principal_liability_minor += r.signed_amount_minor;
        break;
      case "agency_principal_expense":
        summary.agency_principal_expenses_minor += r.signed_amount_minor;
        break;
      case "refund_liability":
        summary.refund_liability_minor += r.signed_amount_minor;
        break;
      case "receivable":
        summary.receivables_minor += r.signed_amount_minor;
        break;
      case "inventory":
        summary.inventory_minor += r.signed_amount_minor;
        break;
      case "recognized_revenue":
        summary.retail_revenue_minor += r.signed_amount_minor;
        break;
      case "agency_fee_revenue":
        summary.agency_fee_revenue_minor += r.signed_amount_minor;
        break;
      case "cogs":
        summary.cogs_minor += r.signed_amount_minor;
        break;
      case "seller_freight_expense":
        summary.seller_freight_minor += r.signed_amount_minor;
        break;
      case "operating_expense":
        summary.operating_expenses_minor += r.signed_amount_minor;
        break;
      case "supplier_recovery":
        summary.supplier_recoveries_minor += r.signed_amount_minor;
        break;
      case "informational":
        summary.informational_carrier_fees_minor += r.signed_amount_minor;
        break;
    }
  }

  summary.recognized_revenue_minor = summary.retail_revenue_minor + summary.agency_fee_revenue_minor;
  summary.contribution_profit_minor =
    summary.recognized_revenue_minor -
    summary.cogs_minor -
    summary.seller_freight_minor +
    summary.supplier_recoveries_minor;
  summary.net_profit_minor = summary.contribution_profit_minor - summary.operating_expenses_minor;

  return summary;
}
