// Step 13.2. Atomic component-to-kit physical packing with exact cost conservation,
// component version binding for later returns, and potential-vs-physical separation
// (PLAN L501-512, L737; S06.01c).
import type { Principal } from "../auth/policy";
import { digestToken } from "../auth/credentials";
import type { DependentInsert } from "../db";
import {
  MAX_FIFO_LINES,
  planStockFifo,
  reviewedStockLotEligible,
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
               AND intake_at <= ? AND ${reviewedStockLotEligible("stock_lots.id")}`,
          )
          .bind(sku, location, asOfIso)
          .first<{ free_qty: number }>()
      : await db
          .prepare(
            `SELECT COALESCE(SUM(qty_available), 0) AS free_qty
             FROM stock_lots
             WHERE sku = ? AND ownership_kind = 'shop_owned'
               AND custody_state = 'sellable' AND title_verified = 1 AND buyout_confirmed = 1
               AND intake_at <= ? AND ${reviewedStockLotEligible("stock_lots.id")}`,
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

  const evidenceRef=formatKitPackEvidenceRef(packKey,input.componentVersion);
  const currency=input.currency??"TJS";
  const fingerprint=await digestToken(JSON.stringify([kitSku,packKey,input.componentVersion,input.kitQty,input.location,currency,
    input.components.map(c=>[c.sku.trim(),c.qtyPerKit])]));
  const readPack=async():Promise<PackPhysicalKitsResult|null>=>{
    const lot=await db.prepare("SELECT * FROM stock_lots WHERE evidence_ref=?").bind(evidenceRef).first<StockLotRow>();
    if(!lot)return null;
    if(lot.sku!==kitSku||lot.location!==input.location||lot.qty_initial!==input.kitQty||lot.currency!==currency)return {outcome:"conflict"};
    const entry=await db.prepare("SELECT input_fingerprint,provenance_json FROM stock_exact_pack_provenance WHERE kit_lot_id=?")
      .bind(lot.id).first<{input_fingerprint:string;provenance_json:string}>();
    if(entry){
      if(entry.input_fingerprint!==fingerprint)return {outcome:"conflict"};
      return {outcome:"replayed",kitLot:lot,provenance:JSON.parse(entry.provenance_json) as KitPackProvenance};
    }
    // Pre-migration pack rows do not have additional stored provenance.
    return {outcome:"replayed",kitLot:lot,provenance:{
      kitLotId:lot.id,kitSku,componentVersion:input.componentVersion,kitQty:lot.qty_initial,totalComponentCostMinor:lot.unit_cost_minor*lot.qty_initial,
      kitUnitCostMinor:lot.unit_cost_minor,costRemainderMinor:0,evidenceRef,componentAllocations:[],laklakStockMutated:false,
    }};
  };
  const prior=await readPack();if(prior)return prior;
  const rows:DependentInsert[]=[],componentAllocations:ComponentPackAllocation[]=[];
  let totalComponentCostMinor=0;
  for(const component of input.components){
    const sku=component.sku.trim(),qty=component.qtyPerKit*input.kitQty;
    const plan=await planStockFifo(db,principal,{sku,qty,movementKey:`${packKey}:comp:${sku}`,mode:"consume",
      sourcePath:"manual_owner",referenceId:evidenceRef,occurredAt:input.occurredAt,location:input.location},currency);
    if(plan.outcome==="invalid")return plan;
    if(plan.outcome==="insufficient_stock")return await readPack()??{
      outcome:"insufficient_component",missingSku:sku,requiredQty:qty,availableQty:plan.availableQty,
    };
    totalComponentCostMinor+=plan.cost;
    if(!Number.isSafeInteger(totalComponentCostMinor)||rows.length+plan.rows.length>MAX_FIFO_LINES)return {outcome:"invalid",reason:"pack_fifo_limit"};
    rows.push(...plan.rows);
    componentAllocations.push({sku,qtyConsumed:qty,totalCostMinor:plan.cost,allocations:plan.allocations});
  }
  const kitUnitCostMinor=Math.floor(totalComponentCostMinor/input.kitQty),costRemainderMinor=totalComponentCostMinor-kitUnitCostMinor*input.kitQty;
  const provenance=(id:string):KitPackProvenance=>({kitLotId:id,kitSku,componentVersion:input.componentVersion,kitQty:input.kitQty,
    totalComponentCostMinor,kitUnitCostMinor,costRemainderMinor,evidenceRef,componentAllocations,laklakStockMutated:false});
  const posted=await postStockLot(db,principal,{
    key:input.key,sku:kitSku,location:input.location,ownershipKind:"shop_owned",custodyState:"sellable",titleVerified:true,buyoutConfirmed:true,
    qty:input.kitQty,unitCostMinor:kitUnitCostMinor,currency,intakeAt:input.occurredAt,evidenceRef,
  },{allocations:rows,fingerprint,provenance});
  if(posted.outcome==="applied")return {outcome:"applied",kitLot:posted.lot,provenance:provenance(posted.lot.id)};
  if(posted.outcome==="replayed"||posted.outcome==="duplicate_evidence"||posted.outcome==="conflict")
    return await readPack()??{outcome:"conflict"};
  if(posted.outcome==="invalid"||posted.outcome==="blocked")return posted;
  return {outcome:posted.outcome==="forbidden"||posted.outcome==="revoked"||posted.outcome==="paused"||
    posted.outcome==="key_reused"||posted.outcome==="step_up_required"?posted.outcome:"conflict"};
}
