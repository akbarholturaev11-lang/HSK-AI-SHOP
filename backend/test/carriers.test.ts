// Step 10.3. Carrier services, localities, storage days and eligible route
// projection tests (PLAN S09.03a, A04.1).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  assignLocalityCoverage,
  createCarrierService,
  createLocality,
  getCarrierVersionHistory,
  projectEligibleRoutes,
  setLocalityActive,
  updateCarrierService,
} from "../src/carriers";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let seq = 0;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "d".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

beforeEach(async () => {
  seq = 0;
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const ownerTok = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 * 24, scopes: [] });
  const agentTok = await issueCredential(db, { kind: "agent", ref: "ops_bot", ttlSeconds: 3600 * 24, scopes: ["catalog.write"] });
  const o = await resolveCredential(db, ownerTok.token);
  const a = await resolveCredential(db, agentTok.token);
  if (o === null || a === null) throw new Error("failed to issue test credentials");
  owner = o;
  agent = a;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 10.3 A04.1 carrier registry and eligible route projection", () => {
  it("returns requiresSelector=false for one eligible route and requiresSelector=true for two", async () => {
    const ev = await seedEvidence("car_ev");
    const loc = await createLocality(db, owner, {
      key: key("loc_dsh"),
      code: "dushanbe",
      nameTj: "Душанбе",
      nameRu: "Душанбе",
      regionType: "city",
    });
    expect(loc.outcome).toBe("applied");
    if (loc.outcome !== "applied") throw new Error("expected locality");

    const c1 = await createCarrierService(db, owner, {
      key: key("car_ord"),
      providerCode: "silk_cargo",
      providerName: "Silk Cargo",
      serviceMode: "ordinary",
      priority: 10,
      status: "active",
      billingBasis: "weight_kg",
      tariffRateMinor: 3500, // 35 TJS/kg
      tariffCurrency: "TJS",
      minChargeMinor: 1500,
      etaMinDays: 14,
      etaMaxDays: 21,
      pickupWarehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      pickupContact: "+992000000001",
      freeStorageDays: 5,
      paidStorageDays: 10,
      evidenceRef: ev,
    });
    expect(c1.outcome).toBe("applied");
    if (c1.outcome !== "applied") throw new Error("expected carrier");

    await assignLocalityCoverage(db, owner, {
      key: key("cov1"),
      carrierServiceId: c1.id,
      localityId: loc.id,
      pickupPointName: "Анбори марказӣ",
      pickupPointAddress: "Душанбе, кӯч. Рӯдакӣ 10",
    });

    const one = await projectEligibleRoutes(db, { localityId: loc.id });
    expect(one.status).toBe("available");
    if (one.status !== "available") throw new Error("expected available");
    expect(one.requiresSelector).toBe(false);
    expect(one.routes).toHaveLength(1);
    expect(one.defaultRoute.free_storage_days).toBe(5);
    expect(one.defaultRoute.paid_storage_days).toBe(10);

    // Add second air carrier -> requiresSelector becomes true, ordered by priority.
    const c2 = await createCarrierService(db, owner, {
      key: key("car_air"),
      providerCode: "pamir_air",
      providerName: "Pamir Air",
      serviceMode: "air",
      priority: 20,
      status: "active",
      billingBasis: "weight_kg",
      tariffRateMinor: 9500,
      tariffCurrency: "TJS",
      etaMinDays: 5,
      etaMaxDays: 8,
      pickupWarehouseAddress: "Душанбе, кӯч. Сомонӣ 5",
      pickupContact: "+992000000002",
      freeStorageDays: 3,
      paidStorageDays: 7,
      evidenceRef: ev,
    });
    if (c2.outcome !== "applied") throw new Error("expected c2");

    await assignLocalityCoverage(db, owner, {
      key: key("cov2"),
      carrierServiceId: c2.id,
      localityId: loc.id,
      pickupPointName: "Нуқтаи авиа",
      pickupPointAddress: "Душанбе, кӯч. Сомонӣ 5",
    });

    const two = await projectEligibleRoutes(db, { localityId: loc.id });
    expect(two.status).toBe("available");
    if (two.status !== "available") throw new Error("expected available");
    expect(two.requiresSelector).toBe(true);
    expect(two.routes.map((r) => r.provider_code)).toEqual(["silk_cargo", "pamir_air"]);
  });

  it("fails closed when locality is uncovered, inactive or air mode is unsupported — never picks another warehouse", async () => {
    const ev = await seedEvidence("car_fc");
    const dsh = await createLocality(db, owner, {
      key: key("loc1"),
      code: "dushanbe",
      nameTj: "Душанбе",
      nameRu: "Душанбе",
      regionType: "city",
    });
    const khj = await createLocality(db, owner, {
      key: key("loc2"),
      code: "khujand",
      nameTj: "Хуҷанд",
      nameRu: "Худжанд",
      regionType: "city",
    });
    if (dsh.outcome !== "applied" || khj.outcome !== "applied") throw new Error("expected localities");

    const c = await createCarrierService(db, owner, {
      key: key("car1"),
      providerCode: "silk_cargo",
      providerName: "Silk Cargo",
      serviceMode: "ordinary",
      priority: 10,
      status: "active",
      billingBasis: "weight_kg",
      tariffRateMinor: 3500,
      tariffCurrency: "TJS",
      etaMinDays: 14,
      etaMaxDays: 20,
      pickupWarehouseAddress: "Душанбе 10",
      pickupContact: "+992000000001",
      evidenceRef: ev,
    });
    if (c.outcome !== "applied") throw new Error("expected carrier");

    await assignLocalityCoverage(db, owner, {
      key: key("cov_dsh"),
      carrierServiceId: c.id,
      localityId: dsh.id,
      pickupPointName: "Анбори Душанбе",
      pickupPointAddress: "Душанбе 10",
    });

    // Khujand has NO coverage -> unavailable (must NOT fall back to Dushanbe warehouse!).
    const uncovered = await projectEligibleRoutes(db, { localityId: khj.id });
    expect(uncovered).toEqual({
      status: "unavailable",
      locality_id: khj.id,
      reason: "no_eligible_route",
      requiresSelector: false,
      routes: [],
    });

    // Unsupported air mode in Dushanbe -> unavailable.
    const noAir = await projectEligibleRoutes(db, { localityId: dsh.id, serviceMode: "air" });
    expect(noAir.status).toBe("unavailable");

    // Deactivating Dushanbe -> locality_missing_or_inactive.
    await setLocalityActive(db, owner, {
      key: key("deact"),
      localityId: dsh.id,
      expectedRevision: 1,
      active: false,
    });
    const inactive = await projectEligibleRoutes(db, { localityId: dsh.id });
    expect(inactive.status).toBe("unavailable");
    if (inactive.status === "unavailable") {
      expect(inactive.reason).toBe("locality_missing_or_inactive");
    }
  });

  it("preserves append-only version history when disabling a carrier or changing storage days, and blocks non-owner writes", async () => {
    const ev = await seedEvidence("car_hist");
    const loc = await createLocality(db, owner, {
      key: key("loc_h"),
      code: "bokhtar",
      nameTj: "Бохтар",
      nameRu: "Бохтар",
      regionType: "city",
    });
    if (loc.outcome !== "applied") throw new Error("expected loc");

    // Agent cannot create carrier.
    const denied = await createCarrierService(db, agent, {
      key: key("ag_car"),
      providerCode: "bad",
      providerName: "Bad",
      serviceMode: "ordinary",
      priority: 10,
      status: "draft",
      billingBasis: "weight_kg",
      tariffRateMinor: 3000,
      tariffCurrency: "TJS",
      etaMinDays: 10,
      etaMaxDays: 15,
      pickupWarehouseAddress: "Addr",
      pickupContact: "123",
    });
    expect(denied.outcome).toBe("forbidden");

    const c = await createCarrierService(db, owner, {
      key: key("c_v1"),
      providerCode: "silk_cargo",
      providerName: "Silk Cargo",
      serviceMode: "ordinary",
      priority: 10,
      status: "active",
      billingBasis: "weight_kg",
      tariffRateMinor: 3500,
      tariffCurrency: "TJS",
      etaMinDays: 14,
      etaMaxDays: 20,
      pickupWarehouseAddress: "Бохтар 1",
      pickupContact: "+992000000003",
      freeStorageDays: 5,
      paidStorageDays: 10,
      evidenceRef: ev,
    });
    if (c.outcome !== "applied") throw new Error("expected carrier");

    await assignLocalityCoverage(db, owner, {
      key: key("cov_b"),
      carrierServiceId: c.id,
      localityId: loc.id,
      pickupPointName: "Нуқтаи Бохтар",
      pickupPointAddress: "Бохтар 1",
    });

    // Update storage days and disable carrier -> stops new quotes, preserves v1 & v2 history.
    const upd = await updateCarrierService(db, owner, {
      key: key("c_v2"),
      carrierServiceId: c.id,
      expectedRevision: 1,
      status: "disabled",
      freeStorageDays: 3,
      paidStorageDays: 7,
    });
    expect(upd).toEqual({ outcome: "applied", revision: 2, version: 2 });

    const proj = await projectEligibleRoutes(db, { localityId: loc.id });
    expect(proj.status).toBe("unavailable");

    const history = await getCarrierVersionHistory(db, c.id);
    expect(history).toHaveLength(2);
    expect(history[0]?.free_storage_days).toBe(5);
    expect(history[0]?.status).toBe("active");
    expect(history[1]?.free_storage_days).toBe(3);
    expect(history[1]?.status).toBe("disabled");

    // Append-only trigger blocks destructive updates on version history.
    await expect(
      db.prepare("UPDATE carrier_service_versions SET free_storage_days = 99 WHERE carrier_service_id = ?").bind(c.id).run(),
    ).rejects.toThrow(/append-only/);
  });
});
