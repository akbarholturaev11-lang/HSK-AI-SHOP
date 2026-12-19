// Step 13.2. Atomic component-to-kit physical packing with exact cost conservation,
// component version binding for later returns, and potential-vs-physical separation
// (PLAN L501-512, L737; S06.01c).
import type { Principal } from "../auth/policy";
import {
  allocateStockFifo,
  postStockLot,
  type FifoAllocationLine,
  type StockLocation,
  type StockLotRow,
} from "./lots";

export interface KitComponentSpec {
  sku: string;
  qtyPerKit: number;
}

export interface KitRecipeInput {
  kitSku: string;
  componentVersion: number;
  components: KitComponentSpec[];
}

export interface PotentialKitsResult {
  kitSku: string;
  componentVersion: number;
  potentialAssemblyKits: number;
  /** Potential assembly is NEVER physical stock and cannot also be sold. */
  isPhysicalStock: false;
  sellableAsMarketplaceKit: false;
  componentFreeUnits: Record<string, number>;
}

/**
 * Derives potential assembly kits = min floor(free eligible units / required units).
 * Potential kits are NOT physical stock and cannot be sold separately from their components.
 */
export async function computePotentialKits(
  db: D1Database,
  recipe: KitRecipeInput,
  asOfIso: string,
  location?: StockLocation,
): Promise<PotentialKitsResult> {
  const componentFreeUnits: Record<string, number> = {};
  let minKits = recipe.components.length > 0 ? Number.POSITIVE_INFINITY : 0;

  for (const comp of recipe.components) {
    const sku = comp.sku.trim();
    const row = location
      ? await db
          .prepare(
            `SELECT COALESCE(SUM(qty_available), 0) AS free_qty
             FROM stock_lots
             WHERE sku = ? AND location = ? AND ownership_kind = 'shop_owned'
               AND custody_state = 'sellable' AND title_verified = 1 AND buyout_confirmed = 1
               AND intake_at <= ?`,
          )
          .bind(sku, location, asOfIso)
          .first<{ free_qty: number }>()
      : await db
          .prepare(
            `SELECT COALESCE(SUM(qty_available), 0) AS free_qty
             FROM stock_lots
             WHERE sku = ? AND ownership_kind = 'shop_owned'
               AND custody_state = 'sellable' AND title_verified = 1 AND buyout_confirmed = 1
               AND intake_at <= ?`,
          )
          .bind(sku, asOfIso)
          .first<{ free_qty: number }>();

    const free = row?.free_qty ?? 0;
    componentFreeUnits[sku] = free;
    const possible = comp.qtyPerKit > 0 ? Math.floor(free / comp.qtyPerKit) : 0;
    if (possible < minKits) minKits = possible;
  }

  return {
    kitSku: recipe.kitSku.trim(),
    componentVersion: recipe.componentVersion,
    potentialAssemblyKits: Number.isFinite(minKits) ? minKits : 0,
    isPhysicalStock: false,
    sellableAsMarketplaceKit: false,
    componentFreeUnits,
  };
}

export interface PackPhysicalKitsInput {
  key: string;
  packKey: string;
  kitSku: string;
  componentVersion: number;
  kitQty: number;
  location: StockLocation;
  components: KitComponentSpec[];
  occurredAt: string;
  currency?: string;
}

export interface ComponentPackAllocation {
  sku: string;
  qtyConsumed: number;
  totalCostMinor: number;
  allocations: FifoAllocationLine[];
}

export interface KitPackProvenance {
  kitLotId: string;
  kitSku: string;
  componentVersion: number;
  kitQty: number;
  totalComponentCostMinor: number;
  kitUnitCostMinor: number;
  costRemainderMinor: number;
  evidenceRef: string;
  componentAllocations: ComponentPackAllocation[];
  laklakStockMutated: false;
}

export type PackPhysicalKitsResult =
  | { outcome: "applied" | "replayed"; kitLot: StockLotRow; provenance: KitPackProvenance }
  | { outcome: "forbidden" }
  | {
      outcome: "insufficient_component";
      missingSku: string;
      requiredQty: number;
      availableQty: number;
    }
  | { outcome: "invalid"; reason: string }
  | { outcome: "blocked"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

export function formatKitPackEvidenceRef(packKey: string, componentVersion: number): string {
  return `pack:${packKey.trim()}:v${componentVersion}`;
}

export function parseKitPackEvidenceRef(
  evidenceRef: string,
): { packKey: string; componentVersion: number } | null {
  const m = /^pack:(.+):v(\d+)$/.exec(evidenceRef);
  if (!m || !m[1] || !m[2]) return null;
  const ver = Number(m[2]);
  if (!Number.isSafeInteger(ver) || ver < 1) return null;
  return { packKey: m[1], componentVersion: ver };
}

async function rollbackConsumedComponents(
  db: D1Database,
  consumed: Array<{ movementKey: string; allocations: FifoAllocationLine[] }>,
): Promise<void> {
  for (const entry of consumed) {
    for (const alloc of entry.allocations) {
      await db
        .prepare(
          `UPDATE stock_lots
           SET qty_available = qty_available + ?,
               qty_consumed = qty_consumed - ?,
               revision = revision + 1
           WHERE id = ?`,
        )
        .bind(alloc.qty, alloc.qty, alloc.lotId)
        .run();
    }
    await db
      .prepare("DELETE FROM stock_movements WHERE movement_key LIKE ?")
      .bind(`${entry.movementKey}:%`)
      .run();
  }
}

/**
 * Converts exact eligible Shop-owned components into physical kit stock in one atomic movement:
 * - Preserves exact cost conservation (sum of component FIFO costs === kit cost + remainder).
 * - Binds `componentVersion` into the kit lot's provenance & evidence_ref for later returns.
 * - Missing or short component (e.g., missing B in 2A+1B) leaves ALL component counts unchanged.
 * - Never mutates external LakLak stock.
 */
export async function packPhysicalKits(
  db: D1Database,
  principal: Principal,
  input: PackPhysicalKitsInput,
): Promise<PackPhysicalKitsResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const kitSku = input.kitSku.trim();
  const packKey = input.packKey.trim();
  if (
    kitSku.length < 1 ||
    packKey.length < 3 ||
    !Number.isSafeInteger(input.componentVersion) ||
    input.componentVersion < 1 ||
    !Number.isSafeInteger(input.kitQty) ||
    input.kitQty < 1 ||
    input.components.length === 0 ||
    Number.isNaN(Date.parse(input.occurredAt))
  ) {
    return { outcome: "invalid", reason: "invalid_pack_input" };
  }

  // Validate components: no self-reference (cycle), no duplicate SKU, positive qtyPerKit
  const seenSkus = new Set<string>();
  for (const comp of input.components) {
    const cSku = comp.sku.trim();
    if (
      cSku.length < 1 ||
      cSku === kitSku ||
      seenSkus.has(cSku) ||
      !Number.isSafeInteger(comp.qtyPerKit) ||
      comp.qtyPerKit < 1
    ) {
      return { outcome: "invalid", reason: "invalid_kit_components" };
    }
    seenSkus.add(cSku);
  }

  const evidenceRef = formatKitPackEvidenceRef(packKey, input.componentVersion);

  // Idempotent replay check: if this pack already posted its physical kit lot, replay without double consuming
  const existingKit = await db
    .prepare("SELECT * FROM stock_lots WHERE evidence_ref = ?")
    .bind(evidenceRef)
    .first<StockLotRow>();
  if (existingKit !== null) {
    return {
      outcome: "replayed",
      kitLot: existingKit,
      provenance: {
        kitLotId: existingKit.id,
        kitSku: existingKit.sku,
        componentVersion: input.componentVersion,
        kitQty: existingKit.qty_initial,
        totalComponentCostMinor: existingKit.unit_cost_minor * existingKit.qty_initial,
        kitUnitCostMinor: existingKit.unit_cost_minor,
        costRemainderMinor: 0,
        evidenceRef,
        componentAllocations: [],
        laklakStockMutated: false,
      },
    };
  }

  // Pre-flight check: verify every component has enough free units BEFORE consuming any component
  const potential = await computePotentialKits(
    db,
    { kitSku, componentVersion: input.componentVersion, components: input.components },
    input.occurredAt,
    input.location,
  );
  for (const comp of input.components) {
    const cSku = comp.sku.trim();
    const required = comp.qtyPerKit * input.kitQty;
    const avail = potential.componentFreeUnits[cSku] ?? 0;
    if (avail < required) {
      return {
        outcome: "insufficient_component",
        missingSku: cSku,
        requiredQty: required,
        availableQty: avail,
      };
    }
  }

  // Consume all components via FIFO; roll back completely if any component fails mid-pack
  const consumedForRollback: Array<{ movementKey: string; allocations: FifoAllocationLine[] }> = [];
  const componentAllocations: ComponentPackAllocation[] = [];
  let totalComponentCostMinor = 0;

  for (const comp of input.components) {
    const cSku = comp.sku.trim();
    const required = comp.qtyPerKit * input.kitQty;
    const compMovementKey = `${packKey}:comp:${cSku}`;

    const alloc = await allocateStockFifo(db, principal, {
      movementKey: compMovementKey,
      sku: cSku,
      qty: required,
      mode: "consume",
      sourcePath: "manual_owner",
      referenceId: evidenceRef,
      occurredAt: input.occurredAt,
      location: input.location,
    });

    if (alloc.outcome !== "applied" && alloc.outcome !== "replayed") {
      await rollbackConsumedComponents(db, consumedForRollback);
      if (alloc.outcome === "insufficient_stock") {
        return {
          outcome: "insufficient_component",
          missingSku: cSku,
          requiredQty: required,
          availableQty: alloc.availableQty,
        };
      }
      return { outcome: "conflict" };
    }

    consumedForRollback.push({ movementKey: compMovementKey, allocations: alloc.allocations });
    totalComponentCostMinor += alloc.totalCostMinor;
    componentAllocations.push({
      sku: cSku,
      qtyConsumed: required,
      totalCostMinor: alloc.totalCostMinor,
      allocations: alloc.allocations,
    });
  }

  // Cost conservation: kitUnitCostMinor * kitQty + costRemainderMinor === totalComponentCostMinor
  const kitUnitCostMinor = Math.floor(totalComponentCostMinor / input.kitQty);
  const costRemainderMinor = totalComponentCostMinor - kitUnitCostMinor * input.kitQty;

  const posted = await postStockLot(db, principal, {
    key: input.key,
    sku: kitSku,
    location: input.location,
    ownershipKind: "shop_owned",
    custodyState: "sellable",
    titleVerified: true,
    buyoutConfirmed: true,
    qty: input.kitQty,
    unitCostMinor: kitUnitCostMinor,
    currency: input.currency ?? "TJS",
    intakeAt: input.occurredAt,
    evidenceRef,
  });

  if (posted.outcome !== "applied" && posted.outcome !== "replayed") {
    await rollbackConsumedComponents(db, consumedForRollback);
    if (posted.outcome === "duplicate_evidence") {
      return { outcome: "conflict" };
    }
    if (posted.outcome === "blocked" || posted.outcome === "invalid") {
      return posted;
    }
    return { outcome: posted.outcome };
  }

  return {
    outcome: posted.outcome,
    kitLot: posted.lot,
    provenance: {
      kitLotId: posted.lot.id,
      kitSku: posted.lot.sku,
      componentVersion: input.componentVersion,
      kitQty: input.kitQty,
      totalComponentCostMinor,
      kitUnitCostMinor,
      costRemainderMinor,
      evidenceRef,
      componentAllocations,
      laklakStockMutated: false,
    },
  };
}
