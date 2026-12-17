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

  it.each(["SHOP_DB", "SHOP_MEDIA", "SHOP_ENV", "RELEASE_FLAGS"])(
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

  it("rejects a credential placed in vars", () => {
    expect(() =>
      validateWranglerConfig({ ...base, vars: { ...base.vars, ZERNIO_API_KEY: "x" } }),
    ).toThrow(BindingError);
  });
});
