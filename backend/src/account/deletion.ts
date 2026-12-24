// Step 8.2. Customer settings, obligation-aware Shop account deletion
// lifecycle, automatic completion when obligations clear, and strict history
// isolation on fresh re-registration (PLAN S04.01m, S15.03a A11).
import {
  deleteShopMembership,
  type DeleteShopMembershipResult,
  type UnlinkMethodKind,
} from "../auth/revoke";

export type SettingsLocale = "tj" | "ru";

export type AccountObligationKind =
  | "pending_refund"
  | "active_order"
  | "open_dispute"
  | "custody_hold";

export interface CustomerSettings {
  customerId: string;
  locale: SettingsLocale;
  promotionalNotificationsEnabled: boolean;
  orderNotificationsEnabled: boolean;
  revision: number;
  updatedAt: string | null;
}

export interface AccountObligationRecord {
  id: string;
  customerId: string;
  kind: AccountObligationKind;
  refId: string;
  status: "open" | "resolved";
  createdAt: string;
  resolvedAt: string | null;
}

export interface AccountDeletionRequestRecord {
  id: string;
  customerId: string;
  status: "pending_obligations" | "completed";
  requestedAt: string;
  completedAt: string | null;
  reasonSummary: string | null;
  lastCheckedAt: string;
  revision: number;
}

export type NewActivityGuardResult =
  | { allowed: true; reason: null }
  | {
      allowed: false;
      reason: "customer_not_found" | "account_deletion_pending" | "account_deleted";
    };

export interface RestrictedServiceAccessResult {
  allowed: boolean;
  status: "active" | "restricted" | "deleted" | "not_found";
  minimalRecoveryOnly: boolean;
}

export interface RequestAccountDeletionInput {
  customerId: string;
  reasonSummary?: string | null;
  nextRevocationEpoch?: number;
}

export interface RequestAccountDeletionResult {
  ok: boolean;
  customerId: string;
  status: "pending_obligations" | "completed" | "not_found";
  request: AccountDeletionRequestRecord | null;
  openObligations: AccountObligationRecord[];
  membershipResult: DeleteShopMembershipResult | null;
  canStartNewActivity: boolean;
  canAccessRestrictedService: boolean;
  parentAccountUntouched: true;
  parentProUntouched: true;
}

export interface ResolveObligationInput {
  customerId: string;
  kind: AccountObligationKind;
  refId: string;
}

export interface ResolveObligationResult {
  ok: boolean;
  resolved: boolean;
  customerId: string;
  remainingOpenObligations: number;
  autoCompletedDeletion: boolean;
  deletionResult: DeleteShopMembershipResult | null;
  request: AccountDeletionRequestRecord | null;
}

export interface AccountDeletionStatusView {
  customerId: string;
  customerStatus: "active" | "restricted" | "deleted" | "not_found";
  request: AccountDeletionRequestRecord | null;
  openObligations: AccountObligationRecord[];
  canStartNewActivity: boolean;
  canAccessRestrictedService: boolean;
  parentAccountUntouched: true;
  parentProUntouched: true;
}

export interface FreshRegistrationInput {
  kind: UnlinkMethodKind;
  subject: string;
  termsVersion?: string | null;
  privacyVersion?: string | null;
}

export type FreshRegistrationResult =
  | {
      ok: true;
      customerId: string;
      identityId: string;
      previousDeletedCustomerIds: string[];
      errorCode: null;
    }
  | {
      ok: false;
      customerId: null;
      identityId: null;
      previousDeletedCustomerIds: string[];
      errorCode: "active_identity_already_exists";
    };

function newOpaqueId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

function mapObligation(row: {
  id: string;
  customer_id: string;
  kind: AccountObligationKind;
  ref_id: string;
  status: "open" | "resolved";
  created_at: string;
  resolved_at: string | null;
}): AccountObligationRecord {
  return {
    id: row.id,
    customerId: row.customer_id,
    kind: row.kind,
    refId: row.ref_id,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

function mapDeletionRequest(row: {
  id: string;
  customer_id: string;
  status: "pending_obligations" | "completed";
  requested_at: string;
  completed_at: string | null;
  reason_summary: string | null;
  last_checked_at: string;
  revision: number;
}): AccountDeletionRequestRecord {
  return {
    id: row.id,
    customerId: row.customer_id,
    status: row.status,
    requestedAt: row.requested_at,
    completedAt: row.completed_at,
    reasonSummary: row.reason_summary,
    lastCheckedAt: row.last_checked_at,
    revision: row.revision,
  };
}

/**
 * Purges non-retained personal Shop profile data once deletion completes.
 * Lawfully retained order snapshots (accepted_order_address_snapshots) and
 * obligation records remain isolated under the deleted customer_id.
 */
async function purgeNonRetainedCustomerData(
  db: D1Database,
  customerId: string,
): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM customer_favorites WHERE customer_id = ?").bind(customerId),
    db.prepare("DELETE FROM customer_addresses WHERE customer_id = ?").bind(customerId),
    db.prepare("DELETE FROM customer_profile_preferences WHERE customer_id = ?").bind(customerId),
    db.prepare("DELETE FROM customer_settings WHERE customer_id = ?").bind(customerId),
    // Messages and the paired chat belong to the person, not to an order record.
    db.prepare("DELETE FROM customer_inbox_notifications WHERE customer_id = ?").bind(customerId),
    db.prepare("DELETE FROM support_cases WHERE customer_id = ? AND order_ref IS NULL").bind(customerId),
    db.prepare("DELETE FROM shop_bot_pair_challenges WHERE customer_id = ?").bind(customerId),
  ]);
}

export async function getCustomerSettings(
  db: D1Database,
  customerId: string,
): Promise<CustomerSettings> {
  const row = await db
    .prepare(
      `SELECT customer_id, locale, promotional_notifications_enabled,
              order_notifications_enabled, revision, updated_at
       FROM customer_settings
       WHERE customer_id = ?`,
    )
    .bind(customerId)
    .first<{
      customer_id: string;
      locale: SettingsLocale;
      promotional_notifications_enabled: number;
      order_notifications_enabled: number;
      revision: number;
      updated_at: string;
    }>();

  if (row === null) {
    return {
      customerId,
      locale: "tj",
      promotionalNotificationsEnabled: false,
      orderNotificationsEnabled: true,
      revision: 1,
      updatedAt: null,
    };
  }

  return {
    customerId: row.customer_id,
    locale: row.locale,
    promotionalNotificationsEnabled: row.promotional_notifications_enabled === 1,
    orderNotificationsEnabled: row.order_notifications_enabled === 1,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

/**
 * Stops new commercial or profile activity (new orders, quotes, favorites,
 * promotional opt-ins) as soon as a deletion request is accepted.
 */
export async function assertCustomerCanStartNewActivity(
  db: D1Database,
  customerId: string,
): Promise<NewActivityGuardResult> {
  const customer = await db
    .prepare("SELECT status FROM customers WHERE id = ?")
    .bind(customerId)
    .first<{ status: "active" | "restricted" | "deleted" }>();

  if (customer === null) {
    return { allowed: false, reason: "customer_not_found" };
  }
  if (customer.status === "restricted") {
    return { allowed: false, reason: "account_deletion_pending" };
  }
  if (customer.status === "deleted") {
    return { allowed: false, reason: "account_deleted" };
  }
  return { allowed: true, reason: null };
}

/**
 * Restricted accounts retain minimal service access (existing orders, pending
 * refunds, support, website Inbox) until final obligations clear.
 */
export async function canAccessRestrictedService(
  db: D1Database,
  customerId: string,
): Promise<RestrictedServiceAccessResult> {
  const customer = await db
    .prepare("SELECT status FROM customers WHERE id = ?")
    .bind(customerId)
    .first<{ status: "active" | "restricted" | "deleted" }>();

  if (customer === null) {
    return { allowed: false, status: "not_found", minimalRecoveryOnly: false };
  }
  if (customer.status === "active") {
    return { allowed: true, status: "active", minimalRecoveryOnly: false };
  }
  if (customer.status === "restricted") {
    return { allowed: true, status: "restricted", minimalRecoveryOnly: true };
  }
  return { allowed: false, status: "deleted", minimalRecoveryOnly: false };
}

export async function registerAccountObligation(
  db: D1Database,
  input: {
    customerId: string;
    kind: AccountObligationKind;
    refId: string;
  },
  now: Date = new Date(),
): Promise<AccountObligationRecord> {
  const existing = await db
    .prepare(
      `SELECT id, customer_id, kind, ref_id, status, created_at, resolved_at
       FROM account_obligations
       WHERE customer_id = ? AND kind = ? AND ref_id = ?`,
    )
    .bind(input.customerId, input.kind, input.refId)
    .first<{
      id: string;
      customer_id: string;
      kind: AccountObligationKind;
      ref_id: string;
      status: "open" | "resolved";
      created_at: string;
      resolved_at: string | null;
    }>();

  const nowIso = now.toISOString();
  if (existing !== null) {
    if (existing.status === "open") {
      return mapObligation(existing);
    }
    await db
      .prepare(
        `UPDATE account_obligations
         SET status = 'open', resolved_at = NULL
         WHERE id = ?`,
      )
      .bind(existing.id)
      .run();
    return {
      ...mapObligation(existing),
      status: "open",
      resolvedAt: null,
    };
  }

  const id = newOpaqueId("obl");
  await db
    .prepare(
      `INSERT INTO account_obligations (id, customer_id, kind, ref_id, status, created_at)
       VALUES (?, ?, ?, ?, 'open', ?)`,
    )
    .bind(id, input.customerId, input.kind, input.refId, nowIso)
    .run();

  return {
    id,
    customerId: input.customerId,
    kind: input.kind,
    refId: input.refId,
    status: "open",
    createdAt: nowIso,
    resolvedAt: null,
  };
}

export async function listOpenAccountObligations(
  db: D1Database,
  customerId: string,
): Promise<AccountObligationRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, customer_id, kind, ref_id, status, created_at, resolved_at
       FROM account_obligations
       WHERE customer_id = ? AND status = 'open'
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(customerId)
    .all<{
      id: string;
      customer_id: string;
      kind: AccountObligationKind;
      ref_id: string;
      status: "open" | "resolved";
      created_at: string;
      resolved_at: string | null;
    }>();

  return rows.results.map(mapObligation);
}

/**
 * Accepts a verified Shop account deletion request:
 * - Immediately disables promotional notifications and stops new activity.
 * - If obligations (e.g., pending refund, active order, open dispute, custody
 *   hold) are open: moves account to 'restricted' (minimal service access only)
 *   and records 'pending_obligations'.
 * - If no obligations remain: completes deletion immediately, revokes all
 *   sessions and notification bindings, purges non-retained personal data, and
 *   leaves parent HSK AI account & PRO untouched.
 */
export async function requestAccountDeletion(
  db: D1Database,
  input: RequestAccountDeletionInput,
  now: Date = new Date(),
): Promise<RequestAccountDeletionResult> {
  const customer = await db
    .prepare("SELECT id, status FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{ id: string; status: "active" | "restricted" | "deleted" }>();

  if (customer === null) {
    return {
      ok: false,
      customerId: input.customerId,
      status: "not_found",
      request: null,
      openObligations: [],
      membershipResult: null,
      canStartNewActivity: false,
      canAccessRestrictedService: false,
      parentAccountUntouched: true,
      parentProUntouched: true,
    };
  }

  const nowIso = now.toISOString();

  // Disable promotional outreach immediately.
  await db
    .prepare(
      `UPDATE customer_settings
       SET promotional_notifications_enabled = 0, updated_at = ?
       WHERE customer_id = ?`,
    )
    .bind(nowIso, input.customerId)
    .run();

  const openObligations = await listOpenAccountObligations(db, input.customerId);
  const hasActiveObligations = openObligations.length > 0;

  const membershipResult = await deleteShopMembership(
    db,
    {
      customerId: input.customerId,
      hasActiveObligations,
      ...(input.nextRevocationEpoch !== undefined ? { nextRevocationEpoch: input.nextRevocationEpoch } : {}),
    },
    now,
  );

  const nextStatus: "pending_obligations" | "completed" = hasActiveObligations
    ? "pending_obligations"
    : "completed";
  const completedAt = hasActiveObligations ? null : nowIso;

  const existingReq = await db
    .prepare(
      `SELECT id, customer_id, status, requested_at, completed_at,
              reason_summary, last_checked_at, revision
       FROM account_deletion_requests
       WHERE customer_id = ?`,
    )
    .bind(input.customerId)
    .first<{
      id: string;
      customer_id: string;
      status: "pending_obligations" | "completed";
      requested_at: string;
      completed_at: string | null;
      reason_summary: string | null;
      last_checked_at: string;
      revision: number;
    }>();

  let request: AccountDeletionRequestRecord;
  if (existingReq === null) {
    const id = newOpaqueId("delreq");
    await db
      .prepare(
        `INSERT INTO account_deletion_requests (
           id, customer_id, status, requested_at, completed_at,
           reason_summary, last_checked_at, revision
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .bind(
        id,
        input.customerId,
        nextStatus,
        nowIso,
        completedAt,
        input.reasonSummary ?? null,
        nowIso,
      )
      .run();
    request = {
      id,
      customerId: input.customerId,
      status: nextStatus,
      requestedAt: nowIso,
      completedAt,
      reasonSummary: input.reasonSummary ?? null,
      lastCheckedAt: nowIso,
      revision: 1,
    };
  } else {
    const nextRevision = existingReq.revision + 1;
    const effectiveCompletedAt = existingReq.completed_at ?? completedAt;
    await db
      .prepare(
        `UPDATE account_deletion_requests
         SET status = ?,
             completed_at = ?,
             reason_summary = COALESCE(?, reason_summary),
             last_checked_at = ?,
             revision = ?
         WHERE id = ?`,
      )
      .bind(
        nextStatus,
        effectiveCompletedAt,
        input.reasonSummary ?? null,
        nowIso,
        nextRevision,
        existingReq.id,
      )
      .run();
    request = {
      id: existingReq.id,
      customerId: input.customerId,
      status: nextStatus,
      requestedAt: existingReq.requested_at,
      completedAt: effectiveCompletedAt,
      reasonSummary: input.reasonSummary ?? existingReq.reason_summary,
      lastCheckedAt: nowIso,
      revision: nextRevision,
    };
  }

  if (!hasActiveObligations) {
    await purgeNonRetainedCustomerData(db, input.customerId);
  }

  return {
    ok: true,
    customerId: input.customerId,
    status: nextStatus,
    request,
    openObligations,
    membershipResult,
    canStartNewActivity: false,
    canAccessRestrictedService: hasActiveObligations,
    parentAccountUntouched: true,
    parentProUntouched: true,
  };
}

/**
 * Resolves an obligation (e.g., pending refund settled, dispute closed, or
 * active order finished). If the customer has a pending deletion request and
 * zero open obligations remain, completes account deletion automatically
 * without requiring a second user confirmation (S15.03a A11).
 */
export async function resolveAccountObligationAndFinalizeDeletion(
  db: D1Database,
  input: ResolveObligationInput,
  now: Date = new Date(),
): Promise<ResolveObligationResult> {
  const nowIso = now.toISOString();
  const update = await db
    .prepare(
      `UPDATE account_obligations
       SET status = 'resolved', resolved_at = ?
       WHERE customer_id = ? AND kind = ? AND ref_id = ? AND status = 'open'`,
    )
    .bind(nowIso, input.customerId, input.kind, input.refId)
    .run();

  const resolved = (update.meta.changes ?? 0) > 0;
  const remaining = await listOpenAccountObligations(db, input.customerId);

  const pendingReq = await db
    .prepare(
      `SELECT id, customer_id, status, requested_at, completed_at,
              reason_summary, last_checked_at, revision
       FROM account_deletion_requests
       WHERE customer_id = ?`,
    )
    .bind(input.customerId)
    .first<{
      id: string;
      customer_id: string;
      status: "pending_obligations" | "completed";
      requested_at: string;
      completed_at: string | null;
      reason_summary: string | null;
      last_checked_at: string;
      revision: number;
    }>();

  if (pendingReq === null || pendingReq.status !== "pending_obligations") {
    return {
      ok: true,
      resolved,
      customerId: input.customerId,
      remainingOpenObligations: remaining.length,
      autoCompletedDeletion: false,
      deletionResult: null,
      request: pendingReq ? mapDeletionRequest(pendingReq) : null,
    };
  }

  if (remaining.length > 0) {
    await db
      .prepare(
        `UPDATE account_deletion_requests
         SET last_checked_at = ?
         WHERE id = ?`,
      )
      .bind(nowIso, pendingReq.id)
      .run();
    return {
      ok: true,
      resolved,
      customerId: input.customerId,
      remainingOpenObligations: remaining.length,
      autoCompletedDeletion: false,
      deletionResult: null,
      request: {
        ...mapDeletionRequest(pendingReq),
        lastCheckedAt: nowIso,
      },
    };
  }

  // Final obligation cleared -> automatically finalize deletion without a second confirmation.
  const deletionResult = await deleteShopMembership(
    db,
    {
      customerId: input.customerId,
      hasActiveObligations: false,
    },
    now,
  );
  await purgeNonRetainedCustomerData(db, input.customerId);

  const nextRevision = pendingReq.revision + 1;
  await db
    .prepare(
      `UPDATE account_deletion_requests
       SET status = 'completed',
           completed_at = ?,
           last_checked_at = ?,
           revision = ?
       WHERE id = ?`,
    )
    .bind(nowIso, nowIso, nextRevision, pendingReq.id)
    .run();

  return {
    ok: true,
    resolved,
    customerId: input.customerId,
    remainingOpenObligations: 0,
    autoCompletedDeletion: true,
    deletionResult,
    request: {
      id: pendingReq.id,
      customerId: pendingReq.customer_id,
      status: "completed",
      requestedAt: pendingReq.requested_at,
      completedAt: nowIso,
      reasonSummary: pendingReq.reason_summary,
      lastCheckedAt: nowIso,
      revision: nextRevision,
    },
  };
}

export async function getAccountDeletionStatus(
  db: D1Database,
  customerId: string,
): Promise<AccountDeletionStatusView> {
  const customer = await db
    .prepare("SELECT status FROM customers WHERE id = ?")
    .bind(customerId)
    .first<{ status: "active" | "restricted" | "deleted" }>();

  if (customer === null) {
    return {
      customerId,
      customerStatus: "not_found",
      request: null,
      openObligations: [],
      canStartNewActivity: false,
      canAccessRestrictedService: false,
      parentAccountUntouched: true,
      parentProUntouched: true,
    };
  }

  const req = await db
    .prepare(
      `SELECT id, customer_id, status, requested_at, completed_at,
              reason_summary, last_checked_at, revision
       FROM account_deletion_requests
       WHERE customer_id = ?`,
    )
    .bind(customerId)
    .first<{
      id: string;
      customer_id: string;
      status: "pending_obligations" | "completed";
      requested_at: string;
      completed_at: string | null;
      reason_summary: string | null;
      last_checked_at: string;
      revision: number;
    }>();

  const openObligations = await listOpenAccountObligations(db, customerId);

  return {
    customerId,
    customerStatus: customer.status,
    request: req ? mapDeletionRequest(req) : null,
    openObligations,
    canStartNewActivity: customer.status === "active",
    canAccessRestrictedService:
      customer.status === "active" || customer.status === "restricted",
    parentAccountUntouched: true,
    parentProUntouched: true,
  };
}

/**
 * Registers a brand-new Shop customer for an external identity after prior
 * deletion. Always allocates a fresh opaque customer_id so the new account
 * cannot view any retained history belonging to the deleted customer_id.
 */
export async function registerFreshCustomerAfterDeletion(
  db: D1Database,
  input: FreshRegistrationInput,
  now: Date = new Date(),
): Promise<FreshRegistrationResult> {
  const existingRows = await db
    .prepare(
      `SELECT customer_id, status
       FROM customer_identities
       WHERE kind = ? AND subject = ?`,
    )
    .bind(input.kind, input.subject)
    .all<{ customer_id: string; status: string }>();

  const previousDeletedCustomerIds = existingRows.results
    .filter((r) => r.status === "deleted")
    .map((r) => r.customer_id);

  const hasActive = existingRows.results.some((r) => r.status === "active");
  if (hasActive) {
    return {
      ok: false,
      customerId: null,
      identityId: null,
      previousDeletedCustomerIds,
      errorCode: "active_identity_already_exists",
    };
  }

  const nowIso = now.toISOString();
  const customerId = newOpaqueId("cust");
  const identityId = newOpaqueId("cid");

  await db.batch([
    db
      .prepare(
        `INSERT INTO customers (
           id, status, terms_version, privacy_version, acknowledged_at,
           min_revocation_epoch, created_at, updated_at
         ) VALUES (?, 'active', ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        customerId,
        input.termsVersion ?? null,
        input.privacyVersion ?? null,
        input.termsVersion ? nowIso : null,
        nowIso,
        nowIso,
      ),
    db
      .prepare(
        `INSERT INTO customer_identities (
           id, customer_id, kind, subject, status, min_revocation_epoch,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'active', 0, ?, ?)`,
      )
      .bind(identityId, customerId, input.kind, input.subject, nowIso, nowIso),
  ]);

  return {
    ok: true,
    customerId,
    identityId,
    previousDeletedCustomerIds,
    errorCode: null,
  };
}

/**
 * Queries retained order address snapshots strictly scoped to customerId.
 * Guarantees a freshly re-registered customer_id cannot view snapshots
 * lawfully retained under a previously deleted customer_id.
 */
export async function listRetainedOrderSnapshotsForCustomer(
  db: D1Database,
  customerId: string,
): Promise<
  Array<{
    orderId: string;
    customerId: string;
    localityLabelTj: string;
    recipientName: string;
    capturedAt: string;
  }>
> {
  const rows = await db
    .prepare(
      `SELECT order_id, customer_id, locality_label_tj, recipient_name, captured_at
       FROM accepted_order_address_snapshots
       WHERE customer_id = ?
       ORDER BY captured_at DESC`,
    )
    .bind(customerId)
    .all<{
      order_id: string;
      customer_id: string;
      locality_label_tj: string;
      recipient_name: string;
      captured_at: string;
    }>();

  return rows.results.map((r) => ({
    orderId: r.order_id,
    customerId: r.customer_id,
    localityLabelTj: r.locality_label_tj,
    recipientName: r.recipient_name,
    capturedAt: r.captured_at,
  }));
}

// An inquiry or quote that nobody paid binds no one: it is closed with the
// account instead of holding the request (S15.03a A11).
const UNPAID_INQUIRY = `order_status IN ('inquiry_submitted', 'quote_pending', 'quote_ready') AND payment_state = 'not_started'
  AND procurement_state IN ('not_started', 'sourcing', 'quote_ready', 'quote_expired') AND logistics_state = 'not_started'`;

/** What the shop still owes or holds for this buyer, read from the records
 *  themselves. Anything unclear counts as open. */
async function currentObligations(db: D1Database, customerId: string) {
  const rows = await db.prepare(`
    SELECT 'active_order' AS kind, order_ref AS ref_id FROM orders WHERE customer_id = ?1
      AND order_status NOT IN ('completed', 'cancelled', 'expired')
    UNION SELECT 'pending_refund', order_ref FROM orders WHERE customer_id = ?1 AND (
      payment_state IN ('pending_verification', 'partially_paid', 'refund_pending', 'exception')
      OR (payment_state = 'verified_paid' AND order_status IN ('cancelled', 'expired')))
    UNION SELECT 'open_dispute', id FROM return_cases WHERE authorized_customer_ref = ?1 AND status = 'active'
    UNION SELECT 'pending_refund', id FROM refund_intents WHERE customer_id = ?1 AND status <> 'verified_refund'
    UNION SELECT 'open_dispute', id FROM support_cases WHERE customer_id = ?1 AND status <> 'resolved' AND order_ref IS NOT NULL
  `).bind(customerId).all<{ kind: AccountObligationKind; ref_id: string }>();
  return rows.results;
}

/**
 * Moves one stored deletion request forward: restricts the account, closes
 * unpaid inquiries, refreshes the open obligations and finishes the deletion
 * once none is left. Safe to repeat after any interruption.
 */
export async function reconcileAccountDeletion(db: D1Database, customerId: string, now: Date = new Date()): Promise<"pending" | "completed"> {
  const nowIso = now.toISOString();
  const request = await db.prepare("SELECT status FROM account_deletion_requests WHERE customer_id = ?")
    .bind(customerId).first<{ status: "pending_obligations" | "completed" }>();
  if (request === null) throw new Error("account deletion request missing");
  if (request.status === "completed") return "completed";
  const [restricted] = await db.batch([
    db.prepare("UPDATE customers SET status = 'restricted', updated_at = ? WHERE id = ? AND status = 'active'").bind(nowIso, customerId),
    db.prepare(`UPDATE orders SET order_status = 'cancelled', revision = revision + 1, updated_at = ?, last_operation_key = 'account-deletion-' || id
      WHERE customer_id = ? AND ${UNPAID_INQUIRY}`).bind(nowIso, customerId),
  ]);
  const current = await currentObligations(db, customerId);
  const key = (row: { kind: string; ref_id: string }) => `${row.kind}:${row.ref_id}`;
  const open = new Set(current.map(key));
  for (const row of current) await registerAccountObligation(db, { customerId, kind: row.kind, refId: row.ref_id }, now);
  for (const row of await listOpenAccountObligations(db, customerId)) {
    if (open.has(key({ kind: row.kind, ref_id: row.refId }))) continue;
    await db.prepare("UPDATE account_obligations SET status = 'resolved', resolved_at = ? WHERE id = ?").bind(nowIso, row.id).run();
  }
  if (current.length === 0 || (restricted?.meta.changes ?? 0) > 0) {
    return (await requestAccountDeletion(db, { customerId }, now)).status === "completed" ? "completed" : "pending";
  }
  await db.prepare("UPDATE account_deletion_requests SET last_checked_at = ? WHERE customer_id = ?").bind(nowIso, customerId).run();
  return "pending";
}

/** Upkeep: finishes waiting requests once their last obligation is settled.
 *  One request that fails moves to the back and never holds the others. */
export async function continueAccountDeletions(db: D1Database, now: Date = new Date(), limit = 10): Promise<void> {
  const waiting = await db.prepare(`SELECT customer_id FROM account_deletion_requests WHERE status = 'pending_obligations'
    ORDER BY last_checked_at ASC, id ASC LIMIT ?`).bind(limit).all<{ customer_id: string }>();
  for (const { customer_id } of waiting.results) {
    try {
      await reconcileAccountDeletion(db, customer_id, now);
    } catch {
      console.error("account deletion step failed");
      await db.prepare("UPDATE account_deletion_requests SET last_checked_at = ? WHERE customer_id = ?").bind(now.toISOString(), customer_id).run();
    }
  }
}
