// Step 7.7. Issuer-outage local Telegram access, pending linkage storage,
// fresh-proof recheck and idempotent outbox-backed revision reconciliation
// (PLAN §3A, S03.02f, S03.02g, S14.03a, ID-05).
import { digestToken, issueCredential, resolveCredential, revokeCredential } from "./credentials";
import { CUSTOMER_SESSION_TTL_SECONDS } from "./exchange";
import { eventPayload } from "../operations";

export type OfflineProofKind =
  | "verified_shop_telegram"
  | "parent_only"
  | "failed_issuer_exchange";

export type OutageFallbackError =
  | "offline_parent_bootstrap_forbidden"
  | "proof_expired"
  | "account_deleted"
  | "revoked_epoch"
  | "owner_mismatch"
  | "acknowledgements_required"
  | "first_use_not_confirmed";

export interface OutageTelegramSignInInput {
  proofKind: OfflineProofKind;
  verifiedTelegramSub: string | null;
  proofVerifiedAt: string;
  proofExpiresAt: string;
  deliberateFirstUse: boolean;
  acknowledgementsAccepted: boolean;
  termsVersion: string | null;
  privacyVersion: string | null;
  activeSessionToken?: string | null;
  explicitSwitchConfirmed?: boolean;
}

export type OutageTelegramSignInResult =
  | {
      accepted: true;
      outcome: "allow_local_reuse" | "allow_provisional_local";
      errorCode: null;
      customerId: string;
      pendingLinkId: string | null;
      bindingRevision: number | null;
      sessionToken: string;
      sessionCredentialId: string;
      expiresAt: string;
    }
  | {
      accepted: false;
      outcome: "deny" | "require_acknowledgements" | "require_switch_confirmation";
      errorCode: OutageFallbackError;
      customerId: string | null;
      pendingLinkId: null;
      bindingRevision: null;
    };

interface LocalIdentityRow {
  id: string;
  customer_id: string;
  kind: "hsk_ai_issuer" | "verified_telegram";
  subject: string;
  status: "active" | "pending" | "revoked" | "deleted";
  min_revocation_epoch: number;
  customer_status: "active" | "restricted" | "deleted";
  customer_acknowledged_at: string | null;
}

interface PendingLinkRow {
  id: string;
  customer_id: string;
  verified_telegram_sub: string;
  state: "pending" | "verified" | "conflict" | "revoked";
  binding_revision: number;
  proof_verified_at: string;
  proof_expires_at: string;
  issuer_sub: string | null;
  last_error_code: string | null;
}

function buildOutboxStatements(
  db: D1Database,
  params: {
    operationKey: string;
    actor: string;
    action: string;
    payloadHash: string;
    resourceId: string;
    expectedRevision: number;
    eventType: "customer_identity.reconcile_requested" | "customer_identity.reconciled";
    state: "pending" | "verified" | "conflict" | "revoked";
    bindingRevision: number;
    nowIso: string;
  },
): D1PreparedStatement[] {
  const payload = eventPayload(params.eventType, {
    state: params.state,
    binding_revision: params.bindingRevision,
  });
  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO operation_journal (
           operation_key, actor, action, payload_hash, resource_type, resource_id,
           expected_revision, result_revision, created_at
         ) VALUES (?, ?, ?, ?, 'customer_pending_link', ?, ?, ?, ?)`,
      )
      .bind(
        params.operationKey,
        params.actor,
        params.action,
        params.payloadHash,
        params.resourceId,
        params.expectedRevision,
        params.expectedRevision + 1,
        params.nowIso,
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO outbox_events (
           operation_key, event_type, resource_type, resource_id, payload, created_at
         ) VALUES (?, ?, 'customer_pending_link', ?, ?, ?)`,
      )
      .bind(params.operationKey, params.eventType, params.resourceId, payload, params.nowIso),
  ];
}

/**
 * Allows independently verified Shop Telegram access during an HSK AI issuer
 * outage, storing a pending linkage and outbox reconciliation request.
 * Parent-only access or a failed issuer exchange can NEVER bootstrap offline.
 */
export async function signInLocalTelegramDuringOutage(
  db: D1Database,
  input: OutageTelegramSignInInput,
  now: Date = new Date(),
): Promise<OutageTelegramSignInResult> {
  if (input.proofKind !== "verified_shop_telegram" || !input.verifiedTelegramSub) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "offline_parent_bootstrap_forbidden",
      customerId: null,
      pendingLinkId: null,
      bindingRevision: null,
    };
  }

  const verifiedAtMs = Date.parse(input.proofVerifiedAt);
  const expiresAtMs = Date.parse(input.proofExpiresAt);
  if (
    !Number.isFinite(verifiedAtMs) ||
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= now.getTime() ||
    verifiedAtMs > now.getTime() + 60_000
  ) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "proof_expired",
      customerId: null,
      pendingLinkId: null,
      bindingRevision: null,
    };
  }

  const nowIso = now.toISOString();
  const tgRows = (
    await db
      .prepare(
        `SELECT ci.id, ci.customer_id, ci.kind, ci.subject, ci.status, ci.min_revocation_epoch,
                c.status AS customer_status, c.acknowledged_at AS customer_acknowledged_at
         FROM customer_identities ci
         JOIN customers c ON c.id = ci.customer_id
         WHERE ci.kind = 'verified_telegram' AND ci.subject = ?`,
      )
      .bind(input.verifiedTelegramSub)
      .all<LocalIdentityRow>()
  ).results;

  for (const row of tgRows) {
    if (row.status === "deleted" || row.customer_status === "deleted") {
      return {
        accepted: false,
        outcome: "deny",
        errorCode: "account_deleted",
        customerId: null,
        pendingLinkId: null,
        bindingRevision: null,
      };
    }
    if (row.status === "revoked") {
      return {
        accepted: false,
        outcome: "deny",
        errorCode: "revoked_epoch",
        customerId: null,
        pendingLinkId: null,
        bindingRevision: null,
      };
    }
  }

  // Check active browser session for foreign-owner protection.
  let activeSession: { customerId: string; credentialId: string } | null = null;
  if (input.activeSessionToken) {
    const resolved = await resolveCredential(db, input.activeSessionToken, now);
    if (resolved !== null && resolved.kind === "customer") {
      activeSession = { customerId: resolved.ref, credentialId: resolved.credentialId };
    }
  }

  const activeRow = tgRows.find((r) => r.status === "active") ?? null;

  if (activeRow !== null) {
    const customerId = activeRow.customer_id;
    if (
      activeSession !== null &&
      activeSession.customerId !== customerId &&
      !input.explicitSwitchConfirmed
    ) {
      return {
        accepted: false,
        outcome: "require_switch_confirmation",
        errorCode: "owner_mismatch",
        customerId: null,
        pendingLinkId: null,
        bindingRevision: null,
      };
    }

    // If this local customer does not yet have an active HSK AI issuer binding,
    // keep/refresh a pending linkage for post-outage reconciliation.
    const existingIssuer = await db
      .prepare(
        `SELECT id FROM customer_identities
         WHERE customer_id = ? AND kind = 'hsk_ai_issuer' AND status = 'active'`,
      )
      .bind(customerId)
      .first<{ id: string }>();

    let pendingLinkId: string | null = null;
    let bindingRevision: number | null = null;

    if (existingIssuer === null) {
      const existingPending = await db
        .prepare(
          `SELECT id, customer_id, verified_telegram_sub, state, binding_revision,
                  proof_verified_at, proof_expires_at, issuer_sub, last_error_code
           FROM customer_pending_links
           WHERE customer_id = ? AND verified_telegram_sub = ?
           ORDER BY binding_revision DESC LIMIT 1`,
        )
        .bind(customerId, input.verifiedTelegramSub)
        .first<PendingLinkRow>();

      if (existingPending?.state === "revoked") {
        return {
          accepted: false,
          outcome: "deny",
          errorCode: "revoked_epoch",
          customerId: null,
          pendingLinkId: null,
          bindingRevision: null,
        };
      }

      if (existingPending && existingPending.state === "pending") {
        const nextRev = existingPending.binding_revision + 1;
        const opKey = `op_reconcile_req_${existingPending.id}_r${nextRev}`;
        const payloadHash = await digestToken(`${opKey}:${input.proofVerifiedAt}`);
        await db.batch([
          db
            .prepare(
              `UPDATE customer_pending_links
               SET proof_verified_at = ?, proof_expires_at = ?, binding_revision = ?, updated_at = ?
               WHERE id = ? AND state = 'pending' AND binding_revision = ?`,
            )
            .bind(
              input.proofVerifiedAt,
              input.proofExpiresAt,
              nextRev,
              nowIso,
              existingPending.id,
              existingPending.binding_revision,
            ),
          ...buildOutboxStatements(db, {
            operationKey: opKey,
            actor: `customer:${customerId}`,
            action: "customer_identity.reconcile_request",
            payloadHash,
            resourceId: existingPending.id,
            expectedRevision: existingPending.binding_revision,
            eventType: "customer_identity.reconcile_requested",
            state: "pending",
            bindingRevision: nextRev,
            nowIso,
          }),
        ]);
        pendingLinkId = existingPending.id;
        bindingRevision = nextRev;
      } else {
        const newPendingId = `plk_${crypto.randomUUID()}`;
        const opKey = `op_reconcile_req_${newPendingId}_r1`;
        const payloadHash = await digestToken(`${opKey}:${input.proofVerifiedAt}`);
        await db.batch([
          db
            .prepare(
              `INSERT INTO customer_pending_links (
                 id, customer_id, verified_telegram_sub, state, binding_revision,
                 proof_verified_at, proof_expires_at, created_at, updated_at
               ) VALUES (?, ?, ?, 'pending', 1, ?, ?, ?, ?)`,
            )
            .bind(
              newPendingId,
              customerId,
              input.verifiedTelegramSub,
              input.proofVerifiedAt,
              input.proofExpiresAt,
              nowIso,
              nowIso,
            ),
          ...buildOutboxStatements(db, {
            operationKey: opKey,
            actor: `customer:${customerId}`,
            action: "customer_identity.reconcile_request",
            payloadHash,
            resourceId: newPendingId,
            expectedRevision: 0,
            eventType: "customer_identity.reconcile_requested",
            state: "pending",
            bindingRevision: 1,
            nowIso,
          }),
        ]);
        pendingLinkId = newPendingId;
        bindingRevision = 1;
      }
    }

    if (activeSession !== null) {
      await revokeCredential(db, activeSession.credentialId, now);
    }

    const issued = await issueCredential(db, {
      kind: "customer",
      ref: customerId,
      ttlSeconds: CUSTOMER_SESSION_TTL_SECONDS,
      now,
    });

    return {
      accepted: true,
      outcome: "allow_local_reuse",
      errorCode: null,
      customerId,
      pendingLinkId,
      bindingRevision,
      sessionToken: issued.token,
      sessionCredentialId: issued.id,
      expiresAt: issued.expiresAt,
    };
  }

  // No existing local customer: only deliberate first use with acknowledgements
  // may create a provisional local buyer with a pending linkage.
  if (activeSession !== null && !input.explicitSwitchConfirmed) {
    return {
      accepted: false,
      outcome: "require_switch_confirmation",
      errorCode: "owner_mismatch",
      customerId: null,
      pendingLinkId: null,
      bindingRevision: null,
    };
  }
  if (!input.deliberateFirstUse) {
    return {
      accepted: false,
      outcome: "deny",
      errorCode: "first_use_not_confirmed",
      customerId: null,
      pendingLinkId: null,
      bindingRevision: null,
    };
  }
  if (!input.acknowledgementsAccepted) {
    return {
      accepted: false,
      outcome: "require_acknowledgements",
      errorCode: "acknowledgements_required",
      customerId: null,
      pendingLinkId: null,
      bindingRevision: null,
    };
  }

  const newCustomerId = `cust_${crypto.randomUUID()}`;
  const newPendingId = `plk_${crypto.randomUUID()}`;
  const opKey = `op_reconcile_req_${newPendingId}_r1`;
  const payloadHash = await digestToken(`${opKey}:${input.verifiedTelegramSub}`);

  await db.batch([
    db
      .prepare(
        `INSERT INTO customers (
           id, status, terms_version, privacy_version, acknowledged_at,
           min_revocation_epoch, created_at, updated_at
         ) VALUES (?, 'active', ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        newCustomerId,
        input.termsVersion,
        input.privacyVersion,
        nowIso,
        nowIso,
        nowIso,
      ),
    db
      .prepare(
        `INSERT INTO customer_identities (
           id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at
         ) VALUES (?, ?, 'verified_telegram', ?, 'active', 0, ?, ?)`,
      )
      .bind(`cid_${crypto.randomUUID()}`, newCustomerId, input.verifiedTelegramSub, nowIso, nowIso),
    db
      .prepare(
        `INSERT INTO customer_pending_links (
           id, customer_id, verified_telegram_sub, state, binding_revision,
           proof_verified_at, proof_expires_at, created_at, updated_at
         ) VALUES (?, ?, ?, 'pending', 1, ?, ?, ?, ?)`,
      )
      .bind(
        newPendingId,
        newCustomerId,
        input.verifiedTelegramSub,
        input.proofVerifiedAt,
        input.proofExpiresAt,
        nowIso,
        nowIso,
      ),
    ...buildOutboxStatements(db, {
      operationKey: opKey,
      actor: `customer:${newCustomerId}`,
      action: "customer_identity.reconcile_request",
      payloadHash,
      resourceId: newPendingId,
      expectedRevision: 0,
      eventType: "customer_identity.reconcile_requested",
      state: "pending",
      bindingRevision: 1,
      nowIso,
    }),
  ]);

  if (activeSession !== null) {
    await revokeCredential(db, activeSession.credentialId, now);
  }

  const issued = await issueCredential(db, {
    kind: "customer",
    ref: newCustomerId,
    ttlSeconds: CUSTOMER_SESSION_TTL_SECONDS,
    now,
  });

  return {
    accepted: true,
    outcome: "allow_provisional_local",
    errorCode: null,
    customerId: newCustomerId,
    pendingLinkId: newPendingId,
    bindingRevision: 1,
    sessionToken: issued.token,
    sessionCredentialId: issued.id,
    expiresAt: issued.expiresAt,
  };
}

/**
 * Permanently revokes a customer identity mapping and any associated pending
 * linkage, advancing the revocation fence so later reconciliation cannot revive it.
 */
export async function revokeCustomerIdentityMapping(
  db: D1Database,
  input: {
    customerId: string;
    kind: "hsk_ai_issuer" | "verified_telegram";
    newRevocationEpoch: number;
  },
  now: Date = new Date(),
): Promise<void> {
  const nowIso = now.toISOString();
  await db.batch([
    db
      .prepare(
        `UPDATE customers
         SET min_revocation_epoch = MAX(min_revocation_epoch, ?), updated_at = ?
         WHERE id = ?`,
      )
      .bind(input.newRevocationEpoch, nowIso, input.customerId),
    db
      .prepare(
        `UPDATE customer_identities
         SET status = 'revoked',
             min_revocation_epoch = MAX(min_revocation_epoch, ?),
             revoked_at = COALESCE(revoked_at, ?),
             updated_at = ?
         WHERE customer_id = ? AND kind = ? AND status IN ('active', 'pending')`,
      )
      .bind(input.newRevocationEpoch, nowIso, nowIso, input.customerId, input.kind),
    db
      .prepare(
        `UPDATE customer_pending_links
         SET state = 'revoked',
             binding_revision = binding_revision + 1,
             last_error_code = 'revoked_epoch',
             updated_at = ?
         WHERE customer_id = ? AND state IN ('pending', 'verified')`,
      )
      .bind(nowIso, input.customerId),
  ]);
}

export interface ReconcilePendingLinkInput {
  pendingLinkId: string;
  expectedBindingRevision: number;
  verifiedIssuerSub: string;
  revocationEpoch: number;
  /** Optional refreshed Telegram proof timestamp if the stored proof expired. */
  freshProofVerifiedAt?: string;
  freshProofExpiresAt?: string;
}

export interface ReconcilePendingLinkResult {
  outcome:
    | "verified"
    | "already_verified"
    | "held_pending_expired_proof"
    | "conflict"
    | "kept_revoked"
    | "ignored_stale_revision"
    | "not_found";
  customerId: string | null;
  bindingRevision: number | null;
  /** Reconciliation may ONLY associate records — it NEVER creates or rotates a session. */
  sessionCreated: false;
  /** Local customer ownership keys and orders NEVER move during reconciliation. */
  ordersMoved: false;
}

/**
 * Reconciles a pending local linkage against a parent-verified HSK AI subject
 * via the durable outbox. Maps at most once, ignores stale revisions, holds on
 * expired proof, never revives a revoked mapping, never moves orders, and never
 * mints a user session.
 */
export async function reconcilePendingLinkage(
  db: D1Database,
  input: ReconcilePendingLinkInput,
  now: Date = new Date(),
): Promise<ReconcilePendingLinkResult> {
  const nowIso = now.toISOString();
  const row = await db
    .prepare(
      `SELECT id, customer_id, verified_telegram_sub, state, binding_revision,
              proof_verified_at, proof_expires_at, issuer_sub, last_error_code
       FROM customer_pending_links
       WHERE id = ?`,
    )
    .bind(input.pendingLinkId)
    .first<PendingLinkRow>();

  if (row === null) {
    return {
      outcome: "not_found",
      customerId: null,
      bindingRevision: null,
      sessionCreated: false,
      ordersMoved: false,
    };
  }

  // Stale revision guard: ignore out-of-order older revisions.
  if (input.expectedBindingRevision < row.binding_revision) {
    return {
      outcome: "ignored_stale_revision",
      customerId: row.customer_id,
      bindingRevision: row.binding_revision,
      sessionCreated: false,
      ordersMoved: false,
    };
  }

  // Revoked permanence: a revoked pending link stays revoked forever.
  if (row.state === "revoked") {
    return {
      outcome: "kept_revoked",
      customerId: row.customer_id,
      bindingRevision: row.binding_revision,
      sessionCreated: false,
      ordersMoved: false,
    };
  }

  // Idempotent replay: already verified to the same issuer subject.
  if (row.state === "verified" && row.issuer_sub === input.verifiedIssuerSub) {
    return {
      outcome: "already_verified",
      customerId: row.customer_id,
      bindingRevision: row.binding_revision,
      sessionCreated: false,
      ordersMoved: false,
    };
  }

  // Check customer status and all revocation/deletion fences across both subjects.
  const customer = await db
    .prepare("SELECT id, status, min_revocation_epoch FROM customers WHERE id = ?")
    .bind(row.customer_id)
    .first<{ id: string; status: "active" | "restricted" | "deleted"; min_revocation_epoch: number }>();

  const relatedIdentities = (
    await db
      .prepare(
        `SELECT id, customer_id, kind, subject, status, min_revocation_epoch
         FROM customer_identities
         WHERE customer_id = ?
            OR (kind = 'hsk_ai_issuer' AND subject = ?)
            OR (kind = 'verified_telegram' AND subject = ?)`,
      )
      .bind(row.customer_id, input.verifiedIssuerSub, row.verified_telegram_sub)
      .all<{
        id: string;
        customer_id: string;
        kind: "hsk_ai_issuer" | "verified_telegram";
        subject: string;
        status: "active" | "pending" | "revoked" | "deleted";
        min_revocation_epoch: number;
      }>()
  ).results;

  const isRevokedOrDeleted =
    customer === null ||
    customer.status === "deleted" ||
    input.revocationEpoch < customer.min_revocation_epoch ||
    relatedIdentities.some(
      (idRow) =>
        idRow.status === "deleted" ||
        idRow.status === "revoked" ||
        input.revocationEpoch < idRow.min_revocation_epoch,
    );

  if (isRevokedOrDeleted) {
    const nextRev = row.binding_revision + 1;
    const opKey = `op_reconcile_rev_${row.id}_r${nextRev}`;
    const payloadHash = await digestToken(`${opKey}:revoked`);
    await db.batch([
      db
        .prepare(
          `UPDATE customer_pending_links
           SET state = 'revoked', binding_revision = ?, last_error_code = 'revoked_epoch', updated_at = ?
           WHERE id = ? AND binding_revision = ?`,
        )
        .bind(nextRev, nowIso, row.id, row.binding_revision),
      ...buildOutboxStatements(db, {
        operationKey: opKey,
        actor: "system:reconcile",
        action: "customer_identity.reconcile_revoked",
        payloadHash,
        resourceId: row.id,
        expectedRevision: row.binding_revision,
        eventType: "customer_identity.reconciled",
        state: "revoked",
        bindingRevision: nextRev,
        nowIso,
      }),
    ]);
    return {
      outcome: "kept_revoked",
      customerId: row.customer_id,
      bindingRevision: nextRev,
      sessionCreated: false,
      ordersMoved: false,
    };
  }

  // Fresh proof recheck: if stored proof expired and no valid fresh proof was
  // provided, hold in pending state until fresh verification.
  const effectiveExpiresAt = input.freshProofExpiresAt ?? row.proof_expires_at;
  const effectiveVerifiedAt = input.freshProofVerifiedAt ?? row.proof_verified_at;
  if (
    !Number.isFinite(Date.parse(effectiveExpiresAt)) ||
    Date.parse(effectiveExpiresAt) <= now.getTime()
  ) {
    return {
      outcome: "held_pending_expired_proof",
      customerId: row.customer_id,
      bindingRevision: row.binding_revision,
      sessionCreated: false,
      ordersMoved: false,
    };
  }

  // Conflict check: is verifiedIssuerSub already active on a DIFFERENT customer,
  // or does this customer already have a DIFFERENT active issuer subject?
  const conflict = relatedIdentities.some(
    (idRow) =>
      idRow.status === "active" &&
      idRow.kind === "hsk_ai_issuer" &&
      ((idRow.subject === input.verifiedIssuerSub && idRow.customer_id !== row.customer_id) ||
        (idRow.customer_id === row.customer_id && idRow.subject !== input.verifiedIssuerSub)),
  );

  if (conflict) {
    const nextRev = row.binding_revision + 1;
    const opKey = `op_reconcile_conflict_${row.id}_r${nextRev}`;
    const payloadHash = await digestToken(`${opKey}:conflict`);
    await db.batch([
      db
        .prepare(
          `UPDATE customer_pending_links
           SET state = 'conflict', binding_revision = ?, last_error_code = 'owner_collision', updated_at = ?
           WHERE id = ? AND binding_revision = ?`,
        )
        .bind(nextRev, nowIso, row.id, row.binding_revision),
      ...buildOutboxStatements(db, {
        operationKey: opKey,
        actor: "system:reconcile",
        action: "customer_identity.reconcile_conflict",
        payloadHash,
        resourceId: row.id,
        expectedRevision: row.binding_revision,
        eventType: "customer_identity.reconciled",
        state: "conflict",
        bindingRevision: nextRev,
        nowIso,
      }),
    ]);
    return {
      outcome: "conflict",
      customerId: row.customer_id,
      bindingRevision: nextRev,
      sessionCreated: false,
      ordersMoved: false,
    };
  }

  // Already active on this exact customer? Settle pending link idempotently.
  const alreadyBoundToSame = relatedIdentities.some(
    (idRow) =>
      idRow.status === "active" &&
      idRow.kind === "hsk_ai_issuer" &&
      idRow.customer_id === row.customer_id &&
      idRow.subject === input.verifiedIssuerSub,
  );

  const nextRev = row.binding_revision + 1;
  const opKey = `op_reconcile_ok_${row.id}_r${nextRev}`;
  const payloadHash = await digestToken(`${opKey}:${input.verifiedIssuerSub}`);
  const statements: D1PreparedStatement[] = [];

  if (!alreadyBoundToSame) {
    statements.push(
      db
        .prepare(
          `INSERT INTO customer_identities (
             id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at
           ) VALUES (?, ?, 'hsk_ai_issuer', ?, 'active', ?, ?, ?)`,
        )
        .bind(
          `cid_${crypto.randomUUID()}`,
          row.customer_id,
          input.verifiedIssuerSub,
          input.revocationEpoch,
          nowIso,
          nowIso,
        ),
    );
  }

  statements.push(
    db
      .prepare(
        `UPDATE customer_pending_links
         SET state = 'verified',
             issuer_sub = ?,
             proof_verified_at = ?,
             proof_expires_at = ?,
             binding_revision = ?,
             last_error_code = NULL,
             updated_at = ?
         WHERE id = ? AND state = 'pending' AND binding_revision = ?`,
      )
      .bind(
        input.verifiedIssuerSub,
        effectiveVerifiedAt,
        effectiveExpiresAt,
        nextRev,
        nowIso,
        row.id,
        row.binding_revision,
      ),
    ...buildOutboxStatements(db, {
      operationKey: opKey,
      actor: "system:reconcile",
      action: "customer_identity.reconcile_verified",
      payloadHash,
      resourceId: row.id,
      expectedRevision: row.binding_revision,
      eventType: "customer_identity.reconciled",
      state: "verified",
      bindingRevision: nextRev,
      nowIso,
    }),
  );

  try {
    await db.batch(statements);
    return {
      outcome: "verified",
      customerId: row.customer_id,
      bindingRevision: nextRev,
      sessionCreated: false,
      ordersMoved: false,
    };
  } catch {
    return {
      outcome: "conflict",
      customerId: row.customer_id,
      bindingRevision: row.binding_revision,
      sessionCreated: false,
      ordersMoved: false,
    };
  }
}
