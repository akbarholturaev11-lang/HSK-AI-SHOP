// Step 11.2. A04.2 Cargo batch & parcel evidence, custody/quantity tracking,
// kit completeness, and verified tracking vs schematic ETA (S09.03a, S09.03b, S07.01a).
import { customerNoticeSource } from "../notifications/sources";
import { digestToken } from "../auth/credentials";
import { isOwner } from "../auth/owner-guard";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate, storedResult } from "../operations";

export type TransportMode = "land" | "air";
export type BatchStatus = "booked" | "accepted" | "dispatched" | "arrived" | "released";
export type CustodyState =
  | "booked"
  | "carrier_accepted"
  | "in_transit"
  | "arrived_unreleased"
  | "released_to_warehouse"
  | "held_disputed";

export type ParcelMilestoneKind =
  | "carrier_acceptance"
  | "dispatch"
  | "tracking_update"
  | "arrival"
  | "release"
  | "hold_dispute";

export interface CargoBatchRow {
  id: string;
  carrier_id: string;
  batch_code: string;
  destination_locality_id: string;
  transport_mode: TransportMode;
  tracking_code: string | null;
  status: BatchStatus;
  booked_at: string;
  accepted_at: string | null;
  dispatched_at: string | null;
  arrived_at: string | null;
  released_at: string | null;
  tracking_updated_at: string | null;
  eta_at: string | null;
  estimate_frozen: number;
  billable_cost_minor: number;
  billable_currency: string;
  evidence_ref: string | null;
  actor_ref: string;
  revision: number;
}

export interface CargoParcelRow {
  id: string;
  batch_id: string;
  order_ref: string;
  item_ref: string;
  component_code: string;
  required_qty: number;
  affected_qty: number;
  parcel_code: string;
  tracking_code: string | null;
  custody_state: CustodyState;
  booked_at: string;
  accepted_at: string | null;
  dispatched_at: string | null;
  arrived_at: string | null;
  released_at: string | null;
  tracking_updated_at: string | null;
  eta_at: string | null;
  estimate_frozen: number;
  attributable_cost_minor: number;
  cost_currency: string;
  evidence_ref: string | null;
  actor_ref: string;
  revision: number;
}

export interface TrackingDisplay {
  verifiedStage: CustodyState;
  isBookedOnly: boolean;
  isAccepted: boolean;
  isDispatched: boolean;
  isArrived: boolean;
  isReleased: boolean;
  schematic: {
    isSchematic: true;
    isGps: false;
    etaAt: string | null;
    progressPct: number;
    frozen: boolean;
    indeterminate: boolean;
    uncertaintyReason: string | null;
  };
}

export interface ComponentCompleteness {
  componentCode: string;
  requiredQty: number;
  bookedQty: number;
  arrivedQty: number;
  releasedQty: number;
  disputedQty: number;
  outstandingQty: number;
  attributableCostMinor: number;
  complete: boolean;
}

export interface OrderKitStatus {
  orderRef: string;
  itemRef: string;
  kitStatus: "pending" | "arrived_pending_release" | "ready_for_handover" | "held_disputed";
  kitReadyAndSellable: boolean;
  allComponentsArrived: boolean;
  totalAttributableCostMinor: number;
  components: ComponentCompleteness[];
  parcels: Array<{ parcel: CargoParcelRow; tracking: TrackingDisplay }>;
}

function isOpsActor(principal: Principal): boolean {
  return principal.kind === "owner" || principal.kind === "agent";
}

function isValidIso(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0 && !Number.isNaN(Date.parse(value));
}

export function computeTrackingDisplay(
  parcel: Pick<
    CargoParcelRow,
    | "custody_state"
    | "booked_at"
    | "accepted_at"
    | "dispatched_at"
    | "arrived_at"
    | "released_at"
    | "eta_at"
    | "estimate_frozen"
  >,
  nowIso: string,
): TrackingDisplay {
  const isAccepted = parcel.accepted_at !== null;
  const isDispatched = parcel.dispatched_at !== null;
  const isArrived = parcel.arrived_at !== null;
  const isReleased = parcel.released_at !== null;
  const isBookedOnly = !isAccepted && !isDispatched && !isArrived && !isReleased;

  const nowMs = Date.parse(nowIso);
  const startMs = Date.parse(parcel.dispatched_at ?? parcel.accepted_at ?? parcel.booked_at);
  const etaMs = parcel.eta_at !== null ? Date.parse(parcel.eta_at) : Number.NaN;

  let frozen = parcel.estimate_frozen === 1 || parcel.custody_state === "held_disputed";
  let indeterminate = false;
  let uncertaintyReason: string | null = null;
  let progressPct: number;

  if (isReleased) {
    progressPct = 100;
  } else if (isArrived) {
    progressPct = 98;
  } else if (Number.isNaN(etaMs)) {
    indeterminate = true;
    uncertaintyReason = "missing_eta_or_evidence";
    progressPct = isDispatched ? 50 : isAccepted ? 20 : 5;
  } else if (!Number.isNaN(startMs) && etaMs <= startMs) {
    frozen = true;
    indeterminate = true;
    uncertaintyReason = "eta_contradicts_milestone";
    progressPct = isDispatched ? 50 : 15;
  } else if (!Number.isNaN(nowMs) && nowMs >= etaMs) {
    frozen = true;
    indeterminate = true;
    uncertaintyReason = "eta_passed_without_verified_arrival";
    progressPct = 95;
  } else if (!Number.isNaN(nowMs) && !Number.isNaN(startMs) && etaMs > startMs) {
    const raw = Math.round(((nowMs - startMs) / (etaMs - startMs)) * 95);
    progressPct = Math.max(5, Math.min(95, raw));
  } else {
    progressPct = isDispatched ? 40 : isAccepted ? 15 : 5;
  }

  return {
    verifiedStage: parcel.custody_state,
    isBookedOnly,
    isAccepted,
    isDispatched,
    isArrived,
    isReleased,
    schematic: {
      isSchematic: true,
      isGps: false,
      etaAt: parcel.eta_at,
      progressPct,
      frozen,
      indeterminate,
      uncertaintyReason,
    },
  };
}

export interface CreateCargoBatchInput {
  key: string;
  carrierId: string;
  batchCode: string;
  destinationLocalityId: string;
  transportMode: TransportMode;
  trackingCode?: string;
  bookedAt: string;
  etaAt?: string;
  billableCostMinor?: number;
  billableCurrency?: string;
  evidenceRef?: string;
}

export type CreateCargoBatchResult =
  | { outcome: "applied" | "replayed"; batchId: string; status: "booked" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

export async function createCargoBatch(
  db: D1Database,
  principal: Principal,
  input: CreateCargoBatchInput,
): Promise<CreateCargoBatchResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (input.batchCode.trim().length < 2 || !isValidIso(input.bookedAt)) {
    return { outcome: "invalid", reason: "missing_batch_code_or_booked_at" };
  }
  const cost = input.billableCostMinor ?? 0;
  if (!Number.isSafeInteger(cost) || cost < 0) {
    return { outcome: "invalid", reason: "invalid_billable_cost" };
  }

  const batchId = `cb_${(await digestToken(`cb:${input.batchCode.trim()}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify(["logistics.batch_create", input]));

  const res = await runCreate(db, {
    table: "cargo_batches",
    id: batchId,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.batch_create",
      payloadHash,
    },
    values: {
      carrier_id: input.carrierId,
      batch_code: input.batchCode.trim(),
      destination_locality_id: input.destinationLocalityId.trim(),
      transport_mode: input.transportMode,
      tracking_code: input.trackingCode?.trim() ?? null,
      status: "booked",
      booked_at: input.bookedAt,
      accepted_at: null,
      dispatched_at: null,
      arrived_at: null,
      released_at: null,
      tracking_updated_at: null,
      eta_at: input.etaAt ?? null,
      estimate_frozen: 0,
      billable_cost_minor: cost,
      billable_currency: (input.billableCurrency ?? "TJS").trim().toUpperCase(),
      evidence_ref: input.evidenceRef?.trim() ?? null,
      actor_ref: principal.ref,
    },
    audit: { mode: input.transportMode },
    result: { batchId, status: "booked" },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { batchId: string; status: "booked" });
    return { outcome: res.outcome, batchId: prev?.batchId ?? batchId, status: "booked" };
  }
  return { outcome: res.outcome };
}

export interface DefineKitComponentsInput {
  orderRef: string;
  itemRef: string;
  components: Array<{ componentCode: string; requiredQty: number }>;
}

export async function defineKitComponents(
  db: D1Database,
  principal: Principal,
  input: DefineKitComponentsInput,
): Promise<{ outcome: "applied" } | { outcome: "forbidden" } | { outcome: "invalid"; reason: string }> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (input.components.length === 0) return { outcome: "invalid", reason: "empty_components" };

  for (const c of input.components) {
    if (c.componentCode.trim().length === 0 || !Number.isSafeInteger(c.requiredQty) || c.requiredQty <= 0) {
      return { outcome: "invalid", reason: "invalid_component_qty" };
    }
    const id = `kr_${(await digestToken(`kr:${input.orderRef}:${input.itemRef}:${c.componentCode.trim()}`)).slice(0, 22)}`;
    await db
      .prepare(
        `INSERT INTO order_kit_requirements (id, order_ref, item_ref, component_code, required_qty)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(order_ref, item_ref, component_code) DO UPDATE SET required_qty = excluded.required_qty`,
      )
      .bind(id, input.orderRef.trim(), input.itemRef.trim(), c.componentCode.trim(), c.requiredQty)
      .run();
  }
  return { outcome: "applied" };
}

export interface AttachParcelInput {
  key: string;
  batchId: string;
  orderRef: string;
  itemRef: string;
  componentCode?: string;
  requiredQty: number;
  affectedQty: number;
  parcelCode: string;
  trackingCode?: string;
  bookedAt: string;
  etaAt?: string;
  attributableCostMinor?: number;
  costCurrency?: string;
  evidenceRef?: string;
}

export type AttachParcelResult =
  | { outcome: "applied" | "replayed"; parcelId: string; custodyState: "booked"; revision: number }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

export async function attachParcelToBatch(
  db: D1Database,
  principal: Principal,
  input: AttachParcelInput,
): Promise<AttachParcelResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (
    input.parcelCode.trim().length < 2 ||
    !Number.isSafeInteger(input.requiredQty) ||
    input.requiredQty <= 0 ||
    !Number.isSafeInteger(input.affectedQty) ||
    input.affectedQty <= 0 ||
    !isValidIso(input.bookedAt)
  ) {
    return { outcome: "invalid", reason: "invalid_parcel_fields" };
  }
  const cost = input.attributableCostMinor ?? 0;
  if (!Number.isSafeInteger(cost) || cost < 0) {
    return { outcome: "invalid", reason: "invalid_attributable_cost" };
  }

  const batch = await db
    .prepare("SELECT id, eta_at FROM cargo_batches WHERE id = ?")
    .bind(input.batchId)
    .first<{ id: string; eta_at: string | null }>();
  if (batch === null) return { outcome: "not_found" };

  const comp = (input.componentCode ?? "main").trim();
  const parcelId = `cp_${(await digestToken(`cp:${input.batchId}:${input.parcelCode.trim()}:${input.orderRef}:${input.itemRef}:${comp}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify(["logistics.parcel_attach", input]));

  const res = await runCreate(db, {
    table: "cargo_parcels",
    id: parcelId,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.parcel_attach",
      payloadHash,
    },
    values: {
      batch_id: input.batchId,
      order_ref: input.orderRef.trim(),
      item_ref: input.itemRef.trim(),
      component_code: comp,
      required_qty: input.requiredQty,
      affected_qty: input.affectedQty,
      parcel_code: input.parcelCode.trim(),
      tracking_code: input.trackingCode?.trim() ?? null,
      custody_state: "booked",
      booked_at: input.bookedAt,
      accepted_at: null,
      dispatched_at: null,
      arrived_at: null,
      released_at: null,
      tracking_updated_at: null,
      eta_at: input.etaAt ?? batch.eta_at ?? null,
      estimate_frozen: 0,
      attributable_cost_minor: cost,
      cost_currency: (input.costCurrency ?? "TJS").trim().toUpperCase(),
      evidence_ref: input.evidenceRef?.trim() ?? null,
      actor_ref: principal.ref,
    },
    audit: { affected_qty: input.affectedQty, cost_minor: cost },
    result: { parcelId, custodyState: "booked", revision: 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { parcelId: string; custodyState: "booked"; revision: number });
    return {
      outcome: res.outcome,
      parcelId: prev?.parcelId ?? parcelId,
      custodyState: "booked",
      revision: prev?.revision ?? 1,
    };
  }
  return { outcome: res.outcome };
}

export interface RecordParcelMilestoneInput {
  key: string;
  parcelId: string;
  expectedRevision: number;
  kind: ParcelMilestoneKind;
  occurredAt: string;
  evidenceRef?: string;
  trackingCode?: string;
  revisedEtaAt?: string;
  freezeEstimate?: boolean;
  verifiedTrackingProof?: string;
  verifiedTrackingBatch?: string;
  serverRecordedTracking?: boolean;
}

export type RecordParcelMilestoneResult =
  | { outcome: "applied" | "replayed"; parcelId: string; custodyState: CustodyState; revision: number }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

export async function recordParcelMilestone(
  db: D1Database,
  principal: Principal,
  input: RecordParcelMilestoneInput,
): Promise<RecordParcelMilestoneResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.occurredAt)) {
    return { outcome: "invalid", reason: "invalid_occurred_at" };
  }

  const parcel = await db
    .prepare("SELECT * FROM cargo_parcels WHERE id = ?")
    .bind(input.parcelId)
    .first<CargoParcelRow & { updated_at: string }>();
  if (parcel === null) return { outcome: "not_found" };

  if (input.verifiedTrackingProof !== undefined &&
      (input.kind !== "tracking_update" || !isOwner(principal) ||
        input.verifiedTrackingProof !== parcel.evidence_ref || input.verifiedTrackingBatch !== parcel.batch_id ||
        input.evidenceRef !== undefined || input.revisedEtaAt !== undefined || input.freezeEstimate !== undefined)) {
    return { outcome: "conflict" };
  }

  const recordedAt = new Date().toISOString();
  const set: Record<string, string | number | null> = {
    actor_ref: principal.ref,
    updated_at: input.verifiedTrackingProof === undefined ? input.occurredAt
      : recordedAt < parcel.updated_at ? parcel.updated_at : recordedAt,
  };
  let nextState: CustodyState = parcel.custody_state;

  if (input.trackingCode !== undefined && input.trackingCode.trim().length > 0) {
    set.tracking_code = input.trackingCode.trim();
  }
  if (input.evidenceRef !== undefined && input.evidenceRef.trim().length > 0) {
    set.evidence_ref = input.evidenceRef.trim();
  }

  switch (input.kind) {
    case "carrier_acceptance": {
      if (!input.evidenceRef?.trim() && !input.trackingCode?.trim() && !parcel.tracking_code) {
        return { outcome: "invalid", reason: "acceptance_requires_evidence_or_tracking" };
      }
      set.accepted_at = input.occurredAt;
      nextState = "carrier_accepted";
      set.custody_state = nextState;
      break;
    }
    case "dispatch": {
      set.dispatched_at = input.occurredAt;
      if (parcel.accepted_at === null) {
        set.accepted_at = input.occurredAt;
      }
      nextState = "in_transit";
      set.custody_state = nextState;
      break;
    }
    case "tracking_update": {
      set.tracking_updated_at = input.occurredAt;
      if (input.revisedEtaAt !== undefined) {
        if (!isValidIso(input.revisedEtaAt)) {
          return { outcome: "invalid", reason: "invalid_revised_eta" };
        }
        set.eta_at = input.revisedEtaAt;
      }
      if (input.freezeEstimate !== undefined) {
        set.estimate_frozen = input.freezeEstimate ? 1 : 0;
      }
      break;
    }
    case "arrival": {
      if (!input.evidenceRef?.trim() && !parcel.evidence_ref) {
        return { outcome: "invalid", reason: "arrival_requires_carrier_evidence" };
      }
      set.arrived_at = input.occurredAt;
      nextState = "arrived_unreleased";
      set.custody_state = nextState;
      set.estimate_frozen = 0;
      break;
    }
    case "release": {
      if (parcel.arrived_at === null) {
        return { outcome: "invalid", reason: "release_requires_verified_arrival" };
      }
      set.released_at = input.occurredAt;
      nextState = "released_to_warehouse";
      set.custody_state = nextState;
      break;
    }
    case "hold_dispute": {
      nextState = "held_disputed";
      set.custody_state = nextState;
      set.estimate_frozen = 1;
      break;
    }
  }

  // Do not equate booking or a standalone ETA estimate with a physical dispatch.
  const carrierEvidence = Boolean(input.evidenceRef?.trim() || input.trackingCode?.trim() || parcel.evidence_ref || parcel.tracking_code);
  const notice = !carrierEvidence ? null :
    input.kind === "dispatch" && parcel.dispatched_at === null ? customerNoticeSource("parcel_dispatched") :
    input.kind === "tracking_update" && parcel.dispatched_at !== null && parcel.eta_at && input.revisedEtaAt &&
        Date.parse(input.revisedEtaAt) > Date.parse(parcel.eta_at)
      ? customerNoticeSource("delivery_delayed") : null;

  // An automatically generated server timestamp is not part of the caller's
  // request. Keep one idempotency receipt across lost-response retries.
  const operationBody = input.verifiedTrackingProof && input.serverRecordedTracking
    ? { ...input, occurredAt: null } : input;
  const payloadHash = await digestToken(JSON.stringify(["logistics.parcel_event", operationBody]));
  const res = await runUpdate(db, {
    table: "cargo_parcels",
    id: parcel.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.parcel_event",
      payloadHash,
    },
    ...(input.verifiedTrackingProof === undefined ? {} : {
      conditions: [
        { column: "evidence_ref", op: "=" as const, value: input.verifiedTrackingProof },
        { column: "batch_id", op: "=" as const, value: parcel.batch_id },
        // Never apply an older carrier observation over a newer one, even
        // with a current revision. runUpdate resolves exact replay first.
        ...(parcel.tracking_updated_at === null
          ? [{ column: "tracking_updated_at", op: "is_null" as const }]
          : [{ column: "tracking_updated_at", op: "<=" as const, value: input.occurredAt }]),
      ],
      requireExisting: [{ table: "evidence_objects", where: [
        { column: "id", op: "=" as const, value: input.verifiedTrackingProof },
        { column: "kind", op: "=" as const, value: "delivery_proof" },
        { column: "owner_kind", op: "=" as const, value: "owner" },
        { column: "owner_ref", op: "=" as const, value: principal.ref },
      ] }],
      requireAbsent: [{ table: "recovery_quarantine", where: [
        { column: "state", op: "=" as const, value: "OPEN" },
        { column: "ref_type", op: "=" as const, value: "evidence" },
        { column: "ref_id", op: "=" as const, value: input.verifiedTrackingProof },
      ] }],
    }),
    set,
    ...(notice ? { events: [notice] } : {}),
    audit: { kind: input.kind, custody_state: nextState },
    result: { parcelId: parcel.id, custodyState: nextState, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { parcelId: string; custodyState: CustodyState; revision: number },
    );
    return {
      outcome: res.outcome,
      parcelId: prev?.parcelId ?? parcel.id,
      custodyState: prev?.custodyState ?? nextState,
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  return { outcome: res.outcome };
}

export async function getOrderKitStatus(
  db: D1Database,
  orderRef: string,
  itemRef: string,
  nowIso: string,
): Promise<OrderKitStatus> {
  const reqRes = await db
    .prepare(
      "SELECT component_code, required_qty FROM order_kit_requirements WHERE order_ref = ? AND item_ref = ? ORDER BY component_code ASC",
    )
    .bind(orderRef, itemRef)
    .all<{ component_code: string; required_qty: number }>();

  const parcelRes = await db
    .prepare(
      "SELECT * FROM cargo_parcels WHERE order_ref = ? AND item_ref = ? ORDER BY component_code ASC, created_at ASC, id ASC",
    )
    .bind(orderRef, itemRef)
    .all<CargoParcelRow>();

  const requiredMap = new Map<string, number>();
  for (const r of reqRes.results) {
    requiredMap.set(r.component_code, r.required_qty);
  }
  for (const p of parcelRes.results) {
    if (!requiredMap.has(p.component_code)) {
      requiredMap.set(p.component_code, p.required_qty);
    }
  }

  const agg = new Map<
    string,
    { booked: number; arrived: number; released: number; disputed: number; cost: number }
  >();
  for (const comp of requiredMap.keys()) {
    agg.set(comp, { booked: 0, arrived: 0, released: 0, disputed: 0, cost: 0 });
  }

  let totalCost = 0;
  let anyDisputed = false;

  for (const p of parcelRes.results) {
    const entry = agg.get(p.component_code) ?? { booked: 0, arrived: 0, released: 0, disputed: 0, cost: 0 };
    entry.booked += p.affected_qty;
    entry.cost += p.attributable_cost_minor;
    totalCost += p.attributable_cost_minor;
    if (p.custody_state === "held_disputed") {
      entry.disputed += p.affected_qty;
      anyDisputed = true;
    } else if (p.custody_state === "released_to_warehouse") {
      entry.arrived += p.affected_qty;
      entry.released += p.affected_qty;
    } else if (p.custody_state === "arrived_unreleased") {
      entry.arrived += p.affected_qty;
    }
    agg.set(p.component_code, entry);
  }

  const components: ComponentCompleteness[] = [];
  let allArrived = requiredMap.size > 0;
  let allReleased = requiredMap.size > 0;

  for (const [componentCode, requiredQty] of requiredMap.entries()) {
    const a = agg.get(componentCode) ?? { booked: 0, arrived: 0, released: 0, disputed: 0, cost: 0 };
    const outstandingQty = Math.max(0, requiredQty - a.released);
    const complete = a.released >= requiredQty && a.disputed === 0;
    if (a.arrived < requiredQty) allArrived = false;
    if (!complete) allReleased = false;
    components.push({
      componentCode,
      requiredQty,
      bookedQty: a.booked,
      arrivedQty: a.arrived,
      releasedQty: a.released,
      disputedQty: a.disputed,
      outstandingQty,
      attributableCostMinor: a.cost,
      complete,
    });
  }

  const kitStatus: OrderKitStatus["kitStatus"] = anyDisputed
    ? "held_disputed"
    : allReleased
      ? "ready_for_handover"
      : allArrived
        ? "arrived_pending_release"
        : "pending";

  return {
    orderRef,
    itemRef,
    kitStatus,
    kitReadyAndSellable: kitStatus === "ready_for_handover",
    allComponentsArrived: allArrived,
    totalAttributableCostMinor: totalCost,
    components,
    parcels: parcelRes.results.map((parcel) => ({
      parcel,
      tracking: computeTrackingDisplay(parcel, nowIso),
    })),
  };
}
