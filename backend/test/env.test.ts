// Step 2.2 binding isolation checks.
import { describe, expect, it } from "vitest";
import { BindingError, validateEnv, validateWranglerConfig, type WranglerConfig } from "../src/env";
import { readWranglerConfig, testEnvBindings } from "./helpers";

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

  it("rejects an injected live token", () => {
    expect(() => validateEnv(testEnvBindings({ TELEGRAM_BOT_TOKEN: "123:abc" }))).toThrow(
      BindingError,
    );
  });

  it("rejects a production environment name", () => {
    expect(() => validateEnv(testEnvBindings({ SHOP_ENV: "production" }))).toThrow(BindingError);
  });

  it("rejects any release flag that is on", () => {
    expect(() =>
      validateEnv(testEnvBindings({ RELEASE_FLAGS: JSON.stringify({ china_checkout: true }) })),
    ).toThrow(BindingError);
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
