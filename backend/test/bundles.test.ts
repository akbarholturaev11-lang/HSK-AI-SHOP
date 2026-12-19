// Step 4.3: versioned kit composition and possible assembly (S06.01c).
// Real local D1 with all migrations.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createProduct, resolveSku } from "../src/catalog";
import { bundleComposition, bundlePotential, potentialAssembly, setBundleComposition, type CompositionInput } from "../src/catalog/bundles";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let n = 0;
const key = () => `kit-test-key-${String(++n).padStart(6, "0")}`;
let owner: Principal;
let agent: Principal;
let otherAgent: Principal;
let customer: Principal;
let A: string;
let B: string;
let C: string;
let kit: string;

async function issue(kind: Principal["kind"], ref: string, scopes: string[] = []): Promise<Principal> {
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 3600, scopes });
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no principal");
  return p;
}

async function sku(slug: string, category: string, attributes: Record<string, string>, packQty = 1): Promise<string> {
  const p = await createProduct(db, agent, { key: key(), slug, titleTj: slug, titleRu: slug, scope: "educational", categories: [category] });
  if (p.outcome !== "applied") throw new Error(p.outcome);
  const s = await resolveSku(db, agent, { key: key(), productId: p.productId, attributes, packQty });
  if (s.outcome !== "created") throw new Error(s.outcome);
  return s.skuId;
}

const revisionOf = async (id: string) => (await db.prepare("SELECT revision FROM skus WHERE id = ?").bind(id).first<{ revision: number }>())?.revision ?? -1;

async function count(table: string, where = "1 = 1", ...binds: (string | number)[]): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).bind(...binds).first<{ n: number }>())?.n ?? -1;
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  owner = await issue("owner", "akbarshoh");
  agent = await issue("agent", "codex-a", ["jobs.run", "catalog.prepare"]);
  otherAgent = await issue("agent", "codex-x", ["jobs.run", "support.reply"]);
  customer = await issue("customer", "cust-a");
  A = await sku("hanzi-notebook", "writing", { grid: "1cm" });
  B = await sku("hsk1-cards", "memorization", { level: "hsk1" });
  C = await sku("gel-pen", "writing", { color: "black" });
  kit = await sku("hsk1-starter-kit", "sets", {});
});
afterEach(async () => {
  await mf?.dispose();
});

const compose = (over: Partial<CompositionInput> = {}): CompositionInput => ({
  key: key(),
  bundleSkuId: kit,
  expectedRevision: 1,
  components: [
    { skuId: A, quantity: 2 },
    { skuId: B, quantity: 1 },
  ],
  ...over,
});

describe("possible assembly", () => {
  it("is min floor(free / needed): 5 A and 2 B with a kit of 2 A + 1 B gives 2", () => {
    const parts = [
      { skuId: "sku_A", quantity: 2 },
      { skuId: "sku_B", quantity: 1 },
    ];
    expect(potentialAssembly(parts, new Map([["sku_A", 5], ["sku_B", 2]]))).toBe(2);
    expect(potentialAssembly(parts, new Map([["sku_A", 10], ["sku_B", 3]]))).toBe(3);
    expect(potentialAssembly(parts, new Map([["sku_A", 1], ["sku_B", 9]]))).toBe(0);
  });

  it("is unknown, not zero, when any component's free count is unknown", () => {
    const parts = [
      { skuId: "sku_A", quantity: 2 },
      { skuId: "sku_B", quantity: 1 },
    ];
    expect(potentialAssembly(parts, new Map([["sku_A", 5], ["sku_B", null]]))).toBeNull();
    expect(potentialAssembly(parts, new Map([["sku_A", 5]]))).toBeNull();
    expect(potentialAssembly(parts, new Map([["sku_A", -1], ["sku_B", 2]]))).toBeNull();
  });

  it("reads the stored composition and creates no stock or other row", async () => {
    expect((await setBundleComposition(db, agent, compose())).outcome).toBe("applied");
    const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").all<{ name: string }>()).results.map((r) => r.name);
    const before = await Promise.all(tables.map((t) => count(t)));
    expect(await bundlePotential(db, kit, new Map([[A, 5], [B, 2]]))).toBe(2);
    expect(await bundlePotential(db, A, new Map())).toBe("not_bundle");
    expect(await Promise.all(tables.map((t) => count(t)))).toEqual(before);
  });
});

describe("composition", () => {
  it("stores version 1 with sorted components and an audit row with counts only", async () => {
    const r = await setBundleComposition(db, agent, compose());
    expect(r).toEqual({ outcome: "applied", revision: 2, version: 1 });
    const c = await bundleComposition(db, kit);
    expect(c?.version).toBe(1);
    expect(c?.components).toEqual([{ skuId: A, quantity: 2 }, { skuId: B, quantity: 1 }].sort((x, y) => (x.skuId < y.skuId ? -1 : 1)));
    const audit = await db.prepare("SELECT detail FROM audit_events WHERE action = 'bundle.set_composition'").first<{ detail: string }>();
    expect(JSON.parse(audit?.detail ?? "{}")).toEqual({ components: 2, version: 1 });
  });

  it("rejects self-reference, zero or bad quantities, repeats, an empty list and a single unit", async () => {
    const bad: CompositionInput["components"][] = [
      [{ skuId: kit, quantity: 1 }, { skuId: A, quantity: 1 }],
      [{ skuId: A, quantity: 0 }, { skuId: B, quantity: 1 }],
      [{ skuId: A, quantity: -2 }],
      [{ skuId: A, quantity: 1.5 }],
      [{ skuId: A, quantity: 1001 }],
      [{ skuId: A, quantity: 1 }, { skuId: A, quantity: 2 }],
      [],
      [{ skuId: A, quantity: 1 }],
      [{ skuId: "not-a-sku", quantity: 2 }],
    ];
    for (const components of bad) expect((await setBundleComposition(db, agent, compose({ components }))).outcome).toBe("invalid_request");
    expect((await setBundleComposition(db, agent, compose({ components: [{ skuId: "sku_missingmissingmissing1", quantity: 2 }] }))).outcome).toBe("not_found");
    expect(await count("bundle_components")).toBe(0);
    expect(await revisionOf(kit)).toBe(1);
  });

  it("kits are one level deep: a kit is never a component and a component never becomes a kit", async () => {
    expect((await setBundleComposition(db, agent, compose())).outcome).toBe("applied");
    const bigKit = await sku("hsk1-big-kit", "sets", { size: "big" });
    const nested = await setBundleComposition(db, agent, compose({ bundleSkuId: bigKit, components: [{ skuId: kit, quantity: 1 }, { skuId: C, quantity: 2 }] }));
    expect(nested.outcome).toBe("invalid_request");
    const componentAsKit = await setBundleComposition(db, agent, compose({ bundleSkuId: A, components: [{ skuId: C, quantity: 3 }] }));
    expect(componentAsKit.outcome).toBe("invalid_request");
    expect(await count("bundle_components")).toBe(2);
  });

  it("a recipe change is a new version; the accepted version keeps its composition", async () => {
    await setBundleComposition(db, agent, compose());
    const v1 = await bundleComposition(db, kit, 1);
    const r = await setBundleComposition(db, owner, compose({ expectedRevision: 2, components: [{ skuId: A, quantity: 2 }, { skuId: B, quantity: 1 }, { skuId: C, quantity: 1 }] }));
    expect(r).toEqual({ outcome: "applied", revision: 3, version: 2 });
    expect(await bundleComposition(db, kit, 1)).toEqual(v1);
    expect((await bundleComposition(db, kit))?.version).toBe(2);
    expect(await bundlePotential(db, kit, new Map([[A, 10], [B, 3], [C, 1]]))).toBe(1);
    const unchanged = await setBundleComposition(db, owner, compose({ expectedRevision: 3, components: [{ skuId: C, quantity: 1 }, { skuId: B, quantity: 1 }, { skuId: A, quantity: 2 }] }));
    expect(unchanged.outcome).toBe("invalid_request");
  });

  it("stale revisions conflict, replays return the first result and a reused key is refused", async () => {
    const input = compose();
    const first = await setBundleComposition(db, agent, input);
    expect(await setBundleComposition(db, agent, input)).toEqual({ ...first, outcome: "replayed" });
    expect((await setBundleComposition(db, agent, { ...input, components: [{ skuId: A, quantity: 3 }] })).outcome).toBe("key_reused");
    expect((await setBundleComposition(db, agent, compose({ expectedRevision: 1, components: [{ skuId: A, quantity: 3 }] }))).outcome).toBe("conflict");
    expect(await count("bundle_components")).toBe(2);
  });
});

describe("database guards and policy", () => {
  it("rows are append-only, self-reference and nesting are refused by the database too", async () => {
    await setBundleComposition(db, agent, compose());
    await expect(db.prepare("UPDATE bundle_components SET quantity = 5").run()).rejects.toThrow(/bundle_components_append_only/);
    await expect(db.prepare("DELETE FROM bundle_components").run()).rejects.toThrow(/bundle_components_append_only/);
    const insert = "INSERT INTO bundle_components (bundle_sku_id, composition_version, component_sku_id, quantity, set_by, set_at) VALUES (?, 9, ?, ?, 'x', 'now')";
    await expect(db.prepare(insert).bind(C, C, 1).run()).rejects.toThrow(/CHECK/);
    await expect(db.prepare(insert).bind(C, kit, 1).run()).rejects.toThrow(/bundle_nesting/);
    await expect(db.prepare(insert).bind(A, C, 1).run()).rejects.toThrow(/bundle_nesting/);
    await expect(db.prepare(insert).bind(kit, C, 0).run()).rejects.toThrow(/CHECK/);
  });

  it("customers and agents without catalog.prepare are refused; the automation pause stops agents only", async () => {
    expect((await setBundleComposition(db, customer, compose())).outcome).toBe("forbidden");
    expect((await setBundleComposition(db, otherAgent, compose())).outcome).toBe("forbidden");
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    expect((await setBundleComposition(db, agent, compose())).outcome).toBe("paused");
    expect((await setBundleComposition(db, owner, compose())).outcome).toBe("applied");
  });
});
