// Step 2.2 binding isolation checks.
import { describe, expect, it, vi } from "vitest";
import {
  BindingError, SHOP_PRODUCTION_ORIGIN, validateEnv, validateProductionWranglerConfig,
  validateWranglerConfig, type Env, type WranglerConfig,
} from "../src/env";
import app from "../src/index";
import { applyMigrations, localStack, readWranglerConfig, testEnvBindings } from "./helpers";

describe("2.2 runtime bindings", () => {
  it("loads a disposable Shop binding set", () => {
    const v = validateEnv(testEnvBindings());
    expect(v.envName).toBe("test");
    expect(v.releaseFlags).toEqual({});
  });

  it.each(["SHOP_DB", "SHOP_MEDIA", "SHOP_ENV", "RELEASE_FLAGS", "SHOP_ORIGIN"])(
    "rejects a missing %s before I/O",
    (name) => {
      const env = Object.fromEntries(
        Object.entries(testEnvBindings()).filter(([key]) => key !== name),
      );
      expect(() => validateEnv(env)).toThrow(BindingError);
    },
  );

  it("opens reviewed same-carrier delivery only for an explicitly opted-in loopback test", () => {
    const flag = { SHOP_TEST_REVIEWED_CARRIER_DELIVERY: "true" };
    expect(validateEnv(testEnvBindings()).reviewedCarrierDelivery).toBe(false);
    expect(validateEnv(testEnvBindings(flag)).reviewedCarrierDelivery).toBe(true);
    expect(validateEnv(testEnvBindings({...flag,SHOP_ENV:"local"})).reviewedCarrierDelivery).toBe(false);
    expect(validateEnv(testEnvBindings({...flag,SHOP_ORIGIN:"https://shop.example"})).reviewedCarrierDelivery).toBe(false);
    expect(validateEnv(testEnvBindings({SHOP_TEST_REVIEWED_CARRIER_DELIVERY:"TRUE"})).reviewedCarrierDelivery).toBe(false);
    // Both are open on the live site since the launch.
    const db = { prepare: () => null }, bucket = { get: () => null }, assets = { fetch: () => null };
    expect(validateEnv(testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: bucket, ASSETS: assets, SHOP_ENV: "production", SHOP_ORIGIN: "https://shop.hskai.app" })))
      .toMatchObject({ reviewedCarrierDelivery: true, customReferenceTtlSeconds: 180 * 86_400 });
  });
  it("rejects an injected live token", () => {
    expect(() => validateEnv(testEnvBindings({ TELEGRAM_BOT_TOKEN: "123:abc" }))).toThrow(
      BindingError,
    );
  });

  it("rejects production with the local origin", () => {
    expect(() => validateEnv(testEnvBindings({ SHOP_ENV: "production" }))).toThrow(BindingError);
  });

  it("rejects any release flag that is on", () => {
    expect(() =>
      validateEnv(testEnvBindings({ RELEASE_FLAGS: JSON.stringify({ china_checkout: true }) })),
    ).toThrow(BindingError);
  });
  it("permits the ambient LakLak flag only for the isolated loopback fixture", () => {
    const laklak = '{"catalog.laklak":true}';
    expect(validateEnv(testEnvBindings({ RELEASE_FLAGS: laklak }))).toMatchObject({
      releaseFlags: { "catalog.laklak": true }, guestShopLaklak: false,
    });
    for (const override of [
      { SHOP_ENV: "local" },
      { SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN },
      { SHOP_ORIGIN: "https://shop.example" },
      { RELEASE_FLAGS: '{"catalog.laklak":true,"payments":true}' },
    ]) expect(() => validateEnv(testEnvBindings({ RELEASE_FLAGS: laklak, ...override }))).toThrow(BindingError);
  });

});

describe("3.2 SHOP_ORIGIN", () => {
  it("derives the relying party id from the origin", () => {
    expect(validateEnv(testEnvBindings())).toMatchObject({ origin: "http://localhost:5173", rpId: "localhost" });
    expect(validateEnv(testEnvBindings({ SHOP_ORIGIN: "https://shop.example" }))).toMatchObject({ rpId: "shop.example" });
  });

  it.each(["http://shop.example", "https://shop.example/admin", "https://shop.example/", "*", "", "javascript:alert(1)"])(
    "rejects %s",
    (origin) => {
      expect(() => validateEnv(testEnvBindings({ SHOP_ORIGIN: origin }))).toThrow(BindingError);
    },
  );
});

describe("2.2 wrangler configuration", () => {
  const base = readWranglerConfig() as WranglerConfig;

  it("accepts the checked-in local configuration", () => {
    expect(() => validateWranglerConfig(base)).not.toThrow();
  });

  it("rejects missing static assets and unconditional SPA HTML fallback", () => {
    const withoutAssets = { ...base };
    delete withoutAssets.assets;
    expect(() => validateWranglerConfig(withoutAssets)).toThrow(BindingError);
    expect(() => validateWranglerConfig({
      ...base,
      assets: { ...base.assets, not_found_handling: "single-page-application" },
    })).toThrow(BindingError);
  });

  it("rejects a parent release bucket", () => {
    const cfg = { ...base, r2_buckets: [{ binding: "SHOP_MEDIA", bucket_name: "hsk-ai-releases" }] };
    expect(() => validateWranglerConfig(cfg)).toThrow(BindingError);
  });

  it("rejects a duplicate environment", () => {
    expect(() => validateWranglerConfig({ ...base, env: { production: {} } })).toThrow(
      BindingError,
    );
  });

  it("rejects routes, an account id and workers.dev", () => {
    expect(() => validateWranglerConfig({ ...base, routes: ["shop.hskai.app/*"] })).toThrow();
    expect(() => validateWranglerConfig({ ...base, account_id: "abc" })).toThrow();
    expect(() => validateWranglerConfig({ ...base, workers_dev: true })).toThrow();
  });

  it("rejects a config without the SHOP_DB D1 binding", () => {
    expect(() => validateWranglerConfig({ ...base, d1_databases: [] })).toThrow(
      /missing D1 binding SHOP_DB/,
    );
    expect(() => {
      const rest: WranglerConfig = { ...base };
      delete rest.d1_databases;
      validateWranglerConfig(rest);
    }).toThrow(/missing D1 binding SHOP_DB/);
    expect(() =>
      validateWranglerConfig({
        ...base,
        d1_databases: [{ binding: "OTHER_DB", database_name: "hsk-ai-shop-local" }],
      }),
    ).toThrow(BindingError);
  });

  it("rejects a config without the SHOP_MEDIA R2 binding", () => {
    expect(() => validateWranglerConfig({ ...base, r2_buckets: [] })).toThrow(
      /missing R2 binding SHOP_MEDIA/,
    );
    expect(() => {
      const rest: WranglerConfig = { ...base };
      delete rest.r2_buckets;
      validateWranglerConfig(rest);
    }).toThrow(/missing R2 binding SHOP_MEDIA/);
    expect(() =>
      validateWranglerConfig({
        ...base,
        r2_buckets: [{ binding: "OTHER_MEDIA", bucket_name: "hsk-ai-shop-media-local" }],
      }),
    ).toThrow(BindingError);
  });

  it("rejects a credential placed in vars", () => {
    expect(() =>
      validateWranglerConfig({ ...base, vars: { ...base.vars, ZERNIO_API_KEY: "x" } }),
    ).toThrow(BindingError);
  });
});

describe("route-less production preparation (S02.01a, S13.04a)", () => {
  const resources = {
    accountId: "a".repeat(32),
    databaseId: "b896d63d-0e58-40bd-9582-24b7da89df9a",
  };
  const base = readWranglerConfig() as WranglerConfig;
  const config: WranglerConfig = {
    ...base,
    account_id: resources.accountId,
    preview_urls: false,
    d1_databases: [{
      binding: "SHOP_DB", database_id: resources.databaseId,
    }],
    r2_buckets: [{ binding: "SHOP_MEDIA", bucket_name: "hsk-ai-shop-media" }],
    vars: { SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN, RELEASE_FLAGS: "{}" },
  };

  it("rejects CLI-only D1 fields in the production upload descriptor", () => {
    for (const metadata of [{ database_name: "hsk-ai-shop" }, { migrations_dir: "../migrations" }]) {
      expect(() => validateProductionWranglerConfig({
        ...config,
        d1_databases: [{ binding: "SHOP_DB", database_id: resources.databaseId, ...metadata }],
      }, resources)).toThrow(BindingError);
    }
  });

  it("accepts the verified account and isolated resource descriptor but not as local config", () => {
    expect(() => validateProductionWranglerConfig(config, resources)).not.toThrow();
    expect(() => validateWranglerConfig(config)).toThrow(BindingError);
  });

  it("admits only the reviewed guest catalogue flags in the production descriptor validation", () => {
    expect(() => validateProductionWranglerConfig({
      ...config, vars: { ...config.vars, RELEASE_FLAGS: '{"catalog.laklak":true}' },
    }, resources)).not.toThrow();
    expect(() => validateProductionWranglerConfig({
      ...config, vars: { ...config.vars, RELEASE_FLAGS: '{"catalog.laklak":true,"catalog.china":true}' },
    }, resources)).not.toThrow();
    expect(() => validateProductionWranglerConfig({
      ...config, vars: { ...config.vars, RELEASE_FLAGS: '{"catalog.laklak":true,"parent.china":true}' },
    }, resources)).toThrow(BindingError);
  });

  it("keeps the checked-in production descriptor valid, with remote agent sign-in behind its rate limit", () => {
    const real = readWranglerConfig("wrangler.production.jsonc") as WranglerConfig;
    const ids = { accountId: String(real.account_id), databaseId: String(real.d1_databases?.[0]?.database_id) };
    expect(() => validateProductionWranglerConfig(real, ids)).not.toThrow();
    for (const ratelimits of [[], [{ name: "OTHER", namespace_id: "1", simple: {} }], [...(real.ratelimits ?? []), ...(real.ratelimits ?? [])]]) {
      expect(() => validateProductionWranglerConfig({ ...real, ratelimits }, ids)).toThrow(BindingError);
    }
    // The switch alone opens nothing.
    const vars = { SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN, RELEASE_FLAGS: String(real.vars?.RELEASE_FLAGS), SHOP_DB: { prepare() {} }, SHOP_MEDIA: { get() {} }, ASSETS: { fetch() {} } };
    expect(validateEnv(testEnvBindings(vars)).mcpOwnerOAuth).toBe(false);
    expect(validateEnv(testEnvBindings({ ...vars, SHOP_MCP_OAUTH_IP_LIMIT: { limit() {} } })).mcpOwnerOAuth).toBe(false);
    const flagOn={...vars,RELEASE_FLAGS:'{"agent.mcp_oauth":true}'};
    const { ratelimits, ...unlimited } = real;
    expect(ratelimits?.map(x=>x.name)).toEqual(["SHOP_MCP_OAUTH_IP_LIMIT","SHOP_MCP_OAUTH_GLOBAL_LIMIT"]);
    expect(()=>validateProductionWranglerConfig(unlimited,ids)).toThrow(BindingError);
    expect(()=>validateProductionWranglerConfig({...unlimited,vars:{...real.vars,RELEASE_FLAGS:"{}"}},ids)).not.toThrow();
    expect(validateEnv(testEnvBindings({ ...flagOn, SHOP_MCP_OAUTH_IP_LIMIT: { limit() {} }, SHOP_MCP_OAUTH_GLOBAL_LIMIT:{limit(){}} })).mcpOwnerOAuth).toBe(true);
    expect(validateEnv(testEnvBindings({ ...flagOn, SHOP_MCP_OAUTH_IP_LIMIT: { limit() {} } })).mcpOwnerOAuth).toBe(false);
    expect(validateEnv(testEnvBindings({ ...vars, SHOP_MCP_OAUTH_IP_LIMIT: { limit() {} }, RELEASE_FLAGS: "{}" })).mcpOwnerOAuth).toBe(false);
  });

  it.each([
    { workers_dev: true },
    { preview_urls: true },
    { route: { pattern: "shop.hskai.app", custom_domain: true } },
    { account_id: "b".repeat(32) },
    { d1_databases: base.d1_databases ?? [] },
    { r2_buckets: [{ binding: "SHOP_MEDIA", bucket_name: "hsk-ai-releases" }] },
    { vars: { ...config.vars, RELEASE_FLAGS: '{"checkout":true}' } },
    { vars: { ...config.vars, SHOP_ORIGIN: "https://hskai.app" } },
    { vars: { ...config.vars, TELEGRAM_BOT_TOKEN: "synthetic-only" } },
  ])("rejects unreviewed production descriptor override %j", (override) => {
    expect(() => validateProductionWranglerConfig({ ...config, ...override }, resources))
      .toThrow(BindingError);
  });

  it("boots the actual Worker on the exact origin against only disposable bindings", async () => {
    const { mf, db, media } = await localStack();
    try {
      await applyMigrations(db);
      const bindings = testEnvBindings({
        SHOP_ENV: "production",
        SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN,
        SHOP_DB: db,
        SHOP_MEDIA: media,
        ASSETS: { fetch: () => Promise.resolve(new Response("fixture")) },
      });
      expect(validateEnv(bindings)).toMatchObject({
        envName: "production", origin: SHOP_PRODUCTION_ORIGIN, rpId: "shop.hskai.app",
        bridge: null, releaseFlags: {},
      });
      const request = (path: string) => app.request(`${SHOP_PRODUCTION_ORIGIN}${path}`, {}, bindings);
      expect(await (await request("/api/v1/health")).json()).toEqual({ status: "ok" });
      expect((await request("/api/v1/catalog/home")).status).toBe(200);
      expect((await request("/api/v1/owner/catalog")).status).toBe(401);
      expect((await request("/api/v1/customer/orders")).status).toBe(401);

      for (const override of [
        { SHOP_ORIGIN: "https://hskai.app" },
        { SHOP_ORIGIN: "https://shop.hskai.app:8443" },
        { RELEASE_FLAGS: '{"customer_sign_in":true}' },
        { ASSETS: undefined },
        { SHOP_DB: {} },
        { SHOP_MEDIA: {} },
      ]) {
        expect(() => validateEnv({ ...bindings, ...override })).toThrow(BindingError);
      }
      // A misspelled setting closes its own feature, never the store.
      const misspelled = { ...bindings, SHOP_TELEGRAM_BOT_TOKENN: "12345678:" + "x".repeat(40), SERVICE: {} };
      expect(validateEnv(misspelled)).toMatchObject({ telegram: null, unknownSettings: ["SHOP_TELEGRAM_BOT_TOKENN", "SERVICE"] });
      expect((await app.request(`${SHOP_PRODUCTION_ORIGIN}/api/v1/catalog/home`, {}, misspelled)).status).toBe(200);
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await app.scheduled({} as ScheduledController, misspelled as unknown as Env);
      expect(log.mock.calls[0]).toEqual(["unknown settings", ["SHOP_TELEGRAM_BOT_TOKENN", "SERVICE"]]);
      log.mockRestore();
    } finally {
      await mf.dispose();
    }
  }, 30_000);

  it("keeps marketing.posts fail-closed until both the switch and a valid SHOP_ZERNIO_API_KEY are set", () => {
    const prodBase = {
      SHOP_ENV: "production",
      SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN,
      SHOP_DB: { prepare() {} },
      SHOP_MEDIA: { get() {} },
      ASSETS: { fetch() {} },
    };
    const real = readWranglerConfig("wrangler.production.jsonc") as WranglerConfig;
    const realFlags = JSON.parse(String(real.vars?.RELEASE_FLAGS ?? "{}")) as Record<string, unknown>;
    expect(realFlags["marketing.posts"]).not.toBe(true);

    // Off by default even with a key present.
    expect(
      validateEnv(testEnvBindings({ ...prodBase, RELEASE_FLAGS: "{}", SHOP_ZERNIO_API_KEY: "zernio_live_fixture_key_0001" })),
    ).toMatchObject({ zernio: null, marketingPostsEnabled: false, unknownSettings: [] });

    // Switch on without key or malformed key stays closed without breaking store.
    expect(
      validateEnv(testEnvBindings({ ...prodBase, RELEASE_FLAGS: '{"marketing.posts":true}' })),
    ).toMatchObject({ zernio: null, marketingPostsEnabled: false });
    expect(
      validateEnv(testEnvBindings({ ...prodBase, RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "short" })),
    ).toMatchObject({ zernio: null, marketingPostsEnabled: false });

    // Production with switch + valid key enables Zernio cleanly.
    expect(
      validateEnv(testEnvBindings({ ...prodBase, RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "zernio_live_fixture_key_0001" })),
    ).toMatchObject({ zernio: { apiKey: "zernio_live_fixture_key_0001" }, marketingPostsEnabled: true, unknownSettings: [] });

    // Loopback test accepts only synthetic test-zernio-* keys, never a live key.
    expect(
      validateEnv(testEnvBindings({ RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "zernio_live_fixture_key_0001" })),
    ).toMatchObject({ zernio: null, marketingPostsEnabled: false });
    expect(
      validateEnv(testEnvBindings({ RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "test-zernio-fixture_01" })),
    ).toMatchObject({ zernio: { apiKey: "test-zernio-fixture_01" }, marketingPostsEnabled: true });

    // Putting SHOP_ZERNIO_API_KEY into wrangler vars is rejected.
    expect(() =>
      validateWranglerConfig({ ...base, vars: { ...base.vars, SHOP_ZERNIO_API_KEY: "test-zernio-fixture_01" } }),
    ).toThrow(BindingError);
  });
});
