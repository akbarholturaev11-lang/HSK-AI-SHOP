// Step 13.1. Shop-owned stock lots by SKU, location and custody, atomic FIFO reserve/consume,
// shared idempotent movement paths, and A02.4 stock position summary (S09.04a, S09.04b).
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate } from "../operations";
import { journalEntry, priorCreate } from "../db";
import { loadEvidence } from "../evidence/store";

export const reviewedStockLotEligible=(id:"stock_lots.id"|"l.id")=>`(
  NOT EXISTS (SELECT 1 FROM reviewed_owner_stock_intakes newlot WHERE newlot.lot_id=${id})
  OR EXISTS (SELECT 1 FROM trusted_reviewed_stock_lots trusted WHERE trusted.lot_id=${id})
)`;

export type StockLocation =
  | "dushanbe_warehouse"
  | "china_warehouse"
  | "in_transit"
  | "laklak_warehouse";

export type StockOwnershipKind = "shop_owned" | "principal_owned";

export type StockCustodyState =
  | "sellable"
  | "reserved"
  | "inbound"
  | "damaged"
  | "disputed_frozen";

export type StockSourcePath = "automatic" | "manual_owner" | "a02_4";

export interface StockLotRow {
  id: string;
  sku: string;
  location: StockLocation;
  ownership_kind: StockOwnershipKind;
  custody_state: StockCustodyState;
  title_verified: number;
  buyout_confirmed: number;
  qty_initial: number;
  qty_available: number;
  qty_reserved: number;
  qty_consumed: number;
  unit_cost_minor: number;
  currency: string;
  intake_at: string;
  evidence_ref: string;
  actor_ref: string;
  revision: number;
  last_operation_key: string;
}

export interface StockMovementRow {
  id: string;
  movement_key: string;
  lot_id: string;
  sku: string;
  kind: "intake" | "reserve" | "release_reserve" | "consume" | "return_restore" | "freeze";
  qty: number;
  unit_cost_minor: number;
  total_cost_minor: number;
  source_path: StockSourcePath;
  reference_id: string;
  actor_ref: string;
  occurred_at: string;
}

function isValidIso(s: string): boolean {
  return !Number.isNaN(Date.parse(s));
}

export interface PostStockLotInput {
  key: string;
  sku: string;
  location: StockLocation;
  ownershipKind: StockOwnershipKind;
  custodyState: StockCustodyState;
  titleVerified: boolean;
  /** Required true for buyout B lots (defaults to true for standard Shop purchases). */
  buyoutConfirmed?: boolean;
  qty: number;
  unitCostMinor: number;
  currency?: string;
  intakeAt: string;
  evidenceRef: string;
  ownerCustodyProof?: string;
}

export type PostStockLotResult =
  | { outcome: "applied" | "replayed"; lot: StockLotRow }
  | { outcome: "duplicate_evidence"; existingLotId: string }
  | { outcome: "forbidden" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Posts an evidenced Shop-owned stock lot.
 * - Excludes principal-owned goods, missing verified title, and unconfirmed buyout B.
 * - Duplicate evidenceRef posts ONCE (shared idempotency across automatic/manual paths).
 */
export async function postStockLot(
  db: D1Database,
  principal: Principal,
  input: PostStockLotInput,
): Promise<PostStockLotResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (input.ownershipKind !== "shop_owned") {
    return { outcome: "blocked", reason: "principal_owned_excluded_from_shop_stock" };
  }
  if (!input.titleVerified) {
    return { outcome: "blocked", reason: "missing_verified_title" };
  }
  if (input.buyoutConfirmed === false) {
    return { outcome: "blocked", reason: "unconfirmed_buyout_b" };
  }

  const sku = input.sku.trim();
  const evidenceRef = input.evidenceRef.trim();
  if (
    sku.length < 1 ||
    evidenceRef.length < 3 ||
    !Number.isSafeInteger(input.qty) ||
    input.qty <= 0 ||
    !Number.isSafeInteger(input.unitCostMinor) ||
    input.unitCostMinor < 0 ||
    !isValidIso(input.intakeAt)
  ) {
    return { outcome: "invalid", reason: "invalid_stock_lot_fields" };
  }

  const proof=input.ownerCustodyProof;
  const lotId = `lot_${(await digestToken(`lot:${sku}:${evidenceRef}`)).slice(0, 20)}`;
  const payloadHash = await digestToken(JSON.stringify(["stock.lot_post", input]));
  const operation={key:input.key,actor:principal.ref,action:"stock.lot_post",payloadHash};
  if(proof){
    if(principal.via==="bridge"||principal.credentialId===null)return {outcome:"forbidden"};
    const past=await priorCreate(db,"stock_lots",operation);
    if(past?.outcome==="key_reused")return past;
    if(past?.outcome==="replayed"){
      const lot=await db.prepare("SELECT * FROM stock_lots WHERE id=?").bind(past.id).first<StockLotRow>();
      return lot?{outcome:"replayed",lot}:{outcome:"conflict"};
    }
    const [title,custody]=await Promise.all([loadEvidence(db,evidenceRef),loadEvidence(db,proof)]);
    if(title?.kind!=="supplier_document"||custody?.kind!=="delivery_proof"||title.owner_kind!=="owner"||custody.owner_kind!=="owner"||
      title.owner_ref!==principal.ref||custody.owner_ref!==principal.ref||title.id===custody.id||input.location!=="dushanbe_warehouse"||
      input.custodyState!=="sellable"||Date.parse(input.intakeAt)>Date.now()||!Number.isSafeInteger(input.qty*input.unitCostMinor)){
      return {outcome:"blocked",reason:"exact_title_and_warehouse_evidence_required"};
    }
  }
  const dup = await db
    .prepare("SELECT id FROM stock_lots WHERE evidence_ref = ?")
    .bind(evidenceRef)
    .first<{ id: string }>();
  if (dup !== null) {
    return { outcome: "duplicate_evidence", existingLotId: dup.id };
  }

  const res = await runCreate(db, {
    table: "stock_lots",
    id: lotId,
    resourceType: "stock",
    credentialId: principal.credentialId,
    operation,
    values: {
      sku,
      location: input.location,
      ownership_kind: "shop_owned",
      custody_state: input.custodyState,
      title_verified: 1,
      buyout_confirmed: 1,
      qty_initial: input.qty,
      qty_available: input.custodyState === "sellable" ? input.qty : 0,
      qty_reserved: 0,
      qty_consumed: 0,
      unit_cost_minor: input.unitCostMinor,
      currency: input.currency?.trim() || "TJS",
      intake_at: input.intakeAt,
      evidence_ref: evidenceRef,
      actor_ref: principal.ref,
    },
    ...(proof?{rows:[
      {table:"stock_movements",values:{id:`stm_${crypto.randomUUID().replace(/-/g,"")}`,movement_key:`intake-${lotId}`,lot_id:lotId,sku,
        kind:"intake",qty:input.qty,unit_cost_minor:input.unitCostMinor,total_cost_minor:input.qty*input.unitCostMinor,
        source_path:"a02_4",reference_id:lotId,actor_ref:principal.ref,occurred_at:input.intakeAt}},
      {table:"reviewed_owner_stock_intakes",values:{lot_id:lotId,movement_key:`intake-${lotId}`,title_evidence_ref:evidenceRef,
        custody_evidence_ref:proof,recorded_by:principal.ref}},
    ]}:{}),
    audit: {
      qty: input.qty,
      unit_cost_minor: input.unitCostMinor,
      custody: input.custodyState,
    },
    result: { lotId },
  }).catch((e:unknown)=>{
    if(proof&&e instanceof Error&&/reviewed_owner_stock_intake_exact|UNIQUE constraint failed: (reviewed_owner_stock_intakes|stock_lots)/.test(e.message)){
      return {outcome:"conflict"} as const;
    }
    throw e;
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const lot = await db
      .prepare("SELECT * FROM stock_lots WHERE id = ?")
      .bind(lotId)
      .first<StockLotRow>();
    if (lot === null) return { outcome: "conflict" };
    return { outcome: res.outcome, lot };
  }
  return { outcome: res.outcome };
}

export interface FifoAllocationLine {
  lotId: string;
  qty: number;
  unitCostMinor: number;
  lineCostMinor: number;
  intakeAt: string;
}

export interface FifoMovementInput {
  movementKey: string;
  sku: string;
  qty: number;
  mode: "reserve" | "consume";
  sourcePath: StockSourcePath;
  referenceId: string;
  occurredAt: string;
  location?: StockLocation;
}

export type FifoMovementResult =
  | {
      outcome: "applied" | "replayed";
      movementKey: string;
      mode: "reserve" | "consume";
      sku: string;
      qty: number;
      totalCostMinor: number;
      allocations: FifoAllocationLine[];
    }
  | { outcome: "forbidden" }
  | { outcome: "insufficient_stock"; availableQty: number }
  | { outcome: "invalid"; reason: string };

/**
 * Atomically reserves or consumes eligible Shop-owned sellable units using
 * deterministic FIFO (intake_at ASC, id ASC) at `occurredAt`.
 * - Excludes future-dated, damaged, frozen, unverified-title, unconfirmed-B, and principal-owned lots.
 * - Shared idempotency by `movementKey` across automatic & manual paths (no double movement).
 * - Two concurrent attempts against the last unit yield exactly ONE movement (no negative stock).
 */
export async function allocateStockFifo(
  db: D1Database,
  principal: Principal,
  input: FifoMovementInput,
): Promise<FifoMovementResult> {
  if (principal.kind !== "owner" && principal.kind !== "agent") {
    return { outcome: "forbidden" };
  }

  const movementKey = input.movementKey.trim();
  const sku = input.sku.trim();
  if (
    movementKey.length < 3 ||
    sku.length < 1 ||
    !Number.isSafeInteger(input.qty) ||
    input.qty <= 0 ||
    !isValidIso(input.occurredAt)
  ) {
    return { outcome: "invalid", reason: "invalid_fifo_movement_input" };
  }

  // Idempotent replay check: same movementKey (e.g., automatic + manual correction) posts ONCE
  const existing = await db
    .prepare("SELECT * FROM stock_movements WHERE movement_key LIKE ? ORDER BY id ASC")
    .bind(`${movementKey}:%`)
    .all<StockMovementRow>();
  if (existing.results.length > 0) {
    const allocations: FifoAllocationLine[] = existing.results.map((r) => ({
      lotId: r.lot_id,
      qty: r.qty,
      unitCostMinor: r.unit_cost_minor,
      lineCostMinor: r.total_cost_minor,
      intakeAt: r.occurred_at,
    }));
    const totalCostMinor = allocations.reduce((acc, a) => acc + a.lineCostMinor, 0);
    return {
      outcome: "replayed",
      movementKey,
      mode: input.mode,
      sku,
      qty: allocations.reduce((acc, a) => acc + a.qty, 0),
      totalCostMinor,
      allocations,
    };
  }

  const sql = input.location
    ? `SELECT * FROM stock_lots
       WHERE sku = ? AND location = ? AND ownership_kind = 'shop_owned'
         AND custody_state = 'sellable' AND title_verified = 1 AND buyout_confirmed = 1
         AND qty_available > 0 AND intake_at <= ? AND ${reviewedStockLotEligible("stock_lots.id")}
       ORDER BY intake_at ASC, id ASC`
    : `SELECT * FROM stock_lots
       WHERE sku = ? AND ownership_kind = 'shop_owned'
         AND custody_state = 'sellable' AND title_verified = 1 AND buyout_confirmed = 1
         AND qty_available > 0 AND intake_at <= ? AND ${reviewedStockLotEligible("stock_lots.id")}
       ORDER BY intake_at ASC, id ASC`;

  const lotsRes = input.location
    ? await db.prepare(sql).bind(sku, input.location, input.occurredAt).all<StockLotRow>()
    : await db.prepare(sql).bind(sku, input.occurredAt).all<StockLotRow>();

  const totalAvailable = lotsRes.results.reduce((sum, l) => sum + l.qty_available, 0);
  if (totalAvailable < input.qty) {
    return { outcome: "insufficient_stock", availableQty: totalAvailable };
  }

  // Plan FIFO slices
  let remaining = input.qty;
  const plan: Array<{ lot: StockLotRow; take: number }> = [];
  for (const lot of lotsRes.results) {
    if (remaining <= 0) break;
    const take = Math.min(lot.qty_available, remaining);
    plan.push({ lot, take });
    remaining -= take;
  }

  // Execute conditional atomic updates (guarding qty_available >= take AND revision = lot.revision)
  const applied: Array<{ lot: StockLotRow; take: number; movementId: string }> = [];
  const targetCol = input.mode === "reserve" ? "qty_reserved" : "qty_consumed";

  for (let i = 0; i < plan.length; i++) {
    const step = plan[i];
    if (!step) continue;
    const { lot, take } = step;
    const upd = await db
      .prepare(
        `UPDATE stock_lots
         SET qty_available = qty_available - ?,
             ${targetCol} = ${targetCol} + ?,
             revision = revision + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND qty_available >= ? AND revision = ? AND ${reviewedStockLotEligible("stock_lots.id")}`,
      )
      .bind(take, take, lot.id, take, lot.revision)
      .run();

    if ((upd.meta.changes ?? 0) !== 1) {
      // Roll back any earlier partial slice from this call (concurrent race on last unit)
      for (const prev of applied) {
        await db
          .prepare(
            `UPDATE stock_lots
             SET qty_available = qty_available + ?,
                 ${targetCol} = ${targetCol} - ?,
                 revision = revision + 1
             WHERE id = ?`,
          )
          .bind(prev.take, prev.take, prev.lot.id)
          .run();
        await db.prepare("DELETE FROM stock_movements WHERE id = ?").bind(prev.movementId).run();
      }
      const freshAvail = await db
        .prepare(
          `SELECT COALESCE(SUM(qty_available), 0) AS avail FROM stock_lots
           WHERE sku = ? AND ownership_kind = 'shop_owned' AND custody_state = 'sellable'
             AND title_verified = 1 AND buyout_confirmed = 1 AND intake_at <= ? AND ${reviewedStockLotEligible("stock_lots.id")}`,
        )
        .bind(sku, input.occurredAt)
        .first<{ avail: number }>();
      return { outcome: "insufficient_stock", availableQty: freshAvail?.avail ?? 0 };
    }

    const partKey = `${movementKey}:${i}`;
    const movementId = `smv_${(await digestToken(`smv:${partKey}:${lot.id}`)).slice(0, 20)}`;
    const lineCost = take * lot.unit_cost_minor;
    await db
      .prepare(
        `INSERT INTO stock_movements
          (id, movement_key, lot_id, sku, kind, qty, unit_cost_minor, total_cost_minor, source_path, reference_id, actor_ref, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        movementId,
        partKey,
        lot.id,
        sku,
        input.mode,
        take,
        lot.unit_cost_minor,
        lineCost,
        input.sourcePath,
        input.referenceId,
        principal.ref,
        input.occurredAt,
      )
      .run();
    applied.push({ lot, take, movementId });
  }

  const allocations: FifoAllocationLine[] = applied.map(({ lot, take }) => ({
    lotId: lot.id,
    qty: take,
    unitCostMinor: lot.unit_cost_minor,
    lineCostMinor: take * lot.unit_cost_minor,
    intakeAt: lot.intake_at,
  }));

  return {
    outcome: "applied",
    movementKey,
    mode: input.mode,
    sku,
    qty: input.qty,
    totalCostMinor: allocations.reduce((acc, a) => acc + a.lineCostMinor, 0),
    allocations,
  };
}

/** Freezes a disputed lot so it is excluded from FIFO allocation while preserving history. */
export async function freezeDisputedLot(
  db: D1Database,
  principal: Principal,
  input: { key: string; lotId: string; expectedRevision: number; exactIncident?: {sku:string;proof:string} },
): Promise<
  | { outcome: "applied" | "replayed"; lot: StockLotRow }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" }
> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const incident=input.exactIncident;
  const payloadHash = await digestToken(JSON.stringify(["stock.lot_freeze", input]));
  if(incident){
    if(principal.via==="bridge"||principal.credentialId===null)return {outcome:"forbidden"};
    const prior=await journalEntry(db,input.key);
    if(prior){
      if(prior.action!=="stock.lot_freeze"||prior.actor!==principal.ref||prior.payload_hash!==payloadHash||
        prior.resource_type!=="stock_lots"||prior.resource_id!==input.lotId||prior.expected_revision!==input.expectedRevision)return {outcome:"key_reused"};
      const lot=await db.prepare("SELECT * FROM stock_lots WHERE id=?").bind(input.lotId).first<StockLotRow>();
      return lot?{outcome:"replayed",lot}:{outcome:"not_found"};
    }
    const e=await loadEvidence(db,incident.proof);
    if(e?.kind!=="delivery_proof"||e.owner_kind!=="owner"||e.owner_ref!==principal.ref)return {outcome:"conflict"};
  }
  const row = await db
    .prepare("SELECT * FROM stock_lots WHERE id = ?")
    .bind(input.lotId)
    .first<StockLotRow>();
  if (row === null) return { outcome: "not_found" };

  if(incident&&(row.sku!==incident.sku||row.ownership_kind!=="shop_owned"||row.custody_state!=="sellable"||
    row.qty_available<=0||row.evidence_ref===incident.proof||!Number.isSafeInteger(row.qty_available*row.unit_cost_minor)||
    await db.prepare("SELECT 1 FROM reviewed_owner_stock_intakes WHERE lot_id=? AND custody_evidence_ref=?").bind(row.id,incident.proof).first()))return {outcome:"conflict"};
  const res = await runUpdate(db, {
    table: "stock_lots",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "stock",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "stock.lot_freeze",
      payloadHash,
    },
    set: {
      custody_state: "disputed_frozen",
      actor_ref: principal.ref,
    },
    ...(incident?{
      conditions:[{column:"sku",op:"=" as const,value:incident.sku},{column:"custody_state",op:"=" as const,value:"sellable"},
        {column:"ownership_kind",op:"=" as const,value:"shop_owned"},{column:"qty_available",op:"=" as const,value:row.qty_available}],
      requireExisting:[{table:"evidence_objects",where:[{column:"id",op:"=" as const,value:incident.proof},
        {column:"kind",op:"=" as const,value:"delivery_proof"},{column:"owner_kind",op:"=" as const,value:"owner"},
        {column:"owner_ref",op:"=" as const,value:principal.ref}]}],
      requireAbsent:[{table:"recovery_quarantine",where:[{column:"ref_type",op:"=" as const,value:"evidence"},
        {column:"ref_id",op:"=" as const,value:incident.proof},{column:"state",op:"=" as const,value:"OPEN"}]},
        {table:"reviewed_owner_stock_intakes",where:[{column:"lot_id",op:"=" as const,value:row.id},
          {column:"custody_evidence_ref",op:"=" as const,value:incident.proof}]}],
      rows:[{table:"stock_movements",values:{
        id:`stm_${crypto.randomUUID().replace(/-/g,"")}`,movement_key:`freeze-${row.id}`,lot_id:row.id,sku:row.sku,kind:"freeze",
        qty:row.qty_available,unit_cost_minor:row.unit_cost_minor,total_cost_minor:row.qty_available*row.unit_cost_minor,
        source_path:"a02_4",reference_id:incident.proof,actor_ref:principal.ref,occurred_at:new Date().toISOString(),
      }}],
    }:{}),
    audit: { status: "disputed_frozen" },
    result: { lotId: row.id },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const updated = await db
      .prepare("SELECT * FROM stock_lots WHERE id = ?")
      .bind(row.id)
      .first<StockLotRow>();
    if (updated === null) return { outcome: "not_found" };
    return { outcome: res.outcome, lot: updated };
  }
  return { outcome: res.outcome };
}

export interface A024StockPosition {
  sku: string;
  sellableQty: number;
  reservedQty: number;
  inboundQty: number;
  damagedQty: number;
  disputedFrozenQty: number;
  lots: StockLotRow[];
}

/**
 * Connects A02.4: returns verified Shop-owned stock breakdown by SKU
 * (sellable, reserved, inbound, damaged, disputed_frozen).
 */
export async function getStockPositionForA024(
  db: D1Database,
  sku: string,
): Promise<A024StockPosition> {
  const res = await db
    .prepare(
      `SELECT * FROM stock_lots
       WHERE sku = ? AND ownership_kind = 'shop_owned' AND ${reviewedStockLotEligible("stock_lots.id")}
       ORDER BY intake_at ASC, id ASC`,
    )
    .bind(sku.trim())
    .all<StockLotRow>();

  let sellableQty = 0;
  let reservedQty = 0;
  let inboundQty = 0;
  let damagedQty = 0;
  let disputedFrozenQty = 0;

  for (const lot of res.results) {
    reservedQty += lot.qty_reserved;
    if (lot.custody_state === "sellable" && lot.title_verified === 1 && lot.buyout_confirmed === 1) {
      sellableQty += lot.qty_available;
    } else if (lot.custody_state === "inbound") {
      inboundQty += lot.qty_initial - lot.qty_consumed;
    } else if (lot.custody_state === "damaged") {
      damagedQty += lot.qty_initial - lot.qty_consumed;
    } else if (lot.custody_state === "disputed_frozen") {
      disputedFrozenQty += lot.qty_available;
    }
  }

  return {
    sku: sku.trim(),
    sellableQty,
    reservedQty,
    inboundQty,
    damagedQty,
    disputedFrozenQty,
    lots: res.results,
  };
}
