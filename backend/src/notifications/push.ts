// Step 7.14. Web Push subscription registration, protected key handling,
// bound one-use device receipt / verified tap confirmation, 410 invalidation,
// and secret-free lock-screen preview payloads (PLAN §3A, S05.03a, S05.03b,
// S15.01a, ID-06, ID-07).
import { digestToken, resolveCredential } from "../auth/credentials";
import {
  checkNotificationReadiness,
  hashNotificationDestination,
  revokeNotificationBinding,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "./channels";

export const DEFAULT_PUSH_RECEIPT_TTL_SECONDS = 300;

const APPROVED_PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
  "push.example.test",
] as const;

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const DEVICE_ID_RE = /^[A-Za-z0-9_.:-]{8,128}$/;

function randomHexId(prefix: string, bytesLen = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(bytesLen));
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function isApprovedPushHost(
  hostname: string,
  extraAllowedHosts: readonly string[] = [],
): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) {
    return false;
  }
  const allAllowed = [...APPROVED_PUSH_HOST_SUFFIXES, ...extraAllowedHosts.map((h) => h.toLowerCase())];
  for (const suffix of allAllowed) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      return true;
    }
  }
  return false;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export type ValidatePushResult =
  | { valid: true; endpointHost: string; normalizedEndpoint: string }
  | { valid: false; errorCode: "invalid_endpoint" | "unapproved_push_host" | "invalid_push_keys" };

export function validatePushSubscriptionInput(
  sub: PushSubscriptionPayload,
  extraAllowedHosts: readonly string[] = [],
): ValidatePushResult {
  let parsed: URL;
  try {
    parsed = new URL(sub.endpoint);
  } catch {
    return { valid: false, errorCode: "invalid_endpoint" };
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "") {
    return { valid: false, errorCode: "invalid_endpoint" };
  }
  if (!isApprovedPushHost(parsed.hostname, extraAllowedHosts)) {
    return { valid: false, errorCode: "unapproved_push_host" };
  }
  const p256dh = sub.keys?.p256dh?.trim() ?? "";
  const auth = sub.keys?.auth?.trim() ?? "";
  if (
    p256dh.length < 60 ||
    p256dh.length > 256 ||
    !BASE64URL_RE.test(p256dh) ||
    auth.length < 16 ||
    auth.length > 128 ||
    !BASE64URL_RE.test(auth)
  ) {
    return { valid: false, errorCode: "invalid_push_keys" };
  }
  return {
    valid: true,
    endpointHost: parsed.hostname.toLowerCase(),
    normalizedEndpoint: parsed.toString(),
  };
}

export interface RegisterPushSubscriptionInput {
  sessionToken: string;
  subscription: PushSubscriptionPayload;
  deviceId: string;
  ttlSeconds?: number;
  extraAllowedHosts?: readonly string[];
}

export type RegisterPushSubscriptionResult =
  | {
      ok: true;
      subscriptionId: string;
      bindingId: string;
      customerId: string;
      destinationKey: string;
      status: "pending";
      /** One-use verification receipt token delivered to the bound device only. */
      receiptToken: string;
      expiresAt: string;
      errorCode: null;
    }
  | {
      ok: false;
      errorCode:
        | "unauthorized"
        | "customer_not_active"
        | "invalid_endpoint"
        | "unapproved_push_host"
        | "invalid_push_keys"
        | "invalid_device_id";
    };

/**
 * Registers a Web Push subscription in PENDING state and issues a bound one-use
 * device receipt challenge. Permission or registration alone NEVER activates
 * notification readiness.
 */
export async function registerPushSubscription(
  db: D1Database,
  input: RegisterPushSubscriptionInput,
  now: Date = new Date(),
): Promise<RegisterPushSubscriptionResult> {
  const principal = await resolveCredential(db, input.sessionToken, now);
  if (principal === null || principal.kind !== "customer") {
    return { ok: false, errorCode: "unauthorized" };
  }

  if (!DEVICE_ID_RE.test(input.deviceId.trim())) {
    return { ok: false, errorCode: "invalid_device_id" };
  }

  const validated = validatePushSubscriptionInput(input.subscription, input.extraAllowedHosts);
  if (!validated.valid) {
    return { ok: false, errorCode: validated.errorCode };
  }

  const destinationKey = await hashNotificationDestination("web", validated.normalizedEndpoint);
  const endpointHash = await digestToken(validated.normalizedEndpoint);
  const p256dhDigest = await digestToken(input.subscription.keys.p256dh.trim());
  const authDigest = await digestToken(input.subscription.keys.auth.trim());
  const deviceFingerprintHash = await digestToken(`device:${input.deviceId.trim()}`);

  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId: principal.ref,
      channel: "web",
      destinationKey,
      evidenceRef: `wps_stage_${endpointHash.slice(0, 16)}`,
      evidenceProof: `${endpointHash}:${p256dhDigest}:${authDigest}:${deviceFingerprintHash}`,
    },
    now,
  );
  if (!staged.staged) {
    return { ok: false, errorCode: "customer_not_active" };
  }

  const readiness = await checkNotificationReadiness(db, principal.ref);
  const subscriptionId = randomHexId("wps_", 16);
  const receiptToken = randomHexId("wpr_", 20);
  const receiptChallengeDigest = await digestToken(receiptToken);
  const ttl = Math.max(60, Math.min(900, input.ttlSeconds ?? DEFAULT_PUSH_RECEIPT_TTL_SECONDS));
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttl * 1000).toISOString();

  await db
    .prepare(
      `INSERT INTO web_push_subscriptions (
         id, customer_id, binding_id, destination_key, endpoint_host,
         endpoint_hash, p256dh_digest, auth_digest, device_fingerprint_hash,
         expected_revision, receipt_challenge_digest, status, created_at, expires_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
    .bind(
      subscriptionId,
      principal.ref,
      staged.bindingId,
      destinationKey,
      validated.endpointHost,
      endpointHash,
      p256dhDigest,
      authDigest,
      deviceFingerprintHash,
      readiness.bindingRevision,
      receiptChallengeDigest,
      nowIso,
      expiresAt,
    )
    .run();

  return {
    ok: true,
    subscriptionId,
    bindingId: staged.bindingId,
    customerId: principal.ref,
    destinationKey,
    status: "pending",
    receiptToken,
    expiresAt,
    errorCode: null,
  };
}

/**
 * Records that the push provider accepted the test push (e.g. HTTP 201).
 * Intentionally keeps status = 'pending' — provider acceptance alone NEVER
 * proves the target device received or tapped the notification.
 */
export async function recordPushProviderAcceptance(
  db: D1Database,
  subscriptionId: string,
  now: Date = new Date(),
): Promise<{ recorded: boolean; status: "pending" | "not_found" }> {
  const res = await db
    .prepare(
      `UPDATE web_push_subscriptions
       SET provider_accepted_at = ?
       WHERE id = ? AND status = 'pending'`,
    )
    .bind(now.toISOString(), subscriptionId)
    .run();
  return {
    recorded: res.meta.changes === 1,
    status: res.meta.changes === 1 ? "pending" : "not_found",
  };
}

export interface ConfirmPushDeviceReceiptInput {
  sessionToken: string;
  receiptToken: string;
  deviceId: string;
  confirmationMode: "device_receipt" | "verified_tap";
}

export type ConfirmPushDeviceReceiptResult =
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
        | "invalid_receipt"
        | "owner_mismatch"
        | "wrong_device"
        | "receipt_replayed"
        | "receipt_expired"
        | "destination_in_use"
        | "revision_conflict"
        | "customer_not_active";
    };

interface SubscriptionRow {
  id: string;
  customer_id: string;
  binding_id: string;
  destination_key: string;
  device_fingerprint_hash: string;
  expected_revision: number;
  status: "pending" | "verified" | "invalidated";
  expires_at: string;
  confirmed_at: string | null;
}

/**
 * Confirms Web Push readiness ONLY when the exact bound device returns the
 * one-use receipt token (or verified tap) under the owning customer session.
 */
export async function confirmPushDeviceReceipt(
  db: D1Database,
  input: ConfirmPushDeviceReceiptInput,
  now: Date = new Date(),
): Promise<ConfirmPushDeviceReceiptResult> {
  const principal = await resolveCredential(db, input.sessionToken, now);
  if (principal === null || principal.kind !== "customer") {
    return { ok: false, errorCode: "unauthorized" };
  }

  const rawToken = input.receiptToken.trim();
  if (!rawToken.startsWith("wpr_") || rawToken.length < 20) {
    return { ok: false, errorCode: "invalid_receipt" };
  }

  const receiptDigest = await digestToken(rawToken);
  const row = await db
    .prepare(
      `SELECT id, customer_id, binding_id, destination_key, device_fingerprint_hash,
              expected_revision, status, expires_at, confirmed_at
       FROM web_push_subscriptions
       WHERE receipt_challenge_digest = ?`,
    )
    .bind(receiptDigest)
    .first<SubscriptionRow>();

  if (row === null) {
    return { ok: false, errorCode: "invalid_receipt" };
  }

  if (row.customer_id !== principal.ref) {
    return { ok: false, errorCode: "owner_mismatch" };
  }

  const incomingDeviceHash = await digestToken(`device:${input.deviceId.trim()}`);
  if (incomingDeviceHash !== row.device_fingerprint_hash) {
    return { ok: false, errorCode: "wrong_device" };
  }

  if (row.confirmed_at !== null || row.status !== "pending") {
    return { ok: false, errorCode: "receipt_replayed" };
  }

  const nowIso = now.toISOString();
  if (row.expires_at <= nowIso) {
    await db
      .prepare(
        `UPDATE web_push_subscriptions
         SET status = 'invalidated', invalidation_reason = 'receipt_expired'
         WHERE id = ? AND status = 'pending'`,
      )
      .bind(row.id)
      .run();
    return { ok: false, errorCode: "receipt_expired" };
  }

  // Atomically claim the one-use receipt before switching the guard.
  const claimed = await db
    .prepare(
      `UPDATE web_push_subscriptions
       SET status = 'verified', confirmed_at = ?
       WHERE id = ? AND status = 'pending' AND confirmed_at IS NULL`,
    )
    .bind(nowIso, row.id)
    .run();
  if (claimed.meta.changes !== 1) {
    return { ok: false, errorCode: "receipt_replayed" };
  }

  const switched = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId: row.customer_id,
      pendingBindingId: row.binding_id,
      expectedRevision: row.expected_revision,
      verificationEvidenceRef: `wps_${input.confirmationMode}_${row.id}`,
      verificationProof: `${input.confirmationMode}:${row.id}:${incomingDeviceHash}:${nowIso}`,
    },
    now,
  );

  if (!switched.switched) {
    await db
      .prepare(
        `UPDATE web_push_subscriptions
         SET status = 'invalidated', invalidation_reason = ?
         WHERE id = ?`,
      )
      .bind(switched.errorCode, row.id)
      .run();
    if (switched.errorCode === "destination_in_use") {
      return { ok: false, errorCode: "destination_in_use" };
    }
    if (switched.errorCode === "revision_conflict") {
      return { ok: false, errorCode: "revision_conflict" };
    }
    return { ok: false, errorCode: "customer_not_active" };
  }

  return {
    ok: true,
    customerId: row.customer_id,
    activeBindingId: switched.activeBindingId,
    bindingRevision: switched.bindingRevision,
    destinationKey: switched.destinationKey,
    errorCode: null,
  };
}

export interface PushProviderDeliveryOutcome {
  customerId: string;
  bindingId: string;
  httpStatus: number;
}

/**
 * Invalidates an expired or gone push endpoint (HTTP 410 / 404), bumping
 * binding_revision on the server guard so stale queued deliveries are
 * immediately suppressed by runDispatch.
 */
export async function handlePushDeliveryStatus(
  db: D1Database,
  outcome: PushProviderDeliveryOutcome,
  now: Date = new Date(),
): Promise<{ invalidated: boolean; bindingRevision: number | null }> {
  if (outcome.httpStatus !== 410 && outcome.httpStatus !== 404) {
    return { invalidated: false, bindingRevision: null };
  }

  const reason = outcome.httpStatus === 410 ? "endpoint_gone_410" : "endpoint_not_found_404";

  await db
    .prepare(
      `UPDATE web_push_subscriptions
       SET status = 'invalidated', invalidation_reason = ?
       WHERE customer_id = ? AND binding_id = ?`,
    )
    .bind(reason, outcome.customerId, outcome.bindingId)
    .run();

  const revoked = await revokeNotificationBinding(
    db,
    {
      customerId: outcome.customerId,
      bindingId: outcome.bindingId,
      reason,
      status: "invalidated",
    },
    now,
  );

  return {
    invalidated: revoked.revoked,
    bindingRevision: revoked.revoked ? revoked.bindingRevision : null,
  };
}

export type PushNoticeKind =
  | "verification_test"
  | "quote_ready"
  | "payment_update"
  | "order_update"
  | "pickup_ready"
  | "refund_update";

export interface SafePushPreviewPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
}

const SAFE_PREVIEW_COPY: Record<
  "tj" | "ru",
  Record<PushNoticeKind, { title: string; body: string; url: string }>
> = {
  tj: {
    verification_test: {
      title: "HSK AI Shop",
      body: "Барои тасдиқи огоҳиномаҳо ин паёмро кушоед.",
      url: "/settings",
    },
    quote_ready: {
      title: "HSK AI Shop",
      body: "Пешниҳоди нав барои фармоиши шумо омода аст.",
      url: "/profile/orders",
    },
    payment_update: {
      title: "HSK AI Shop",
      body: "Ҳолати пардохти шумо нав шуд. Тафсилот дар HSK Shop.",
      url: "/profile/orders",
    },
    order_update: {
      title: "HSK AI Shop",
      body: "Ҳолати фармоиши шумо нав шуд. Барои дидан кушоед.",
      url: "/profile/orders",
    },
    pickup_ready: {
      title: "HSK AI Shop",
      body: "Фармоиш барои гирифтан омода аст. Тафсилот дар HSK Shop.",
      url: "/profile/orders",
    },
    refund_update: {
      title: "HSK AI Shop",
      body: "Ҳолати баргардонидани маблағ нав шуд.",
      url: "/profile/orders",
    },
  },
  ru: {
    verification_test: {
      title: "HSK AI Shop",
      body: "Откройте это уведомление, чтобы подтвердить доставку.",
      url: "/settings",
    },
    quote_ready: {
      title: "HSK AI Shop",
      body: "Готово новое предложение по вашему запросу.",
      url: "/profile/orders",
    },
    payment_update: {
      title: "HSK AI Shop",
      body: "Статус оплаты обновлён. Подробности в HSK Shop.",
      url: "/profile/orders",
    },
    order_update: {
      title: "HSK AI Shop",
      body: "Статус вашего заказа обновлён. Откройте HSK Shop.",
      url: "/profile/orders",
    },
    pickup_ready: {
      title: "HSK AI Shop",
      body: "Заказ готов к выдаче. Подробности в HSK Shop.",
      url: "/profile/orders",
    },
    refund_update: {
      title: "HSK AI Shop",
      body: "Статус возврата обновлён. Подробности в HSK Shop.",
      url: "/profile/orders",
    },
  },
};

/**
 * Builds a lock-screen-safe Web Push preview payload.
 * Never embeds codes, tokens, phone numbers, addresses, amounts, or private
 * order text in the notification preview.
 */
export function buildSafePushPreviewPayload(input: {
  locale: "tj" | "ru";
  kind: PushNoticeKind;
  eventTag: string;
}): SafePushPreviewPayload {
  const copy = SAFE_PREVIEW_COPY[input.locale][input.kind];
  const safeTag = input.eventTag.replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 48) || input.kind;
  return {
    title: copy.title,
    body: copy.body,
    tag: `hsk_shop_${safeTag}`,
    url: copy.url,
  };
}
