// Step 10.3. Carrier services, shared localities, locality coverage and
// eligible route projection for pricing/checkout (PLAN S09.03a, A04.1;
// migration 0042_carriers.sql).
//
// Invariants:
// - Only owner may create, activate, edit or disable carrier services or
//   localities (S11.06a).
// - Disabling or archiving a carrier stops NEW route projections only;
//   versioned snapshots in carrier_service_versions remain immutable so
//   accepted/in-flight orders keep their exact terms.
// - Storage config holds ONLY free_storage_days and paid_storage_days;
//   never invents a storage tariff, payee or fee calculator.
// - Route projection fails closed: missing/inactive locality or missing
//   tariff/coverage NEVER silently falls back to another warehouse.
// - Exactly one eligible route => requiresSelector: false.

import { digestToken } from "../auth/credentials";
import { isOwner } from "../auth/owner-guard";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate, storedResult } from "../operations";
import { journalEntry } from "../db";
import { loadEvidence } from "../evidence/store";
import { currentCoverageReview } from "./route-review";

export type ServiceMode = "ordinary" | "air";
export type CarrierStatus = "draft" | "active" | "disabled" | "archived";
export type BillingBasis = "weight_kg" | "volume_m3" | "max_weight_or_volume" | "flat_parcel";
export type TariffCurrency = "TJS" | "CNY" | "USD";
export type RegionType = "city" | "district";

export interface LocalityRow {
  id: string;
  code: string;
  name_tj: string;
  name_ru: string;
  region_type: RegionType;
  active: number;
  revision: number;
}

export interface CarrierServiceRow {
  id: string;
  provider_code: string;
  provider_name: string;
  service_mode: ServiceMode;
  priority: number;
  status: CarrierStatus;
  billing_basis: BillingBasis;
  tariff_rate_minor: number;
  tariff_currency: TariffCurrency;
  min_charge_minor: number;
  eta_min_days: number;
  eta_max_days: number;
  pickup_warehouse_address: string;
  pickup_contact: string;
  supports_last_mile: number;
  restrictions_note: string | null;
  free_storage_days: number | null;
  paid_storage_days: number | null;
  evidence_ref: string | null;
  version: number;
  revision: number;
}

export interface CarrierVersionRow {
  id: string;
  carrier_service_id: string;
  version: number;
  status: CarrierStatus;
  billing_basis: BillingBasis;
  tariff_rate_minor: number;
  tariff_currency: TariffCurrency;
  min_charge_minor: number;
  eta_min_days: number;
  eta_max_days: number;
  pickup_warehouse_address: string;
  free_storage_days: number | null;
  paid_storage_days: number | null;
  evidence_ref: string | null;
  actor_ref: string;
  recorded_at: string;
}

export interface EligibleRoute {
  carrier_service_id: string;
  carrier_version: number;
  provider_code: string;
  provider_name: string;
  service_mode: ServiceMode;
  priority: number;
  billing_basis: BillingBasis;
  tariff_rate_minor: number;
  tariff_currency: TariffCurrency;
  min_charge_minor: number;
  eta_min_days: number;
  eta_max_days: number;
  locality_id: string;
  locality_name_tj: string;
  locality_name_ru: string;
  pickup_point_name: string;
  pickup_point_address: string;
  supports_last_mile: boolean;
  /** Informational owner-configured day counts only; never a fee calculator. */
  free_storage_days: number | null;
  paid_storage_days: number | null;
  evidence_ref: string;
}

export type EligibleRouteProjection =
  | {
      status: "available";
      locality_id: string;
      requiresSelector: boolean;
      defaultRoute: EligibleRoute;
      routes: EligibleRoute[];
    }
  | {
      status: "unavailable";
      locality_id: string;
      reason: "locality_missing_or_inactive" | "no_eligible_route";
      requiresSelector: false;
      routes: [];
    };

export interface CreateLocalityInput {
  key: string;
  code: string;
  nameTj: string;
  nameRu: string;
  regionType: RegionType;
}

export interface CreateCarrierInput {
  key: string;
  providerCode: string;
  providerName: string;
  serviceMode: ServiceMode;
  priority: number;
  status: CarrierStatus;
  billingBasis: BillingBasis;
  tariffRateMinor: number;
  tariffCurrency: TariffCurrency;
  minChargeMinor?: number;
  etaMinDays: number;
  etaMaxDays: number;
  pickupWarehouseAddress: string;
  pickupContact: string;
  supportsLastMile?: boolean;
  restrictionsNote?: string;
  freeStorageDays?: number | null;
  paidStorageDays?: number | null;
  evidenceRef?: string | null;
}

export interface UpdateCarrierInput {
  key: string;
  carrierServiceId: string;
  expectedRevision: number;
  status?: CarrierStatus;
  priority?: number;
  tariffRateMinor?: number;
  tariffCurrency?: TariffCurrency;
  minChargeMinor?: number;
  etaMinDays?: number;
  etaMaxDays?: number;
  pickupWarehouseAddress?: string;
  pickupContact?: string;
  supportsLastMile?: boolean;
  restrictionsNote?: string | null;
  freeStorageDays?: number | null;
  paidStorageDays?: number | null;
  evidenceRef?: string | null;
  /** New direct-owner UI activation requires genuine private cargo evidence. */
  ownerVerifiedTransition?: boolean;
  verifiedApplicability?: {effectiveAt:string;validUntil:string|null};
}

export interface AssignCoverageInput {
  key: string;
  carrierServiceId: string;
  localityId: string;
  pickupPointName: string;
  pickupPointAddress: string;
  supportsLastMile?: boolean;
  active?: boolean;
}

export type CarrierOpResult<T = { id: string }> =
  | ({ outcome: "applied" } & T)
  | ({ outcome: "replayed" } & T)
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "evidence_missing" }
  | { outcome: "not_found" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

function validOptionalDays(v: number | null | undefined): boolean {
  return v === undefined || v === null || (Number.isSafeInteger(v) && v >= 0);
}

async function evidenceExists(db: D1Database, ref: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS ok FROM evidence_objects WHERE id = ? AND custom_reference_intent_key IS NULL").bind(ref).first();
  return row !== null;
}

export async function createLocality(
  db: D1Database,
  principal: Principal,
  input: CreateLocalityInput,
): Promise<CarrierOpResult<{ id: string }>> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const code = input.code.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,48}$/.test(code)) return { outcome: "invalid", reason: "invalid_code" };
  if (input.nameTj.trim().length === 0 || input.nameRu.trim().length === 0) {
    return { outcome: "invalid", reason: "missing_localized_name" };
  }

  const id = `loc_${(await digestToken(`loc:${code}`)).slice(0, 20)}`;
  const payloadHash = await digestToken(JSON.stringify(["locality.create", code, input.nameTj, input.nameRu, input.regionType]));

  const res = await runCreate(db, {
    table: "localities",
    id,
    resourceType: "offer",
    credentialId: principal.credentialId,
    operation: { key: input.key, actor: principal.ref, action: "locality.create", payloadHash },
    values: {
      code,
      name_tj: input.nameTj.trim(),
      name_ru: input.nameRu.trim(),
      region_type: input.regionType,
      active: 1,
      actor_ref: principal.ref,
    },
    audit: { region_type: input.regionType },
    result: { id },
  });
  if (res.outcome === "applied") return { outcome: "applied", id };
  if (res.outcome === "replayed") return { outcome: "replayed", id: storedResult(res, (v) => (v as { id: string }).id) ?? res.id };
  return { outcome: res.outcome };
}

export async function setLocalityActive(
  db: D1Database,
  principal: Principal,
  input: { key: string; localityId: string; expectedRevision: number; active: boolean },
): Promise<CarrierOpResult<{ revision: number }>> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const exists = await db.prepare("SELECT 1 AS ok FROM localities WHERE id = ?").bind(input.localityId).first();
  if (exists === null) return { outcome: "not_found" };
  const activeInt = input.active ? 1 : 0;
  const payloadHash = await digestToken(JSON.stringify(["locality.toggle", input.localityId, input.expectedRevision, activeInt]));
  const res = await runUpdate(db, {
    table: "localities",
    id: input.localityId,
    expectedRevision: input.expectedRevision,
    resourceType: "offer",
    credentialId: principal.credentialId,
    set: { active: activeInt },
    operation: { key: input.key, actor: principal.ref, action: "locality.toggle", payloadHash },
    audit: { active: activeInt },
    result: { active: activeInt },
  });
  if (res.outcome === "applied") return { outcome: "applied", revision: res.revision };
  if (res.outcome === "replayed") return { outcome: "replayed", revision: res.revision };
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

export async function createCarrierService(
  db: D1Database,
  principal: Principal,
  input: CreateCarrierInput,
): Promise<CarrierOpResult<{ id: string; version: number }>> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!Number.isSafeInteger(input.tariffRateMinor) || input.tariffRateMinor <= 0) {
    return { outcome: "invalid", reason: "tariff_rate_must_be_positive" };
  }
  const minCharge = input.minChargeMinor ?? 0;
  if (!Number.isSafeInteger(minCharge) || minCharge < 0) {
    return { outcome: "invalid", reason: "min_charge_must_be_nonnegative" };
  }
  if (!Number.isSafeInteger(input.etaMinDays) || !Number.isSafeInteger(input.etaMaxDays) || input.etaMinDays < 1 || input.etaMaxDays < input.etaMinDays) {
    return { outcome: "invalid", reason: "invalid_eta_range" };
  }
  if (!validOptionalDays(input.freeStorageDays) || !validOptionalDays(input.paidStorageDays)) {
    return { outcome: "invalid", reason: "invalid_storage_days" };
  }
  if (input.status === "active" && !input.evidenceRef) {
    return { outcome: "invalid", reason: "active_carrier_requires_evidence" };
  }
  if (input.evidenceRef && !(await evidenceExists(db, input.evidenceRef))) {
    return { outcome: "evidence_missing" };
  }

  const id = `csv_${(await digestToken(`csv:${input.providerCode}:${input.serviceMode}:${input.key}`)).slice(0, 20)}`;
  const versionId = `cvr_${(await digestToken(`cvr:${id}:1`)).slice(0, 20)}`;
  const payloadHash = await digestToken(
    JSON.stringify([
      "carrier.create",
      input.providerCode,
      input.providerName,
      input.serviceMode,
      input.priority,
      input.status,
      input.billingBasis,
      input.tariffRateMinor,
      input.tariffCurrency,
      minCharge,
      input.etaMinDays,
      input.etaMaxDays,
      input.pickupWarehouseAddress,
      input.pickupContact,
      input.freeStorageDays ?? null,
      input.paidStorageDays ?? null,
      input.evidenceRef ?? null,
    ]),
  );

  const res = await runCreate(db, {
    table: "carrier_services",
    id,
    resourceType: "offer",
    credentialId: principal.credentialId,
    operation: { key: input.key, actor: principal.ref, action: "carrier.create", payloadHash },
    values: {
      provider_code: input.providerCode.trim().toLowerCase(),
      provider_name: input.providerName.trim(),
      service_mode: input.serviceMode,
      priority: input.priority,
      status: input.status,
      billing_basis: input.billingBasis,
      tariff_rate_minor: input.tariffRateMinor,
      tariff_currency: input.tariffCurrency,
      min_charge_minor: minCharge,
      eta_min_days: input.etaMinDays,
      eta_max_days: input.etaMaxDays,
      pickup_warehouse_address: input.pickupWarehouseAddress.trim(),
      pickup_contact: input.pickupContact.trim(),
      supports_last_mile: input.supportsLastMile ? 1 : 0,
      restrictions_note: input.restrictionsNote?.trim() || null,
      free_storage_days: input.freeStorageDays ?? null,
      paid_storage_days: input.paidStorageDays ?? null,
      evidence_ref: input.evidenceRef ?? null,
      version: 1,
      actor_ref: principal.ref,
    },
    rows: [
      {
        table: "carrier_service_versions",
        values: {
          id: versionId,
          carrier_service_id: id,
          version: 1,
          status: input.status,
          billing_basis: input.billingBasis,
          tariff_rate_minor: input.tariffRateMinor,
          tariff_currency: input.tariffCurrency,
          min_charge_minor: minCharge,
          eta_min_days: input.etaMinDays,
          eta_max_days: input.etaMaxDays,
          pickup_warehouse_address: input.pickupWarehouseAddress.trim(),
          free_storage_days: input.freeStorageDays ?? null,
          paid_storage_days: input.paidStorageDays ?? null,
          evidence_ref: input.evidenceRef ?? null,
          actor_ref: principal.ref,
        },
      },
    ],
    audit: { service_mode: input.serviceMode, status: input.status, version: 1 },
    result: { id, version: 1 },
  });

  if (res.outcome === "applied") return { outcome: "applied", id, version: 1 };
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { id: string; version: number });
    return { outcome: "replayed", id: prev?.id ?? res.id, version: prev?.version ?? 1 };
  }
  return { outcome: res.outcome };
}

export async function updateCarrierService(
  db: D1Database,
  principal: Principal,
  input: UpdateCarrierInput,
): Promise<CarrierOpResult<{ revision: number; version: number }>> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const verified = input.ownerVerifiedTransition === true;
  const verifiedHash = verified ? await digestToken(JSON.stringify(["carrier.reviewed_state",input.carrierServiceId,input.expectedRevision,
    input.status,input.evidenceRef,input.supportsLastMile,input.verifiedApplicability])) : null;
  if (verified) {
    if(!isOwner(principal))return {outcome:"forbidden"};
    const prior=await journalEntry(db,input.key);
    if(prior) {
      if(prior.action!=="carrier.update"||prior.actor!==principal.ref||prior.resource_type!=="carrier_services"||
        prior.resource_id!==input.carrierServiceId||prior.expected_revision!==input.expectedRevision||prior.payload_hash!==verifiedHash)return {outcome:"key_reused"};
      return {outcome:"replayed",revision:prior.result_revision,version:(JSON.parse(prior.result??"null") as {version:number}|null)?.version??prior.result_revision};
    }
  }
  const current = await db
    .prepare("SELECT * FROM carrier_services WHERE id = ?")
    .bind(input.carrierServiceId)
    .first<CarrierServiceRow>();
  if (current === null) return { outcome: "not_found" };

  if (verified) {
    if (current.revision!==input.expectedRevision) return {outcome:"conflict"};
    if (input.status==="active") {
      const proof=input.evidenceRef?await loadEvidence(db,input.evidenceRef):null;
      if(proof?.kind!=="delivery_proof"||proof.owner_kind!=="owner"||proof.owner_ref!==principal.ref)return {outcome:"evidence_missing"};
      if(!input.verifiedApplicability)return {outcome:"invalid",reason:"missing_carrier_applicability"};
      if(current.status!=="draft"&&current.status!=="disabled")return {outcome:"conflict"};
    } else if (input.status!=="disabled"||current.status!=="active") return {outcome:"conflict"};
  }
  const nextStatus = input.status ?? current.status;
  const nextPriority = input.priority ?? current.priority;
  const nextTariff = input.tariffRateMinor ?? current.tariff_rate_minor;
  const nextCurrency = input.tariffCurrency ?? current.tariff_currency;
  const nextMinCharge = input.minChargeMinor ?? current.min_charge_minor;
  const nextEtaMin = input.etaMinDays ?? current.eta_min_days;
  const nextEtaMax = input.etaMaxDays ?? current.eta_max_days;
  const nextAddr = input.pickupWarehouseAddress !== undefined ? input.pickupWarehouseAddress.trim() : current.pickup_warehouse_address;
  const nextContact = input.pickupContact !== undefined ? input.pickupContact.trim() : current.pickup_contact;
  const nextLastMile = input.supportsLastMile !== undefined ? (input.supportsLastMile ? 1 : 0) : current.supports_last_mile;
  const nextRestrictions = input.restrictionsNote !== undefined ? (input.restrictionsNote?.trim() || null) : current.restrictions_note;
  const nextFreeDays = input.freeStorageDays !== undefined ? input.freeStorageDays : current.free_storage_days;
  const nextPaidDays = input.paidStorageDays !== undefined ? input.paidStorageDays : current.paid_storage_days;
  const nextEvidence = input.evidenceRef !== undefined ? input.evidenceRef : current.evidence_ref;

  if (!Number.isSafeInteger(nextTariff) || nextTariff <= 0) return { outcome: "invalid", reason: "tariff_rate_must_be_positive" };
  if (!Number.isSafeInteger(nextEtaMin) || !Number.isSafeInteger(nextEtaMax) || nextEtaMin < 1 || nextEtaMax < nextEtaMin) {
    return { outcome: "invalid", reason: "invalid_eta_range" };
  }
  if (!validOptionalDays(nextFreeDays) || !validOptionalDays(nextPaidDays)) {
    return { outcome: "invalid", reason: "invalid_storage_days" };
  }
  if (nextStatus === "active" && !nextEvidence) {
    return { outcome: "invalid", reason: "active_carrier_requires_evidence" };
  }
  if (nextEvidence && !(await evidenceExists(db, nextEvidence))) {
    return { outcome: "evidence_missing" };
  }

  const nextVersion = current.version + 1;
  const versionId = `cvr_${(await digestToken(`cvr:${current.id}:${nextVersion}:${input.key}`)).slice(0, 20)}`;
  const payloadHash = verifiedHash ?? await digestToken(
    JSON.stringify([
      "carrier.update",
      current.id,
      input.expectedRevision,
      nextStatus,
      nextPriority,
      nextTariff,
      nextCurrency,
      nextMinCharge,
      nextEtaMin,
      nextEtaMax,
      nextAddr,
      nextContact,
      nextFreeDays,
      nextPaidDays,
      nextEvidence,
    ]),
  );

  const res = await runUpdate(db, {
    table: "carrier_services",
    id: current.id,
    expectedRevision: input.expectedRevision,
    resourceType: "offer",
    credentialId: principal.credentialId,
    ...(verified && nextStatus==="active" && nextEvidence?{
      requireExisting:[{table:"evidence_objects",where:[{column:"id",op:"=" as const,value:nextEvidence},
        {column:"kind",op:"=" as const,value:"delivery_proof"},{column:"owner_kind",op:"=" as const,value:"owner"},
        {column:"owner_ref",op:"=" as const,value:principal.ref}]}],
      requireAbsent:[{table:"recovery_quarantine",where:[{column:"ref_type",op:"=" as const,value:"evidence"},
        {column:"ref_id",op:"=" as const,value:nextEvidence},{column:"state",op:"=" as const,value:"OPEN"}]}],
    }:{}),
    set: {
      status: nextStatus,
      priority: nextPriority,
      tariff_rate_minor: nextTariff,
      tariff_currency: nextCurrency,
      min_charge_minor: nextMinCharge,
      eta_min_days: nextEtaMin,
      eta_max_days: nextEtaMax,
      pickup_warehouse_address: nextAddr,
      pickup_contact: nextContact,
      supports_last_mile: nextLastMile,
      restrictions_note: nextRestrictions,
      free_storage_days: nextFreeDays,
      paid_storage_days: nextPaidDays,
      evidence_ref: nextEvidence,
      version: nextVersion,
      updated_at: new Date().toISOString(),
    },
    rows: [
      {
        table: "carrier_service_versions",
        values: {
          id: versionId,
          carrier_service_id: current.id,
          version: nextVersion,
          status: nextStatus,
          billing_basis: current.billing_basis,
          tariff_rate_minor: nextTariff,
          tariff_currency: nextCurrency,
          min_charge_minor: nextMinCharge,
          eta_min_days: nextEtaMin,
          eta_max_days: nextEtaMax,
          pickup_warehouse_address: nextAddr,
          free_storage_days: nextFreeDays,
          paid_storage_days: nextPaidDays,
          evidence_ref: nextEvidence,
          actor_ref: principal.ref,
        },
      },
      ...(verified&&nextStatus==="active"&&nextEvidence&&input.verifiedApplicability?[{
        table:"carrier_service_reviews",values:{id:`csr_${crypto.randomUUID().replace(/-/g,"")}`,carrier_id:current.id,version:nextVersion,
          proof_ref:nextEvidence,verified_by:principal.ref,effective_at:input.verifiedApplicability.effectiveAt,
          valid_until:input.verifiedApplicability.validUntil},
      }]:[]),
    ],
    operation: { key: input.key, actor: principal.ref, action: "carrier.update", payloadHash },
    audit: { status: nextStatus, version: nextVersion },
    result: { version: nextVersion },
  }).catch((err:unknown)=>{
    if(verified&&err instanceof Error&&err.message.includes("carrier_service_review_exact"))return {outcome:"conflict"} as const;
    throw err;
  });

  if (res.outcome === "applied") return { outcome: "applied", revision: res.revision, version: nextVersion };
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => (v as { version: number }).version);
    return { outcome: "replayed", revision: res.revision, version: prev ?? nextVersion };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

export async function assignLocalityCoverage(
  db: D1Database,
  principal: Principal,
  input: AssignCoverageInput,
): Promise<CarrierOpResult<{ id: string }>> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const [carrier, locality] = await Promise.all([
    db.prepare("SELECT 1 AS ok FROM carrier_services WHERE id = ?").bind(input.carrierServiceId).first(),
    db.prepare("SELECT 1 AS ok FROM localities WHERE id = ?").bind(input.localityId).first(),
  ]);
  if (carrier === null || locality === null) return { outcome: "not_found" };

  const id = `clc_${(await digestToken(`clc:${input.carrierServiceId}:${input.localityId}`)).slice(0, 20)}`;
  const activeInt = (input.active ?? true) ? 1 : 0;
  const payloadHash = await digestToken(
    JSON.stringify([
      "carrier.coverage_set",
      input.carrierServiceId,
      input.localityId,
      input.pickupPointName,
      input.pickupPointAddress,
      input.supportsLastMile ?? false,
      activeInt,
    ]),
  );

  const res = await runCreate(db, {
    table: "carrier_locality_coverage",
    id,
    resourceType: "offer",
    credentialId: principal.credentialId,
    operation: { key: input.key, actor: principal.ref, action: "carrier.coverage_set", payloadHash },
    values: {
      carrier_service_id: input.carrierServiceId,
      locality_id: input.localityId,
      pickup_point_name: input.pickupPointName.trim(),
      pickup_point_address: input.pickupPointAddress.trim(),
      supports_last_mile: input.supportsLastMile ? 1 : 0,
      active: activeInt,
      actor_ref: principal.ref,
    },
    audit: { active: activeInt },
    result: { id },
  });
  if (res.outcome === "applied") return { outcome: "applied", id };
  if (res.outcome === "replayed") return { outcome: "replayed", id: storedResult(res, (v) => (v as { id: string }).id) ?? res.id };
  return { outcome: res.outcome };
}

export async function getCarrierVersionHistory(
  db: D1Database,
  carrierServiceId: string,
): Promise<CarrierVersionRow[]> {
  return (
    await db
      .prepare("SELECT * FROM carrier_service_versions WHERE carrier_service_id = ? ORDER BY version ASC")
      .bind(carrierServiceId)
      .all<CarrierVersionRow>()
  ).results;
}

/**
 * Canonical eligible route projection for pricing (10.4) and checkout.
 * - Fails closed if locality is missing/inactive or has no active verified carrier.
 * - Never silently falls back to another warehouse or locality.
 * - When exactly 1 eligible route exists, requiresSelector is false.
 */
export async function projectEligibleRoutes(
  db: D1Database,
  query: { localityId: string; serviceMode?: ServiceMode },
): Promise<EligibleRouteProjection> {
  const locality = await db
    .prepare("SELECT id, name_tj, name_ru, active FROM localities WHERE id = ?")
    .bind(query.localityId)
    .first<{ id: string; name_tj: string; name_ru: string; active: number }>();

  if (locality === null || locality.active !== 1) {
    return {
      status: "unavailable",
      locality_id: query.localityId,
      reason: "locality_missing_or_inactive",
      requiresSelector: false,
      routes: [],
    };
  }

  const modeClause = query.serviceMode !== undefined ? " AND cs.service_mode = ?" : "";
  const binds: (string | number)[] = [query.localityId];
  if (query.serviceMode !== undefined) binds.push(query.serviceMode);

  const rows = (
    await db
      .prepare(
        `SELECT
          cs.id AS carrier_service_id,
          cs.version AS carrier_version,
          cs.provider_code,
          cs.provider_name,
          cs.service_mode,
          cs.priority,
          cs.billing_basis,
          cs.tariff_rate_minor,
          cs.tariff_currency,
          cs.min_charge_minor,
          cs.eta_min_days,
          cs.eta_max_days,
          cs.free_storage_days,
          cs.paid_storage_days,
          cs.evidence_ref,
          cov.pickup_point_name,
          cov.pickup_point_address,
          cov.supports_last_mile AS cov_last_mile,
          cs.supports_last_mile AS cs_last_mile
        FROM carrier_locality_coverage cov
        JOIN carrier_services cs ON cs.id = cov.carrier_service_id
        WHERE cov.locality_id = ?
          AND cov.active = 1
          AND cs.status = 'active'
          AND cs.evidence_ref IS NOT NULL
          AND cs.tariff_rate_minor > 0 AND ${currentCoverageReview("cov", "cs")}${modeClause}
        ORDER BY cs.priority ASC, cs.eta_min_days ASC, cs.id ASC`,
      )
      .bind(...binds)
      .all<{
        carrier_service_id: string;
        carrier_version: number;
        provider_code: string;
        provider_name: string;
        service_mode: ServiceMode;
        priority: number;
        billing_basis: BillingBasis;
        tariff_rate_minor: number;
        tariff_currency: TariffCurrency;
        min_charge_minor: number;
        eta_min_days: number;
        eta_max_days: number;
        free_storage_days: number | null;
        paid_storage_days: number | null;
        evidence_ref: string;
        pickup_point_name: string;
        pickup_point_address: string;
        cov_last_mile: number;
        cs_last_mile: number;
      }>()
  ).results;

  if (rows.length === 0) {
    return {
      status: "unavailable",
      locality_id: query.localityId,
      reason: "no_eligible_route",
      requiresSelector: false,
      routes: [],
    };
  }

  const routes: EligibleRoute[] = rows.map((r) => ({
    carrier_service_id: r.carrier_service_id,
    carrier_version: r.carrier_version,
    provider_code: r.provider_code,
    provider_name: r.provider_name,
    service_mode: r.service_mode,
    priority: r.priority,
    billing_basis: r.billing_basis,
    tariff_rate_minor: r.tariff_rate_minor,
    tariff_currency: r.tariff_currency,
    min_charge_minor: r.min_charge_minor,
    eta_min_days: r.eta_min_days,
    eta_max_days: r.eta_max_days,
    locality_id: locality.id,
    locality_name_tj: locality.name_tj,
    locality_name_ru: locality.name_ru,
    pickup_point_name: r.pickup_point_name,
    pickup_point_address: r.pickup_point_address,
    supports_last_mile: r.cov_last_mile === 1 && r.cs_last_mile === 1,
    free_storage_days: r.free_storage_days,
    paid_storage_days: r.paid_storage_days,
    evidence_ref: r.evidence_ref,
  }));

  const defaultRoute = routes[0];
  if (defaultRoute === undefined) {
    return {
      status: "unavailable",
      locality_id: query.localityId,
      reason: "no_eligible_route",
      requiresSelector: false,
      routes: [],
    };
  }

  return {
    status: "available",
    locality_id: locality.id,
    requiresSelector: routes.length > 1,
    defaultRoute,
    routes,
  };
}
