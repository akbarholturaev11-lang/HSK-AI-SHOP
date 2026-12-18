// Step 2.2. Binding types and fail-closed validation (PLAN S02.01a).
// Validation runs before any I/O: a wrong or missing binding stops the request.

export type ShopEnvName = "local" | "test";

export interface Env {
  SHOP_DB: D1Database;
  SHOP_MEDIA: R2Bucket;
  SHOP_ENV: string;
  // JSON object of release flags. Every flag stays false until an authorized
  // release step; an empty object means "all off".
  RELEASE_FLAGS: string;
}

// Parent HSK AI resources the Shop must never bind (PLAN S02.01a, A04–A06).
export const PARENT_RESOURCES: readonly string[] = ["hsk-ai-releases", "hsk-ai-statistics"];

const ALLOWED_ENVS: readonly ShopEnvName[] = ["local", "test"];
const REQUIRED_BINDINGS = ["SHOP_DB", "SHOP_MEDIA", "SHOP_ENV", "RELEASE_FLAGS"] as const;
const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY)/i;

export class BindingError extends Error {
  override name = "BindingError";
}

export interface ValidatedEnv {
  env: Env;
  envName: ShopEnvName;
  releaseFlags: Readonly<Record<string, false>>;
}

export function validateEnv(raw: unknown): ValidatedEnv {
  if (typeof raw !== "object" || raw === null) throw new BindingError("missing environment");
  const record = raw as Record<string, unknown>;
  for (const name of REQUIRED_BINDINGS) {
    if (record[name] === undefined || record[name] === null) {
      throw new BindingError(`missing binding ${name}`);
    }
  }
  for (const name of Object.keys(record)) {
    // No live credential may be injected into a local or test Worker.
    if (SECRET_NAME.test(name)) throw new BindingError(`unexpected credential binding ${name}`);
  }
  const envName = record["SHOP_ENV"];
  if (typeof envName !== "string" || !ALLOWED_ENVS.includes(envName as ShopEnvName)) {
    throw new BindingError("unsupported SHOP_ENV");
  }
  const releaseFlags = parseReleaseFlags(record["RELEASE_FLAGS"]);
  return { env: raw as Env, envName: envName as ShopEnvName, releaseFlags };
}

function parseReleaseFlags(value: unknown): Record<string, false> {
  if (typeof value !== "string") throw new BindingError("RELEASE_FLAGS must be a JSON string");
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new BindingError("RELEASE_FLAGS is not valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new BindingError("RELEASE_FLAGS must be an object");
  }
  for (const [flag, on] of Object.entries(parsed)) {
    if (on !== false) throw new BindingError(`release flag ${flag} must stay off`);
  }
  return parsed as Record<string, false>;
}

// Static check of the Worker configuration, run in tests and CI before any
// local Worker starts.
export interface WranglerConfig {
  name?: unknown;
  account_id?: unknown;
  routes?: unknown;
  route?: unknown;
  workers_dev?: unknown;
  env?: unknown;
  d1_databases?: { binding?: unknown; database_name?: unknown }[];
  r2_buckets?: { binding?: unknown; bucket_name?: unknown }[];
  vars?: Record<string, unknown>;
}

export function validateWranglerConfig(config: WranglerConfig): void {
  if (config.account_id !== undefined) throw new BindingError("account_id is not allowed");
  if (config.routes !== undefined || config.route !== undefined) {
    throw new BindingError("routes are not allowed");
  }
  if (config.workers_dev !== false) throw new BindingError("workers_dev must be false");
  // One environment only: a second named environment would be a duplicate.
  if (config.env !== undefined) throw new BindingError("named environments are not allowed");
  const names = [
    ...(config.d1_databases ?? []).map((d) => d.database_name),
    ...(config.r2_buckets ?? []).map((b) => b.bucket_name),
  ];
  for (const name of names) {
    if (typeof name !== "string" || !name.startsWith("hsk-ai-shop-")) {
      throw new BindingError(`resource ${String(name)} is not a Shop resource`);
    }
    if (PARENT_RESOURCES.includes(name)) throw new BindingError(`parent resource ${name}`);
  }
  const bindings = [
    ...(config.d1_databases ?? []).map((d) => d.binding),
    ...(config.r2_buckets ?? []).map((b) => b.binding),
  ];
  if (new Set(bindings).size !== bindings.length) throw new BindingError("duplicate binding");
  // The Worker cannot start without its own database and media bucket.
  if (!(config.d1_databases ?? []).some((d) => d.binding === "SHOP_DB")) {
    throw new BindingError("missing D1 binding SHOP_DB");
  }
  if (!(config.r2_buckets ?? []).some((b) => b.binding === "SHOP_MEDIA")) {
    throw new BindingError("missing R2 binding SHOP_MEDIA");
  }
  for (const key of Object.keys(config.vars ?? {})) {
    if (SECRET_NAME.test(key)) throw new BindingError(`credential in vars: ${key}`);
  }
}
