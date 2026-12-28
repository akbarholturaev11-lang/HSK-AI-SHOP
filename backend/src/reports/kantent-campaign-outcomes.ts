// Fixed read-only server-to-server export of the existing Shop outcome.
// Dedicated fingerprint, expiry, no owner cookie, OAuth credential, writes or attribution.
import type { Env } from "../env";
import { shopCampaignOutcomes } from "./campaign-outcomes";

const EXACT_PATH = /^\/internal\/kantent\/campaign-outcomes\/(exp_[a-zA-Z0-9_-]{6,60})$/;
const HASH = /^[a-f0-9]{64}$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

type OutcomeEnv = Pick<Env, "SHOP_DB" | "SHOP_ORIGIN" | "SHOP_KANTENT_OUTCOMES_TOKEN_SHA256" | "SHOP_KANTENT_OUTCOMES_EXPIRES_AT">;
type Reader = (db: D1Database, experimentId: string) => Promise<unknown>;

const response = (status: number, value: unknown, headers: Record<string, string> = {}) =>
  Response.json(value, { status, headers: {
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", ...headers,
  } });
const unavailable = () => response(404, { error: "unavailable" });
const unauthorized = () => response(401, { error: "unauthorized" });
const unavailableAggregate = () => response(503, { error: "aggregate_unavailable" });
const exactKeys = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const iso = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v)) && new Date(Date.parse(v)).toISOString() === v;
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

// The producer remains the only source of truth; this guard prevents a future
// reader change or corrupt stored evidence from exporting extra/raw fields.
function validAggregate(value: unknown, now: number): boolean {
  if (!exactKeys(value, ["version", "product", "revision", "level", "campaign", "source", "from", "until", "asOf", "complete", "counts"]) ||
      value.version !== 1 || value.product !== "shop" || value.level !== "campaign" || value.source !== null ||
      !count(value.revision) || value.revision < 1 ||
      typeof value.campaign !== "string" || !/^[a-z][a-z0-9-]{1,39}$/.test(value.campaign) || /[0-9]{6}/.test(value.campaign) ||
      !iso(value.from) || !iso(value.until) || !iso(value.asOf) || value.from >= value.until ||
      value.until > value.asOf || Date.parse(value.asOf) > now || typeof value.complete !== "boolean" ||
      !exactKeys(value.counts, ["requests", "convertedRequests", "sales", "refunds", "revenueMinor", "returnedMinor", "costMinor"])) return false;
  const c = value.counts;
  // The current canonical facts cannot prove request-to-sale conversion.
  if (c.convertedRequests !== null) return false;
  if (!value.complete) return Object.values(c).every(v => v === null);
  return count(c.requests) && count(c.sales) && count(c.refunds) && count(c.revenueMinor) &&
    count(c.returnedMinor) && c.returnedMinor <= c.revenueMinor &&
    (c.costMinor === null || count(c.costMinor));
}

async function tokenMatches(raw: string, expected: string): Promise<boolean> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  const actual = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  // Both strings have fixed length 64. Avoid an early return at a differing byte.
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// read/clock are internal synthetic-test seams only. HTTP input cannot supply them.
export async function kantentCampaignOutcomes(
  request: Request, env: OutcomeEnv, { read = shopCampaignOutcomes, clock = Date.now }: { read?: Reader; clock?: () => number } = {},
): Promise<Response> {
  const url = new URL(request.url);
  const expected = env.SHOP_KANTENT_OUTCOMES_TOKEN_SHA256;
  const expires = env.SHOP_KANTENT_OUTCOMES_EXPIRES_AT;
  const observed = clock();
  // Optional settings never enable another route and malformed settings must
  // not interfere with normal Shop traffic. Expired/absent scope is closed.
  if (url.origin !== env.SHOP_ORIGIN || typeof expected !== "string" || !HASH.test(expected) ||
      !iso(expires) || !Number.isSafeInteger(observed) || observed >= Date.parse(expires)) return unavailable();
  if (request.method !== "GET") return response(405, { error: "method_not_allowed" }, { Allow: "GET" });
  const experimentId = EXACT_PATH.exec(url.pathname)?.[1];
  if (!experimentId || url.search || url.hash || request.body !== null) return response(400, { error: "invalid_request" });
  const token = BEARER.exec(request.headers.get("Authorization") ?? "")?.[1];
  // This lane cannot use a browser/owner session or another credential type.
  if (!token || request.headers.has("Cookie") || !await tokenMatches(token, expected)) return unauthorized();
  const stillLive = (at: number) => Number.isSafeInteger(at) && at < Date.parse(expires);
  if (!stillLive(clock())) return unauthorized();
  try {
    const result = await read(env.SHOP_DB, experimentId);
    const finished = clock();
    if (!stillLive(finished)) return unauthorized();
    if (result === null) return response(404, { error: "not_found" });
    if (!validAggregate(result, finished)) return unavailableAggregate();
    return response(200, result);
  } catch {
    return unavailableAggregate(); // never expose SQL, stored IDs or error detail
  }
}

