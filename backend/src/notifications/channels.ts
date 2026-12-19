// Step 7.11. Single server guard for active verified notification destination
// and monotonic binding revision (PLAN §3A, S03.02c, S14.02a, S14.04).
//
// - Device and chat verification evidence is stored in
//   customer_notification_bindings, strictly separate from customer_identities.
// - Readiness requires an active customer, a matching guard revision, and an
//   active verified binding with device/chat evidence. Login, contact_phone,
//   browser permission (pending), and Inbox alone fail readiness.
// - Switching replaces the active destination ONLY after the successor
//   verifies, using a compare-and-set on binding_revision so racing switches
//   yield at most one winning revision.
// - Queued dispatch deliveries carry a bound recipient token re-checked right
//   before send so a stale recipient can never receive a new owner's event.
import type { Delivery } from "../outbox/dispatch";

export const NOTIFICATION_CHANNELS = ["telegram", "web"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export type NotificationEvidenceKind = "telegram_private_chat" | "web_push_device";
export type NotificationBindingStatus =
  | "pending"
  | "active"
  | "superseded"
  | "revoked"
  | "invalidated";

export type NotificationReadinessReason =
  | "customer_not_found"
  | "customer_not_active"
  | "no_verified_destination"
  | "binding_not_verified"
  | "revision_mismatch";

export interface ActiveNotificationBinding {
  id: string;
  customerId: string;
  channel: NotificationChannel;
  destinationKey: string;
  evidenceKind: NotificationEvidenceKind;
  evidenceRef: string;
  evidenceHash: string;
  bindingRevision: number;
  verifiedAt: string;
}

export interface NotificationReadiness {
  ready: boolean;
  reason: NotificationReadinessReason | null;
  customerId: string;
  bindingRevision: number;
  activeBinding: ActiveNotificationBinding | null;
}

export interface BoundRecipientRef {
  customerId: string;
  bindingId: string;
  bindingRevision: number;
  destinationKey: string;
}

const RECIPIENT_PREFIX = "nbv1";
const MAX_RECIPIENT_LENGTH = 160;
const DESTINATION_KEY_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const EVIDENCE_REF_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const REASON_RE = /^[a-z][a-z0-9_]{0,63}$/;

function randomBindingId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return "nb_" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function evidenceKindForChannel(channel: NotificationChannel): NotificationEvidenceKind {
  return channel === "telegram" ? "telegram_private_chat" : "web_push_device";
}

export async function hashNotificationDestination(
  channel: NotificationChannel,
  rawDestination: string,
): Promise<string> {
  const trimmed = rawDestination.trim();
  if (trimmed.length === 0) throw new Error("destination cannot be empty");
  const digest = await sha256Hex(`${channel}|${trimmed}`);
  const prefix = channel === "telegram" ? "tg_" : "wp_";
  return `${prefix}${digest.slice(0, 32)}`;
}

export async function hashNotificationEvidence(rawEvidence: string): Promise<string> {
  const trimmed = rawEvidence.trim();
  if (trimmed.length === 0) throw new Error("evidence cannot be empty");
  return sha256Hex(trimmed);
}

/**
 * Encodes a dispatch_deliveries.recipient value pinned to a specific customer,
 * verified binding ID, binding revision, and destination key.
 */
export function encodeBoundRecipient(ref: BoundRecipientRef): string {
  if (!Number.isInteger(ref.bindingRevision) || ref.bindingRevision < 1) {
    throw new Error("bindingRevision must be a positive integer");
  }
  if (!DESTINATION_KEY_RE.test(ref.destinationKey)) {
    throw new Error("invalid destinationKey");
  }
  const encoded = `${RECIPIENT_PREFIX}|${ref.customerId}|${ref.bindingId}|${ref.bindingRevision}|${ref.destinationKey}`;
  if (encoded.length > MAX_RECIPIENT_LENGTH) {
    throw new Error("bound recipient exceeds dispatch_deliveries limit");
  }
  return encoded;
}

export function parseBoundRecipient(recipient: string): BoundRecipientRef | null {
  const parts = recipient.split("|");
  if (parts.length !== 5 || parts[0] !== RECIPIENT_PREFIX) return null;
  const [, customerId, bindingId, revStr, destinationKey] = parts;
  if (!customerId || !bindingId || !revStr || !destinationKey) return null;
  if (!bindingId.startsWith("nb_")) return null;
  if (!/^[1-9][0-9]*$/.test(revStr)) return null;
  const bindingRevision = Number(revStr);
  if (!Number.isSafeInteger(bindingRevision) || bindingRevision < 1) return null;
  if (!DESTINATION_KEY_RE.test(destinationKey)) return null;
  return { customerId, bindingId, bindingRevision, destinationKey };
}

interface ReadinessRow {
  customer_status: "active" | "restricted" | "deleted";
  guard_active_binding_id: string | null;
  guard_revision: number | null;
  binding_id: string | null;
  binding_customer_id: string | null;
  channel: NotificationChannel | null;
  destination_key: string | null;
  evidence_kind: NotificationEvidenceKind | null;
  evidence_ref: string | null;
  evidence_hash: string | null;
  binding_status: NotificationBindingStatus | null;
  binding_revision: number | null;
  verified_at: string | null;
}

/**
 * Single server guard for off-site notification readiness.
 * Login identities (customer_identities), contact_phone, browser permission
 * (pending bindings), and Inbox alone never satisfy readiness.
 */
export async function checkNotificationReadiness(
  db: D1Database,
  customerId: string,
): Promise<NotificationReadiness> {
  const row = await db
    .prepare(
      `SELECT c.status AS customer_status,
              g.active_binding_id AS guard_active_binding_id,
              g.binding_revision AS guard_revision,
              b.id AS binding_id,
              b.customer_id AS binding_customer_id,
              b.channel AS channel,
              b.destination_key AS destination_key,
              b.evidence_kind AS evidence_kind,
              b.evidence_ref AS evidence_ref,
              b.evidence_hash AS evidence_hash,
              b.status AS binding_status,
              b.binding_revision AS binding_revision,
              b.verified_at AS verified_at
       FROM customers c
       LEFT JOIN customer_notification_guard g ON g.customer_id = c.id
       LEFT JOIN customer_notification_bindings b ON b.id = g.active_binding_id
       WHERE c.id = ?`,
    )
    .bind(customerId)
    .first<ReadinessRow>();

  if (row === null) {
    return {
      ready: false,
      reason: "customer_not_found",
      customerId,
      bindingRevision: 0,
      activeBinding: null,
    };
  }

  const guardRevision = row.guard_revision ?? 0;

  if (row.customer_status !== "active") {
    return {
      ready: false,
      reason: "customer_not_active",
      customerId,
      bindingRevision: guardRevision,
      activeBinding: null,
    };
  }

  if (row.guard_active_binding_id === null || row.binding_id === null || guardRevision < 1) {
    return {
      ready: false,
      reason: "no_verified_destination",
      customerId,
      bindingRevision: guardRevision,
      activeBinding: null,
    };
  }

  if (
    row.binding_customer_id !== customerId ||
    row.binding_status !== "active" ||
    row.verified_at === null ||
    row.channel === null ||
    row.destination_key === null ||
    row.evidence_kind === null ||
    row.evidence_ref === null ||
    row.evidence_hash === null
  ) {
    return {
      ready: false,
      reason: "binding_not_verified",
      customerId,
      bindingRevision: guardRevision,
      activeBinding: null,
    };
  }

  if (row.binding_revision !== guardRevision) {
    return {
      ready: false,
      reason: "revision_mismatch",
      customerId,
      bindingRevision: guardRevision,
      activeBinding: null,
    };
  }

  return {
    ready: true,
    reason: null,
    customerId,
    bindingRevision: guardRevision,
    activeBinding: {
      id: row.binding_id,
      customerId,
      channel: row.channel,
      destinationKey: row.destination_key,
      evidenceKind: row.evidence_kind,
      evidenceRef: row.evidence_ref,
      evidenceHash: row.evidence_hash,
      bindingRevision: guardRevision,
      verifiedAt: row.verified_at,
    },
  };
}

export interface StagePendingBindingInput {
  customerId: string;
  channel: NotificationChannel;
  destinationKey: string;
  evidenceRef: string;
  evidenceProof: string;
}

export type StagePendingBindingResult =
  | {
      staged: true;
      bindingId: string;
      customerId: string;
      channel: NotificationChannel;
      destinationKey: string;
      evidenceKind: NotificationEvidenceKind;
      errorCode: null;
    }
  | {
      staged: false;
      bindingId: null;
      errorCode: "customer_not_active" | "invalid_destination" | "invalid_evidence";
    };

/**
 * Stages an unverified candidate destination + device/chat evidence.
 * Does NOT touch customer_notification_guard or any current active binding.
 */
export async function stagePendingNotificationBinding(
  db: D1Database,
  input: StagePendingBindingInput,
  now: Date = new Date(),
): Promise<StagePendingBindingResult> {
  if (!DESTINATION_KEY_RE.test(input.destinationKey)) {
    return { staged: false, bindingId: null, errorCode: "invalid_destination" };
  }
  if (!EVIDENCE_REF_RE.test(input.evidenceRef) || input.evidenceProof.trim().length === 0) {
    return { staged: false, bindingId: null, errorCode: "invalid_evidence" };
  }

  const customer = await db
    .prepare("SELECT status FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{ status: "active" | "restricted" | "deleted" }>();
  if (customer === null || customer.status !== "active") {
    return { staged: false, bindingId: null, errorCode: "customer_not_active" };
  }

  const bindingId = randomBindingId();
  const evidenceKind = evidenceKindForChannel(input.channel);
  const evidenceHash = await hashNotificationEvidence(input.evidenceProof);
  const nowIso = now.toISOString();

  await db
    .prepare(
      `INSERT INTO customer_notification_bindings (
         id, customer_id, channel, destination_key, evidence_kind,
         evidence_ref, evidence_hash, status, binding_revision, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
    )
    .bind(
      bindingId,
      input.customerId,
      input.channel,
      input.destinationKey,
      evidenceKind,
      input.evidenceRef,
      evidenceHash,
      nowIso,
      nowIso,
    )
    .run();

  return {
    staged: true,
    bindingId,
    customerId: input.customerId,
    channel: input.channel,
    destinationKey: input.destinationKey,
    evidenceKind,
    errorCode: null,
  };
}

export interface VerifyAndSwitchInput {
  customerId: string;
  pendingBindingId: string;
  expectedRevision: number;
  verificationEvidenceRef: string;
  verificationProof: string;
}

export type VerifyAndSwitchResult =
  | {
      switched: true;
      customerId: string;
      activeBindingId: string;
      bindingRevision: number;
      channel: NotificationChannel;
      destinationKey: string;
      verifiedAt: string;
      errorCode: null;
    }
  | {
      switched: false;
      errorCode:
        | "customer_not_active"
        | "invalid_verification"
        | "pending_binding_not_found"
        | "revision_conflict"
        | "destination_in_use";
    };

/**
 * Verifies a staged successor binding and atomically switches the customer's
 * single active destination via compare-and-set on binding_revision.
 * If two switches race on the same expectedRevision, only one wins.
 * The prior active destination is superseded ONLY after the successor verifies.
 */
export async function verifyAndSwitchNotificationDestination(
  db: D1Database,
  input: VerifyAndSwitchInput,
  now: Date = new Date(),
): Promise<VerifyAndSwitchResult> {
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
    return { switched: false, errorCode: "revision_conflict" };
  }
  if (
    !EVIDENCE_REF_RE.test(input.verificationEvidenceRef) ||
    input.verificationProof.trim().length === 0
  ) {
    return { switched: false, errorCode: "invalid_verification" };
  }

  const customer = await db
    .prepare("SELECT status FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{ status: "active" | "restricted" | "deleted" }>();
  if (customer === null || customer.status !== "active") {
    return { switched: false, errorCode: "customer_not_active" };
  }

  const pending = await db
    .prepare(
      `SELECT id, channel, destination_key, status
       FROM customer_notification_bindings
       WHERE id = ? AND customer_id = ?`,
    )
    .bind(input.pendingBindingId, input.customerId)
    .first<{
      id: string;
      channel: NotificationChannel;
      destination_key: string;
      status: NotificationBindingStatus;
    }>();

  if (pending === null || pending.status !== "pending") {
    return { switched: false, errorCode: "pending_binding_not_found" };
  }

  const nowIso = now.toISOString();
  const nextRevision = input.expectedRevision + 1;
  const verifiedHash = await hashNotificationEvidence(input.verificationProof);

  // Ensure the guard row exists at revision 0 before CAS.
  await db
    .prepare(
      `INSERT OR IGNORE INTO customer_notification_guard (
         customer_id, active_binding_id, binding_revision, updated_at
       ) VALUES (?, NULL, 0, ?)`,
    )
    .bind(input.customerId, nowIso)
    .run();

  try {
    const results = await db.batch([
      // 1. Compare-and-set on the single guard row. Only one racing caller can
      //    advance binding_revision from expectedRevision to nextRevision.
      db
        .prepare(
          `UPDATE customer_notification_guard
           SET active_binding_id = ?, binding_revision = ?, updated_at = ?
           WHERE customer_id = ?
             AND binding_revision = ?
             AND EXISTS (
               SELECT 1 FROM customer_notification_bindings
               WHERE id = ? AND customer_id = ? AND status = 'pending'
             )`,
        )
        .bind(
          pending.id,
          nextRevision,
          nowIso,
          input.customerId,
          input.expectedRevision,
          pending.id,
          input.customerId,
        ),
      // 2. Supersede any prior active binding ONLY if step 1 won the guard.
      db
        .prepare(
          `UPDATE customer_notification_bindings
           SET status = 'superseded',
               revoked_at = ?,
               revocation_reason = 'switched',
               updated_at = ?
           WHERE customer_id = ?
             AND status = 'active'
             AND id <> ?
             AND EXISTS (
               SELECT 1 FROM customer_notification_guard
               WHERE customer_id = ? AND active_binding_id = ? AND binding_revision = ?
             )`,
        )
        .bind(
          nowIso,
          nowIso,
          input.customerId,
          pending.id,
          input.customerId,
          pending.id,
          nextRevision,
        ),
      // 3. Activate the verified successor ONLY if step 1 won the guard.
      //    If another active customer already owns (channel, destination_key),
      //    idx_notif_bindings_active_destination rejects and rolls back the batch.
      db
        .prepare(
          `UPDATE customer_notification_bindings
           SET status = 'active',
               evidence_ref = ?,
               evidence_hash = ?,
               verified_at = ?,
               binding_revision = ?,
               updated_at = ?
           WHERE id = ?
             AND customer_id = ?
             AND status = 'pending'
             AND EXISTS (
               SELECT 1 FROM customer_notification_guard
               WHERE customer_id = ? AND active_binding_id = ? AND binding_revision = ?
             )`,
        )
        .bind(
          input.verificationEvidenceRef,
          verifiedHash,
          nowIso,
          nextRevision,
          nowIso,
          pending.id,
          input.customerId,
          input.customerId,
          pending.id,
          nextRevision,
        ),
    ]);

    const guardChanged = results[0]?.meta.changes === 1;
    const bindingActivated = results[2]?.meta.changes === 1;
    if (!guardChanged || !bindingActivated) {
      return { switched: false, errorCode: "revision_conflict" };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE constraint failed")) {
      return { switched: false, errorCode: "destination_in_use" };
    }
    throw err;
  }

  return {
    switched: true,
    customerId: input.customerId,
    activeBindingId: pending.id,
    bindingRevision: nextRevision,
    channel: pending.channel,
    destinationKey: pending.destination_key,
    verifiedAt: nowIso,
    errorCode: null,
  };
}

export interface RevokeBindingInput {
  customerId: string;
  bindingId?: string;
  expectedRevision?: number;
  reason: string;
  status?: "revoked" | "invalidated";
}

export type RevokeBindingResult =
  | {
      revoked: true;
      customerId: string;
      revokedBindingId: string;
      bindingRevision: number;
      errorCode: null;
    }
  | {
      revoked: false;
      errorCode: "invalid_reason" | "no_active_binding" | "revision_conflict";
    };

/**
 * Revokes or invalidates the customer's active notification binding and
 * increments binding_revision so queued deliveries at the old revision fail
 * eligibility immediately.
 */
export async function revokeNotificationBinding(
  db: D1Database,
  input: RevokeBindingInput,
  now: Date = new Date(),
): Promise<RevokeBindingResult> {
  if (!REASON_RE.test(input.reason)) {
    return { revoked: false, errorCode: "invalid_reason" };
  }
  const targetStatus = input.status ?? "revoked";

  const guard = await db
    .prepare(
      "SELECT active_binding_id, binding_revision FROM customer_notification_guard WHERE customer_id = ?",
    )
    .bind(input.customerId)
    .first<{ active_binding_id: string | null; binding_revision: number }>();

  if (guard === null || guard.active_binding_id === null) {
    return { revoked: false, errorCode: "no_active_binding" };
  }
  if (input.bindingId !== undefined && guard.active_binding_id !== input.bindingId) {
    return { revoked: false, errorCode: "no_active_binding" };
  }
  if (input.expectedRevision !== undefined && guard.binding_revision !== input.expectedRevision) {
    return { revoked: false, errorCode: "revision_conflict" };
  }

  const nowIso = now.toISOString();
  const nextRevision = guard.binding_revision + 1;
  const activeBindingId = guard.active_binding_id;

  const results = await db.batch([
    db
      .prepare(
        `UPDATE customer_notification_guard
         SET active_binding_id = NULL, binding_revision = ?, updated_at = ?
         WHERE customer_id = ? AND active_binding_id = ? AND binding_revision = ?`,
      )
      .bind(nextRevision, nowIso, input.customerId, activeBindingId, guard.binding_revision),
    db
      .prepare(
        `UPDATE customer_notification_bindings
         SET status = ?, revoked_at = ?, revocation_reason = ?, updated_at = ?
         WHERE id = ?
           AND customer_id = ?
           AND status = 'active'
           AND EXISTS (
             SELECT 1 FROM customer_notification_guard
             WHERE customer_id = ? AND active_binding_id IS NULL AND binding_revision = ?
           )`,
      )
      .bind(
        targetStatus,
        nowIso,
        input.reason,
        nowIso,
        activeBindingId,
        input.customerId,
        input.customerId,
        nextRevision,
      ),
  ]);

  if (results[0]?.meta.changes !== 1) {
    return { revoked: false, errorCode: "revision_conflict" };
  }

  return {
    revoked: true,
    customerId: input.customerId,
    revokedBindingId: activeBindingId,
    bindingRevision: nextRevision,
    errorCode: null,
  };
}

function extractPayloadCustomerId(payload: string): string | null {
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    if (typeof parsed.customer_id === "string" && parsed.customer_id.length > 0) {
      return parsed.customer_id;
    }
    if (typeof parsed.customerId === "string" && parsed.customerId.length > 0) {
      return parsed.customerId;
    }
  } catch {
    // Non-JSON payload carries no explicit customer_id override.
  }
  return null;
}

/**
 * Re-checks right before dispatch whether a queued delivery's bound recipient
 * still matches the event owner's active verified binding and exact revision.
 * Stale recipients (after destination switch, revocation, or ownership transfer)
 * return false and are suppressed by runDispatch.
 */
export async function isDeliveryRecipientEligible(
  db: D1Database,
  delivery: Pick<Delivery, "recipient" | "channel" | "payload">,
): Promise<boolean> {
  if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(delivery.channel)) {
    return false;
  }

  const bound = parseBoundRecipient(delivery.recipient);
  if (bound === null) return false;

  const payloadCustomerId = extractPayloadCustomerId(delivery.payload);
  if (payloadCustomerId !== null && payloadCustomerId !== bound.customerId) {
    return false;
  }

  const readiness = await checkNotificationReadiness(db, bound.customerId);
  if (!readiness.ready || readiness.activeBinding === null) return false;

  return (
    readiness.bindingRevision === bound.bindingRevision &&
    readiness.activeBinding.id === bound.bindingId &&
    readiness.activeBinding.channel === delivery.channel &&
    readiness.activeBinding.destinationKey === bound.destinationKey
  );
}

/**
 * Adapter for runDispatch(..., { eligible: createNotificationEligibilityGuard(db) }).
 */
export function createNotificationEligibilityGuard(
  db: D1Database,
): (delivery: Delivery) => Promise<boolean> {
  return (delivery) => isDeliveryRecipientEligible(db, delivery);
}
