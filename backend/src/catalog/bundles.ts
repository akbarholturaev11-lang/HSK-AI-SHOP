// Step 4.3. Versioned bundle composition and possible assembly
// (PLAN S06.01c; migration 0011_catalog_bundles.sql).
//
//   - A kit is a canonical SKU with a versioned list of exact component SKUs
//     and positive whole quantities. Each change is a new version; older
//     versions never change, so an accepted order keeps its composition.
//   - Kits are one level deep: a component is never a kit, and a SKU that
//     has been a component never becomes one. Self-reference and cycles are
//     impossible; the database repeats the rule.
//   - Possible assembly is min over components of floor(free units / units
//     needed). It is a derived planning figure, never stock: it writes
//     nothing and adds no marketplace quantity. An unknown free count makes
//     the result unknown, not zero. Physically packed kits move component
//     units through the inventory journal (task 13.2).
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import { journalEntry, type DependentInsert } from "../db";
import { runUpdate } from "../operations";
import type { CatalogDenial } from "./index";

export const BUNDLE_LIMITS = { components: 20, quantity: 1000 } as const;

const SKU_ID = /^sku_[A-Za-z0-9_-]{22}$/;
const iso = (d: Date) => d.toISOString();

type Denied = { outcome: CatalogDenial };

export interface Component {
  skuId: string;
  quantity: number;
}

// Sorted, validated components, or null for a list that is empty, too long,
// repeats a SKU, names the kit itself, or has a quantity outside 1..1000.
// A single component with quantity 1 is the same thing as that SKU, not a kit.
export function normalizeComponents(bundleSkuId: string, components: readonly Component[]): Component[] | null {
  if (components.length === 0 || components.length > BUNDLE_LIMITS.components) return null;
  const seen = new Set<string>();
  for (const c of components) {
    if (!SKU_ID.test(c.skuId) || c.skuId === bundleSkuId || seen.has(c.skuId)) return null;
    if (!Number.isSafeInteger(c.quantity) || c.quantity < 1 || c.quantity > BUNDLE_LIMITS.quantity) return null;
    seen.add(c.skuId);
  }
  if (components.length === 1 && components[0]?.quantity === 1) return null;
  return [...components].map((c) => ({ skuId: c.skuId, quantity: c.quantity })).sort((a, b) => (a.skuId < b.skuId ? -1 : 1));
}

// Possible assembly from free component units. null when any component's
// free count is unknown. Derived only: it changes no stock.
export function potentialAssembly(components: readonly Component[], free: ReadonlyMap<string, number | null>): number | null {
  if (components.length === 0) return null;
  let out = Number.POSITIVE_INFINITY;
  for (const c of components) {
    const units = free.get(c.skuId);
    if (units === undefined || units === null || !Number.isSafeInteger(units) || units < 0 || c.quantity < 1) return null;
    out = Math.min(out, Math.floor(units / c.quantity));
  }
  return out;
}

export interface Composition {
  bundleSkuId: string;
  version: number;
  components: Component[];
}

// The current composition, or a given version. null when the SKU is not a
// kit or the version does not exist.
export async function bundleComposition(db: D1Database, bundleSkuId: string, version?: number): Promise<Composition | null> {
  if (!SKU_ID.test(bundleSkuId)) return null;
  let v = version;
  if (v === undefined) {
    const row = await db.prepare("SELECT bundle_version FROM skus WHERE id = ?").bind(bundleSkuId).first<{ bundle_version: number | null }>();
    if (row === null || row.bundle_version === null) return null;
    v = row.bundle_version;
  }
  const rows = (
    await db
      .prepare("SELECT component_sku_id, quantity FROM bundle_components WHERE bundle_sku_id = ? AND composition_version = ? ORDER BY component_sku_id")
      .bind(bundleSkuId, v)
      .all<{ component_sku_id: string; quantity: number }>()
  ).results;
  if (rows.length === 0) return null;
  return { bundleSkuId, version: v, components: rows.map((r) => ({ skuId: r.component_sku_id, quantity: r.quantity })) };
}

// Possible assembly of the current composition. "not_bundle" when the SKU
// has no composition.
export async function bundlePotential(db: D1Database, bundleSkuId: string, free: ReadonlyMap<string, number | null>): Promise<number | null | "not_bundle"> {
  const composition = await bundleComposition(db, bundleSkuId);
  return composition === null ? "not_bundle" : potentialAssembly(composition.components, free);
}

export interface CompositionInput {
  key: string;
  bundleSkuId: string;
  expectedRevision: number;
  components: readonly Component[];
  now?: Date;
}

export type CompositionResult = { outcome: "applied" | "replayed"; revision: number; version: number } | Denied;

interface SkuRow {
  id: string;
  status: string;
  bundle_version: number | null;
  revision: number;
}

const same = (a: readonly Component[], b: readonly Component[]) =>
  a.length === b.length && a.every((c, i) => c.skuId === b[i]?.skuId && c.quantity === b[i]?.quantity);

// Sets the kit's composition as a new version. The owner or an agent with
// catalog.prepare may maintain compositions (S13.02).
export async function setBundleComposition(db: D1Database, principal: Principal, input: CompositionInput): Promise<CompositionResult> {
  const now = input.now ?? new Date();
  const decision = authorize(
    principal,
    { action: "bundle.set_composition", resource: { type: "sku" }, fields: ["components"], operationKey: input.key, expectedRevision: input.expectedRevision },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };
  const components = normalizeComponents(input.bundleSkuId, input.components);
  if (components === null) return { outcome: "invalid_request" };
  const sku = await db.prepare("SELECT id, status, bundle_version, revision FROM skus WHERE id = ?").bind(input.bundleSkuId).first<SkuRow>();
  if (sku === null) return { outcome: "not_found" };
  const hash = await payloadHash("bundle.set_composition", sku.id, { expected_revision: input.expectedRevision, components });
  const version = (sku.bundle_version ?? 0) + 1;
  if ((await journalEntry(db, input.key)) === null) {
    if (sku.revision !== input.expectedRevision) return { outcome: "conflict" };
    if (sku.status !== "ACTIVE") return { outcome: "invalid_request" };
    const asComponent = await db.prepare("SELECT 1 AS x FROM bundle_components WHERE component_sku_id = ? LIMIT 1").bind(sku.id).first();
    if (asComponent !== null) return { outcome: "invalid_request" };
    for (const c of components) {
      const row = await db.prepare("SELECT status, bundle_version FROM skus WHERE id = ?").bind(c.skuId).first<{ status: string; bundle_version: number | null }>();
      if (row === null) return { outcome: "not_found" };
      if (row.status !== "ACTIVE" || row.bundle_version !== null) return { outcome: "invalid_request" };
    }
    const current = sku.bundle_version === null ? null : await bundleComposition(db, sku.id, sku.bundle_version);
    if (current !== null && same(current.components, components)) return { outcome: "invalid_request" };
  }
  const actor = actorLabel(principal);
  const rows: DependentInsert[] = components.map((c) => ({
    table: "bundle_components",
    values: { bundle_sku_id: sku.id, composition_version: version, component_sku_id: c.skuId, quantity: c.quantity, set_by: actor, set_at: iso(now) },
  }));
  try {
    const r = await runUpdate(db, {
      table: "skus",
      id: sku.id,
      expectedRevision: input.expectedRevision,
      operation: { key: input.key, actor, action: "bundle.set_composition", payloadHash: hash },
      credentialId: principal.credentialId,
      pauseScopes: pauseScopesFor(decision.rule, principal),
      conditions: [{ column: "status", op: "=", value: "ACTIVE" }],
      set: { bundle_version: version, updated_at: iso(now) },
      resourceType: "sku",
      audit: { components: components.length, version },
      result: { version },
      rows,
    });
    if (r.outcome !== "applied" && r.outcome !== "replayed") {
      return { outcome: r.outcome === "revoked" || r.outcome === "paused" || r.outcome === "key_reused" ? r.outcome : "conflict" };
    }
    const stored = r.result === undefined ? null : (JSON.parse(r.result) as { version?: number });
    return { outcome: r.outcome, revision: r.revision, version: stored?.version ?? version };
  } catch (err) {
    // A concurrent write made a component a kit, or this kit a component.
    if (/bundle_nesting/.test(String(err))) return { outcome: "invalid_request" };
    throw err;
  }
}
