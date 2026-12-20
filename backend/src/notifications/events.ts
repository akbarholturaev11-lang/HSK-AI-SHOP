// Step 8.3. Committed customer notification events mapped via one outbox to
// authoritative website Inbox (C14.4) and at most one selected external
// dispatch (B01.2 Telegram bot or Web Push). Read state, bell count, and
// external delivery stay strictly independent; destinations are validated and
// owner-checked on open (PLAN S04.01n, S05.03a, S05.03b).
import {
  checkNotificationReadiness,
  encodeBoundRecipient,
  type NotificationChannel,
} from "./channels";
import { getCustomerSettings } from "../account/deletion";
import { randomHex } from "../lib/ids";

export const CUSTOMER_NOTIFICATION_EVENT_TYPES = [
  "quote.ready",
  "funds.confirmed",
  "order.purchased",
  "order.dispatched",
  "order.delayed",
  "order.ready_for_pickup",
  "refund.completed",
  "offer.available",
] as const;

export type CustomerNotificationEventType =
  (typeof CUSTOMER_NOTIFICATION_EVENT_TYPES)[number];

export type InboxCategory = "orders" | "offers";
export type InboxFilter = "all" | InboxCategory;

export type ExternalDeliveryState =
  | "PENDING"
  | "SENDING"
  | "SENT"
  | "FAILED"
  | "UNKNOWN"
  | "SUPPRESSED"
  | "INBOX_ONLY";

export interface LocalizedNotificationCopy {
  titleTj: string;
  bodyTj: string;
  titleRu: string;
  bodyRu: string;
}

export interface EmitCustomerNotificationInput {
  /** Stable operation key of the committed domain action (16..128 chars). */
  operationKey: string;
  actor: string;
  eventType: CustomerNotificationEventType;
  customerId: string;
  resourceType: "order" | "quote" | "refund" | "product" | "support";
  resourceId: string;
  targetRoute: string;
  // A destination selected after the business event must not receive its old notice.
  bindingVerifiedBy?: string;
  /** Optional custom localized copy; defaults to canonical bilingual template. */
  copy?: Partial<LocalizedNotificationCopy>;
}

export interface EmitCustomerNotificationResult {
  ok: boolean;
  errorCode:
    | null
    | "customer_not_found"
    | "customer_deleted"
    | "invalid_operation_key"
    | "operation_conflict"
    | "unsafe_target_route"
    | "promotional_blocked_for_restricted";
  outboxEventId: number | null;
  inboxNotificationId: string | null;
  inboxCreated: boolean;
  externalDispatchId: string | null;
  externalChannel: NotificationChannel | null;
  externalPlanned: boolean;
}

export interface InboxNotificationItem {
  id: string;
  customerId: string;
  outboxEventId: number | null;
  eventKey: string;
  eventType: string;
  category: InboxCategory;
  titleTj: string;
  bodyTj: string;
  titleRu: string;
  bodyRu: string;
  targetRoute: string;
  targetResourceType: string;
  targetResourceId: string;
  readAt: string | null;
  unread: boolean;
  createdAt: string;
  externalDeliveryState: ExternalDeliveryState;
  externalChannel: NotificationChannel | null;
}

export interface OpenInboxDestinationResult {
  ok: boolean;
  errorCode: null | "not_found" | "forbidden";
  notificationId: string;
  targetRoute: string | null;
  recovered: boolean;
  recoveryReason: null | "missing_target" | "unsafe_route";
}

export interface B012BotNotificationPayload {
  locale: "tj" | "ru";
  title: string;
  previewBody: string;
  ctaLabel: string;
  authorizedPath: string;
  redacted: true;
}

const OP_KEY_RE = /^[A-Za-z0-9_.:-]{16,128}$/;
const ALLOWED_ROUTE_PREFIXES = [
  "/orders/",
  "/checkout/",
  "/products/",
  "/returns/",
  "/support/",
  "/inbox",
] as const;

const randomId = (prefix: string) => `${prefix}${randomHex(12)}`;

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function categoryForEventType(
  eventType: CustomerNotificationEventType,
): InboxCategory {
  return eventType === "offer.available" ? "offers" : "orders";
}

export function isAllowedNotificationRoute(route: string): boolean {
  if (!route.startsWith("/") || route.startsWith("//")) return false;
  if (route.includes("..") || route.includes("\\") || /\s/.test(route)) return false;
  return ALLOWED_ROUTE_PREFIXES.some(
    (prefix) => route === prefix || route.startsWith(prefix),
  );
}

export function defaultCopyForEvent(
  eventType: CustomerNotificationEventType,
  resourceId: string,
): LocalizedNotificationCopy {
  switch (eventType) {
    case "quote.ready":
      return {
        titleTj: "Нархи дархост омода аст",
        bodyTj: `Пешниҳоди тасдиқшуда барои ${resourceId} омода шуд. Барои баррасӣ ва идома кушоед.`,
        titleRu: "Предложение по запросу готово",
        bodyRu: `Подтверждённая цена для ${resourceId} готова. Откройте для проверки и оформления.`,
      };
    case "funds.confirmed":
      return {
        titleTj: "Пардохт тасдиқ шуд",
        bodyTj: `Воридшавии маблағ барои ${resourceId} тасдиқ гардид.`,
        titleRu: "Оплата подтверждена",
        bodyRu: `Поступление оплаты по заказу ${resourceId} подтверждено.`,
      };
    case "order.purchased":
      return {
        titleTj: "Мол харидорӣ шуд",
        bodyTj: `Хариди расмии мол барои ${resourceId} анҷом ёфт.`,
        titleRu: "Товар выкуплен",
        bodyRu: `Официальный выкуп товара по заказу ${resourceId} выполнен.`,
      };
    case "order.dispatched":
      return {
        titleTj: "Фармоиш фиристода шуд",
        bodyTj: `Фармоиши ${resourceId} ба интиқол супорида шуд.`,
        titleRu: "Заказ отправлен",
        bodyRu: `Заказ ${resourceId} передан в доставку.`,
      };
    case "order.delayed":
      return {
        titleTj: "Навсозии мӯҳлати интиқол",
        bodyTj: `Оид ба фармоиши ${resourceId} навсозии мӯҳлат ворид шуд. Тафсилотро дар сайт бинед.`,
        titleRu: "Обновление срока доставки",
        bodyRu: `По заказу ${resourceId} поступило обновление срока. Подробности на сайте.`,
      };
    case "order.ready_for_pickup":
      return {
        titleTj: "Фармоиш барои гирифтан омода аст",
        bodyTj: `Фармоиши ${resourceId} дар нуқтаи супориш омода аст.`,
        titleRu: "Заказ готов к получению",
        bodyRu: `Заказ ${resourceId} готов к выдаче в пункте получения.`,
      };
    case "refund.completed":
      return {
        titleTj: "Баргардонидани маблағ анҷом ёфт",
        bodyTj: `Интиқоли баргардонидани маблағ барои ${resourceId} тасдиқ шуд.`,
        titleRu: "Возврат средств завершён",
        bodyRu: `Перевод возврата средств по обращению ${resourceId} подтверждён.`,
      };
    case "offer.available":
      return {
        titleTj: "Пешниҳоди нав дастрас шуд",
        bodyTj: `Моли интихобшуда (${resourceId}) ҳоло дастрас аст.`,
        titleRu: "Доступно новое предложение",
        bodyRu: `Выбранный товар (${resourceId}) снова доступен.`,
      };
  }
}

/**
 * Emits a committed logical notification event through ONE outbox:
 * - Creates at most one authoritative website Inbox entry (C14.4) with read_at = NULL.
 * - Plans at most one external dispatch delivery (B01.2 Telegram or Web Push)
 *   only when the customer has a verified active channel and consent.
 * - Re-running with the same (operationKey, eventType) is strictly idempotent.
 */
export async function emitCommittedCustomerNotification(
  db: D1Database,
  input: EmitCustomerNotificationInput,
  now: Date = new Date(),
): Promise<EmitCustomerNotificationResult> {
  if (!OP_KEY_RE.test(input.operationKey)) {
    return {
      ok: false,
      errorCode: "invalid_operation_key",
      outboxEventId: null,
      inboxNotificationId: null,
      inboxCreated: false,
      externalDispatchId: null,
      externalChannel: null,
      externalPlanned: false,
    };
  }

  if (!isAllowedNotificationRoute(input.targetRoute)) {
    return {
      ok: false,
      errorCode: "unsafe_target_route",
      outboxEventId: null,
      inboxNotificationId: null,
      inboxCreated: false,
      externalDispatchId: null,
      externalChannel: null,
      externalPlanned: false,
    };
  }

  const customer = await db
    .prepare("SELECT id, status FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{ id: string; status: "active" | "restricted" | "deleted" }>();

  if (customer === null) {
    return {
      ok: false,
      errorCode: "customer_not_found",
      outboxEventId: null,
      inboxNotificationId: null,
      inboxCreated: false,
      externalDispatchId: null,
      externalChannel: null,
      externalPlanned: false,
    };
  }

  if (customer.status === "deleted") {
    return {
      ok: false,
      errorCode: "customer_deleted",
      outboxEventId: null,
      inboxNotificationId: null,
      inboxCreated: false,
      externalDispatchId: null,
      externalChannel: null,
      externalPlanned: false,
    };
  }

  const category = categoryForEventType(input.eventType);
  if (category === "offers" && customer.status === "restricted") {
    return {
      ok: false,
      errorCode: "promotional_blocked_for_restricted",
      outboxEventId: null,
      inboxNotificationId: null,
      inboxCreated: false,
      externalDispatchId: null,
      externalChannel: null,
      externalPlanned: false,
    };
  }

  const nowIso = now.toISOString();
  const baseCopy = defaultCopyForEvent(input.eventType, input.resourceId);
  const copy: LocalizedNotificationCopy = {
    titleTj: input.copy?.titleTj ?? baseCopy.titleTj,
    bodyTj: input.copy?.bodyTj ?? baseCopy.bodyTj,
    titleRu: input.copy?.titleRu ?? baseCopy.titleRu,
    bodyRu: input.copy?.bodyRu ?? baseCopy.bodyRu,
  };

  // Redacted event payload: carries opaque IDs and authorized route only (no secrets/PII).
  const payload = JSON.stringify({
    customer_id: input.customerId,
    category,
    resource_type: input.resourceType,
    resource_id: input.resourceId,
    target_route: input.targetRoute,
  });
  const payloadHash = await sha256Hex(
    `${input.operationKey}|${input.eventType}|${payload}`,
  );

  // 1. Ensure canonical operation_journal + outbox_events row exists once.
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO operation_journal (
           operation_key, actor, action, payload_hash,
           resource_type, resource_id, expected_revision, result_revision, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`,
      )
      .bind(
        input.operationKey,
        input.actor,
        input.eventType,
        payloadHash,
        input.resourceType,
        input.resourceId,
        nowIso,
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO outbox_events (
           operation_key, event_type, resource_type, resource_id, payload, created_at
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        input.operationKey,
        input.eventType,
        input.resourceType,
        input.resourceId,
        payload,
        nowIso,
      ),
  ]);

  const eventRow = await db
    .prepare(
      `SELECT id, payload, planned_at FROM outbox_events
       WHERE operation_key = ? AND event_type = ?`,
    )
    .bind(input.operationKey, input.eventType)
    .first<{ id: number; payload: string; planned_at: string | null }>();

  if (eventRow === null) {
    throw new Error("failed to materialize outbox_events row");
  }

  if (eventRow.payload !== payload) {
    return { ok: false, errorCode: "operation_conflict", outboxEventId: null, inboxNotificationId: null,
      inboxCreated: false, externalDispatchId: null, externalChannel: null, externalPlanned: false };
  }
  const eventKey = `${input.operationKey}:${input.eventType}`;
  const candidateInboxId = randomId("inb_");

  // 2. Materialize authoritative website Inbox entry (at most one per logical event).
  const inboxInsert = await db
    .prepare(
      `INSERT OR IGNORE INTO customer_inbox_notifications (
         id, customer_id, outbox_event_id, event_key, event_type, category,
         title_tj, body_tj, title_ru, body_ru,
         target_route, target_resource_type, target_resource_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      candidateInboxId,
      input.customerId,
      eventRow.id,
      eventKey,
      input.eventType,
      category,
      copy.titleTj,
      copy.bodyTj,
      copy.titleRu,
      copy.bodyRu,
      input.targetRoute,
      input.resourceType,
      input.resourceId,
      nowIso,
    )
    .run();

  const inboxCreated = (inboxInsert.meta.changes ?? 0) === 1;
  const inboxRow = await db
    .prepare(
      `SELECT id FROM customer_inbox_notifications
       WHERE customer_id = ? AND event_key = ?`,
    )
    .bind(input.customerId, eventKey)
    .first<{ id: string }>();

  const inboxNotificationId = inboxRow?.id ?? candidateInboxId;

  // 3. Plan at most one selected external dispatch (Telegram OR Web Push) if
  //    verified channel is ready AND customer consent permits this category.
  const settings = await getCustomerSettings(db, input.customerId);
  const consentAllowed =
    category === "offers"
      ? settings.promotionalNotificationsEnabled
      : settings.orderNotificationsEnabled;

  let externalPlanned = false;

  if (consentAllowed && eventRow.planned_at === null) {
    const readiness = await checkNotificationReadiness(db, input.customerId);
    if (readiness.ready && readiness.activeBinding !== null &&
      (!input.bindingVerifiedBy || readiness.activeBinding.verifiedAt <= input.bindingVerifiedBy)) {
      const boundRecipient = encodeBoundRecipient({
        customerId: input.customerId,
        bindingId: readiness.activeBinding.id,
        bindingRevision: readiness.bindingRevision,
        destinationKey: readiness.activeBinding.destinationKey,
      });
      const deliveryOpKey = `dlk_${(
        await sha256Hex(
          `${eventRow.id}|${boundRecipient}|${readiness.activeBinding.channel}`,
        )
      ).slice(0, 40)}`;
      const candidateDeliveryId = randomId("dl_");

      const deliveryInsert = await db
        .prepare(
          `INSERT OR IGNORE INTO dispatch_deliveries (
             id, event_id, recipient, channel, operation_key,
             next_attempt_at, created_at, updated_at
           ) SELECT ?, ?, ?, ?, ?, ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM outbox_events WHERE id = ? AND planned_at IS NULL)
             AND NOT EXISTS (SELECT 1 FROM dispatch_deliveries WHERE event_id = ?)`,
        )
        .bind(
          candidateDeliveryId,
          eventRow.id,
          boundRecipient,
          readiness.activeBinding.channel,
          deliveryOpKey,
          nowIso,
          nowIso,
          nowIso,
          eventRow.id,
          eventRow.id,
        )
        .run();

      externalPlanned = (deliveryInsert.meta.changes ?? 0) === 1;
    }
  }

  await db
    .prepare(
      `UPDATE outbox_events
       SET planned_at = COALESCE(planned_at, ?)
       WHERE id = ?`,
    )
    .bind(nowIso, eventRow.id)
    .run();

  const existingDelivery = await db.prepare(
    "SELECT id, channel FROM dispatch_deliveries WHERE event_id = ? ORDER BY created_at, id LIMIT 1",
  ).bind(eventRow.id).first<{ id: string; channel: NotificationChannel }>();
  const externalDispatchId = existingDelivery?.id ?? null;
  const externalChannel = existingDelivery?.channel ?? null;

  return {
    ok: true,
    errorCode: null,
    outboxEventId: eventRow.id,
    inboxNotificationId,
    inboxCreated,
    externalDispatchId,
    externalChannel,
    externalPlanned,
  };
}

/**
 * Authoritative unread bell count derived strictly from confirmed Inbox read
 * state (never inferred from Telegram or Web Push delivery).
 */
export async function getUnreadBellCount(
  db: D1Database,
  customerId: string,
  category?: InboxCategory,
): Promise<number> {
  const statement = db.prepare(
    `SELECT COUNT(*) AS n
     FROM customer_inbox_notifications
     WHERE customer_id = ? AND read_at IS NULL${category === undefined ? "" : " AND category = ?"}`,
  );
  const row = await (category === undefined ? statement.bind(customerId) : statement.bind(customerId, category))
    .first<{ n: number }>();

  return row?.n ?? 0;
}

export async function listInboxNotifications(
  db: D1Database,
  input: {
    customerId: string;
    filter?: InboxFilter;
    limit?: number;
    countCategory?: InboxCategory;
  },
): Promise<{
  items: InboxNotificationItem[];
  unreadCount: number;
}> {
  const filter = input.filter ?? "all";
  const limit = Math.max(1, Math.min(100, input.limit ?? 50));

  const categoryClause = filter === "all" ? "" : "AND n.category = ?";
  const bindings: unknown[] =
    filter === "all"
      ? [input.customerId, limit]
      : [input.customerId, filter, limit];

  const rows = await db
    .prepare(
      `SELECT n.id, n.customer_id, n.outbox_event_id, n.event_key, n.event_type,
              n.category, n.title_tj, n.body_tj, n.title_ru, n.body_ru,
              n.target_route, n.target_resource_type, n.target_resource_id,
              n.read_at, n.created_at,
              d.state AS delivery_state, d.channel AS delivery_channel
       FROM customer_inbox_notifications n
       LEFT JOIN dispatch_deliveries d ON d.event_id = n.outbox_event_id
       WHERE n.customer_id = ? ${categoryClause}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<{
      id: string;
      customer_id: string;
      outbox_event_id: number | null;
      event_key: string;
      event_type: string;
      category: InboxCategory;
      title_tj: string;
      body_tj: string;
      title_ru: string;
      body_ru: string;
      target_route: string;
      target_resource_type: string;
      target_resource_id: string;
      read_at: string | null;
      created_at: string;
      delivery_state: Exclude<ExternalDeliveryState, "INBOX_ONLY"> | null;
      delivery_channel: NotificationChannel | null;
    }>();

  const unreadCount = await getUnreadBellCount(db, input.customerId, input.countCategory);

  return {
    unreadCount,
    items: rows.results.map((r) => ({
      id: r.id,
      customerId: r.customer_id,
      outboxEventId: r.outbox_event_id,
      eventKey: r.event_key,
      eventType: r.event_type,
      category: r.category,
      titleTj: r.title_tj,
      bodyTj: r.body_tj,
      titleRu: r.title_ru,
      bodyRu: r.body_ru,
      targetRoute: r.target_route,
      targetResourceType: r.target_resource_type,
      targetResourceId: r.target_resource_id,
      readAt: r.read_at,
      unread: r.read_at === null,
      createdAt: r.created_at,
      externalDeliveryState: r.delivery_state ?? "INBOX_ONLY",
      externalChannel: r.delivery_channel,
    })),
  };
}

export async function markInboxNotificationRead(
  db: D1Database,
  input: { customerId: string; notificationId: string },
  now: Date = new Date(),
): Promise<{ ok: boolean; updated: boolean; unreadCount: number }> {
  const res = await db
    .prepare(
      `UPDATE customer_inbox_notifications
       SET read_at = COALESCE(read_at, ?)
       WHERE id = ? AND customer_id = ?`,
    )
    .bind(now.toISOString(), input.notificationId, input.customerId)
    .run();

  const updated = (res.meta.changes ?? 0) > 0;
  const unreadCount = await getUnreadBellCount(db, input.customerId);
  return { ok: true, updated, unreadCount };
}

export async function markAllInboxNotificationsRead(
  db: D1Database,
  input: { customerId: string; filter?: InboxFilter },
  now: Date = new Date(),
): Promise<{ ok: boolean; markedCount: number; unreadCount: number }> {
  const filter = input.filter ?? "all";
  const nowIso = now.toISOString();

  const res =
    filter === "all"
      ? await db
          .prepare(
            `UPDATE customer_inbox_notifications
             SET read_at = ?
             WHERE customer_id = ? AND read_at IS NULL`,
          )
          .bind(nowIso, input.customerId)
          .run()
      : await db
          .prepare(
            `UPDATE customer_inbox_notifications
             SET read_at = ?
             WHERE customer_id = ? AND category = ? AND read_at IS NULL`,
          )
          .bind(nowIso, input.customerId, filter)
          .run();

  const unreadCount = await getUnreadBellCount(db, input.customerId);
  return {
    ok: true,
    markedCount: res.meta.changes ?? 0,
    unreadCount,
  };
}

/**
 * Protects destinations on notification open:
 * - Verifies notification ownership (prevents cross-account disclosure).
 * - Re-validates the route against the first-party allowlist.
 * - Falls back safely to /orders or / when the target record no longer exists.
 */
export async function resolveInboxNotificationTarget(
  db: D1Database,
  input: {
    customerId: string;
    notificationId: string;
    verifyTargetExists?: (resourceType: string, resourceId: string) => Promise<boolean> | boolean;
  },
): Promise<OpenInboxDestinationResult> {
  const row = await db
    .prepare(
      `SELECT id, customer_id, category, target_route, target_resource_type, target_resource_id
       FROM customer_inbox_notifications
       WHERE id = ?`,
    )
    .bind(input.notificationId)
    .first<{
      id: string;
      customer_id: string;
      category: InboxCategory;
      target_route: string;
      target_resource_type: string;
      target_resource_id: string;
    }>();

  if (row === null) {
    return {
      ok: false,
      errorCode: "not_found",
      notificationId: input.notificationId,
      targetRoute: null,
      recovered: false,
      recoveryReason: null,
    };
  }

  if (row.customer_id !== input.customerId) {
    return {
      ok: false,
      errorCode: "forbidden",
      notificationId: input.notificationId,
      targetRoute: null,
      recovered: false,
      recoveryReason: null,
    };
  }

  const fallbackRoute = row.category === "orders" ? "/orders" : "/";

  if (!isAllowedNotificationRoute(row.target_route)) {
    return {
      ok: true,
      errorCode: null,
      notificationId: row.id,
      targetRoute: fallbackRoute,
      recovered: true,
      recoveryReason: "unsafe_route",
    };
  }

  if (input.verifyTargetExists) {
    const exists = await input.verifyTargetExists(
      row.target_resource_type,
      row.target_resource_id,
    );
    if (!exists) {
      return {
        ok: true,
        errorCode: null,
        notificationId: row.id,
        targetRoute: fallbackRoute,
        recovered: true,
        recoveryReason: "missing_target",
      };
    }
  }

  return {
    ok: true,
    errorCode: null,
    notificationId: row.id,
    targetRoute: row.target_route,
    recovered: false,
    recoveryReason: null,
  };
}

/**
 * Builds a redacted, localized B01.2 Telegram bot notification payload from a
 * committed notification event. Never includes secrets, tokens, or raw PII.
 */
export function buildB012BotNotificationPayload(input: {
  locale: "tj" | "ru";
  eventType: CustomerNotificationEventType;
  resourceId: string;
  targetRoute: string;
}): B012BotNotificationPayload {
  const copy = defaultCopyForEvent(input.eventType, input.resourceId);
  const safePath = isAllowedNotificationRoute(input.targetRoute)
    ? input.targetRoute
    : "/inbox";

  if (input.locale === "ru") {
    return {
      locale: "ru",
      title: copy.titleRu,
      previewBody: copy.bodyRu,
      ctaLabel: "Открыть в магазине",
      authorizedPath: safePath,
      redacted: true,
    };
  }

  return {
    locale: "tj",
    title: copy.titleTj,
    previewBody: copy.bodyTj,
    ctaLabel: "Дар мағоза кушодан",
    authorizedPath: safePath,
    redacted: true,
  };
}
