// Step 16.7: S16.03a Owner Telegram-only alerts with dedupe, cooldown,
// non-urgent quiet hours, bounded retry, distinct UNKNOWN delivery state
// (never blindly resent), and acknowledged != resolved semantics.

import { operationKeySchema } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { actorLabel, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { quarantinedSql } from "../recovery/gates";

export type OwnerAlertCategory =
  | "payment_exception"
  | "stock_reorder"
  | "quota_limit"
  | "job_failure"
  | "agent_health"
  | "source_degraded"
  | "backup_health"
  | "report_digest";

export type OwnerAlertSeverity = "critical" | "material" | "routine";
export type OwnerAlertState = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
export type OwnerAlertDeliveryStatus =
  | "PENDING"
  | "SENT"
  | "FAILED"
  | "UNKNOWN"
  | "DEFERRED_QUIET_HOURS"
  | "SUPPRESSED_COOLDOWN";

export interface TelegramSendResult {
  readonly status: "sent" | "failed" | "unknown";
  readonly providerMessageId?: string;
  readonly error?: string;
}

export type OwnerTelegramSender = (msg: {
  readonly chatId: string;
  readonly title: string;
  readonly summary: string;
  readonly canonicalActionPath: string;
  readonly severity: OwnerAlertSeverity;
  readonly dedupeKey: string;
}) => Promise<TelegramSendResult>;

export interface OwnerTelegramChannel {
  readonly id: string;
  readonly ownerRef: string;
  readonly channel: "telegram";
  readonly telegramChatId: string;
  readonly verified: boolean;
  readonly quietStartHourLocal: number;
  readonly quietEndHourLocal: number;
  readonly timezone: string;
  readonly active: boolean;
}

export interface OwnerAlertView {
  readonly id: string;
  readonly dedupeKey: string;
  readonly category: OwnerAlertCategory;
  readonly severity: OwnerAlertSeverity;
  readonly channel: "telegram";
  readonly title: string;
  readonly summary: string;
  readonly canonicalActionPath: string;
  readonly evidenceRef: string | null;
  readonly state: OwnerAlertState;
  readonly isResolved: boolean;
  readonly acknowledgedBy: string | null;
  readonly acknowledgedAt: string | null;
  readonly resolvedBy: string | null;
  readonly resolvedAt: string | null;
  readonly cooldownUntil: string;
  readonly deliveryStatus: OwnerAlertDeliveryStatus;
  readonly deliveryAttempts: number;
  readonly providerMessageId: string | null;
  readonly lastError: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: number;
}

interface AlertRow {
  id: string;
  dedupe_key: string;
  category: OwnerAlertCategory;
  severity: OwnerAlertSeverity;
  channel: "telegram";
  title: string;
  summary: string;
  canonical_action_path: string;
  evidence_ref: string | null;
  state: OwnerAlertState;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  cooldown_until: string;
  delivery_status: OwnerAlertDeliveryStatus;
  delivery_attempts: number;
  provider_message_id: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  revision: number;
}

function toAlertView(row: AlertRow): OwnerAlertView {
  return {
    id: row.id,
    dedupeKey: row.dedupe_key,
    category: row.category,
    severity: row.severity,
    channel: row.channel,
    title: row.title,
    summary: row.summary,
    canonicalActionPath: row.canonical_action_path,
    evidenceRef: row.evidence_ref,
    state: row.state,
    isResolved: row.state === "RESOLVED",
    acknowledgedBy: row.acknowledged_by,
    acknowledgedAt: row.acknowledged_at,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    cooldownUntil: row.cooldown_until,
    deliveryStatus: row.delivery_status,
    deliveryAttempts: row.delivery_attempts,
    providerMessageId: row.provider_message_id,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: row.revision,
  };
}

function localHourInDushanbe(date: Date): number {
  // Asia/Dushanbe is fixed UTC+5 (no DST).
  const utcHour = date.getUTCHours();
  return (utcHour + 5) % 24;
}

export function isInQuietHours(
  date: Date,
  quietStartHourLocal: number,
  quietEndHourLocal: number,
): boolean {
  const hour = localHourInDushanbe(date);
  if (quietStartHourLocal > quietEndHourLocal) {
    return hour >= quietStartHourLocal || hour < quietEndHourLocal;
  }
  return hour >= quietStartHourLocal && hour < quietEndHourLocal;
}

export async function registerOwnerTelegramChannel(
  db: D1Database,
  input: {
    readonly ownerRef: string;
    readonly telegramChatId: string;
    readonly quietStartHourLocal?: number;
    readonly quietEndHourLocal?: number;
    readonly now?: Date;
  },
): Promise<OwnerTelegramChannel> {
  const nowIso = (input.now ?? new Date()).toISOString();
  const quietStart = input.quietStartHourLocal ?? 22;
  const quietEnd = input.quietEndHourLocal ?? 9;

  const existing = await db
    .prepare(`SELECT id FROM owner_alert_channels WHERE owner_ref = ?1`)
    .bind(input.ownerRef)
    .first<{ id: string }>();

  const id = existing?.id ?? `oac_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  if (existing) {
    await db
      .prepare(
        `UPDATE owner_alert_channels
         SET telegram_chat_id = ?1, verified = 1, quiet_start_hour_local = ?2,
             quiet_end_hour_local = ?3, active = 1, updated_at = ?4
         WHERE id = ?5`,
      )
      .bind(input.telegramChatId, quietStart, quietEnd, nowIso, id)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO owner_alert_channels
         (id, owner_ref, channel, telegram_chat_id, verified, quiet_start_hour_local,
          quiet_end_hour_local, timezone, active, created_at, updated_at)
         VALUES (?1, ?2, 'telegram', ?3, 1, ?4, ?5, 'Asia/Dushanbe', 1, ?6, ?7)`,
      )
      .bind(id, input.ownerRef, input.telegramChatId, quietStart, quietEnd, nowIso, nowIso)
      .run();
  }

  return {
    id,
    ownerRef: input.ownerRef,
    channel: "telegram",
    telegramChatId: input.telegramChatId,
    verified: true,
    quietStartHourLocal: quietStart,
    quietEndHourLocal: quietEnd,
    timezone: "Asia/Dushanbe",
    active: true,
  };
}

export interface EmitOwnerAlertInput {
  readonly ownerRef: string;
  readonly channel?: string;
  readonly dedupeKey: string;
  readonly category: OwnerAlertCategory;
  readonly severity: OwnerAlertSeverity;
  readonly title: string;
  readonly summary: string;
  readonly canonicalActionPath: string;
  readonly evidenceRef?: string | null;
  readonly cooldownMinutes?: number;
  readonly sender?: OwnerTelegramSender;
  readonly now?: Date;
}

export type EmitOwnerAlertResult =
  | { readonly outcome: "rejected"; readonly reason: "non_telegram_channel_forbidden" | "invalid_action_path" | "no_verified_telegram_channel" }
  | { readonly outcome: "suppressed_cooldown"; readonly alert: OwnerAlertView }
  | { readonly outcome: "deferred_quiet_hours"; readonly alert: OwnerAlertView }
  | { readonly outcome: "sent"; readonly alert: OwnerAlertView }
  | { readonly outcome: "failed"; readonly alert: OwnerAlertView }
  | { readonly outcome: "unknown_delivery"; readonly alert: OwnerAlertView };

export async function emitOwnerAlert(
  db: D1Database,
  input: EmitOwnerAlertInput,
): Promise<EmitOwnerAlertResult> {
  // Strictly Telegram only — never customer Push or customer Inbox.
  if (input.channel !== undefined && input.channel !== "telegram") {
    return { outcome: "rejected", reason: "non_telegram_channel_forbidden" };
  }
  if (!input.canonicalActionPath.startsWith("/admin/")) {
    return { outcome: "rejected", reason: "invalid_action_path" };
  }

  const nowDate = input.now ?? new Date();
  const nowIso = nowDate.toISOString();

  const channelRow = await db
    .prepare(
      `SELECT id, telegram_chat_id, quiet_start_hour_local, quiet_end_hour_local
       FROM owner_alert_channels
       WHERE owner_ref = ?1 AND channel = 'telegram' AND verified = 1 AND active = 1`,
    )
    .bind(input.ownerRef)
    .first<{
      id: string;
      telegram_chat_id: string;
      quiet_start_hour_local: number;
      quiet_end_hour_local: number;
    }>();

  if (!channelRow) {
    return { outcome: "rejected", reason: "no_verified_telegram_channel" };
  }

  // Dedupe & cooldown check: suppress duplicate sends while an alert with the same
  // dedupeKey is within its cooldown window OR has an unresolved UNKNOWN delivery.
  const existing = await db
    .prepare(
      `SELECT * FROM owner_alerts
       WHERE dedupe_key = ?1
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .bind(input.dedupeKey)
    .first<AlertRow>();

  if (existing && (existing.cooldown_until > nowIso || (existing.state !== "RESOLVED" && existing.delivery_status === "UNKNOWN"))) {
    return { outcome: "suppressed_cooldown", alert: toAlertView(existing) };
  }

  const cooldownMinutes = Math.max(1, input.cooldownMinutes ?? 60);
  const cooldownUntil = new Date(nowDate.getTime() + cooldownMinutes * 60_000).toISOString();
  const id = `alt_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

  // Non-urgent (routine) alerts respect quiet hours; critical/material alerts send immediately.
  if (
    input.severity === "routine" &&
    isInQuietHours(nowDate, channelRow.quiet_start_hour_local, channelRow.quiet_end_hour_local)
  ) {
    await db
      .prepare(
        `INSERT INTO owner_alerts
         (id, dedupe_key, category, severity, channel, title, summary, canonical_action_path,
          evidence_ref, state, cooldown_until, delivery_status, delivery_attempts,
          created_at, updated_at, revision)
         VALUES (?1, ?2, ?3, ?4, 'telegram', ?5, ?6, ?7, ?8, 'OPEN', ?9, 'DEFERRED_QUIET_HOURS', 0, ?10, ?10, 1)`,
      )
      .bind(
        id,
        input.dedupeKey,
        input.category,
        input.severity,
        input.title,
        input.summary,
        input.canonicalActionPath,
        input.evidenceRef ?? null,
        cooldownUntil,
        nowIso,
      )
      .run();

    const row = await db.prepare(`SELECT * FROM owner_alerts WHERE id = ?1`).bind(id).first<AlertRow>();
    if (!row) throw new Error("inserted_alert_missing");
    return { outcome: "deferred_quiet_hours", alert: toAlertView(row) };
  }

  let deliveryStatus: OwnerAlertDeliveryStatus = "PENDING";
  let deliveryAttempts = 0;
  let providerMessageId: string | null = null;
  let lastError: string | null = null;

  if (input.sender) {
    deliveryAttempts = 1;
    const res = await input.sender({
      chatId: channelRow.telegram_chat_id,
      title: input.title,
      summary: input.summary,
      canonicalActionPath: input.canonicalActionPath,
      severity: input.severity,
      dedupeKey: input.dedupeKey,
    });
    if (res.status === "sent") {
      deliveryStatus = "SENT";
      providerMessageId = res.providerMessageId ?? null;
    } else if (res.status === "unknown") {
      deliveryStatus = "UNKNOWN";
      lastError = res.error ?? "delivery_outcome_unknown";
    } else {
      deliveryStatus = "FAILED";
      lastError = res.error ?? "telegram_send_failed";
    }
  }

  await db
    .prepare(
      `INSERT INTO owner_alerts
       (id, dedupe_key, category, severity, channel, title, summary, canonical_action_path,
        evidence_ref, state, cooldown_until, delivery_status, delivery_attempts,
        provider_message_id, last_error, created_at, updated_at, revision)
       VALUES (?1, ?2, ?3, ?4, 'telegram', ?5, ?6, ?7, ?8, 'OPEN', ?9, ?10, ?11, ?12, ?13, ?14, ?14, 1)`,
    )
    .bind(
      id,
      input.dedupeKey,
      input.category,
      input.severity,
      input.title,
      input.summary,
      input.canonicalActionPath,
      input.evidenceRef ?? null,
      cooldownUntil,
      deliveryStatus,
      deliveryAttempts,
      providerMessageId,
      lastError,
      nowIso,
    )
    .run();

  const saved = await db.prepare(`SELECT * FROM owner_alerts WHERE id = ?1`).bind(id).first<AlertRow>();
  if (!saved) throw new Error("inserted_alert_missing");
  const alert = toAlertView(saved);

  if (deliveryStatus === "SENT") return { outcome: "sent", alert };
  if (deliveryStatus === "UNKNOWN") return { outcome: "unknown_delivery", alert };
  return { outcome: "failed", alert };
}

export async function retryOwnerAlertDelivery(
  db: D1Database,
  input: {
    readonly alertId: string;
    readonly ownerRef: string;
    readonly sender: OwnerTelegramSender;
    readonly now?: Date;
  },
): Promise<
  | { readonly outcome: "blocked_unknown_no_resend"; readonly alert: OwnerAlertView }
  | { readonly outcome: "blocked_max_attempts"; readonly alert: OwnerAlertView }
  | { readonly outcome: "already_sent_or_resolved"; readonly alert: OwnerAlertView }
  | { readonly outcome: "sent" | "failed" | "unknown_delivery"; readonly alert: OwnerAlertView }
  | { readonly outcome: "not_found" }
> {
  const row = await db
    .prepare(`SELECT * FROM owner_alerts WHERE id = ?1`)
    .bind(input.alertId)
    .first<AlertRow>();
  if (!row) return { outcome: "not_found" };

  // Never blindly resend when previous delivery outcome is UNKNOWN.
  if (row.delivery_status === "UNKNOWN") {
    return { outcome: "blocked_unknown_no_resend", alert: toAlertView(row) };
  }
  if (row.delivery_status === "SENT" || row.state === "RESOLVED") {
    return { outcome: "already_sent_or_resolved", alert: toAlertView(row) };
  }
  if (row.delivery_attempts >= 3) {
    return { outcome: "blocked_max_attempts", alert: toAlertView(row) };
  }

  const channelRow = await db
    .prepare(
      `SELECT telegram_chat_id FROM owner_alert_channels
       WHERE owner_ref = ?1 AND channel = 'telegram' AND verified = 1 AND active = 1`,
    )
    .bind(input.ownerRef)
    .first<{ telegram_chat_id: string }>();
  if (!channelRow) return { outcome: "not_found" };

  const nowIso = (input.now ?? new Date()).toISOString();
  const res = await input.sender({
    chatId: channelRow.telegram_chat_id,
    title: row.title,
    summary: row.summary,
    canonicalActionPath: row.canonical_action_path,
    severity: row.severity,
    dedupeKey: row.dedupe_key,
  });

  const nextStatus: OwnerAlertDeliveryStatus =
    res.status === "sent" ? "SENT" : res.status === "unknown" ? "UNKNOWN" : "FAILED";
  const nextAttempts = row.delivery_attempts + 1;

  await db
    .prepare(
      `UPDATE owner_alerts
       SET delivery_status = ?1, delivery_attempts = ?2, provider_message_id = ?3,
           last_error = ?4, updated_at = ?5, revision = revision + 1
       WHERE id = ?6`,
    )
    .bind(
      nextStatus,
      nextAttempts,
      res.providerMessageId ?? row.provider_message_id,
      res.error ?? null,
      nowIso,
      row.id,
    )
    .run();

  const updated = await db.prepare(`SELECT * FROM owner_alerts WHERE id = ?1`).bind(row.id).first<AlertRow>();
  if (!updated) throw new Error("updated_alert_missing");
  const alert = toAlertView(updated);
  return {
    outcome: nextStatus === "SENT" ? "sent" : nextStatus === "UNKNOWN" ? "unknown_delivery" : "failed",
    alert,
  };
}

export async function acknowledgeOwnerAlert(
  db: D1Database,
  alertId: string,
  actor: string,
  now: Date = new Date(),
): Promise<OwnerAlertView | null> {
  const row = await db.prepare(`SELECT * FROM owner_alerts WHERE id = ?1`).bind(alertId).first<AlertRow>();
  if (!row) return null;
  if (row.state === "RESOLVED") return toAlertView(row);

  const nowIso = now.toISOString();
  await db
    .prepare(
      `UPDATE owner_alerts
       SET state = 'ACKNOWLEDGED', acknowledged_by = ?1, acknowledged_at = ?2,
           updated_at = ?2, revision = revision + 1
       WHERE id = ?3`,
    )
    .bind(actor, nowIso, alertId)
    .run();

  const updated = await db.prepare(`SELECT * FROM owner_alerts WHERE id = ?1`).bind(alertId).first<AlertRow>();
  return updated ? toAlertView(updated) : null;
}

export async function resolveOwnerAlert(
  db: D1Database,
  alertId: string,
  actor: string,
  now: Date = new Date(),
): Promise<OwnerAlertView | null> {
  const row = await db.prepare(`SELECT * FROM owner_alerts WHERE id = ?1`).bind(alertId).first<AlertRow>();
  if (!row) return null;

  const nowIso = now.toISOString();
  await db
    .prepare(
      `UPDATE owner_alerts
       SET state = 'RESOLVED', resolved_by = ?1, resolved_at = ?2,
           updated_at = ?2, revision = revision + 1
       WHERE id = ?3`,
    )
    .bind(actor, nowIso, alertId)
    .run();

  const updated = await db.prepare(`SELECT * FROM owner_alerts WHERE id = ?1`).bind(alertId).first<AlertRow>();
  return updated ? toAlertView(updated) : null;
}

// Manage the existing alert record only. No delivery, provider retry or
// clearing of the underlying business evidence is implied by acknowledgement.
export async function reviewOwnerAlert(
  db: D1Database, principal: Principal, id: string, expectedRevision: number,
  action: "acknowledge" | "resolve", key: string,
) {
  if (principal.kind !== "owner" || principal.via === "bridge") return { outcome: "forbidden" } as const;
  if (!operationKeySchema.safeParse(key).success || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    return { outcome: "invalid_request" } as const;
  }
  const actor = actorLabel(principal);
  const name = `alert.${action}`;
  const old = action === "acknowledge" ? "OPEN" : "ACKNOWLEDGED";
  const state = action === "acknowledge" ? "ACKNOWLEDGED" : "RESOLVED";
  const hash = await digestToken(JSON.stringify([name, id, expectedRevision]));
  const session = `EXISTS (SELECT 1 FROM auth_credentials a JOIN operators p ON p.id = a.principal_ref
    WHERE a.id = ? AND a.principal_ref = ? AND a.principal_kind = 'owner' AND a.via = 'direct' AND p.status = 'active'
    AND a.revoked_at IS NULL AND julianday(a.expires_at) > julianday('now') AND NOT ${quarantinedSql("credential", "a.id")})`;
  if (!await db.prepare(`SELECT 1 WHERE ${session}`).bind(principal.credentialId, principal.ref).first()) return { outcome: "unauthorized" } as const;
  const prior = async () => {
    const recorded = await journalEntry(db, key);
    if (!recorded) return null;
    if (recorded.actor !== actor || recorded.action !== name || recorded.payload_hash !== hash ||
       recorded.resource_type !== "owner_alerts" || recorded.resource_id !== id || recorded.expected_revision !== expectedRevision) {
      return { outcome: "operation_key_reused" } as const;
    }
    return { outcome: "replayed", state, revision: recorded.result_revision } as const;
  };
  const earlier = await prior();
  if (earlier) return earlier;
  const actorColumn = action === "acknowledge" ? "acknowledged_by" : "resolved_by";
  const timeColumn = action === "acknowledge" ? "acknowledged_at" : "resolved_at";
  const now = new Date().toISOString();
  const next = expectedRevision + 1;
  const [change] = await db.batch([
    db.prepare(`UPDATE owner_alerts SET state = ?, ${actorColumn} = ?, ${timeColumn} = ?, updated_at = ?, revision = ?
      WHERE id = ? AND state = ? AND revision = ? AND ${session}
      AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`)
      .bind(state, actor, now, now, next, id, old, expectedRevision, principal.credentialId, principal.ref, key),
    db.prepare(`INSERT INTO operation_journal (operation_key,actor,action,payload_hash,resource_type,resource_id,expected_revision,result_revision)
      SELECT ?,?,?,?,'owner_alerts',?,?,? WHERE changes() = 1`)
      .bind(key, actor, name, hash, id, expectedRevision, next),
    db.prepare(`INSERT INTO audit_events (actor,action,resource_type,resource_id,outcome)
      SELECT ?,?,'owner_alert',?,'applied' WHERE changes() = 1`).bind(actor, name, id),
  ]);
  if ((change?.meta.changes ?? 0) === 1) return { outcome: "applied", state, revision: next } as const;
  return await prior() ?? { outcome: "revision_conflict" } as const;
}

export async function listOwnerAlerts(
  db: D1Database,
  filter?: { readonly state?: OwnerAlertState; readonly limit?: number },
): Promise<readonly OwnerAlertView[]> {
  const limit = Math.max(1, Math.min(filter?.limit ?? 50, 100));
  const rows = filter?.state
    ? await db
        .prepare(`SELECT * FROM owner_alerts WHERE state = ?1 ORDER BY created_at DESC LIMIT ?2`)
        .bind(filter.state, limit)
        .all<AlertRow>()
    : await db
        .prepare(`SELECT * FROM owner_alerts ORDER BY created_at DESC LIMIT ?1`)
        .bind(limit)
        .all<AlertRow>();
  return rows.results.map(toAlertView);
}
