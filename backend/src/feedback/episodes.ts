// Step 16.5: Bounded neutral abandonment research episodes & evidence-based customer needs
// (PLAN L218, L760; spec marketing-recommendations S12.03b, S12.03c).
//
// Invariants:
// - Strictly OFF by default (`feedback_feature_config.enabled = 0`) until owner approves.
// - Only eligible verified signed-in direct-purchase abandonments (no guests, no LakLak clicks).
// - Exact bounded windows: 5–10 min, 2–3 h, 24 h; at most 3 attempts within 48 h.
// - Retries or missed windows NEVER reset `abandoned_at` or send a catch-up burst.
// - Suppresses all remaining attempts immediately on reply, completed purchase,
//   pending/uncertain payment, opt-out, channel block, or account deletion.
// - Neutral optional TJ/RU copy only (no sales pitch, no urgency, no Uzbek).
import type { Principal } from "../auth/policy";

export type FeedbackChannel = "telegram" | "web_inbox" | "web_push";
export type FeedbackLocale = "tg" | "ru";
export type EpisodeState = "ACTIVE" | "SUPPRESSED" | "COMPLETED" | "EXPIRED";
export type AttemptState = "SCHEDULED" | "SENT" | "MISSED_EXPIRED" | "SUPPRESSED" | "UNKNOWN";

export type FeedbackStopReason =
  | "replied"
  | "completed_purchase"
  | "payment_pending_or_uncertain"
  | "opted_out"
  | "account_deleted"
  | "channel_blocked"
  | "feature_disabled"
  | "expired_48h"
  | "max_attempts_reached";

export type ReplyCategory =
  | "price_unclear"
  | "delivery_time"
  | "stock_or_variant"
  | "payment_method"
  | "changed_mind"
  | "other";

export type NeedEvidenceKind = "observed_behavior" | "voluntary_motivation" | "hypothesis";

export const EPISODE_CAP_MS = 48 * 60 * 60 * 1000;
export const MAX_EPISODE_ATTEMPTS = 3;
export const SMALL_SAMPLE_THRESHOLD = 20;

export const FEEDBACK_WINDOWS: readonly {
  readonly slot: 1 | 2 | 3;
  readonly startOffsetMs: number;
  readonly endOffsetMs: number;
}[] = [
  { slot: 1, startOffsetMs: 5 * 60 * 1000, endOffsetMs: 10 * 60 * 1000 },
  { slot: 2, startOffsetMs: 2 * 60 * 60 * 1000, endOffsetMs: 3 * 60 * 60 * 1000 },
  { slot: 3, startOffsetMs: 24 * 60 * 60 * 1000, endOffsetMs: 25 * 60 * 60 * 1000 },
];

// Neutral, optional TJ/RU questions (no sales pitch, no discount bait, no urgency)
export const NEUTRAL_FEEDBACK_PROMPTS: Readonly<Record<FeedbackLocale, string>> = {
  tg: "Савол ихтиёрӣ аст: агар чизе ҳангоми расмиятдарории фармоиш норавшан буда бошад, метавонед кӯтоҳ қайд кунед. Ҷавоб додан ҳатмӣ нест.",
  ru: "Необязательный вопрос: если при оформлении заказа что-то оказалось непонятным, вы можете коротко отметить это. Отвечать необязательно.",
};

export interface FeedbackConfigView {
  readonly enabled: boolean;
  readonly quietStartHourLocal: number;
  readonly quietEndHourLocal: number;
  readonly timezone: string;
  readonly revision: number;
}

export interface FeedbackAttemptView {
  readonly id: string;
  readonly episodeId: string;
  readonly windowSlot: 1 | 2 | 3;
  readonly windowStart: string;
  readonly windowEnd: string;
  readonly state: AttemptState;
  readonly idempotencyKey: string;
  readonly providerReceiptRef: string | null;
  readonly sentAt: string | null;
  readonly suppressedReason: string | null;
}

export interface FeedbackEpisodeView {
  readonly id: string;
  readonly abandonmentRef: string;
  readonly customerId: string;
  readonly purchaseKind: "direct_purchase";
  readonly channel: FeedbackChannel;
  readonly locale: FeedbackLocale;
  readonly abandonedAt: string;
  readonly expiresAt: string;
  readonly state: EpisodeState;
  readonly stopReason: FeedbackStopReason | null;
  readonly attemptsSent: number;
  readonly repliedAt: string | null;
  readonly replyCategory: ReplyCategory | null;
  readonly replyNote: string | null;
  readonly attempts: readonly FeedbackAttemptView[];
  readonly revision: number;
}

export interface OpenEpisodeInput {
  readonly abandonmentRef: string;
  readonly customerId: string | null;
  readonly isGuest: boolean;
  readonly purchaseKind: "direct_purchase" | "laklak_click" | "guest_browse";
  readonly channel: FeedbackChannel;
  readonly locale?: FeedbackLocale;
  readonly feedbackConsent: boolean;
  readonly hasCompletedPurchase?: boolean;
  readonly hasPendingOrUncertainPayment?: boolean;
  readonly channelBlocked?: boolean;
  readonly abandonedAt?: Date;
}

export type OpenEpisodeResult =
  | { readonly outcome: "created"; readonly episode: FeedbackEpisodeView }
  | { readonly outcome: "existing_episode"; readonly episode: FeedbackEpisodeView }
  | {
      readonly outcome: "ineligible";
      readonly reason:
        | "feature_disabled"
        | "guest_not_allowed"
        | "not_direct_purchase"
        | "missing_consent"
        | "completed_purchase"
        | "payment_pending_or_uncertain"
        | "account_deleted"
        | "channel_blocked";
    };

export interface FeedbackSendRequest {
  readonly episodeId: string;
  readonly attemptId: string;
  readonly windowSlot: 1 | 2 | 3;
  readonly customerId: string;
  readonly channel: FeedbackChannel;
  readonly locale: FeedbackLocale;
  readonly messageText: string;
  readonly idempotencyKey: string;
}

export type FeedbackSendOutcome =
  | { readonly status: "sent"; readonly receiptRef: string }
  | { readonly status: "channel_blocked" }
  | { readonly status: "unknown" };

export interface FeedbackSender {
  send(req: FeedbackSendRequest): Promise<FeedbackSendOutcome>;
}

export interface LiveEpisodeStopCheck {
  readonly completedPurchase?: boolean;
  readonly paymentPendingOrUncertain?: boolean;
  readonly optedOut?: boolean;
  readonly channelBlocked?: boolean;
}

export interface DispatchFeedbackSummary {
  readonly sent: number;
  readonly missedExpired: number;
  readonly suppressed: number;
  readonly deferredQuietHours: number;
  readonly skippedFeatureOff: boolean;
}

export interface CustomerNeedInsightView {
  readonly id: string;
  readonly evidenceKind: NeedEvidenceKind;
  readonly topic: string;
  readonly summary: string;
  readonly sampleSize: number;
  readonly isSmallSample: boolean;
  readonly contradictorySignals: boolean;
  readonly limitationsNote: string | null;
  readonly proposedAction: string | null;
  readonly autoChangeApplied: false;
  readonly createdBy: string;
  readonly createdAt: string;
}

interface ConfigRow {
  readonly enabled: number;
  readonly quiet_start_hour_local: number;
  readonly quiet_end_hour_local: number;
  readonly timezone: string;
  readonly revision: number;
}

interface EpisodeRow {
  readonly id: string;
  readonly abandonment_ref: string;
  readonly customer_id: string;
  readonly purchase_kind: "direct_purchase";
  readonly channel: FeedbackChannel;
  readonly locale: FeedbackLocale;
  readonly abandoned_at: string;
  readonly expires_at: string;
  readonly state: EpisodeState;
  readonly stop_reason: FeedbackStopReason | null;
  readonly attempts_sent: number;
  readonly replied_at: string | null;
  readonly reply_category: ReplyCategory | null;
  readonly reply_note: string | null;
  readonly revision: number;
}

interface AttemptRow {
  readonly id: string;
  readonly episode_id: string;
  readonly window_slot: 1 | 2 | 3;
  readonly window_start: string;
  readonly window_end: string;
  readonly state: AttemptState;
  readonly idempotency_key: string;
  readonly provider_receipt_ref: string | null;
  readonly sent_at: string | null;
  readonly suppressed_reason: string | null;
}

function randomHex(bytesLen: number): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytesLen));
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newEpisodeId(): string {
  return `fep_${randomHex(10)}`;
}

function newAttemptId(): string {
  return `fat_${randomHex(10)}`;
}

function newInsightId(): string {
  return `cni_${randomHex(10)}`;
}

function toAttemptView(r: AttemptRow): FeedbackAttemptView {
  return {
    id: r.id,
    episodeId: r.episode_id,
    windowSlot: r.window_slot,
    windowStart: r.window_start,
    windowEnd: r.window_end,
    state: r.state,
    idempotencyKey: r.idempotency_key,
    providerReceiptRef: r.provider_receipt_ref,
    sentAt: r.sent_at,
    suppressedReason: r.suppressed_reason,
  };
}

async function hydrateEpisode(db: D1Database, row: EpisodeRow): Promise<FeedbackEpisodeView> {
  const attempts = await db
    .prepare("SELECT * FROM abandonment_feedback_attempts WHERE episode_id = ? ORDER BY window_slot ASC")
    .bind(row.id)
    .all<AttemptRow>();
  return {
    id: row.id,
    abandonmentRef: row.abandonment_ref,
    customerId: row.customer_id,
    purchaseKind: row.purchase_kind,
    channel: row.channel,
    locale: row.locale,
    abandonedAt: row.abandoned_at,
    expiresAt: row.expires_at,
    state: row.state,
    stopReason: row.stop_reason,
    attemptsSent: row.attempts_sent,
    repliedAt: row.replied_at,
    replyCategory: row.reply_category,
    replyNote: row.reply_note,
    attempts: attempts.results.map(toAttemptView),
    revision: row.revision,
  };
}

export async function getFeedbackConfig(db: D1Database): Promise<FeedbackConfigView> {
  const row = await db
    .prepare("SELECT enabled, quiet_start_hour_local, quiet_end_hour_local, timezone, revision FROM feedback_feature_config WHERE id = 'abandonment_research'")
    .first<ConfigRow>();
  return {
    enabled: row?.enabled === 1,
    quietStartHourLocal: row?.quiet_start_hour_local ?? 22,
    quietEndHourLocal: row?.quiet_end_hour_local ?? 9,
    timezone: row?.timezone ?? "Asia/Dushanbe",
    revision: row?.revision ?? 1,
  };
}

export async function setFeedbackEnabled(
  db: D1Database,
  principal: Principal,
  enabled: boolean,
  now: Date = new Date(),
): Promise<FeedbackConfigView | null> {
  if (principal.kind !== "owner") return null;
  await db
    .prepare(
      `UPDATE feedback_feature_config
       SET enabled = ?, updated_by = ?, updated_at = ?, revision = revision + 1
       WHERE id = 'abandonment_research'`,
    )
    .bind(enabled ? 1 : 0, `${principal.kind}:${principal.ref}`, now.toISOString())
    .run();
  return getFeedbackConfig(db);
}

/**
 * Checks whether `now` falls in local quiet hours (Asia/Dushanbe = UTC+5, no DST).
 */
export function isQuietHourDushanbe(now: Date, quietStartHour: number, quietEndHour: number): boolean {
  const localHour = (now.getUTCHours() + 5) % 24;
  if (quietStartHour > quietEndHour) {
    return localHour >= quietStartHour || localHour < quietEndHour;
  }
  return localHour >= quietStartHour && localHour < quietEndHour;
}

async function hasActiveAccountDeletion(db: D1Database, customerId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT id FROM account_deletion_requests WHERE customer_id = ? LIMIT 1")
    .bind(customerId)
    .first<{ id: string }>();
  return row !== null;
}

export async function isAutomationPaused(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare("SELECT active FROM shop_pauses WHERE id = 'automation'")
    .first<{ active: number }>();
  return row?.active === 1;
}

/**
 * Opens one bounded abandonment feedback episode if and only if the separate
 * feature switch is ON and all eligibility checks pass.
 * A retry with the same `abandonmentRef` returns the existing episode without
 * resetting `abandoned_at` or recreating attempts.
 */
export async function openAbandonmentEpisode(
  db: D1Database,
  input: OpenEpisodeInput,
): Promise<OpenEpisodeResult> {
  const cfg = await getFeedbackConfig(db);
  if (!cfg.enabled) return { outcome: "ineligible", reason: "feature_disabled" };

  if (input.isGuest || !input.customerId || input.customerId.length < 4) {
    return { outcome: "ineligible", reason: "guest_not_allowed" };
  }
  if (input.purchaseKind !== "direct_purchase") {
    return { outcome: "ineligible", reason: "not_direct_purchase" };
  }
  if (!input.feedbackConsent) {
    return { outcome: "ineligible", reason: "missing_consent" };
  }
  if (input.hasCompletedPurchase) {
    return { outcome: "ineligible", reason: "completed_purchase" };
  }
  if (input.hasPendingOrUncertainPayment) {
    return { outcome: "ineligible", reason: "payment_pending_or_uncertain" };
  }
  if (input.channelBlocked) {
    return { outcome: "ineligible", reason: "channel_blocked" };
  }
  if (await hasActiveAccountDeletion(db, input.customerId)) {
    return { outcome: "ineligible", reason: "account_deleted" };
  }

  // Idempotency: a retry NEVER resets the episode or extends its 48h window
  const existing = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE abandonment_ref = ?")
    .bind(input.abandonmentRef)
    .first<EpisodeRow>();
  if (existing) {
    return { outcome: "existing_episode", episode: await hydrateEpisode(db, existing) };
  }

  const abandonedAt = input.abandonedAt ?? new Date();
  const abandonedIso = abandonedAt.toISOString();
  const expiresIso = new Date(abandonedAt.getTime() + EPISODE_CAP_MS).toISOString();
  const episodeId = newEpisodeId();
  const locale: FeedbackLocale = input.locale ?? "tg";

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO abandonment_feedback_episodes (
          id, abandonment_ref, customer_id, purchase_kind, channel, locale,
          abandoned_at, expires_at, state, attempts_sent, created_at, updated_at, revision
        ) VALUES (?, ?, ?, 'direct_purchase', ?, ?, ?, ?, 'ACTIVE', 0, ?, ?, 1)`,
      )
      .bind(episodeId, input.abandonmentRef, input.customerId, input.channel, locale, abandonedIso, expiresIso, abandonedIso, abandonedIso),
  ];

  for (const w of FEEDBACK_WINDOWS) {
    const startIso = new Date(abandonedAt.getTime() + w.startOffsetMs).toISOString();
    const endIso = new Date(abandonedAt.getTime() + w.endOffsetMs).toISOString();
    stmts.push(
      db
        .prepare(
          `INSERT INTO abandonment_feedback_attempts (
            id, episode_id, window_slot, window_start, window_end, state, idempotency_key, updated_at, revision
          ) VALUES (?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, 1)`,
        )
        .bind(newAttemptId(), episodeId, w.slot, startIso, endIso, `fbk_${input.abandonmentRef}_s${w.slot}`.slice(0, 160), abandonedIso),
    );
  }

  await db.batch(stmts);
  const created = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE id = ?")
    .bind(episodeId)
    .first<EpisodeRow>();
  if (!created) throw new Error("failed to read created abandonment feedback episode");
  return { outcome: "created", episode: await hydrateEpisode(db, created) };
}

export async function suppressFeedbackEpisode(
  db: D1Database,
  episodeId: string,
  reason: FeedbackStopReason,
  now: Date = new Date(),
): Promise<FeedbackEpisodeView | null> {
  const row = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE id = ?")
    .bind(episodeId)
    .first<EpisodeRow>();
  if (!row) return null;

  const nowIso = now.toISOString();
  const nextState: EpisodeState = reason === "replied" ? "COMPLETED" : reason === "expired_48h" ? "EXPIRED" : "SUPPRESSED";

  await db.batch([
    db
      .prepare(
        `UPDATE abandonment_feedback_episodes
         SET state = ?, stop_reason = ?, updated_at = ?, revision = revision + 1
         WHERE id = ? AND state = 'ACTIVE'`,
      )
      .bind(nextState, reason, nowIso, episodeId),
    db
      .prepare(
        `UPDATE abandonment_feedback_attempts
         SET state = 'SUPPRESSED', suppressed_reason = ?, updated_at = ?, revision = revision + 1
         WHERE episode_id = ? AND state = 'SCHEDULED'`,
      )
      .bind(reason, nowIso, episodeId),
  ]);

  const updated = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE id = ?")
    .bind(episodeId)
    .first<EpisodeRow>();
  return updated ? hydrateEpisode(db, updated) : null;
}

export async function recordFeedbackReply(
  db: D1Database,
  input: {
    readonly episodeId: string;
    readonly replyCategory: ReplyCategory;
    readonly replyNote?: string | null;
    readonly now?: Date;
  },
): Promise<FeedbackEpisodeView | null> {
  const row = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE id = ?")
    .bind(input.episodeId)
    .first<EpisodeRow>();
  if (!row) return null;

  const nowIso = (input.now ?? new Date()).toISOString();
  await db.batch([
    db
      .prepare(
        `UPDATE abandonment_feedback_episodes
         SET state = 'COMPLETED', stop_reason = 'replied', replied_at = ?, reply_category = ?, reply_note = ?,
             updated_at = ?, revision = revision + 1
         WHERE id = ?`,
      )
      .bind(nowIso, input.replyCategory, input.replyNote ?? null, nowIso, input.episodeId),
    db
      .prepare(
        `UPDATE abandonment_feedback_attempts
         SET state = 'SUPPRESSED', suppressed_reason = 'replied', updated_at = ?, revision = revision + 1
         WHERE episode_id = ? AND state = 'SCHEDULED'`,
      )
      .bind(nowIso, input.episodeId),
  ]);

  const updated = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE id = ?")
    .bind(input.episodeId)
    .first<EpisodeRow>();
  return updated ? hydrateEpisode(db, updated) : null;
}

/**
 * Processes due abandonment feedback windows at `now`:
 * - If feature switch is OFF or automation paused, sends 0 messages.
 * - Expires episodes past 48 h and marks missed windows `MISSED_EXPIRED` (never sends a catch-up burst).
 * - Rechecks stop conditions (deletion, completion, payment pending/uncertain, opt-out, channel block)
 *   and quiet hours immediately before sending.
 * - Sends at most ONE due window per episode per tick and at most 3 attempts within 48 h.
 */
export async function dispatchDueFeedbackAttempts(
  db: D1Database,
  opts: {
    readonly sender: FeedbackSender;
    readonly checkLiveEligibility?: (episode: FeedbackEpisodeView) => LiveEpisodeStopCheck | Promise<LiveEpisodeStopCheck>;
    readonly now?: Date;
  },
): Promise<DispatchFeedbackSummary> {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const cfg = await getFeedbackConfig(db);

  if (!cfg.enabled || (await isAutomationPaused(db))) {
    return { sent: 0, missedExpired: 0, suppressed: 0, deferredQuietHours: 0, skippedFeatureOff: !cfg.enabled };
  }

  let sent = 0;
  let missedExpired = 0;
  let suppressed = 0;
  let deferredQuietHours = 0;

  const activeEpisodes = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE state = 'ACTIVE' ORDER BY abandoned_at ASC LIMIT 50")
    .all<EpisodeRow>();

  for (const epRow of activeEpisodes.results) {
    // 1. Hard 48h expiry cap
    if (nowIso > epRow.expires_at) {
      await suppressFeedbackEpisode(db, epRow.id, "expired_48h", now);
      suppressed += 1;
      continue;
    }

    // 2. Hard 3-attempt cap
    if (epRow.attempts_sent >= MAX_EPISODE_ATTEMPTS) {
      await suppressFeedbackEpisode(db, epRow.id, "max_attempts_reached", now);
      suppressed += 1;
      continue;
    }

    // 3. Re-check account deletion before touching any attempt
    if (await hasActiveAccountDeletion(db, epRow.customer_id)) {
      await suppressFeedbackEpisode(db, epRow.id, "account_deleted", now);
      suppressed += 1;
      continue;
    }

    const hydrated = await hydrateEpisode(db, epRow);

    // 4. Re-check live stop conditions (purchase completed, pending/uncertain payment, opt-out, channel blocked)
    if (opts.checkLiveEligibility) {
      const live = await opts.checkLiveEligibility(hydrated);
      const stopReason: FeedbackStopReason | null = live.completedPurchase
        ? "completed_purchase"
        : live.paymentPendingOrUncertain
          ? "payment_pending_or_uncertain"
          : live.optedOut
            ? "opted_out"
            : live.channelBlocked
              ? "channel_blocked"
              : null;
      if (stopReason !== null) {
        await suppressFeedbackEpisode(db, epRow.id, stopReason, now);
        suppressed += 1;
        continue;
      }
    }

    // 5. Mark any missed windows as MISSED_EXPIRED (NEVER send a catch-up burst!)
    for (const att of hydrated.attempts) {
      if (att.state === "SCHEDULED" && nowIso > att.windowEnd) {
        await db
          .prepare(
            `UPDATE abandonment_feedback_attempts
             SET state = 'MISSED_EXPIRED', suppressed_reason = 'window_missed', updated_at = ?, revision = revision + 1
             WHERE id = ? AND state = 'SCHEDULED'`,
          )
          .bind(nowIso, att.id)
          .run();
        missedExpired += 1;
      }
    }

    // 6. Find the single currently-open window (if any)
    const dueAttempt = hydrated.attempts.find(
      (att) => att.state === "SCHEDULED" && nowIso >= att.windowStart && nowIso <= att.windowEnd,
    );
    if (!dueAttempt) continue;

    // 7. Quiet hours check (defer without resetting episode or bursting later)
    if (isQuietHourDushanbe(now, cfg.quietStartHourLocal, cfg.quietEndHourLocal)) {
      deferredQuietHours += 1;
      continue;
    }

    // 8. Selection may have awaited other checks. A verified deletion
    // that landed meanwhile must fence this still-unsent attempt.
    if (await hasActiveAccountDeletion(db, epRow.customer_id)) {
      await suppressFeedbackEpisode(db, epRow.id, "account_deleted", now);
      suppressed += 1;
      continue;
    }
    const outcome = await opts.sender.send({
      episodeId: epRow.id,
      attemptId: dueAttempt.id,
      windowSlot: dueAttempt.windowSlot,
      customerId: epRow.customer_id,
      channel: epRow.channel,
      locale: epRow.locale,
      messageText: NEUTRAL_FEEDBACK_PROMPTS[epRow.locale],
      idempotencyKey: dueAttempt.idempotencyKey,
    });

    if (outcome.status === "sent") {
      const nextCount = epRow.attempts_sent + 1;
      await db.batch([
        db
          .prepare(
            `UPDATE abandonment_feedback_attempts
             SET state = 'SENT', provider_receipt_ref = ?, sent_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND state = 'SCHEDULED'`,
          )
          .bind(outcome.receiptRef, nowIso, nowIso, dueAttempt.id),
        db
          .prepare(
            `UPDATE abandonment_feedback_episodes
             SET attempts_sent = ?, state = ?, stop_reason = ?, updated_at = ?, revision = revision + 1
             WHERE id = ?`,
          )
          .bind(
            nextCount,
            nextCount >= MAX_EPISODE_ATTEMPTS ? "COMPLETED" : "ACTIVE",
            nextCount >= MAX_EPISODE_ATTEMPTS ? "max_attempts_reached" : null,
            nowIso,
            epRow.id,
          ),
      ]);
      sent += 1;
    } else if (outcome.status === "channel_blocked") {
      await suppressFeedbackEpisode(db, epRow.id, "channel_blocked", now);
      suppressed += 1;
    } else {
      // Unknown outcome: never blind-resend!
      await db
        .prepare(
          `UPDATE abandonment_feedback_attempts
           SET state = 'UNKNOWN', updated_at = ?, revision = revision + 1
           WHERE id = ? AND state = 'SCHEDULED'`,
        )
        .bind(nowIso, dueAttempt.id)
        .run();
    }
  }

  return { sent, missedExpired, suppressed, deferredQuietHours, skippedFeatureOff: false };
}

export async function getFeedbackEpisode(db: D1Database, episodeId: string): Promise<FeedbackEpisodeView | null> {
  const row = await db
    .prepare("SELECT * FROM abandonment_feedback_episodes WHERE id = ?")
    .bind(episodeId)
    .first<EpisodeRow>();
  return row ? hydrateEpisode(db, row) : null;
}

/**
 * Records an evidence-based customer need insight (S12.03c):
 * explicitly separates observed behavior, voluntary motivation, and hypotheses,
 * enforces limitation labels on small/contradictory samples, and NEVER applies
 * automatic price or budget changes.
 */
export async function recordCustomerNeedInsight(
  db: D1Database,
  principal: Principal,
  input: {
    readonly evidenceKind: NeedEvidenceKind;
    readonly topic: string;
    readonly summary: string;
    readonly sampleSize: number;
    readonly contradictorySignals?: boolean;
    readonly limitationsNote?: string | null;
    readonly proposedAction?: string | null;
    readonly now?: Date;
  },
): Promise<{ readonly outcome: "created"; readonly insight: CustomerNeedInsightView } | { readonly outcome: "forbidden" | "limitations_required" | "invalid_request" }> {
  if (principal.kind !== "owner" && !principal.scopes.includes("analytics.write")) {
    return { outcome: "forbidden" };
  }
  if (input.sampleSize < 0 || input.topic.length < 3 || input.summary.length < 5) {
    return { outcome: "invalid_request" };
  }

  const isSmallSample = input.sampleSize < SMALL_SAMPLE_THRESHOLD;
  const contradictory = input.contradictorySignals === true;
  if ((isSmallSample || contradictory) && (!input.limitationsNote || input.limitationsNote.trim().length < 5)) {
    return { outcome: "limitations_required" };
  }

  const id = newInsightId();
  const createdAt = (input.now ?? new Date()).toISOString();
  const createdBy = `${principal.kind}:${principal.ref}`;

  await db
    .prepare(
      `INSERT INTO customer_need_insights (
        id, evidence_kind, topic, summary, sample_size, is_small_sample,
        contradictory_signals, limitations_note, proposed_action, auto_change_applied,
        created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .bind(
      id,
      input.evidenceKind,
      input.topic.trim(),
      input.summary.trim(),
      input.sampleSize,
      isSmallSample ? 1 : 0,
      contradictory ? 1 : 0,
      input.limitationsNote?.trim() ?? null,
      input.proposedAction?.trim() ?? null,
      createdBy,
      createdAt,
    )
    .run();

  return {
    outcome: "created",
    insight: {
      id,
      evidenceKind: input.evidenceKind,
      topic: input.topic.trim(),
      summary: input.summary.trim(),
      sampleSize: input.sampleSize,
      isSmallSample,
      contradictorySignals: contradictory,
      limitationsNote: input.limitationsNote?.trim() ?? null,
      proposedAction: input.proposedAction?.trim() ?? null,
      autoChangeApplied: false,
      createdBy,
      createdAt,
    },
  };
}
