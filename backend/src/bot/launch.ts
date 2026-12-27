// Step 7.9. Shop Telegram Mini App launch verification, replay protection,
// approved destination restore, and shared local owner session resolution
// (PLAN §3A, S05.04a).
//
// Security invariants:
// - Verifies ONLY Shop bot HMAC-SHA256 initData (never parent HSK AI bot).
// - Never trusts client-supplied identity or unverified initDataUnsafe.
// - Enforces freshness (max 300s age, max 30s future skew) and single-use replay.
// - Public launch for an unknown user creates NO customer.
// - Respects explicit signed-out state without silent re-entry.
import { digestToken, issueCredential } from "../auth/credentials";
import { CUSTOMER_SESSION_TTL_SECONDS } from "../auth/exchange";
import type { TelegramSubjectResolver } from "../auth/parent-telegram-subject";

export const MAX_LAUNCH_AGE_SECONDS = 300;
export const MAX_FUTURE_SKEW_SECONDS = 30;

export type MiniAppLaunchError =
  | "malformed_init_data"
  | "invalid_bot_signature"
  | "launch_expired"
  | "clock_skew_exceeded"
  | "launch_replayed"
  | "account_deleted"
  | "revoked_epoch"
  | "owner_switch_required";

const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;

/**
 * Maps a Telegram Mini App `start_param` strictly to an approved internal Shop
 * destination. Arbitrary URLs, traversal, and auth/admin paths fall back to "/".
 */
export function parseMiniAppStartParam(startParam: string | null | undefined): string {
  if (!startParam) return "/";
  const trimmed = startParam.trim();
  if (trimmed === "" || trimmed === "home") return "/";
  if (trimmed === "order") return "/order";
  if (trimmed === "orders") return "/orders";
  if (trimmed === "inbox") return "/notifications";
  if (trimmed === "favorites") return "/favorites";
  if (trimmed.startsWith("p_")) {
    const slug = trimmed.slice(2);
    if (SAFE_SLUG.test(slug)) return `/p/${slug}`;
  }
  return "/";
}

function hexFromBytes(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

/**
 * Computes the standard Telegram WebApp HMAC-SHA256 signature over sorted
 * `key=value` initData entries (excluding `hash`).
 */
export async function computeTelegramWebAppHash(
  params: URLSearchParams,
  botSecret: string,
): Promise<string> {
  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k === "hash") continue;
    pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");
  const secretKey = await hmacSha256(new TextEncoder().encode("WebAppData"), botSecret);
  const digest = await hmacSha256(secretKey, dataCheckString);
  return hexFromBytes(digest);
}

export interface VerifyMiniAppLaunchInput {
  /** Raw query-encoded Telegram WebApp.initData string. */
  rawInitData: string;
  /** Shop-specific bot verification secret (NEVER the parent HSK AI bot token). */
  shopBotSecret: string;
  /** Confidential issuer adapter, called only after verified single-use initData. */
  resolveTelegramSubject?: TelegramSubjectResolver;
  /** Optional explicit signed-out flag from the host surface. */
  respectSignedOut?: boolean;
  activeShopCustomerId?: string | null;
  /** Optional override start_param if not present inside initData. */
  startParam?: string | null;
}

export type VerifyMiniAppLaunchResult =
  | {
      ok: true;
      authenticated: true;
      customerId: string;
      sessionToken: string;
      sessionCredentialId: string;
      expiresAt: string;
      destination: string;
      signedOutPreserved: false;
      errorCode: null;
    }
  | {
      ok: true;
      authenticated: false;
      customerId: null;
      sessionToken: null;
      sessionCredentialId: null;
      expiresAt: null;
      destination: string;
      signedOutPreserved: boolean;
      errorCode: null;
    }
  | {
      ok: false;
      authenticated: false;
      customerId: null;
      sessionToken: null;
      sessionCredentialId: null;
      expiresAt: null;
      destination: string;
      signedOutPreserved: false;
      errorCode: MiniAppLaunchError;
    };

function failLaunch(
  errorCode: MiniAppLaunchError,
  destination = "/",
): VerifyMiniAppLaunchResult {
  return {
    ok: false,
    authenticated: false,
    customerId: null,
    sessionToken: null,
    sessionCredentialId: null,
    expiresAt: null,
    destination,
    signedOutPreserved: false,
    errorCode,
  };
}

interface VerifiedIdentityRow {
  customer_id: string;
  status: "active" | "pending" | "revoked" | "deleted";
  customer_status: "active" | "restricted" | "deleted";
}

export async function verifyMiniAppLaunch(
  db: D1Database,
  input: VerifyMiniAppLaunchInput,
  now: Date = new Date(),
): Promise<VerifyMiniAppLaunchResult> {
  const raw = input.rawInitData.trim();
  if (!raw || !input.shopBotSecret) {
    return failLaunch("malformed_init_data");
  }

  const params = new URLSearchParams(raw);
  if (new Set(params.keys()).size !== [...params.keys()].length) return failLaunch("malformed_init_data");
  const receivedHash = params.get("hash");
  const authDateRaw = params.get("auth_date");
  const userJson = params.get("user");
  const startParam = params.get("start_param") ?? input.startParam ?? null;
  const destination = parseMiniAppStartParam(startParam);

  if (!receivedHash || !/^[0-9a-f]{64}$/i.test(receivedHash) || !authDateRaw || !userJson) {
    return failLaunch("malformed_init_data", destination);
  }

  const authDate = Number(authDateRaw);
  if (!Number.isSafeInteger(authDate) || authDate <= 0) {
    return failLaunch("malformed_init_data", destination);
  }

  // Verify cryptographic signature bound strictly to the Shop bot secret.
  const expectedHash = await computeTelegramWebAppHash(params, input.shopBotSecret);
  if (!constantTimeEqualHex(receivedHash.toLowerCase(), expectedHash)) {
    return failLaunch("invalid_bot_signature", destination);
  }

  // Enforce freshness and future skew bounds.
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (authDate > nowSeconds + MAX_FUTURE_SKEW_SECONDS) {
    return failLaunch("clock_skew_exceeded", destination);
  }
  if (nowSeconds - authDate > MAX_LAUNCH_AGE_SECONDS) {
    return failLaunch("launch_expired", destination);
  }

  // Extract verified Telegram user ID ONLY from the signed initData payload.
  let verifiedTelegramUserId: string;
  try {
    const parsedUser = JSON.parse(userJson) as { id?: unknown };
    if (
      typeof parsedUser !== "object" ||
      parsedUser === null ||
      (typeof parsedUser.id !== "number" && typeof parsedUser.id !== "string")
    ) {
      return failLaunch("malformed_init_data", destination);
    }
    if (typeof parsedUser.id === "number" && !Number.isSafeInteger(parsedUser.id)) return failLaunch("malformed_init_data", destination);
    const idStr = String(parsedUser.id);
    if (!/^[1-9][0-9]{0,19}$/.test(idStr)) {
      return failLaunch("malformed_init_data", destination);
    }
    verifiedTelegramUserId = idStr;
  } catch {
    return failLaunch("malformed_init_data", destination);
  }

  // Atomic single-use replay check.
  const proofDigest = await digestToken(expectedHash);
  const expiresAtIso = new Date((authDate + MAX_LAUNCH_AGE_SECONDS) * 1000).toISOString();
  const consumed = await db
    .prepare(
      `INSERT INTO miniapp_launch_replays (proof_digest, telegram_user_id, auth_date, expires_at, consumed_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (proof_digest) DO NOTHING`,
    )
    .bind(proofDigest, verifiedTelegramUserId, authDate, expiresAtIso, now.toISOString())
    .run();

  if (consumed.meta.changes !== 1) {
    return failLaunch("launch_replayed", destination);
  }

  // Respect explicit sign-out on this surface: stay guest, zero private state.
  if (input.respectSignedOut) {
    if (input.activeShopCustomerId) return failLaunch("owner_switch_required", destination);
    return {
      ok: true,
      authenticated: false,
      customerId: null,
      sessionToken: null,
      sessionCredentialId: null,
      expiresAt: null,
      destination,
      signedOutPreserved: true,
      errorCode: null,
    };
  }

  // Match the very same Shop-scoped alias that the parent emits on
  // explicit Telegram sign-in. A raw-ID or old prefixed-ID fallback would
  // split owners across surfaces. Missing/unavailable issuer stays guest.
  let verifiedTelegramSub: string | null = null;
  try {
    verifiedTelegramSub = await input.resolveTelegramSubject?.(verifiedTelegramUserId) ?? null;
  } catch { /* Guest fallback is fail-closed. */ }
  if (verifiedTelegramSub === null || !/^[0-9a-f]{64}$/.test(verifiedTelegramSub)) {
    if (input.activeShopCustomerId) return failLaunch("owner_switch_required", destination);
    return { ok: true, authenticated: false, customerId: null, sessionToken: null,
      sessionCredentialId: null, expiresAt: null, destination, signedOutPreserved: false, errorCode: null };
  }
  const rows = (
    await db
      .prepare(
        `SELECT ci.customer_id, ci.status, c.status AS customer_status
         FROM customer_identities ci
         JOIN customers c ON c.id = ci.customer_id
         WHERE ci.kind = 'verified_telegram' AND ci.subject = ?`,
      )
      .bind(verifiedTelegramSub)
      .all<VerifiedIdentityRow>()
  ).results;

  for (const row of rows) {
    if (row.status === "deleted" || row.customer_status === "deleted") {
      return failLaunch("account_deleted", destination);
    }
    if (row.status === "revoked") {
      return failLaunch("revoked_epoch", destination);
    }
  }

  const activeRows = rows.filter((r) => r.status === "active");
  if (new Set(activeRows.map((r) => r.customer_id)).size > 1) return failLaunch("owner_switch_required", destination);
  const active = activeRows[0] ?? null;

  // Public launch alone creates NO customer (S05.04a).
  if (active === null) {
    if (input.activeShopCustomerId) return failLaunch("owner_switch_required", destination);
    return {
      ok: true,
      authenticated: false,
      customerId: null,
      sessionToken: null,
      sessionCredentialId: null,
      expiresAt: null,
      destination,
      signedOutPreserved: false,
      errorCode: null,
    };
  }

  if (input.activeShopCustomerId && input.activeShopCustomerId !== active.customer_id) {
    return failLaunch("owner_switch_required", destination);
  }

  const issued = await issueCredential(db, {
    kind: "customer",
    ref: active.customer_id,
    ttlSeconds: CUSTOMER_SESSION_TTL_SECONDS,
    now,
  });

  return {
    ok: true,
    authenticated: true,
    customerId: active.customer_id,
    sessionToken: issued.token,
    sessionCredentialId: issued.id,
    expiresAt: issued.expiresAt,
    destination,
    signedOutPreserved: false,
    errorCode: null,
  };
}
