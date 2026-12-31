// Step 2.2. Binding types and fail-closed validation (PLAN S02.01a).
// Validation runs before any I/O: a wrong or missing binding stops the request.
import { pinnedIssuerConfigSchema, type PinnedIssuerConfig } from "@hsk-ai-shop/shared";
import { CATALOG_FLAGS } from "./catalog/offers";
import type { ParentSnapshotSettings } from "./parent/snapshot";

export interface P7RewardsBridgeSettings {
  parentOrigin: string;
  // Ed25519 private seed (32 bytes) used to sign Shop → HSK AI P7 tokens.
  signingKey: Uint8Array;
  // Ed25519 raw public key (32 bytes) verifying HSK AI → Shop milestone proofs.
  parentPublicKey: Uint8Array;
}

export type ShopEnvName = "local" | "test" | "production";

export const SHOP_PRODUCTION_ORIGIN = "https://shop.hskai.app";
// PLAN S12.04g, S14.03a. Sends the signed catalog to HSK AI. Off by default.
export const PARENT_SNAPSHOT_FLAG = "parent.snapshot";
// PLAN §3A. Customer sign-in with the shared HSK AI account. Off by default.
export const CUSTOMER_SIGN_IN_FLAG = "customer.signin";
export const MCP_OWNER_OAUTH_FLAG = "agent.mcp_oauth";
// Panel plan 4.3. Organic social posting via Zernio. Stays off until enabled
// and owner-named destinations are configured.
export const MARKETING_POSTS_FLAG = "marketing.posts";
// PLAN S10.02a–S10.05a (P7). Per-unit PRO QR claims and milestone LakLak
// coupon campaigns. Strictly OFF by default and independent of P3 sign-in.
export const P7_REWARDS_FLAG = "p7.rewards";
// Owner rule (2026-12-30): once the connected HSK AI Admin Panel covers all
// operational workflows, standalone `/admin/*` screens on Shop redirect to the
// parent Admin Panel while `/admin/settings`, `/admin/enroll` and MCP OAuth
// stay open for agent connections.
export const STANDALONE_ADMIN_CLOSED_FLAG = "admin.standalone_closed";

// How long a buyer's photo of the wanted item is kept: long enough for the
// search, the purchase, the delivery and a return.
export const REFERENCE_PHOTO_DAYS = 180;

export interface OAuthRateLimit { limit(input: {key:string}): Promise<{success:boolean}> }

export interface Env {
  SHOP_DB: D1Database;
  SHOP_MEDIA: R2Bucket;
  SHOP_ENV: string;
  // JSON object of release flags. A part that is not in it is off.
  RELEASE_FLAGS: string;
  // Step 3.2. The one browser origin allowed to change state (admin and
  // passkey ceremonies). https, or http on localhost for local work only.
  SHOP_ORIGIN: string;
  // Step 4.5. Owner bridge from the single admin panel. Both set or both
  // absent; absent means the bridge is off. The origin is the parent Admin
  // PWA origin; the key is its Ed25519 bridge public key, 32 bytes base64url.
  // A public key is not a secret.
  PARENT_ADMIN_ORIGIN?: string;
  PARENT_BRIDGE_PUBLIC_KEY?: string;
  // Dedicated Shop Worker secrets; never use parent or marketing credentials.
  SHOP_TELEGRAM_BOT_TOKEN?: string;
  SHOP_TELEGRAM_WEBHOOK_SECRET?: string;
  SHOP_TELEGRAM_BOT_USERNAME?: string;
  SHOP_TELEGRAM_NOTICES_FROM?: string;
  SHOP_REFUND_DESTINATION_HMAC_KEY?: string;
  // Panel plan 4.3. Dedicated Zernio API key for organic Instagram/Telegram
  // posts; a Worker secret, never placed in vars. Stays off until
  // marketing.posts is enabled and destinations are named.
  SHOP_ZERNIO_API_KEY?: string;
  // Catalog snapshots & P7 rewards bridge with HSK AI: its origin, the Shop's
  // own Ed25519 private key (32 bytes base64url, Worker secret) and HSK AI's
  // Ed25519 public key (32 bytes base64url, non-secret) for verifying learner
  // milestone proofs. Never the admin bridge key.
  SHOP_P7_PARENT_ORIGIN?: string;
  SHOP_P7_SIGNING_KEY?: string;
  SHOP_P7_PARENT_PUBLIC_KEY?: string;
  // HSK AI as the customer issuer, all six from its SHOP_CUSTOMER_* settings:
  // origin, client, audience, the client credential (a Worker secret), and the
  // key id with the raw Ed25519 public key, 32 bytes base64url.
  // Missing or damaged settings only keep sign-in closed.
  SHOP_CUSTOMER_ISSUER?: string;
  SHOP_CUSTOMER_CLIENT_ID?: string;
  SHOP_CUSTOMER_AUDIENCE?: string;
  SHOP_CUSTOMER_CLIENT_CREDENTIAL?: string;
  SHOP_CUSTOMER_SIGNING_KID?: string;
  SHOP_CUSTOMER_SIGNING_PUBLIC_KEY?: string;
  // A short photo lifetime and the delivery switch for tests on a loopback.
  SHOP_TEST_CUSTOM_REFERENCE_TTL_SECONDS?: string;
  SHOP_TEST_REVIEWED_CARRIER_DELIVERY?: string;
  SHOP_TEST_BANK_RATES?: string;
  // Optional Cloudflare Workers Static Assets binding serving Vite dist/index.html.
  ASSETS?: { fetch(input: Request | string): Promise<Response> };
  // Bounds anonymous calls to the OAuth endpoints; without it they stay closed.
  SHOP_MCP_OAUTH_IP_LIMIT?: OAuthRateLimit;
  SHOP_MCP_OAUTH_GLOBAL_LIMIT?: OAuthRateLimit;
}

// Parent HSK AI resources the Shop must never bind (PLAN S02.01a, A04–A06).
export const PARENT_RESOURCES: readonly string[] = ["hsk-ai-releases", "hsk-ai-statistics"];

const ALLOWED_ENVS: readonly ShopEnvName[] = ["local", "test", "production"];
const REQUIRED_BINDINGS = ["SHOP_DB", "SHOP_MEDIA", "SHOP_ENV", "RELEASE_FLAGS", "SHOP_ORIGIN"] as const;
const TELEGRAM_KEYS = ["SHOP_TELEGRAM_BOT_TOKEN", "SHOP_TELEGRAM_WEBHOOK_SECRET", "SHOP_TELEGRAM_BOT_USERNAME", "SHOP_TELEGRAM_NOTICES_FROM"] as const;
const SNAPSHOT_KEYS = ["SHOP_P7_PARENT_ORIGIN", "SHOP_P7_SIGNING_KEY"] as const;
const P7_REWARDS_KEYS = ["SHOP_P7_PARENT_PUBLIC_KEY"] as const;
const SIGN_IN_KEYS = [
  "SHOP_CUSTOMER_ISSUER", "SHOP_CUSTOMER_CLIENT_ID", "SHOP_CUSTOMER_AUDIENCE",
  "SHOP_CUSTOMER_CLIENT_CREDENTIAL", "SHOP_CUSTOMER_SIGNING_KID", "SHOP_CUSTOMER_SIGNING_PUBLIC_KEY",
] as const;
const BRIDGE_KEYS = ["PARENT_ADMIN_ORIGIN", "PARENT_BRIDGE_PUBLIC_KEY"] as const;
const KNOWN_SECRETS: readonly string[] = [...TELEGRAM_KEYS, "SHOP_P7_SIGNING_KEY", "SHOP_CUSTOMER_CLIENT_CREDENTIAL", "SHOP_ZERNIO_API_KEY"];
const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY|SIGNING_KEY|CREDENTIAL)/i;

export class BindingError extends Error {
  override name = "BindingError";
}

export interface ValidatedEnv {
  env: Env;
  envName: ShopEnvName;
  releaseFlags: Readonly<Record<string, boolean>>;
  // Not an ambient flag: only the Shop public catalog GETs, a buyer's own
  // favourites and the HSK AI snapshot read it. Search pages stay without
  // offers (PLAN S04.05a).
  guestShopLaklak: boolean;
  // Production shows goods the Shop buys in China for the customer.
  guestShopChina: boolean;
  customReferenceTtlSeconds: number | null;
  reviewedCarrierDelivery: boolean;
  // The Shop looks up the banks' yuan and dollar rates itself.
  bankRates: boolean;
  // Names in the production settings that nothing reads, usually a misspelling.
  unknownSettings: readonly string[];
  origin: string;
  // WebAuthn relying party id: the host of SHOP_ORIGIN.
  rpId: string;
  // Step 4.5. null while the owner bridge is off.
  bridge: BridgeSettings | null;
  telegram: TelegramSettings | null;
  // null unless the parent.snapshot switch is on and both settings are valid.
  parentSnapshot: ParentSnapshotSettings | null;
  // null unless the customer.signin switch is on and all its settings are valid.
  customerSignIn: CustomerSignInSettings | null;
  // Separate owner-approved OAuth transport, no change to legacy agent credentials.
  mcpOwnerOAuth: boolean;
  // null unless marketing.posts is on and SHOP_ZERNIO_API_KEY is valid.
  zernio: ZernioSettings | null;
  marketingPostsEnabled: boolean;
  // P7 reward campaigns & claims (Tasks 18.3–18.5). Off by default.
  rewardsEnabled: boolean;
  // null unless p7.rewards is on and SHOP_P7_PARENT_ORIGIN, SHOP_P7_SIGNING_KEY
  // and SHOP_P7_PARENT_PUBLIC_KEY are all valid.
  p7RewardsBridge: P7RewardsBridgeSettings | null;
  // Redirects standalone Shop admin screens (except `/admin/settings` and
  // `/admin/enroll`) to `bridge.parentOrigin/admin/` when bridge is configured.
  standaloneAdminClosed: boolean;
}

export interface ZernioSettings {
  readonly apiKey: string;
}

function readZernio(record: Record<string, unknown>, envName: ShopEnvName): ZernioSettings | null {
  const key = record.SHOP_ZERNIO_API_KEY;
  // Local/test use synthetic keys only, never a live Zernio credential.
  const pattern = envName === "production" ? /^[A-Za-z0-9_.-]{16,256}$/ : /^test-zernio-[A-Za-z0-9_-]{6,64}$/;
  if (typeof key !== "string" || !pattern.test(key)) return null;
  return { apiKey: key };
}

export interface CustomerSignInSettings {
  issuer: PinnedIssuerConfig;
  clientCredential: string;
  trustedJwks: { keys: { kid: string; kty: "OKP"; crv: "Ed25519"; alg: "EdDSA"; use: "sig"; x: string }[] };
}

function readCustomerSignIn(record: Record<string, unknown>, envName: ShopEnvName, shopOrigin: string): CustomerSignInSettings | null {
  const { SHOP_CUSTOMER_CLIENT_CREDENTIAL: clientCredential, SHOP_CUSTOMER_SIGNING_KID: kid, SHOP_CUSTOMER_SIGNING_PUBLIC_KEY: x } = record;
  if (envName === "local" || typeof clientCredential !== "string" || !/^[!-~]{32,256}$/.test(clientCredential) ||
      typeof kid !== "string" || typeof x !== "string" || !BASE64URL_32.test(x)) return null;
  try {
    const issuer = parseOrigin(record.SHOP_CUSTOMER_ISSUER).origin;
    if (issuer === shopOrigin) return null;
    // HTTPS on both sides is part of the shared contract schema.
    const pinned = pinnedIssuerConfigSchema.safeParse({
      issuer, clientId: record.SHOP_CUSTOMER_CLIENT_ID, audience: record.SHOP_CUSTOMER_AUDIENCE,
      tokenEndpoint: `${issuer}/oauth/token`, jwksUri: `${issuer}/.well-known/jwks.json`,
      registeredCallbacks: [`${shopOrigin}/api/v1/auth/callback`], allowedAlgorithms: ["EdDSA"],
      activeKeys: [{ kid, alg: "EdDSA", kty: "OKP", crv: "Ed25519", use: "sig", status: "active" }],
      maxClockSkewSeconds: 30, maxCodeAgeSeconds: 300,
    });
    // The same shape HSK AI and the code exchange accept, or nothing opens.
    if (!pinned.success || !/^[A-Za-z0-9._-]{4,128}$/.test(pinned.data.clientId)) return null;
    return {
      issuer: pinned.data, clientCredential,
      trustedJwks: { keys: [{ kid, kty: "OKP", crv: "Ed25519", alg: "EdDSA", use: "sig", x }] },
    };
  } catch {
    return null;
  }
}

// In production a missing or damaged bridge setting closes the bridge only,
// never the storefront.
function readProductionBridge(record: Record<string, unknown>, shopOrigin: string): BridgeSettings | null {
  try {
    const bridge = parseBridge(record.PARENT_ADMIN_ORIGIN, record.PARENT_BRIDGE_PUBLIC_KEY, shopOrigin);
    return bridge?.parentOrigin.startsWith("https:") ? bridge : null;
  } catch {
    return null;
  }
}

function readParentSnapshot(record: Record<string, unknown>, envName: ShopEnvName, shopOrigin: string): ParentSnapshotSettings | null {
  const key = record.SHOP_P7_SIGNING_KEY;
  if (envName === "local" || typeof key !== "string" || !BASE64URL_32.test(key)) return null;
  try {
    const parentOrigin = parseOrigin(record.SHOP_P7_PARENT_ORIGIN).origin;
    if (parentOrigin === shopOrigin || (envName === "production" && !parentOrigin.startsWith("https:"))) return null;
    return { parentOrigin, signingKey: decodeKey(key) };
  } catch {
    return null;
  }
}

function readP7RewardsBridge(record: Record<string, unknown>, envName: ShopEnvName, shopOrigin: string): P7RewardsBridgeSettings | null {
  const snapshot = readParentSnapshot(record, envName, shopOrigin);
  const pub = record.SHOP_P7_PARENT_PUBLIC_KEY;
  if (snapshot === null || typeof pub !== "string" || !BASE64URL_32.test(pub)) return null;
  try {
    return { ...snapshot, parentPublicKey: decodeKey(pub) };
  } catch {
    return null;
  }
}

export interface TelegramSettings {
  token: string;
  webhookSecret: string;
  username: string;
  noticesFrom?: string;
}

const TELEGRAM_NOTICES_SINCE = "2026-12-29T00:00:00.000Z";

function readTelegram(record: Record<string, unknown>, envName: ShopEnvName): TelegramSettings | null {
  const token = record.SHOP_TELEGRAM_BOT_TOKEN;
  const secret = record.SHOP_TELEGRAM_WEBHOOK_SECRET;
  const username = record.SHOP_TELEGRAM_BOT_USERNAME;
  // Missing, partial or malformed settings disable the bot only; storefront and Inbox remain available.
  // Local/test use a non-routable synthetic token only, never a real BotFather token.
  const tokenPattern = envName === "production" ? /^\d{5,16}:[A-Za-z0-9_-]{30,80}$/ : /^test-shop-[A-Za-z0-9_-]{6,50}$/;
  if (typeof token !== "string" || !tokenPattern.test(token) ||
      typeof secret !== "string" || !/^[A-Za-z0-9_-]{24,256}$/.test(secret) ||
      typeof username !== "string" || !/^[A-Za-z][A-Za-z0-9_]{1,28}bot$/i.test(username)) return null;
  // On since the bot began to promise a buyer the price in this chat. Any other
  // moment moves it; a word such as "off" stops the messages and nothing else.
  const cutoff = record.SHOP_TELEGRAM_NOTICES_FROM ?? TELEGRAM_NOTICES_SINCE;
  const parsed = typeof cutoff === "string" ? new Date(cutoff) : null;
  const noticesFrom = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString() === cutoff ? parsed.toISOString() : undefined;
  return { token, webhookSecret: secret, username, ...(noticesFrom ? { noticesFrom } : {}) };
}

export interface BridgeSettings {
  parentOrigin: string;
  // Raw Ed25519 public key, 32 bytes.
  publicKey: Uint8Array;
}

export function validateEnv(raw: unknown): ValidatedEnv {
  if (typeof raw !== "object" || raw === null) throw new BindingError("missing environment");
  const record = raw as Record<string, unknown>;
  for (const name of REQUIRED_BINDINGS) {
    if (record[name] === undefined || record[name] === null) {
      throw new BindingError(`missing binding ${name}`);
    }
  }
  const envName = record["SHOP_ENV"];
  for (const name of Object.keys(record)) {
    // No live credential may be injected into a local or test Worker.
    if (envName !== "production" && SECRET_NAME.test(name) && !KNOWN_SECRETS.includes(name)) throw new BindingError(`unexpected credential binding ${name}`);
  }
  if (typeof envName !== "string" || !ALLOWED_ENVS.includes(envName as ShopEnvName)) {
    throw new BindingError("unsupported SHOP_ENV");
  }
  const { origin, rpId } = parseOrigin(record["SHOP_ORIGIN"]);
  const loopbackLaklakFixture = envName === "test" && ["localhost", "127.0.0.1", "[::1]"].includes(rpId);
  const release = parseReleaseFlags(
    record["RELEASE_FLAGS"],
    envName === "production" ? "production_guest" : loopbackLaklakFixture ? "loopback_fixture" : false,
  );
  const rawReferenceFixtureTtl = record.SHOP_TEST_CUSTOM_REFERENCE_TTL_SECONDS;
  // Open on the site since the launch (owner, 2026-12-28); tests set their own.
  const customReferenceTtlSeconds = envName === "production" ? REFERENCE_PHOTO_DAYS * 86_400 : loopbackLaklakFixture &&
    typeof rawReferenceFixtureTtl === "string" && /^[1-9][0-9]{0,3}$/.test(rawReferenceFixtureTtl) &&
    Number(rawReferenceFixtureTtl) <= 3600 ? Number(rawReferenceFixtureTtl) : null;
  const reviewedCarrierDelivery = envName === "production" || (loopbackLaklakFixture && record.SHOP_TEST_REVIEWED_CARRIER_DELIVERY === "true");
  const bankRates = envName === "production" || record.SHOP_TEST_BANK_RATES === "true";
  const telegram = readTelegram(record, envName as ShopEnvName);
  const { switches, ...flags } = release;
  const parentSnapshot = switches.has(PARENT_SNAPSHOT_FLAG) ? readParentSnapshot(record, envName as ShopEnvName, origin) : null;
  const customerSignIn = switches.has(CUSTOMER_SIGN_IN_FLAG) ? readCustomerSignIn(record, envName as ShopEnvName, origin) : null;
  const hasLimiter = (v:unknown) => !!v && typeof (v as OAuthRateLimit).limit === "function";
  const mcpOwnerOAuth = switches.has(MCP_OWNER_OAUTH_FLAG) && hasLimiter(record.SHOP_MCP_OAUTH_IP_LIMIT) && hasLimiter(record.SHOP_MCP_OAUTH_GLOBAL_LIMIT);
  const zernio = switches.has(MARKETING_POSTS_FLAG) ? readZernio(record, envName as ShopEnvName) : null;
  const marketingPostsEnabled = zernio !== null;
  const rewardsEnabled = switches.has(P7_REWARDS_FLAG);
  const p7RewardsBridge = rewardsEnabled ? readP7RewardsBridge(record, envName as ShopEnvName, origin) : null;
  const standaloneAdminClosed = switches.has(STANDALONE_ADMIN_CLOSED_FLAG);
  if (envName === "production") {
    if (origin !== SHOP_PRODUCTION_ORIGIN) throw new BindingError("wrong production SHOP_ORIGIN");
    // A misspelled name is read by nothing: its own feature stays closed and the
    // store stays open (owner, 2026-12-28). The hourly turn names it in the log.
    const known: readonly string[] = [...REQUIRED_BINDINGS, "ASSETS", ...TELEGRAM_KEYS, ...SNAPSHOT_KEYS, ...P7_REWARDS_KEYS, ...SIGN_IN_KEYS, ...BRIDGE_KEYS, "SHOP_REFUND_DESTINATION_HMAC_KEY", "SHOP_ZERNIO_API_KEY", "SHOP_MCP_OAUTH_IP_LIMIT", "SHOP_MCP_OAUTH_GLOBAL_LIMIT"];
    const unknownSettings = Object.keys(record).filter((name) => !known.includes(name));
    // Only these resources are currently reviewed for production. Provider
    // credentials are separate releases, not env overrides.
    requireMethod(record["SHOP_DB"], "prepare", "SHOP_DB");
    requireMethod(record["SHOP_MEDIA"], "get", "SHOP_MEDIA");
    requireMethod(record["ASSETS"], "fetch", "ASSETS");
    return { env: raw as Env, envName, ...flags, customReferenceTtlSeconds, reviewedCarrierDelivery, bankRates, origin, rpId, bridge: readProductionBridge(record, origin), telegram, parentSnapshot, customerSignIn, mcpOwnerOAuth, zernio, marketingPostsEnabled, rewardsEnabled, p7RewardsBridge, standaloneAdminClosed, unknownSettings };
  }
  const bridge = parseBridge(record["PARENT_ADMIN_ORIGIN"], record["PARENT_BRIDGE_PUBLIC_KEY"], origin);
  return { env: raw as Env, envName: envName as ShopEnvName, ...flags, customReferenceTtlSeconds, reviewedCarrierDelivery, bankRates, origin, rpId, bridge, telegram, parentSnapshot, customerSignIn, mcpOwnerOAuth, zernio, marketingPostsEnabled, rewardsEnabled, p7RewardsBridge, standaloneAdminClosed, unknownSettings: [] };
}

function allowKeys(value: object, allowed: readonly string[], context: string): void {
  if (Object.keys(value).some((name) => !allowed.includes(name))) {
    throw new BindingError(`unexpected ${context}`);
  }
}

function requireMethod(value: unknown, method: string, binding: string): void {
  if (typeof value !== "object" || value === null ||
      typeof (value as Record<string, unknown>)[method] !== "function") {
    throw new BindingError(`invalid binding ${binding}`);
  }
}

const BASE64URL_32 = /^[A-Za-z0-9_-]{43}$/;

function decodeKey(key: string): Uint8Array {
  const bytes = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/") + "="), (ch) => ch.charCodeAt(0));
  if (bytes.length !== 32) throw new BindingError("a key must be 32 bytes base64url");
  return bytes;
}

export function parseBridge(origin: unknown, key: unknown, shopOrigin: string): BridgeSettings | null {
  if (origin === undefined && key === undefined) return null;
  if (typeof origin !== "string" || typeof key !== "string") {
    throw new BindingError("PARENT_ADMIN_ORIGIN and PARENT_BRIDGE_PUBLIC_KEY are set together");
  }
  let parentOrigin: string;
  try {
    parentOrigin = parseOrigin(origin).origin;
  } catch {
    throw new BindingError("PARENT_ADMIN_ORIGIN must be https or local http and a bare origin");
  }
  if (parentOrigin === shopOrigin) throw new BindingError("PARENT_ADMIN_ORIGIN must differ from SHOP_ORIGIN");
  if (!BASE64URL_32.test(key)) throw new BindingError("PARENT_BRIDGE_PUBLIC_KEY must be 32 bytes base64url");
  return { parentOrigin, publicKey: decodeKey(key) };
}

const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

export function parseOrigin(value: unknown): { origin: string; rpId: string } {
  if (typeof value !== "string") throw new BindingError("SHOP_ORIGIN must be a string");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BindingError("SHOP_ORIGIN is not a URL");
  }
  const secure = url.protocol === "https:";
  const local = url.protocol === "http:" && LOCAL_HOSTS.includes(url.hostname);
  if (!secure && !local) throw new BindingError("SHOP_ORIGIN must be https or local http");
  if (url.origin !== value) throw new BindingError("SHOP_ORIGIN must be a bare origin");
  return { origin: url.origin, rpId: url.hostname };
}

function parseReleaseFlags(
  value: unknown,
  laklakMode: false | "loopback_fixture" | "production_guest" = false,
): Pick<ValidatedEnv, "releaseFlags" | "guestShopLaklak" | "guestShopChina"> & { switches: ReadonlySet<string> } {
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
  const ambient: [string, boolean][] = [];
  let guestShopLaklak = false, guestShopChina = false;
  const switches = new Set<string>();
  for (const [flag, on] of Object.entries(parsed)) {
    if (on === false) {
      ambient.push([flag, false]);
    } else if ((flag === PARENT_SNAPSHOT_FLAG || flag === CUSTOMER_SIGN_IN_FLAG || flag === MCP_OWNER_OAUTH_FLAG || flag === MARKETING_POSTS_FLAG || flag === P7_REWARDS_FLAG || flag === STANDALONE_ADMIN_CLOSED_FLAG) && on === true && laklakMode) {
      // Not ambient: each is read only by its own part, together with its settings.
      switches.add(flag);
    } else if (flag === CATALOG_FLAGS.laklak && on === true && laklakMode) {
      // The isolated #13 loopback fixture keeps its existing test-only
      // ambient flag. Production cannot activate any ambient feature.
      if (laklakMode === "loopback_fixture") ambient.push([flag, true]);
      else guestShopLaklak = true;
    } else if (flag === CATALOG_FLAGS.china && on === true && laklakMode) {
      if (laklakMode === "loopback_fixture") ambient.push([flag, true]);
      else guestShopChina = true;
    } else {
      throw new BindingError(`release flag ${flag} must stay off`);
    }
  }
  return { releaseFlags: Object.fromEntries(ambient), guestShopLaklak, guestShopChina, switches };
}

// Static check of the Worker configuration, run in tests and CI before any
// local Worker starts.
export interface WranglerConfig {
  name?: unknown;
  main?: unknown;
  compatibility_date?: unknown;
  account_id?: unknown;
  routes?: unknown;
  route?: unknown;
  workers_dev?: unknown;
  preview_urls?: unknown;
  env?: unknown;
  d1_databases?: {
    binding?: unknown; database_name?: unknown; database_id?: unknown; migrations_dir?: unknown;
  }[];
  r2_buckets?: { binding?: unknown; bucket_name?: unknown }[];
  ratelimits?: { name?: unknown; namespace_id?: unknown; simple?: unknown }[];
  vars?: Record<string, unknown>;
  assets?: {
    directory?: unknown;
    binding?: unknown;
    html_handling?: unknown;
    not_found_handling?: unknown;
    run_worker_first?: unknown;
  };
}

export function validateWranglerConfig(config: WranglerConfig): void {
  if (config.account_id !== undefined) throw new BindingError("account_id is not allowed");
  if (config.routes !== undefined || config.route !== undefined) {
    throw new BindingError("routes are not allowed");
  }
  if (config.workers_dev !== false) throw new BindingError("workers_dev must be false");
  // One environment only: a second named environment would be a duplicate.
  if (config.env !== undefined) throw new BindingError("named environments are not allowed");
  const assets = validateShopAssets(config.assets);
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
    assets.binding,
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

function validateShopAssets(assets: WranglerConfig["assets"]): NonNullable<WranglerConfig["assets"]> {
  const first = assets?.run_worker_first;
  if (
    assets?.binding !== "ASSETS" || assets.directory !== "../frontend/dist" ||
    assets.html_handling !== "none" || assets.not_found_handling !== "none" ||
    !Array.isArray(first) || first.length !== 3 ||
    !["/", "/index.html", "/api/*"].every((route) => first.includes(route))
  ) {
    throw new BindingError("use the built Shop assets and keep routing in Hono");
  }
  return assets;
}

export interface ShopProductionResources {
  // Match the already verified Cloudflare account and D1 ID, not just names.
  accountId: string;
  databaseId: string;
}

// Separate route-less production build descriptor. This is not release
// authorization, and must not be passed to a live deploy.
export function validateProductionWranglerConfig(
  config: WranglerConfig,
  resources: ShopProductionResources,
): void {
  allowKeys(config, [
    "$schema", "name", "main", "compatibility_date", "account_id", "workers_dev",
    "preview_urls", "assets", "d1_databases", "r2_buckets", "ratelimits", "vars",
  ], "production Wrangler property");
  if (
    config.name !== "hsk-ai-shop-api" || config.main !== "src/index.ts" ||
    config.compatibility_date !== "2026-12-01" ||
    !/^[0-9a-f]{32}$/.test(resources.accountId) || config.account_id !== resources.accountId ||
    config.workers_dev !== false || config.preview_urls !== false
  ) {
    throw new BindingError("wrong or publicly routed production Worker");
  }
  const assets = validateShopAssets(config.assets);
  allowKeys(assets, [
    "binding", "directory", "html_handling", "not_found_handling", "run_worker_first",
  ], "production asset setting");
  const db = config.d1_databases?.[0];
  if (
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(resources.databaseId) ||
    resources.databaseId === "00000000-0000-0000-0000-000000000000" ||
    config.d1_databases?.length !== 1 || db?.binding !== "SHOP_DB" ||
    db.database_id !== resources.databaseId
  ) {
    throw new BindingError("wrong production SHOP_DB");
  }
  allowKeys(db, ["binding", "database_id"], "production D1 setting");
  const media = config.r2_buckets?.[0];
  if (
    config.r2_buckets?.length !== 1 || media?.binding !== "SHOP_MEDIA" ||
    media.bucket_name !== "hsk-ai-shop-media"
  ) {
    throw new BindingError("wrong production SHOP_MEDIA");
  }
  allowKeys(media, ["binding", "bucket_name"], "production R2 setting");
  if(config.ratelimits !== undefined) {
    const limits=config.ratelimits;
    if(limits.length!==2 || new Set(limits.map(x=>x.name)).size!==2 || !limits.some(x=>x.name==="SHOP_MCP_OAUTH_IP_LIMIT") || !limits.some(x=>x.name==="SHOP_MCP_OAUTH_GLOBAL_LIMIT") || new Set(limits.map(x=>x.namespace_id)).size!==2) throw new BindingError("wrong production rate limits");
    for(const limit of limits) {
      allowKeys(limit,["name","namespace_id","simple"],"production rate limit setting");
      const simple=limit.simple as {limit?:number;period?:number}|undefined;
      if(typeof limit.namespace_id!=="string"||!/^\d+$/.test(limit.namespace_id)||!simple||simple.period!==60||simple.limit!==(limit.name==="SHOP_MCP_OAUTH_IP_LIMIT"?30:300)) throw new BindingError("wrong production rate limit values");
      allowKeys(simple,["limit","period"],"production rate limit value");
    }
  }
  const vars = config.vars;
  if (vars?.SHOP_ENV !== "production" || vars.SHOP_ORIGIN !== SHOP_PRODUCTION_ORIGIN) {
    throw new BindingError("wrong production environment variables");
  }
  allowKeys(vars, ["SHOP_ENV", "SHOP_ORIGIN", "RELEASE_FLAGS"], "production variable");
  const {switches}=parseReleaseFlags(vars.RELEASE_FLAGS, "production_guest");
  if(switches.has(MCP_OWNER_OAUTH_FLAG)&&config.ratelimits===undefined) throw new BindingError("OAuth requires both production rate limits");
}
