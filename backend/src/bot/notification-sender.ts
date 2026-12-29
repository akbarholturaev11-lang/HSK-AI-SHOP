// B01.2 dispatch uses the existing Inbox/outbox queue, never creates an event
// or sends a payment/owner action. No new route, scheduler or provider.
import { getCustomerSettings } from "../account/deletion";
import type { TelegramSettings } from "../env";
import { categoryForEventType, CUSTOMER_NOTIFICATION_EVENT_TYPES, type CustomerNotificationEventType } from "../notifications/events";
import { isDeliveryRecipientEligible, parseBoundRecipient, revokeNotificationBinding } from "../notifications/channels";
import { runDispatch, type Sender } from "../outbox/dispatch";
import { createTelegramClient, pageButton } from "./telegram";

export function createShopBotNotificationSender(
  db: D1Database, settings: TelegramSettings, origin: string, transport?: typeof fetch,
): Sender {
  const bot = createTelegramClient(settings.token, transport);
  return {
    async send(delivery, signal) {
      if (delivery.channel !== "telegram" ||
          !(CUSTOMER_NOTIFICATION_EVENT_TYPES as readonly string[]).includes(delivery.event_type) ||
          !(await isDeliveryRecipientEligible(db, delivery))) {
        return { status: "suppressed", code: "not_eligible" };
      }
      const recipient = parseBoundRecipient(delivery.recipient);
      if (!recipient) return { status: "suppressed", code: "not_eligible" };
      const category = categoryForEventType(delivery.event_type as CustomerNotificationEventType);
      const account = await getCustomerSettings(db, recipient.customerId);
      if (!(category === "offers" ? account.promotionalNotificationsEnabled : account.orderNotificationsEnabled)) {
        return { status: "suppressed", code: "consent_withdrawn" };
      }

      // Resolve only the actual confirmed chat behind this exact selected binding,
      // same event and owner. Never derive a destination from payload or login ID.
      const route = await db.prepare(`
        SELECT p.telegram_chat_id, n.title_tj, n.title_ru, p.mode = 'same_telegram_owner' AS known_telegram
        FROM shop_bot_pair_challenges p
        JOIN customer_notification_bindings b ON b.id = p.pending_binding_id
        JOIN customer_notification_guard g ON g.customer_id = p.customer_id AND g.active_binding_id = b.id
        JOIN customers c ON c.id = p.customer_id AND c.status = 'active'
        JOIN customer_inbox_notifications n ON n.outbox_event_id = ? AND n.customer_id = p.customer_id
        JOIN outbox_events e ON e.id = n.outbox_event_id AND (? IS NULL OR e.created_at >= ?)
        WHERE p.customer_id = ? AND b.id = ? AND b.destination_key = ? AND b.status = 'active'
          AND b.channel = 'telegram' AND g.binding_revision = ? AND b.binding_revision = g.binding_revision
          AND p.status = 'confirmed' AND p.consent_confirmed = 1 AND p.telegram_chat_id = p.telegram_user_id
          AND n.event_type = ?
      `).bind(delivery.event_id, settings.noticesFrom ?? null, settings.noticesFrom ?? null, recipient.customerId, recipient.bindingId, recipient.destinationKey, recipient.bindingRevision, delivery.event_type)
        .first<{ telegram_chat_id: string; title_tj: string; title_ru: string; known_telegram: number }>();
      if (!route || !/^[1-9]\d{0,19}$/.test(route.telegram_chat_id)) return { status: "suppressed", code: "destination_missing" };

      // What happened, in the words of the Inbox, and one button. No number of the
      // order, price or name: those are behind the sign-in.
      const ru = account.locale === "ru";
      const page = delivery.event_type === "quote.ready" ? "/orders?tab=requests" : "/notifications";
      const out = await bot.sendMessage(route.telegram_chat_id, `${ru ? route.title_ru : route.title_tj}.`,
        [[pageButton(ru ? "Посмотреть" : "Дидан", `${origin}${ru ? "/ru" : ""}${page}`, route.known_telegram === 1)]], signal);
      if (out.status === "sent" && out.messageId !== null) return { status: "sent", receipt: `telegram:${out.messageId}` };
      if (out.status === "failed") {
        if (out.code === "telegram_blocked") await revokeNotificationBinding(db, { customerId: recipient.customerId,
          bindingId: recipient.bindingId, expectedRevision: recipient.bindingRevision, reason: "telegram_blocked", status: "invalidated" });
        return out;
      }
      if (out.status === "retryable") return { status: "retryable", code: out.code,
        retryAfterMs: 1_000 * (out.retryAfterSeconds ?? 0) };
      // Telegram does not support an operation-key lookup for sends. Treat
      // unconfirmed/in-flight success as unknown rather than duplicate spam.
      throw new Error("Telegram delivery unconfirmed");
    },
    async lookup() { return { status: "unknown" }; },
  };
}

export function dispatchShopBotNotifications(db: D1Database, settings: TelegramSettings, origin: string,
  options: { fetch?: typeof fetch; now?: Date } = {},
) {
  return runDispatch(db, {
    senders: { telegram: createShopBotNotificationSender(db, settings, origin, options.fetch) },
    existingEventTypes: CUSTOMER_NOTIFICATION_EVENT_TYPES,
    ...(options.now ? { now: options.now } : {}),
  });
}
