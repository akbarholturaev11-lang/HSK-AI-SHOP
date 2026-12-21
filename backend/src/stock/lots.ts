// Step 13.1. Shop-owned stock lots by SKU, location and custody, atomic FIFO reserve/consume,
// shared idempotent movement paths, and A02.4 stock position summary (S09.04a, S09.04b).
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate } from "../operations";
import { journalEntry, priorCreate, type DependentInsert } from "../db";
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
  exactPack?: { allocations: readonly DependentInsert[]; fingerprint: string; provenance: (id:string)=>unknown },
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
  const payloadHash = await digestToken(JSON.stringify(["stock.lot_post", input, ...(exactPack?[exactPack.fingerprint]:[])]));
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
    ]}:exactPack?{rows:[...exactPack.allocations,{table:"stock_exact_pack_provenance",values:{
      kit_lot_id:lotId,evidence_ref:evidenceRef,input_fingerprint:exactPack.fingerprint,provenance_json:JSON.stringify(exactPack.provenance(lotId)),
    }}]}:{}),
    audit: {
      qty: input.qty,
      unit_cost_minor: input.unitCostMinor,
      custody: input.custodyState,
    },
    result: { lotId },
  }).catch(async(e:unknown)=>{
    if(exactPack&&e instanceof Error&&e.message.includes("guarded create lost without a known reason")){
      const winner=await db.prepare("SELECT id FROM stock_lots WHERE id=? AND evidence_ref=?").bind(lotId,evidenceRef).first<{id:string}>();
      if(winner)return {outcome:"duplicate_evidence",existingLotId:winner.id} as const;
    }
    if(e instanceof Error&&((proof&&/reviewed_owner_stock_intake_exact|UNIQUE constraint failed: (reviewed_owner_stock_intakes|stock_lots)/.test(e.message))
      ||(exactPack&&/stock_fifo_slice_conflict|UNIQUE constraint failed: (stock_lots|stock_movements|stock_exact_pack_provenance)/.test(e.message)))){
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
  if(res.outcome==="duplicate_evidence")return res;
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

// D1 batch is bounded; an unusually fragmented warehouse selection
// fails closed instead of partially consuming a long list.
export const MAX_FIFO_LINES=36;
type FifoPlan={outcome:"ready";rows:DependentInsert[];allocations:FifoAllocationLine[];cost:number};
type InvalidPlan={outcome:"invalid";reason:string}|{outcome:"insufficient_stock";availableQty:number};
export async function planStockFifo(db:D1Database,principal:Principal,input:FifoMovementInput,expectedCurrency?:string):Promise<FifoPlan|InvalidPlan>{
  const movementKey=input.movementKey.trim(),sku=input.sku.trim();
  if(movementKey.length<3||movementKey.length>160||!sku||!Number.isSafeInteger(input.qty)||input.qty<=0||!isValidIso(input.occurredAt))
    return {outcome:"invalid",reason:"invalid_fifo_movement_input"};
  const sql=`SELECT * FROM stock_lots WHERE sku=? ${input.location?"AND location=?":""} AND ownership_kind='shop_owned'
    AND custody_state='sellable' AND title_verified=1 AND buyout_confirmed=1 AND qty_available>0 AND intake_at<=?
    AND ${reviewedStockLotEligible("stock_lots.id")} ORDER BY intake_at ASC,id ASC LIMIT ${MAX_FIFO_LINES+1}`;
  const q=db.prepare(sql);
  const list=await (input.location?q.bind(sku,input.location,input.occurredAt):q.bind(sku,input.occurredAt)).all<StockLotRow>();
  const availableQty=list.results.reduce((sum,lot)=>sum+lot.qty_available,0);
  if(availableQty<input.qty)return list.results.length>MAX_FIFO_LINES?{outcome:"invalid",reason:"too_many_fifo_lots"}:{outcome:"insufficient_stock",availableQty};
  const rows:DependentInsert[]=[],allocations:FifoAllocationLine[]=[];
  let outstanding=input.qty,cost=0,currency=expectedCurrency;
  for(const lot of list.results){
    if(outstanding===0)break;
    if(rows.length===MAX_FIFO_LINES)return {outcome:"invalid",reason:"too_many_fifo_lots"};
    currency??=lot.currency;
    if(lot.currency!==currency)return {outcome:"invalid",reason:"mixed_fifo_currency"};
    const take=Math.min(outstanding,lot.qty_available),lineCostMinor=take*lot.unit_cost_minor;
    cost+=lineCostMinor;
    if(!Number.isSafeInteger(cost))return {outcome:"invalid",reason:"invalid_fifo_cost"};
    const part=`${movementKey}:${rows.length}`;
    const id=`smv_${(await digestToken(`smv:${part}:${lot.id}`)).slice(0,20)}`;
    rows.push({table:"stock_movements",values:{id,movement_key:part,lot_id:lot.id,sku,kind:input.mode,qty:take,
      unit_cost_minor:lot.unit_cost_minor,total_cost_minor:lineCostMinor,source_path:input.sourcePath,reference_id:input.referenceId,
      actor_ref:principal.ref,occurred_at:input.occurredAt,expected_fifo_revision:lot.revision}});
    allocations.push({lotId:lot.id,qty:take,unitCostMinor:lot.unit_cost_minor,lineCostMinor,intakeAt:lot.intake_at});
    outstanding-=take;
  }
  return {outcome:"ready",rows,allocations,cost};
}

export async function allocateStockFifo(db:D1Database,principal:Principal,input:FifoMovementInput):Promise<FifoMovementResult>{
  if((principal.kind!=="owner"&&principal.kind!=="agent")||principal.credentialId===null)return {outcome:"forbidden"};
  const movementKey=input.movementKey.trim(),sku=input.sku.trim(),prefix=`${movementKey}:`;
  const body={movementKey,sku,qty:input.qty,mode:input.mode,reference:input.referenceId,location:input.location??null};
  if(movementKey.length<3||movementKey.length>160||!sku||!Number.isSafeInteger(input.qty)||input.qty<=0||!isValidIso(input.occurredAt))
    return {outcome:"invalid",reason:"invalid_fifo_movement_input"};
  const fingerprint=await digestToken(JSON.stringify(body)),key=`fifo-${await digestToken(movementKey)}`;
  const readReplay=async():Promise<FifoMovementResult|null>=>{
    const prior=await journalEntry(db,key);
    if(prior){
      if(prior.action!=="stock.fifo_allocate"||prior.resource_type!=="stock_fifo_operations"||prior.payload_hash!==fingerprint||!prior.result)
        return {outcome:"invalid",reason:"movement_key_reused"};
      return {...(JSON.parse(prior.result) as Extract<FifoMovementResult,{outcome:"applied"|"replayed"}>),outcome:"replayed"};
    }
    // Legacy pre-migration records remain idempotent, with an exact numeric
    // suffix instead of using LIKE on an arbitrary key.
    const history=await db.prepare(`SELECT m.*,l.intake_at,l.location FROM stock_movements m JOIN stock_lots l ON l.id=m.lot_id
      WHERE substr(m.movement_key,1,?)=? AND substr(m.movement_key,?+1) GLOB '[0-9]*'
        AND substr(m.movement_key,?+1) NOT GLOB '*[^0-9]*'
      ORDER BY CAST(substr(m.movement_key,?+1) AS INTEGER)`).bind(prefix.length,prefix,prefix.length,prefix.length,prefix.length)
      .all<StockMovementRow&{intake_at:string;location:StockLocation}>();
    if(!history.results.length)return null;
    const matching=history.results.every(row=>row.sku===sku&&row.kind===input.mode&&row.reference_id===input.referenceId&&
      (!input.location||row.location===input.location));
    const qty=history.results.reduce((n,row)=>n+row.qty,0);
    if(!matching||qty!==input.qty)return {outcome:"invalid",reason:"movement_key_reused"};
    const allocations=history.results.map(r=>({lotId:r.lot_id,qty:r.qty,unitCostMinor:r.unit_cost_minor,lineCostMinor:r.total_cost_minor,intakeAt:r.intake_at}));
    return {outcome:"replayed",movementKey,mode:input.mode,sku,qty,totalCostMinor:allocations.reduce((n,r)=>n+r.lineCostMinor,0),allocations};
  };
  const old=await readReplay();if(old)return old;
  for(let i=0;i<2;i++){
    const plan=await planStockFifo(db,principal,input);
    if(plan.outcome!=="ready")return await readReplay()??plan;
    const payload={outcome:"applied" as const,movementKey,mode:input.mode,sku,qty:input.qty,totalCostMinor:plan.cost,allocations:plan.allocations};
    try{
      const result=await runCreate(db,{table:"stock_fifo_operations",id:key,resourceType:"stock",credentialId:principal.credentialId,
        operation:{key,action:"stock.fifo_allocate",actor:principal.ref,payloadHash:fingerprint},
        values:{movement_key:movementKey,sku,kind:input.mode,qty:input.qty,ref:input.referenceId,location:input.location??null},
        rows:plan.rows,audit:{mode:input.mode,qty:input.qty},result:payload});
      if(result.outcome==="applied")return payload;
      if(result.outcome==="revoked")return {outcome:"forbidden"};
      return await readReplay()??{outcome:"invalid",reason:result.outcome};
    }catch(e:unknown){
      if(!(e instanceof Error)||!/stock_fifo_slice_conflict|UNIQUE constraint failed: (stock_movements|stock_fifo_operations)/.test(e.message))throw e;
      const prior=await readReplay();if(prior)return prior;
    }
  }
  return {outcome:"invalid",reason:"fifo_changed_retry"};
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
