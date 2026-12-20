// Step 7.12. B01.3 private Shop bot chat pairing with explicit consent,
// same-owner proof, and separate one-use return code for Google-only owners
// (PLAN §3A, S05.01a, S05.02a, S05.03b, ID-06).
//
// Invariants:
// - Purpose is strictly 'shop_delivery_pair'; sign-in codes are rejected.
// - Plain /start (without a valid pair_ payload) and non-private chats are rejected.
// - Explicit delivery consent is required before binding.
// - Occupied chats (actively owned by another customer) are rejected.
// - Confirmed destination activates ONLY in customer_notification_bindings and
//   NEVER adds a login method to customer_identities.
// - For Google-only owners, the bot returns a separate one-use pairing code
//   that must be confirmed inside the original signed-in Shop context.
import { quarantinedSql } from "../recovery/gates";
import { digestToken, resolveCredential } from "../auth/credentials";
import {
  checkNotificationReadiness,
  hashNotificationDestination,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../notifications/channels";

export const SHOP_DELIVERY_PAIR_PURPOSE = "shop_delivery_pair" as const;
export const PAIR_START_PREFIX = "pair_";
export const PAIR_RETURN_CODE_PREFIX = "BPC-";
export const DEFAULT_PAIR_TTL_SECONDS = 600;

export type BotPairMode = "same_telegram_owner" | "google_only_return_code";

export type BotPairErrorCode =
  | "unauthorized"
  | "customer_not_active"
  | "wrong_purpose"
  | "plain_start_rejected"
  | "signin_code_not_allowed"
  | "private_chat_required"
  | "explicit_consent_required"
  | "invalid_telegram_ids"
  | "invalid_or_expired_challenge"
  | "challenge_replayed"
  | "owner_mismatch"
  | "chat_occupied"
  | "invalid_return_code"
  | "revision_conflict";

const NUMERIC_TG_ID = /^\d{1,20}$/;
const SIGNIN_PREFIX_RE = /^(signin|login|oauth|auth|hsk_login|tg_login)[_:-]/i;
const PAIR_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomHexId(prefix: string, byteLength = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function generateReturnCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let body = "";
  for (const b of bytes) {
    body += PAIR_CODE_ALPHABET[b % PAIR_CODE_ALPHABET.length] ?? "A";
  }
  return `${PAIR_RETURN_CODE_PREFIX}${body.slice(0, 4)}-${body.slice(4, 8)}`;
}

export function isSignInCodePattern(value: string): boolean {
  return SIGNIN_PREFIX_RE.test(value.trim());
}

export interface StartBotChatPairingInput {
  sessionToken: string;
  purpose?: string;
  ttlSeconds?: number;
}

export type StartBotChatPairingResult =
  | {
      ok: true;
      challengeId: string;
      customerId: string;
      mode: BotPairMode;
      startPayload: string;
      expectedRevision: number;
      expiresAt: string;
      errorCode: null;
    }
  | {
      ok: false;
      errorCode: "unauthorized" | "customer_not_active" | "wrong_purpose";
    };

/**
 * Initiates a B01.3 private Shop chat pairing challenge for the currently
 * signed-in Shop customer. Detects whether the owner already has a verified
 * Telegram login identity or is Google-only (requiring a return code).
 */
export async function startBotChatPairing(
  db: D1Database,
  input: StartBotChatPairingInput,
  now: Date = new Date(),
): Promise<StartBotChatPairingResult> {
  if (input.purpose !== undefined && input.purpose !== SHOP_DELIVERY_PAIR_PURPOSE) {
    return { ok: false, errorCode: "wrong_purpose" };
  }

  const principal = await resolveCredential(db, input.sessionToken, now);
  if (principal === null || principal.kind !== "customer") {
    return { ok: false, errorCode: "unauthorized" };
  }

  const customer = await db
    .prepare("SELECT status FROM customers WHERE id = ?")
    .bind(principal.ref)
    .first<{ status: "active" | "restricted" | "deleted" }>();
  if (customer === null || customer.status !== "active") {
    return { ok: false, errorCode: "customer_not_active" };
  }

  const verifiedTg = await db
    .prepare(
      `SELECT id FROM customer_identities
       WHERE customer_id = ? AND kind = 'verified_telegram' AND status = 'active'`,
    )
    .bind(principal.ref)
    .first<{ id: string }>();

  const mode: BotPairMode =
    verifiedTg !== null ? "same_telegram_owner" : "google_only_return_code";

  const readiness = await checkNotificationReadiness(db, principal.ref);
  const challengeId = randomHexId("bpr_", 16);
  const startPayload = randomHexId(PAIR_START_PREFIX, 18);
  const startTokenDigest = await digestToken(startPayload);
  const ttl = Math.max(60, Math.min(1800, input.ttlSeconds ?? DEFAULT_PAIR_TTL_SECONDS));
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttl * 1000).toISOString();

  await db
    .prepare(
      `INSERT INTO shop_bot_pair_challenges (
         id, customer_id, purpose, mode, start_token_digest, expected_revision,
         status, consent_confirmed, created_at, expires_at, initiating_credential_id
       ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`,
    )
    .bind(
      challengeId,
      principal.ref,
      SHOP_DELIVERY_PAIR_PURPOSE,
      mode,
      startTokenDigest,
      readiness.bindingRevision,
      nowIso,
      expiresAt,
      principal.credentialId,
    )
    .run();

  return {
    ok: true,
    challengeId,
    customerId: principal.ref,
    mode,
    startPayload,
    expectedRevision: readiness.bindingRevision,
    expiresAt,
    errorCode: null,
  };
}

export interface HandleBotPairUpdateInput {
  chatType: "private" | "group" | "supergroup" | "channel";
  telegramUserId: string;
  telegramChatId: string;
  startPayload: string | null | undefined;
  explicitConsent: boolean;
  purpose?: string;
}

export type HandleBotPairUpdateResult =
  | {
      ok: true;
      status: "confirmed";
      customerId: string;
      activeBindingId: string;
      bindingRevision: number;
      returnCode: null;
      errorCode: null;
    }
  | {
      ok: true;
      status: "awaiting_return_code";
      customerId: string;
      activeBindingId: null;
      bindingRevision: null;
      returnCode: string;
      expiresAt: string;
      errorCode: null;
    }
  | {
      ok: false;
      errorCode: Exclude<BotPairErrorCode, "unauthorized" | "invalid_return_code">;
    };

interface PairChallengeRow {
  id: string;
  customer_id: string;
  purpose: string;
  mode: BotPairMode;
  expected_revision: number;
  status: "pending" | "awaiting_return_code" | "confirmed" | "rejected" | "expired";
  pending_binding_id: string | null;
  destination_key: string | null;
  expires_at: string;
  consumed_at: string | null;
  initiating_credential_id: string | null;
}

/**
 * Processes the verified private Shop bot B01.3 interaction.
 * - Rejects non-private chats, plain /start, sign-in codes, missing consent,
 *   replays, expired challenges, wrong Telegram owner, and occupied chats.
 * - For same-owner Telegram accounts, activates the verified notification
 *   destination immediately without touching customer_identities.
 * - For Google-only owners, stages the pending binding and issues a separate
 *   one-use return code to confirm inside the original signed-in Shop browser.
 */
export async function handleBotPairUpdate(
  db: D1Database,
  input: HandleBotPairUpdateInput,
  now: Date = new Date(),
): Promise<HandleBotPairUpdateResult> {
  if (input.purpose !== undefined && input.purpose !== SHOP_DELIVERY_PAIR_PURPOSE) {
    return { ok: false, errorCode: "wrong_purpose" };
  }

  if (input.chatType !== "private") {
    return { ok: false, errorCode: "private_chat_required" };
  }

  const tgUserId = input.telegramUserId.trim();
  const tgChatId = input.telegramChatId.trim();
  if (!NUMERIC_TG_ID.test(tgUserId) || tgUserId !== tgChatId) {
    return { ok: false, errorCode: "invalid_telegram_ids" };
  }

  const payload = (input.startPayload ?? "").trim();
  if (payload.length === 0) {
    return { ok: false, errorCode: "plain_start_rejected" };
  }
  if (isSignInCodePattern(payload)) {
    return { ok: false, errorCode: "signin_code_not_allowed" };
  }
  if (!payload.startsWith(PAIR_START_PREFIX)) {
    return { ok: false, errorCode: "plain_start_rejected" };
  }

  if (!input.explicitConsent) {
    return { ok: false, errorCode: "explicit_consent_required" };
  }

  const tokenDigest = await digestToken(payload);
  const challenge = await db
    .prepare(
      `SELECT id, customer_id, purpose, mode, expected_revision, status,
              pending_binding_id, destination_key, expires_at, consumed_at, initiating_credential_id
       FROM shop_bot_pair_challenges
       WHERE start_token_digest = ?`,
    )
    .bind(tokenDigest)
    .first<PairChallengeRow>();

  if (challenge === null || challenge.purpose !== SHOP_DELIVERY_PAIR_PURPOSE) {
    return { ok: false, errorCode: "invalid_or_expired_challenge" };
  }

  if (challenge.consumed_at !== null || challenge.status !== "pending") {
    return { ok: false, errorCode: "challenge_replayed" };
  }

  const nowIso = now.toISOString();
  if (challenge.expires_at <= nowIso) {
    await db
      .prepare(
        "UPDATE shop_bot_pair_challenges SET status = 'expired' WHERE id = ? AND status = 'pending'",
      )
      .bind(challenge.id)
      .run();
    return { ok: false, errorCode: "invalid_or_expired_challenge" };
  }

  const browserStillActive = await db.prepare(
    `SELECT c.id FROM auth_credentials c
     WHERE c.id = ? AND c.principal_kind = 'customer' AND c.principal_ref = ?
       AND c.revoked_at IS NULL AND c.expires_at > ? AND NOT ${quarantinedSql("credential", "c.id")}`,
  ).bind(challenge.initiating_credential_id, challenge.customer_id, nowIso).first();
  if (!browserStillActive) return { ok: false, errorCode: "invalid_or_expired_challenge" };

  const destinationKey = await hashNotificationDestination("telegram", tgChatId);

  // Reject if this private chat is already actively owned by another customer.
  const occupied = await db
    .prepare(
      `SELECT customer_id FROM customer_notification_bindings
       WHERE channel = 'telegram' AND destination_key = ? AND status = 'active' AND customer_id <> ?`,
    )
    .bind(destinationKey, challenge.customer_id)
    .first<{ customer_id: string }>();
  if (occupied !== null) {
    return { ok: false, errorCode: "chat_occupied" };
  }

  if (challenge.mode === "same_telegram_owner") {
    // Verify the Telegram sender matches the customer's verified Telegram login.
    const expectedSubject = `tg_verified_${tgUserId}`;
    const ownerMatch = await db
      .prepare(
        `SELECT id FROM customer_identities
         WHERE customer_id = ? AND kind = 'verified_telegram' AND subject = ? AND status = 'active'`,
      )
      .bind(challenge.customer_id, expectedSubject)
      .first<{ id: string }>();

    if (ownerMatch === null) {
      return { ok: false, errorCode: "owner_mismatch" };
    }

    const staged = await stagePendingNotificationBinding(
      db,
      {
        customerId: challenge.customer_id,
        channel: "telegram",
        destinationKey,
        evidenceRef: `b013_init_${challenge.id}`,
        evidenceProof: `shop-bot-private-chat:${tgChatId}:user:${tgUserId}:consent:1`,
      },
      now,
    );
    if (!staged.staged) {
      return { ok: false, errorCode: "customer_not_active" };
    }

    const switched = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: challenge.customer_id,
        pendingBindingId: staged.bindingId,
        expectedRevision: challenge.expected_revision,
        verificationEvidenceRef: `b013_ack_${challenge.id}`,
        verificationProof: `verified-private-chat:${tgChatId}:user:${tgUserId}:${nowIso}`,
      },
      now,
    );
    if (!switched.switched) {
      if (switched.errorCode === "destination_in_use") {
        return { ok: false, errorCode: "chat_occupied" };
      }
      if (switched.errorCode === "revision_conflict") {
        return { ok: false, errorCode: "revision_conflict" };
      }
      return { ok: false, errorCode: "customer_not_active" };
    }

    const closed = await db
      .prepare(
        `UPDATE shop_bot_pair_challenges
         SET status = 'confirmed',
             telegram_user_id = ?,
             telegram_chat_id = ?,
             destination_key = ?,
             pending_binding_id = ?,
             consent_confirmed = 1,
             consumed_at = ?
         WHERE id = ? AND status = 'pending' AND consumed_at IS NULL`,
      )
      .bind(tgUserId, tgChatId, destinationKey, staged.bindingId, nowIso, challenge.id)
      .run();

    if (closed.meta.changes !== 1) {
      return { ok: false, errorCode: "challenge_replayed" };
    }

    return {
      ok: true,
      status: "confirmed",
      customerId: challenge.customer_id,
      activeBindingId: switched.activeBindingId,
      bindingRevision: switched.bindingRevision,
      returnCode: null,
      errorCode: null,
    };
  }

  // Google-only owner: stage pending binding (NOT active yet) and issue a
  // separate one-use return code for the original signed-in Shop context.
  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId: challenge.customer_id,
      channel: "telegram",
      destinationKey,
      evidenceRef: `b013_google_init_${challenge.id}`,
      evidenceProof: `shop-bot-private-chat:${tgChatId}:user:${tgUserId}:consent:1`,
    },
    now,
  );
  if (!staged.staged) {
    return { ok: false, errorCode: "customer_not_active" };
  }

  const returnCode = generateReturnCode();
  const returnCodeDigest = await digestToken(returnCode);

  const updated = await db
    .prepare(
      `UPDATE shop_bot_pair_challenges
       SET status = 'awaiting_return_code',
           telegram_user_id = ?,
           telegram_chat_id = ?,
           destination_key = ?,
           pending_binding_id = ?,
           return_code_digest = ?,
           consent_confirmed = 1
       WHERE id = ? AND status = 'pending' AND consumed_at IS NULL`,
    )
    .bind(
      tgUserId,
      tgChatId,
      destinationKey,
      staged.bindingId,
      returnCodeDigest,
      challenge.id,
    )
    .run();

  if (updated.meta.changes !== 1) {
    return { ok: false, errorCode: "challenge_replayed" };
  }

  return {
    ok: true,
    status: "awaiting_return_code",
    customerId: challenge.customer_id,
    activeBindingId: null,
    bindingRevision: null,
    returnCode,
    expiresAt: challenge.expires_at,
    errorCode: null,
  };
}

export interface ConfirmGoogleOnlyPairCodeInput {
  sessionToken: string;
  returnCode: string;
  purpose?: string;
}

export type ConfirmGoogleOnlyPairCodeResult =
  | {
      ok: true;
      customerId: string;
      activeBindingId: string;
      bindingRevision: number;
      destinationKey: string;
      errorCode: null;
    }
  | {
      ok: false;
      errorCode:
        | "unauthorized"
        | "wrong_purpose"
        | "signin_code_not_allowed"
        | "invalid_return_code"
        | "invalid_or_expired_challenge"
        | "challenge_replayed"
        | "owner_mismatch"
        | "chat_occupied"
        | "revision_conflict"
        | "customer_not_active";
    };

/**
 * Completes B01.3 pairing for a Google-only owner by verifying the one-use
 * return code inside the original signed-in Shop context. Activates the
 * notification binding ONLY — never adds a Telegram login identity.
 */
export async function confirmGoogleOnlyPairCode(
  db: D1Database,
  input: ConfirmGoogleOnlyPairCodeInput,
  now: Date = new Date(),
): Promise<ConfirmGoogleOnlyPairCodeResult> {
  if (input.purpose !== undefined && input.purpose !== SHOP_DELIVERY_PAIR_PURPOSE) {
    return { ok: false, errorCode: "wrong_purpose" };
  }

  const rawCode = input.returnCode.trim();
  if (rawCode.length === 0) {
    return { ok: false, errorCode: "invalid_return_code" };
  }
  if (isSignInCodePattern(rawCode)) {
    return { ok: false, errorCode: "signin_code_not_allowed" };
  }
  if (!rawCode.startsWith(PAIR_RETURN_CODE_PREFIX)) {
    return { ok: false, errorCode: "invalid_return_code" };
  }

  const principal = await resolveCredential(db, input.sessionToken, now);
  if (principal === null || principal.kind !== "customer") {
    return { ok: false, errorCode: "unauthorized" };
  }

  const codeDigest = await digestToken(rawCode);
  const challenge = await db
    .prepare(
      `SELECT id, customer_id, purpose, mode, expected_revision, status,
              pending_binding_id, destination_key, expires_at, consumed_at, initiating_credential_id
       FROM shop_bot_pair_challenges
       WHERE return_code_digest = ?`,
    )
    .bind(codeDigest)
    .first<PairChallengeRow>();

  if (challenge === null || challenge.purpose !== SHOP_DELIVERY_PAIR_PURPOSE) {
    return { ok: false, errorCode: "invalid_return_code" };
  }

  if (challenge.customer_id !== principal.ref || challenge.initiating_credential_id !== principal.credentialId) {
    return { ok: false, errorCode: "owner_mismatch" };
  }

  if (challenge.consumed_at !== null || challenge.status === "confirmed") {
    return { ok: false, errorCode: "challenge_replayed" };
  }

  if (
    challenge.status !== "awaiting_return_code" ||
    challenge.pending_binding_id === null ||
    challenge.destination_key === null
  ) {
    return { ok: false, errorCode: "invalid_return_code" };
  }

  const nowIso = now.toISOString();
  if (challenge.expires_at <= nowIso) {
    await db
      .prepare(
        "UPDATE shop_bot_pair_challenges SET status = 'expired' WHERE id = ? AND status = 'awaiting_return_code'",
      )
      .bind(challenge.id)
      .run();
    return { ok: false, errorCode: "invalid_or_expired_challenge" };
  }

  // Atomically claim the one-use return code before activating the binding.
  const claimed = await db
    .prepare(
      `UPDATE shop_bot_pair_challenges
       SET status = 'confirmed', consumed_at = ?
       WHERE id = ? AND customer_id = ? AND status = 'awaiting_return_code' AND consumed_at IS NULL`,
    )
    .bind(nowIso, challenge.id, principal.ref)
    .run();
  if (claimed.meta.changes !== 1) {
    return { ok: false, errorCode: "challenge_replayed" };
  }

  const switched = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId: challenge.customer_id,
      pendingBindingId: challenge.pending_binding_id,
      expectedRevision: challenge.expected_revision,
      verificationEvidenceRef: `b013_google_ack_${challenge.id}`,
      verificationProof: `google-only-return-code-verified:${challenge.id}:${nowIso}`,
    },
    now,
  );

  if (!switched.switched) {
    // Roll back challenge status on conflict/occupied so state stays truthful.
    await db
      .prepare(
        "UPDATE shop_bot_pair_challenges SET status = 'rejected' WHERE id = ? AND status = 'confirmed'",
      )
      .bind(challenge.id)
      .run();
    if (switched.errorCode === "destination_in_use") {
      return { ok: false, errorCode: "chat_occupied" };
    }
    if (switched.errorCode === "revision_conflict") {
      return { ok: false, errorCode: "revision_conflict" };
    }
    return { ok: false, errorCode: "customer_not_active" };
  }

  return {
    ok: true,
    customerId: challenge.customer_id,
    activeBindingId: switched.activeBindingId,
    bindingRevision: switched.bindingRevision,
    destinationKey: switched.destinationKey,
    errorCode: null,
  };
}
