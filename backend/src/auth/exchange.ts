// Step 7.6. Shop customer sign-in start, callback, session lookup/rotation,
// and guarded local owner mapping (PLAN §3A, S03.02c, S03.02g, S14.02a).
import {
  PINNED_OIDC_SCOPE,
  SHOP_SIGNIN_PURPOSE,
  verifyCallbackBinding,
  verifyIssuerAndKeyCompatibility,
  type AuthErrorCode,
  type IssuerAssertion,
  type PinnedIssuerConfig,
} from "@hsk-ai-shop/shared";
import { digestToken, issueCredential, resolveCredential, revokeCredential, revokePrincipal } from "./credentials";

export const CUSTOMER_SESSION_COOKIE = "__Host-hsk_shop_customer";
export const AUTH_TX_COOKIE = "__Host-hsk_shop_auth_tx";

export const CUSTOMER_SESSION_TTL_SECONDS = 7 * 24 * 3600;
export const AUTH_TX_TTL_SECONDS = 300;

export type StartMethodHint = "google" | "telegram";

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function pkceS256Challenge(verifier: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return base64url(hash);
}

const SAFE_RETURN_PATH = /^\/(?!\/)[A-Za-z0-9._~/-]{0,256}$/;
const FORBIDDEN_RETURN_PREFIXES = ["/api/", "/admin", "/owner", "/auth/"];

/**
 * Accepts only allowlisted internal Shop paths. Rejects protocol-relative URLs,
 * full origins, path traversal, auth/admin routes, and query-borne tokens.
 */
export function validateReturnPath(path: string | undefined): string | null {
  if (path === undefined || path === "") return "/";
  if (!SAFE_RETURN_PATH.test(path)) return null;
  if (path.includes("..")) return null;
  for (const prefix of FORBIDDEN_RETURN_PREFIXES) {
    if (path === prefix.slice(0, -1) || path.startsWith(prefix)) return null;
  }
  return path;
}

export interface StartAuthInput {
  callbackUri: string;
  methodHint?: StartMethodHint | null;
  returnPath?: string;
  draftHandle?: string | null;
  expectedCustomerId?: string | null;
  acknowledgementsAccepted?: boolean;
  termsVersion?: string | null;
  privacyVersion?: string | null;
  promptNone?: boolean;
}

export interface StartAuthResult {
  state: string;
  browserToken: string;
  authorizationUrl: string;
  expiresAt: string;
}

export async function startCustomerAuth(
  db: D1Database,
  config: PinnedIssuerConfig,
  input: StartAuthInput,
  now: Date = new Date(),
): Promise<{ ok: true; value: StartAuthResult } | { ok: false; errorCode: AuthErrorCode }> {
  if (
    !input.callbackUri.startsWith("https://") ||
    !config.registeredCallbacks.includes(input.callbackUri)
  ) {
    return { ok: false, errorCode: "invalid_callback" };
  }

  const returnPath = validateReturnPath(input.returnPath);
  if (returnPath === null) {
    return { ok: false, errorCode: "invalid_callback" };
  }

  const state = randomToken(32);
  const nonce = randomToken(24);
  const browserToken = randomToken(32);
  const browserTokenDigest = await digestToken(browserToken);
  const pkceVerifier = randomToken(32);
  const pkceChallenge = await pkceS256Challenge(pkceVerifier);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + AUTH_TX_TTL_SECONDS * 1000).toISOString();

  // Transactions are short-lived by contract. Each start clears a bounded
  // number of day-old ones, so abandoned sign-ins never pile up.
  await db
    .prepare(
      `DELETE FROM customer_auth_transactions WHERE state IN (
         SELECT state FROM customer_auth_transactions WHERE expires_at < ? ORDER BY expires_at LIMIT 50)`,
    )
    .bind(new Date(now.getTime() - 24 * 3600 * 1000).toISOString())
    .run();

  await db
    .prepare(
      `INSERT INTO customer_auth_transactions (
         state, browser_token_digest, nonce, pkce_challenge, pkce_verifier,
         issuer, client_id, callback_uri, purpose, method_hint,
         return_path, draft_handle, expected_customer_id,
         acknowledgements_accepted, terms_version, privacy_version,
         created_at, expires_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      state,
      browserTokenDigest,
      nonce,
      pkceChallenge,
      pkceVerifier,
      config.issuer,
      config.clientId,
      input.callbackUri,
      SHOP_SIGNIN_PURPOSE,
      input.methodHint ?? null,
      returnPath,
      input.draftHandle ?? null,
      input.expectedCustomerId ?? null,
      input.acknowledgementsAccepted ? 1 : 0,
      input.termsVersion ?? null,
      input.privacyVersion ?? null,
      createdAt,
      expiresAt,
    )
    .run();

  const authUrl = new URL("/oauth/authorize", config.issuer);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", config.clientId);
  authUrl.searchParams.set("redirect_uri", input.callbackUri);
  authUrl.searchParams.set("scope", PINNED_OIDC_SCOPE);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("nonce", nonce);
  authUrl.searchParams.set("code_challenge", pkceChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("purpose", SHOP_SIGNIN_PURPOSE);
  if (input.methodHint) {
    authUrl.searchParams.set("method_hint", input.methodHint);
  }
  if (input.promptNone) {
    authUrl.searchParams.set("prompt", "none");
  }

  return {
    ok: true,
    value: {
      state,
      browserToken,
      authorizationUrl: authUrl.toString(),
      expiresAt,
    },
  };
}

interface IdentityRow {
  id: string;
  customer_id: string;
  kind: "hsk_ai_issuer" | "verified_telegram";
  subject: string;
  status: "active" | "pending" | "revoked" | "deleted";
  min_revocation_epoch: number;
  customer_status: "active" | "restricted" | "deleted";
  customer_min_epoch: number;
  customer_acknowledged_at: string | null;
  revoked_at: string | null;
}

export interface ResolveOwnerInput {
  issuerSub: string;
  verifiedTelegramSub: string | null;
  revocationEpoch: number;
  accountStatus: "active" | "deleted" | "blocked";
  activeShopCustomerId: string | null;
  explicitSwitchConfirmed: boolean;
  acknowledgementsAccepted: boolean;
  termsVersion: string | null;
  privacyVersion: string | null;
  /** When the buyer opened this sign-in. Only a sign-in opened after a
   *  completed deletion, with fresh consent, may register again. */
  startedAt?: string;
}

export type ResolveOwnerOutcome =
  | {
      outcome: "allow_reuse" | "allow_create_shop_membership";
      customerId: string;
      errorCode: null;
    }
  | {
      outcome: "require_acknowledgements";
      customerId: string | null;
      errorCode: "acknowledgements_required";
    }
  | {
      outcome: "require_switch_confirmation";
      customerId: null;
      errorCode: "owner_mismatch";
    }
  | {
      outcome: "deny";
      customerId: null;
      errorCode: AuthErrorCode;
    };

async function findMatchedIdentities(
  db: D1Database,
  issuerSub: string,
  verifiedTelegramSub: string | null,
): Promise<IdentityRow[]> {
  if (verifiedTelegramSub !== null) {
    const res = await db
      .prepare(
        `SELECT ci.id, ci.customer_id, ci.kind, ci.subject, ci.status, ci.min_revocation_epoch,
                c.status AS customer_status, c.min_revocation_epoch AS customer_min_epoch,
                c.acknowledged_at AS customer_acknowledged_at, ci.revoked_at
         FROM customer_identities ci
         JOIN customers c ON c.id = ci.customer_id
         WHERE (ci.kind = 'hsk_ai_issuer' AND ci.subject = ?)
            OR (ci.kind = 'verified_telegram' AND ci.subject = ?)`,
      )
      .bind(issuerSub, verifiedTelegramSub)
      .all<IdentityRow>();
    return res.results;
  }

  const res = await db
    .prepare(
      `SELECT ci.id, ci.customer_id, ci.kind, ci.subject, ci.status, ci.min_revocation_epoch,
              c.status AS customer_status, c.min_revocation_epoch AS customer_min_epoch,
              c.acknowledged_at AS customer_acknowledged_at, ci.revoked_at
       FROM customer_identities ci
       JOIN customers c ON c.id = ci.customer_id
       WHERE ci.kind = 'hsk_ai_issuer' AND ci.subject = ?`,
    )
    .bind(issuerSub)
    .all<IdentityRow>();
  return res.results;
}

function checkFences(
  rows: readonly IdentityRow[],
  revocationEpoch: number,
): AuthErrorCode | null {
  for (const row of rows) {
    if (row.status === "deleted" || row.customer_status === "deleted") {
      return "account_deleted";
    }
    // A pending deletion raises only the customer's own epoch. The method
    // itself still works, so an open order or refund stays reachable.
    const fence = row.customer_status === "restricted" ? row.min_revocation_epoch
      : Math.max(row.min_revocation_epoch, row.customer_min_epoch);
    if (row.status === "revoked" || revocationEpoch < fence) {
      return "revoked_epoch";
    }
  }
  return null;
}

/**
 * Guarded single mapping operation: resolves verified issuer and/or verified
 * Telegram subjects to one local Shop customer, creating at most one owner on
 * concurrent callbacks and never merging by phone, email, or display name.
 */
export async function resolveOrCreateLocalOwner(
  db: D1Database,
  input: ResolveOwnerInput,
  now: Date = new Date(),
): Promise<ResolveOwnerOutcome> {
  if (input.accountStatus === "deleted") {
    return { outcome: "deny", customerId: null, errorCode: "account_deleted" };
  }
  if (input.accountStatus === "blocked") {
    return { outcome: "deny", customerId: null, errorCode: "revoked_epoch" };
  }

  const nowIso = now.toISOString();
  // S15.03a: a deleted account never comes back. A new sign-in with fresh
  // consent gets a new customer key and sees nothing of the old history.
  const findCurrent = async () => (await findMatchedIdentities(db, input.issuerSub, input.verifiedTelegramSub)).filter((row) =>
    !(input.acknowledgementsAccepted && input.startedAt !== undefined && row.status === "deleted" &&
      row.customer_status === "deleted" && row.revoked_at !== null && row.revoked_at < input.startedAt));
  const rows = await findCurrent();

  const fenceError = checkFences(rows, input.revocationEpoch);
  if (fenceError !== null) {
    return { outcome: "deny", customerId: null, errorCode: fenceError };
  }

  const activeRows = rows.filter((row) => row.status === "active");
  const distinctCustomerIds = new Set(activeRows.map((row) => row.customer_id));

  if (distinctCustomerIds.size > 1) {
    return { outcome: "deny", customerId: null, errorCode: "owner_collision" };
  }

  if (distinctCustomerIds.size === 1) {
    const existing = activeRows[0];
    if (!existing) {
      return { outcome: "deny", customerId: null, errorCode: "owner_collision" };
    }
    const customerId = existing.customer_id;

    if (
      input.activeShopCustomerId !== null &&
      input.activeShopCustomerId !== customerId &&
      !input.explicitSwitchConfirmed
    ) {
      return {
        outcome: "require_switch_confirmation",
        customerId: null,
        errorCode: "owner_mismatch",
      };
    }

    const alreadyAcknowledged = existing.customer_acknowledged_at !== null;
    if (!alreadyAcknowledged && !input.acknowledgementsAccepted) {
      return {
        outcome: "require_acknowledgements",
        customerId,
        errorCode: "acknowledgements_required",
      };
    }

    // Bind any missing verified subject onto this single unambiguous owner
    // using conditional inserts and a post-write consistency re-read.
    const hasIssuerBinding = activeRows.some(
      (row) => row.kind === "hsk_ai_issuer" && row.subject === input.issuerSub,
    );
    const hasTelegramBinding =
      input.verifiedTelegramSub === null ||
      activeRows.some(
        (row) =>
          row.kind === "verified_telegram" && row.subject === input.verifiedTelegramSub,
      );

    if (!hasIssuerBinding) {
      await db
        .prepare(
          `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
           VALUES (?, ?, 'hsk_ai_issuer', ?, 'active', ?, ?, ?)
           ON CONFLICT DO NOTHING`,
        )
        .bind(
          `cid_${crypto.randomUUID()}`,
          customerId,
          input.issuerSub,
          input.revocationEpoch,
          nowIso,
          nowIso,
        )
        .run();
    }

    if (!hasTelegramBinding && input.verifiedTelegramSub !== null) {
      await db
        .prepare(
          `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
           VALUES (?, ?, 'verified_telegram', ?, 'active', ?, ?, ?)
           ON CONFLICT DO NOTHING`,
        )
        .bind(
          `cid_${crypto.randomUUID()}`,
          customerId,
          input.verifiedTelegramSub,
          input.revocationEpoch,
          nowIso,
          nowIso,
        )
        .run();
    }

    // Re-read after guarded write to confirm single consistent owner.
    if (!hasIssuerBinding || !hasTelegramBinding) {
      const verifiedRows = await findCurrent();
      const verifiedFenceError = checkFences(verifiedRows, input.revocationEpoch);
      if (verifiedFenceError !== null) {
        return { outcome: "deny", customerId: null, errorCode: verifiedFenceError };
      }
      const verifiedActive = verifiedRows.filter((r) => r.status === "active");
      const verifiedIds = new Set(verifiedActive.map((r) => r.customer_id));
      if (verifiedIds.size !== 1 || !verifiedIds.has(customerId)) {
        return { outcome: "deny", customerId: null, errorCode: "owner_collision" };
      }
    }

    if (input.acknowledgementsAccepted) {
      await db
        .prepare(
          `UPDATE customers
           SET terms_version = ?1, privacy_version = ?2, acknowledged_at = ?3, updated_at = ?3
           WHERE id = ?4 AND (acknowledged_at IS NULL OR terms_version IS NOT ?1 OR privacy_version IS NOT ?2)`,
        )
        .bind(input.termsVersion, input.privacyVersion, nowIso, customerId)
        .run();
    }

    return { outcome: "allow_reuse", customerId, errorCode: null };
  }

  // No existing verified Shop binding: first-time buyer.
  if (input.activeShopCustomerId !== null && !input.explicitSwitchConfirmed) {
    return {
      outcome: "require_switch_confirmation",
      customerId: null,
      errorCode: "owner_mismatch",
    };
  }

  if (!input.acknowledgementsAccepted) {
    return {
      outcome: "require_acknowledgements",
      customerId: null,
      errorCode: "acknowledgements_required",
    };
  }

  const newCustomerId = `cust_${crypto.randomUUID()}`;
  const issuerIdentityId = `cid_${crypto.randomUUID()}`;
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO customers (
           id, status, terms_version, privacy_version, acknowledged_at,
           min_revocation_epoch, created_at, updated_at
         ) VALUES (?, 'active', ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        newCustomerId,
        input.termsVersion,
        input.privacyVersion,
        nowIso,
        input.revocationEpoch,
        nowIso,
        nowIso,
      ),
    db
      .prepare(
        `INSERT INTO customer_identities (
           id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at
         ) VALUES (?, ?, 'hsk_ai_issuer', ?, 'active', ?, ?, ?)`,
      )
      .bind(
        issuerIdentityId,
        newCustomerId,
        input.issuerSub,
        input.revocationEpoch,
        nowIso,
        nowIso,
      ),
  ];

  if (input.verifiedTelegramSub !== null) {
    statements.push(
      db
        .prepare(
          `INSERT INTO customer_identities (
             id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at
           ) VALUES (?, ?, 'verified_telegram', ?, 'active', ?, ?, ?)`,
        )
        .bind(
          `cid_${crypto.randomUUID()}`,
          newCustomerId,
          input.verifiedTelegramSub,
          input.revocationEpoch,
          nowIso,
          nowIso,
        ),
    );
  }

  try {
    await db.batch(statements);
    return {
      outcome: "allow_create_shop_membership",
      customerId: newCustomerId,
      errorCode: null,
    };
  } catch {
    // Concurrent callback won the unique active-subject constraint:
    // clean up any unreferenced provisional row and re-read the single winner.
    await db
      .prepare(
        `DELETE FROM customers
         WHERE id = ?
           AND NOT EXISTS (SELECT 1 FROM customer_identities WHERE customer_id = ?)`,
      )
      .bind(newCustomerId, newCustomerId)
      .run();

    const racedRows = await findCurrent();
    const racedFenceError = checkFences(racedRows, input.revocationEpoch);
    if (racedFenceError !== null) {
      return { outcome: "deny", customerId: null, errorCode: racedFenceError };
    }
    const racedActive = racedRows.filter((r) => r.status === "active");
    const racedIds = new Set(racedActive.map((r) => r.customer_id));
    if (racedIds.size === 1) {
      const winnerId = racedActive[0]?.customer_id ?? null;
      if (winnerId !== null) {
        return { outcome: "allow_reuse", customerId: winnerId, errorCode: null };
      }
    }
    return { outcome: "deny", customerId: null, errorCode: "owner_collision" };
  }
}

interface AuthTransactionRow {
  state: string;
  browser_token_digest: string;
  nonce: string;
  pkce_challenge: string;
  pkce_verifier: string;
  issuer: string;
  client_id: string;
  callback_uri: string;
  purpose: string;
  return_path: string;
  draft_handle: string | null;
  expected_customer_id: string | null;
  acknowledgements_accepted: number;
  terms_version: string | null;
  privacy_version: string | null;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
}

export interface CodeExchangeRequest {
  code: string;
  // The parent issuer binds token exchange to the original authorization state.
  state: string;
  callbackUri: string;
  pkceVerifier: string;
  pkceChallenge: string;
  nonce: string;
}

export type CodeExchangeAdapter = (
  request: CodeExchangeRequest,
) => Promise<IssuerAssertion | null>;

export interface CompleteCallbackInput {
  state: string;
  code: string;
  callbackUri: string;
  browserToken: string | null;
  activeSessionToken?: string | null;
  explicitSwitchConfirmed?: boolean;
  exchangeCode: CodeExchangeAdapter;
}

export type CompleteCallbackResult =
  | {
      accepted: true;
      outcome: "allow_reuse" | "allow_create_shop_membership";
      errorCode: null;
      customerId: string;
      sessionToken: string;
      sessionCredentialId: string;
      expiresAt: string;
      returnPath: string;
      draftHandle: string | null;
      rotated: true;
    }
  | {
      accepted: false;
      outcome: "require_acknowledgements" | "require_switch_confirmation" | "deny";
      errorCode: AuthErrorCode;
      customerId: string | null;
      returnPath: string | null;
      draftHandle: string | null;
      rotated: false;
    };

export async function completeCustomerAuthCallback(
  db: D1Database,
  config: PinnedIssuerConfig,
  input: CompleteCallbackInput,
  now: Date = new Date(),
): Promise<CompleteCallbackResult> {
  const nowIso = now.toISOString();
  const nowEpochSeconds = Math.floor(now.getTime() / 1000);

  const tx = await db
    .prepare(
      `SELECT state, browser_token_digest, nonce, pkce_challenge, pkce_verifier,
              issuer, client_id, callback_uri, purpose, return_path, draft_handle,
              expected_customer_id, acknowledgements_accepted, terms_version,
              privacy_version, created_at, expires_at, consumed_at
       FROM customer_auth_transactions
       WHERE state = ?`,
    )
    .bind(input.state)
    .first<AuthTransactionRow>();

  if (tx === null) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "state_expired",
      customerId: null,
      returnPath: null,
      draftHandle: null,
      rotated: false,
    };
  }

  // Atomically reserve the transaction once before any token exchange.
  const reserve = await db
    .prepare(
      `UPDATE customer_auth_transactions
       SET consumed_at = ?
       WHERE state = ? AND consumed_at IS NULL`,
    )
    .bind(nowIso, input.state)
    .run();

  if (reserve.meta.changes !== 1) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "state_replayed",
      customerId: null,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  const stateExpired = Date.parse(tx.expires_at) <= now.getTime();
  if (stateExpired) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "state_expired",
      customerId: null,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  const callbackBrowserDigest =
    input.browserToken !== null ? await digestToken(input.browserToken) : "missing_browser_cookie";

  if (callbackBrowserDigest !== tx.browser_token_digest) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "browser_binding_mismatch",
      customerId: null,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  if (input.callbackUri !== tx.callback_uri) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "invalid_callback",
      customerId: null,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  const assertion = await input.exchangeCode({
    code: input.code,
    state: tx.state,
    callbackUri: tx.callback_uri,
    pkceVerifier: tx.pkce_verifier,
    pkceChallenge: tx.pkce_challenge,
    nonce: tx.nonce,
  });

  if (assertion === null) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "unsupported_issuer",
      customerId: null,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  const issuerError = verifyIssuerAndKeyCompatibility(config, assertion, nowEpochSeconds);
  if (issuerError !== null) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: issuerError,
      customerId: null,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  const pkceVerifierDigest = await pkceS256Challenge(tx.pkce_verifier);
  const callbackError = verifyCallbackBinding(config, assertion, {
    callbackUri: input.callbackUri,
    initiatingBrowserId: tx.browser_token_digest,
    callbackBrowserId: callbackBrowserDigest,
    expectedNonce: tx.nonce,
    pkceCodeChallenge: tx.pkce_challenge,
    pkceVerifierDigest,
    stateExpired: false,
    stateReplayed: false,
    nowEpochSeconds,
    activeShopCustomerId: null,
    explicitSwitchConfirmed: Boolean(input.explicitSwitchConfirmed),
    acknowledgementsAccepted: tx.acknowledgements_accepted === 1,
    shopLocalBindings: [],
    unverifiedSignals: {
      sharedEmailWithCustomerId: null,
      sharedPhoneWithCustomerId: null,
      sharedNumericIdWithCustomerId: null,
    },
  });

  if (callbackError !== null) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: callbackError,
      customerId: null,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  // Resolve any active local customer session in the browser to enforce
  // explicit switch confirmation when owners differ.
  let activeSessionPrincipal: { customerId: string; credentialId: string } | null = null;
  if (input.activeSessionToken) {
    const resolved = await resolveCredential(db, input.activeSessionToken, now);
    if (resolved !== null && resolved.kind === "customer") {
      activeSessionPrincipal = {
        customerId: resolved.ref,
        credentialId: resolved.credentialId,
      };
    }
  }

  const activeShopCustomerId =
    activeSessionPrincipal?.customerId ?? tx.expected_customer_id ?? null;

  const ownerResult = await resolveOrCreateLocalOwner(
    db,
    {
      issuerSub: assertion.sub,
      verifiedTelegramSub: assertion.verifiedTelegramSub,
      revocationEpoch: assertion.revocationEpoch,
      accountStatus: assertion.accountStatus,
      activeShopCustomerId,
      explicitSwitchConfirmed: Boolean(input.explicitSwitchConfirmed),
      acknowledgementsAccepted: tx.acknowledgements_accepted === 1,
      termsVersion: tx.terms_version,
      privacyVersion: tx.privacy_version,
      startedAt: tx.created_at,
    },
    now,
  );

  if (ownerResult.errorCode !== null) {
    return {
      accepted: false,
      outcome: ownerResult.outcome,
      errorCode: ownerResult.errorCode,
      customerId: ownerResult.customerId,
      returnPath: tx.return_path,
      draftHandle: tx.draft_handle,
      rotated: false,
    };
  }

  // The language the buyer signs in with, until they choose another in settings.
  // The bot and later notices read it from here.
  await db.prepare(`INSERT OR IGNORE INTO customer_settings (customer_id, id, locale, promotional_notifications_enabled,
      order_notifications_enabled, updated_at) VALUES (?1, ?1, ?2, 0, 1, ?3)`)
    .bind(ownerResult.customerId, /^\/ru(?:\/|$)/.test(tx.return_path) ? "ru" : "tj", nowIso).run();

  // Rotate Shop session: revoke prior browser session credential (if any) and
  // issue a fresh opaque customer credential.
  if (activeSessionPrincipal !== null) {
    await revokeCredential(db, activeSessionPrincipal.credentialId, now);
  }

  const issued = await issueCredential(db, {
    kind: "customer",
    ref: ownerResult.customerId,
    ttlSeconds: CUSTOMER_SESSION_TTL_SECONDS,
    now,
  });

  return {
    accepted: true,
    outcome: ownerResult.outcome,
    errorCode: null,
    customerId: ownerResult.customerId,
    sessionToken: issued.token,
    sessionCredentialId: issued.id,
    expiresAt: issued.expiresAt,
    returnPath: tx.return_path,
    draftHandle: tx.draft_handle,
    rotated: true,
  };
}

export interface CustomerSessionSnapshot {
  authenticated: true;
  customerId: string;
  credentialId: string;
  status: "active" | "restricted";
  acknowledgementsAccepted: boolean;
  expiresAt: string;
}

export async function lookupCustomerSession(
  db: D1Database,
  token: string | null | undefined,
  now: Date = new Date(),
  // The versions the storefront shows now. An older acceptance is not an
  // acceptance of these, so the buyer is asked again (PLAN §3A).
  currentDocs?: { termsVersion: string; privacyVersion: string },
): Promise<CustomerSessionSnapshot | null> {
  if (!token) return null;
  const principal = await resolveCredential(db, token, now);
  if (principal === null || principal.kind !== "customer") return null;

  const customer = await db
    .prepare("SELECT id, status, terms_version, privacy_version, acknowledged_at FROM customers WHERE id = ?")
    .bind(principal.ref)
    .first<{ id: string; status: "active" | "restricted" | "deleted"; terms_version: string | null;
      privacy_version: string | null; acknowledged_at: string | null }>();

  if (customer === null || customer.status === "deleted") return null;

  return {
    authenticated: true,
    customerId: customer.id,
    credentialId: principal.credentialId,
    status: customer.status,
    acknowledgementsAccepted: customer.acknowledged_at !== null && (currentDocs === undefined ||
      (customer.terms_version === currentDocs.termsVersion && customer.privacy_version === currentDocs.privacyVersion)),
    expiresAt: principal.expiresAt,
  };
}

export async function rotateCustomerSession(
  db: D1Database,
  token: string,
  now: Date = new Date(),
): Promise<{ customerId: string; token: string; credentialId: string; expiresAt: string } | null> {
  const current = await lookupCustomerSession(db, token, now);
  if (current === null) return null;

  const revoked = await revokeCredential(db, current.credentialId, now);
  if (!revoked) return null;

  const issued = await issueCredential(db, {
    kind: "customer",
    ref: current.customerId,
    ttlSeconds: CUSTOMER_SESSION_TTL_SECONDS,
    now,
  });

  return {
    customerId: current.customerId,
    token: issued.token,
    credentialId: issued.id,
    expiresAt: issued.expiresAt,
  };
}

export async function logoutCustomerSession(
  db: D1Database,
  token: string | null | undefined,
  now: Date = new Date(),
  everywhere = false,
): Promise<boolean> {
  if (!token) return false;
  const principal = await resolveCredential(db, token, now);
  if (principal === null || principal.kind !== "customer") return false;
  return everywhere ? (await revokePrincipal(db, "customer", principal.ref, now)) > 0 : revokeCredential(db, principal.credentialId, now);
}
