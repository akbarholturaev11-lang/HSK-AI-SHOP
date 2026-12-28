import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { kantentCampaignOutcomes } from "../src/reports/kantent-campaign-outcomes";
import { app } from "../src/index";
import { validateEnv } from "../src/env";
import { testEnvBindings } from "./helpers";

const origin = "https://shop.hskai.app";
const endpoint = origin + "/internal/kantent/campaign-outcomes/exp_fixture";
const bearer = "A".repeat(43); // synthetic only, never an actual credential
const now = Date.parse("2026-12-28T12:00:00.000Z");
const fingerprint = createHash("sha256").update(bearer).digest("hex");
const expiry = new Date(now + 60_000).toISOString();
const db = {} as D1Database;
const config = {
  SHOP_DB: db, SHOP_ORIGIN: origin, SHOP_KANTENT_OUTCOMES_TOKEN_SHA256: fingerprint, SHOP_KANTENT_OUTCOMES_EXPIRES_AT: expiry,
};
const auth = { Authorization: "Bearer " + bearer };
const req = (url = endpoint, options: RequestInit = { headers: auth }) => new Request(url, options);
const aggregate = () => ({
  version: 1, product: "shop", revision: 2, level: "campaign", campaign: "recall-a", source: null,
  from: "2026-11-01T00:00:00.000Z", until: "2026-12-01T00:00:00.000Z", asOf: "2026-12-19T00:00:00.000Z",
  complete: true,
  counts: { requests: 1, convertedRequests: null, sales: 1, refunds: 1, revenueMinor: 4000, returnedMinor: 500, costMinor: null },
});

describe("fixed Kantent Shop outcome (source-only, no owner credentials)", () => {
  it("reads only the exact existing experiment aggregate, including long historical window and nullable measures", async () => {
    const value = aggregate(), read = vi.fn(async () => value);
    const r = await kantentCampaignOutcomes(req(), config, { read, clock: () => now });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(value);
    expect(r.headers.get("Cache-Control")).toContain("no-store");
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(read).toHaveBeenCalledExactlyOnceWith(db, "exp_fixture");
    expect(r.headers.has("Access-Control-Allow-Origin")).toBe(false);
  });

  it("disabled, expired, malformed fingerprint/expiry, foreign origin, wrong token and owner cookies never read", async () => {
    const read = vi.fn(async () => aggregate()), opts = { read, clock: () => now };
    for (const cfg of [
      { SHOP_DB: db, SHOP_ORIGIN: origin, SHOP_KANTENT_OUTCOMES_EXPIRES_AT: expiry },
      { SHOP_DB: db, SHOP_ORIGIN: origin, SHOP_KANTENT_OUTCOMES_TOKEN_SHA256: fingerprint },
      { ...config, SHOP_KANTENT_OUTCOMES_TOKEN_SHA256: "bad" },
      { ...config, SHOP_KANTENT_OUTCOMES_EXPIRES_AT: "not-a-time" },
      { ...config, SHOP_KANTENT_OUTCOMES_EXPIRES_AT: new Date(now).toISOString() },
    ]) expect((await kantentCampaignOutcomes(req(), cfg, opts)).status).toBe(404);
    expect((await kantentCampaignOutcomes(req(endpoint.replace(origin, "https://other.example.test")), config, opts)).status).toBe(404);
    for (const headers of [{}, { Authorization: "Bearer " + "B".repeat(43) },
      { Authorization: "Bearer " + bearer + ", Bearer " + bearer },
      { Cookie: "owner_session=fixture" }, { ...auth, Cookie: "owner_session=fixture" }])
      expect((await kantentCampaignOutcomes(req(endpoint, { headers }), config, opts)).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
  });

  it("invalid identifiers, extra query, encoded path and all non-GET methods do not query Shop", async () => {
    const read = vi.fn(async () => aggregate()), opts = { read, clock: () => now };
    for (const url of [endpoint + "?campaign=recall-a", endpoint + "/extra", endpoint + "%2fextra",
      endpoint.replace("exp_fixture", "customer_fixture"), endpoint.replace("exp_fixture", "exp_%66ixture")])
      expect((await kantentCampaignOutcomes(req(url), config, opts)).status).toBe(400);
    for (const method of ["POST", "HEAD", "OPTIONS", "DELETE"])
      expect((await kantentCampaignOutcomes(req(endpoint, { method, headers: auth }), config, opts)).status).toBe(405);
    expect(read).not.toHaveBeenCalled();
  });

  it("missing evidence remains unavailable; known incomplete totals remain null; corrupt/future/raw data do not escape", async () => {
    const absent = await kantentCampaignOutcomes(req(), config, { read: async () => null, clock: () => now });
    expect(absent.status).toBe(404);
    expect(await absent.json()).toEqual({ error: "not_found" });
    const incomplete = { ...aggregate(), complete: false, counts: {
      requests: null, convertedRequests: null, sales: null, refunds: null, revenueMinor: null, returnedMinor: null, costMinor: null,
    } };
    const valid = await kantentCampaignOutcomes(req(), config, { read: async () => incomplete, clock: () => now });
    expect(valid.status).toBe(200);
    expect(await valid.json()).toEqual(incomplete);
    for (const bad of [
      { ...aggregate(), raw: "private test detail" },
      { ...aggregate(), asOf: new Date(now + 1).toISOString() },
      { ...aggregate(), from: "2026-12-02T00:00:00.000Z" },
      { ...aggregate(), counts: { ...aggregate().counts, convertedRequests: 1 } },
      { ...aggregate(), counts: { ...aggregate().counts, revenueMinor: -1 } },
      { ...aggregate(), counts: { ...aggregate().counts, orderId: "private test detail" } },
      { ...incomplete, counts: { ...incomplete.counts, sales: 0 } },
    ]) {
      const denied = await kantentCampaignOutcomes(req(), config, { read: async () => bad, clock: () => now });
      expect(denied.status).toBe(503);
      expect(await denied.json()).toEqual({ error: "aggregate_unavailable" });
    }
    const failed = await kantentCampaignOutcomes(req(), config, {
      read: async () => { throw Error("private test SQL exception"); }, clock: () => now,
    });
    expect(await failed.json()).toEqual({ error: "aggregate_unavailable" });
  });

  it("expiry while the original reader is running never returns the aggregate", async () => {
    let clock = now;
    const read = vi.fn(async () => { clock = Date.parse(expiry); return aggregate(); });
    const r = await kantentCampaignOutcomes(req(), config, { read, clock: () => clock });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "unauthorized" });
  });

  it("mounted Hono route does not grant owner access or read on HEAD, POST, query and invalid credentials", async () => {
    const prepare = vi.fn(() => { throw Error("fixture read"); });
    const env = testEnvBindings({ SHOP_DB: { prepare },
      SHOP_KANTENT_OUTCOMES_TOKEN_SHA256: fingerprint, SHOP_KANTENT_OUTCOMES_EXPIRES_AT: new Date(Date.now()+60_000).toISOString() });
    const live = "http://localhost:5173/internal/kantent/campaign-outcomes/exp_fixture";
    for (const method of ["HEAD", "POST", "OPTIONS"])
      expect((await app.request(live, { method, headers: auth }, env)).status).toBe(405);
    expect((await app.request(live+"?other=x", {headers:auth}, env)).status).toBe(400);
    expect((await app.request(live, {headers:{Cookie:"owner_session=fixture"}}, env)).status).toBe(401);
    expect((await app.request("http://localhost:5173/api/v1/owner/reports/campaign-outcomes/exp_fixture", {headers:auth}, env)).status).toBe(401);
    expect(prepare).not.toHaveBeenCalled();
    expect((await app.request(live, {headers:auth}, env)).status).toBe(503);
    expect(prepare).toHaveBeenCalledTimes(1); // only the fixed existing reader was invoked
  });

  it("production binding allowlist accepts only fingerprint and expiry; absent/malformed optional configuration does not break health", async () => {
    const production = testEnvBindings({
      SHOP_DB: { prepare: () => { throw Error("must not query"); } }, SHOP_MEDIA: { get: () => Promise.resolve(null) },
      ASSETS: { fetch: () => Promise.resolve(new Response("fixture")) }, SHOP_ENV: "production", SHOP_ORIGIN: origin,
      SHOP_KANTENT_OUTCOMES_TOKEN_SHA256: "bad", SHOP_KANTENT_OUTCOMES_EXPIRES_AT: expiry,
    });
    expect(() => validateEnv(production)).not.toThrow();
    expect(() => validateEnv({ ...production, SHOP_KANTENT_OUTCOMES_TOKEN: bearer })).toThrow(/unexpected credential/);
    expect((await app.request(origin + "/api/v1/health", {}, production)).status).toBe(200);
    expect((await app.request(endpoint, { headers: auth }, production)).status).toBe(404);
  });
});

