// Step 16.5 scheduled turn: discovers eligible abandoned unpaid direct orders
// and dispatches due neutral feedback prompts via the confirmed Shop Telegram
// bot binding. Strictly no-op while `feedback_feature_config.enabled = 0` or
// automation is paused.
import { getCustomerSettings } from "../account/deletion";
import { createTelegramClient } from "../bot/telegram";
import type { TelegramSettings } from "../env";
import { revokeNotificationBinding } from "../notifications/channels";
import {
  dispatchDueFeedbackAttempts,
  EPISODE_CAP_MS,
  getFeedbackConfig,
  isAutomationPaused,
  openAbandonmentEpisode,
  type DispatchFeedbackSummary,
  type FeedbackEpisodeView,
  type FeedbackSender,
  type LiveEpisodeStopCheck,
} from "./episodes";

interface ConfirmedTelegramRoute {
  readonly telegram_chat_id: string;
  readonly binding_id: string;
  readonly binding_revision: number;
}

async function resolveConfirmedTelegramRoute(
  db: D1Database,
  customerId: string,
): Promise<ConfirmedTelegramRoute | null> {
  const route = await db
    .prepare(
      `SELECT p.telegram_chat_id, b.id AS binding_id, b.binding_revision
       FROM shop_bot_pair_challenges p
       JOIN customer_notification_bindings b ON b.id = p.pending_binding_id
       JOIN customer_notification_guard g ON g.customer_id = p.customer_id AND g.active_binding_id = b.id
       JOIN customers c ON c.id = p.customer_id AND c.status = 'active'
       WHERE p.customer_id = ?
         AND b.status = 'active'
         AND b.channel = 'telegram'
         AND b.binding_revision = g.binding_revision
         AND p.status = 'confirmed'
         AND p.consent_confirmed = 1
         AND p.telegram_chat_id = p.telegram_user_id
       LIMIT 1`,
    )
    .bind(customerId)
    .first<ConfirmedTelegramRoute>();
  if (!route || !/^[1-9]\d{0,19}$/.test(route.telegram_chat_id)) return null;
  return route;
}

async function checkCustomerLiveEligibility(
  db: D1Database,
  episode: FeedbackEpisodeView,
): Promise<LiveEpisodeStopCheck> {
  const [settings, route, orderActivity, uncertainFunds] = await Promise.all([
    getCustomerSettings(db, episode.customerId),
    resolveConfirmedTelegramRoute(db, episode.customerId),
    db
      .prepare(
        `SELECT
           MAX(CASE WHEN order_status IN ('active', 'completed') OR payment_state = 'verified_paid' THEN 1 ELSE 0 END) AS has_completed,
           MAX(CASE WHEN payment_state IN ('pending_verification', 'partially_paid', 'exception') THEN 1 ELSE 0 END) AS has_pending
         FROM orders
         WHERE customer_id = ? AND julianday(updated_at) >= julianday(?)`,
      )
      .bind(episode.customerId, episode.abandonedAt)
      .first<{ has_completed: number | null; has_pending: number | null }>(),
    db
      .prepare(
        `SELECT 1 AS ok
         FROM payable_intentions p
         JOIN orders o ON o.order_ref = p.reference_id
         WHERE o.customer_id = ? AND p.funds_certainty = 'uncertain'
         LIMIT 1`,
      )
      .bind(episode.customerId)
      .first<{ ok: number }>(),
  ]);

  return {
    completedPurchase: orderActivity?.has_completed === 1,
    paymentPendingOrUncertain: orderActivity?.has_pending === 1 || uncertainFunds !== null,
    optedOut: !settings.promotionalNotificationsEnabled,
    channelBlocked: route === null,
  };
}

function createTelegramFeedbackSender(
  db: D1Database,
  telegram: TelegramSettings,
  transport?: typeof fetch,
): FeedbackSender {
  const bot = createTelegramClient(telegram.token, transport);
  return {
    async send(req) {
      if (req.channel !== "telegram") return { status: "channel_blocked" };
      const route = await resolveConfirmedTelegramRoute(db, req.customerId);
      if (!route) return { status: "channel_blocked" };
      const out = await bot.sendMessage(route.telegram_chat_id, req.messageText);
      if (out.status === "sent" && out.messageId !== null) {
        return { status: "sent", receiptRef: `telegram:${out.messageId}` };
      }
      if (out.status === "failed" && out.code === "telegram_blocked") {
        await revokeNotificationBinding(db, {
          customerId: req.customerId,
          bindingId: route.binding_id,
          expectedRevision: route.binding_revision,
          reason: "telegram_blocked",
          status: "invalidated",
        });
        return { status: "channel_blocked" };
      }
      return { status: "unknown" };
    },
  };
}

export interface FeedbackTurnSummary extends DispatchFeedbackSummary {
  readonly opened: number;
}

/**
 * Scheduled abandonment feedback turn (Task 16.5):
 * 1. Exits immediately when `feedback_feature_config.enabled = 0`, automation
 *    is paused, or Telegram bot settings are absent.
 * 2. Opens idempotent episodes for eligible expired unpaid direct orders within
 *    the last 48h where the customer explicitly opted in (`promotional_notifications_enabled = 1`).
 * 3. Dispatches due windows via `dispatchDueFeedbackAttempts` with live stop checks.
 */
export async function runAbandonmentFeedbackTurn(
  db: D1Database,
  telegram: TelegramSettings | null,
  options: { fetch?: typeof fetch; now?: Date } = {},
): Promise<FeedbackTurnSummary> {
  const now = options.now ?? new Date();
  const cfg = await getFeedbackConfig(db);
  if (!cfg.enabled || telegram === null || (await isAutomationPaused(db))) {
    return {
      opened: 0,
      sent: 0,
      missedExpired: 0,
      suppressed: 0,
      deferredQuietHours: 0,
      skippedFeatureOff: !cfg.enabled,
    };
  }

  const sinceIso = new Date(now.getTime() - EPISODE_CAP_MS).toISOString();
  const candidates = await db
    .prepare(
      `SELECT o.id AS order_id, o.customer_id, o.updated_at AS abandoned_at,
              COALESCE(cs.locale, 'tj') AS locale
       FROM orders o
       JOIN customers c ON c.id = o.customer_id AND c.status = 'active'
       JOIN customer_settings cs ON cs.customer_id = o.customer_id AND cs.promotional_notifications_enabled = 1
       WHERE o.order_status = 'expired'
         AND o.payment_state = 'not_started'
         AND julianday(o.updated_at) >= julianday(?)
         AND NOT EXISTS (
           SELECT 1 FROM abandonment_feedback_episodes e
           WHERE e.abandonment_ref = 'order:' || o.id
         )
       ORDER BY julianday(o.updated_at) ASC, o.id ASC
       LIMIT 25`,
    )
    .bind(sinceIso)
    .all<{ order_id: string; customer_id: string; abandoned_at: string; locale: string }>();

  let opened = 0;
  for (const row of candidates.results) {
    const route = await resolveConfirmedTelegramRoute(db, row.customer_id);
    if (!route) continue;
    const res = await openAbandonmentEpisode(db, {
      abandonmentRef: `order:${row.order_id}`,
      customerId: row.customer_id,
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      locale: row.locale === "ru" ? "ru" : "tg",
      feedbackConsent: true,
      abandonedAt: new Date(
        row.abandoned_at.includes("T") ? row.abandoned_at : `${row.abandoned_at.replace(" ", "T")}Z`,
      ),
    });
    if (res.outcome === "created") opened += 1;
  }

  const dispatched = await dispatchDueFeedbackAttempts(db, {
    sender: createTelegramFeedbackSender(db, telegram, options.fetch),
    checkLiveEligibility: (episode) => checkCustomerLiveEligibility(db, episode),
    now,
  });

  return { opened, ...dispatched };
}
