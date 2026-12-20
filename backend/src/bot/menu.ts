// Step 8.4. B01.1 Transactional Shop bot localized /start menu, callback
// ownership/expiry/replay guards, webhook update deduplication, public FAQ,
// and owner-scoped web fallback support cases (PLAN S04.01k, S05.02a).
import { hashNotificationDestination } from "../notifications/channels";
import { isAllowedNotificationRoute } from "../notifications/events";

export type BotLocale = "tj" | "ru";
export type BotCallbackAction =
  | "open_order"
  | "open_support"
  | "open_settings"
  | "open_inbox";

export interface BotMenuButton {
  id: "open_store" | "my_orders" | "order_product" | "support" | "settings";
  label: string;
  route: string;
  url: string;
}

export interface B011StartMenu {
  locale: BotLocale;
  greeting: string;
  buttons: BotMenuButton[];
  /** Bot routes to shared web workflows; never duplicates catalog/cart/checkout. */
  duplicatesCatalogOrCheckout: false;
}

export interface PublicFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface IssueBotCallbackInput {
  customerId: string;
  action: BotCallbackAction;
  targetRoute: string;
  resourceId?: string | null;
  ttlSeconds?: number;
}

export interface IssuedBotCallback {
  ok: boolean;
  token: string | null;
  expiresAt: string | null;
  errorCode: null | "customer_not_found" | "customer_deleted" | "unsafe_target_route";
}

export interface HandleBotCallbackInput {
  updateId: string;
  /** Verified Telegram private chat ID of the caller clicking the keyboard. */
  telegramChatId: string;
  /** Optional verified Telegram user subject from webhook sender. */
  telegramUserSub?: string | null;
  callbackToken: string;
}

export interface HandleBotCallbackResult {
  ok: boolean;
  duplicate: boolean;
  outcome:
    | "authorized"
    | "duplicate_ignored"
    | "invalid_token"
    | "expired_retry_web"
    | "replayed_token"
    | "owner_mismatch_denied";
  /** Authorized web destination; falls back safely to /support on denial/expiry. */
  destinationRoute: string;
  /** Strictly null on any denied/expired/duplicate callback (zero order leaks). */
  disclosedResourceId: string | null;
  /** Webhook callbacks NEVER create a support case or payment. */
  mutatedCaseOrPayment: false;
}

export interface CreateWebSupportCaseInput {
  customerId: string;
  operationKey: string;
  orderRef?: string | null;
  channel?: "web" | "telegram";
  subject: string;
  message: string;
}

export interface SupportCaseRecord {
  id: string;
  customerId: string;
  orderRef: string | null;
  channel: "web" | "telegram";
  subject: string;
  message: string;
  status: "open" | "in_progress" | "resolved";
  excludeFromPublicAnalytics: true;
  createdAt: string;
}

export interface CreateWebSupportCaseResult {
  ok: boolean;
  created: boolean;
  supportCase: SupportCaseRecord | null;
  errorCode:
    | null
    | "customer_not_found"
    | "customer_deleted"
    | "invalid_input";
}

const DEFAULT_CALLBACK_TTL_SECONDS = 900; // 15 minutes

function randomToken(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Builds the localized B01.1 /start menu routing strictly to shared web
 * workflows: Open store, My Orders, Order a product, Support, Settings.
 */
export function buildB011StartMenu(
  locale: BotLocale,
  shopOrigin: string,
): B011StartMenu {
  const origin = shopOrigin.replace(/\/+$/, "");

  if (locale === "ru") {
    return {
      locale: "ru",
      greeting:
        "Добро пожаловать в HSK AI Shop! Выберите нужный раздел — все заказы и настройки синхронизируются с сайтом.",
      buttons: [
        { id: "open_store", label: "Открыть магазин", route: "/", url: `${origin}/ru` },
        { id: "my_orders", label: "Мои заказы", route: "/orders", url: `${origin}/ru/orders` },
        { id: "order_product", label: "Заказать товар", route: "/order", url: `${origin}/ru/order` },
        { id: "support", label: "Поддержка", route: "/support", url: `${origin}/ru/support` },
        { id: "settings", label: "Настройки", route: "/settings", url: `${origin}/ru/settings` },
      ],
      duplicatesCatalogOrCheckout: false,
    };
  }

  return {
    locale: "tj",
    greeting:
      "Хуш омадед ба HSK AI Shop! Бахши лозимаро интихоб кунед — ҳамаи фармоишҳо ва танзимот бо сайт ҳамоҳанг мешаванд.",
    buttons: [
      { id: "open_store", label: "Мағозаро кушодан", route: "/", url: `${origin}/` },
      { id: "my_orders", label: "Фармоишҳои ман", route: "/orders", url: `${origin}/orders` },
      { id: "order_product", label: "Фармоиши мол", route: "/order", url: `${origin}/order` },
      { id: "support", label: "Дастгирӣ", route: "/support", url: `${origin}/support` },
      { id: "settings", label: "Танзимот", route: "/settings", url: `${origin}/settings` },
    ],
    duplicatesCatalogOrCheckout: false,
  };
}

/**
 * Public localized FAQ accessible to both guests and authenticated customers.
 */
export function getPublicSupportFaq(locale: BotLocale): PublicFaqItem[] {
  if (locale === "ru") {
    return [
      {
        id: "faq_delivery",
        question: "Как работает доставка из Китая в Таджикистан?",
        answer:
          "Товары из каталога в наличии оформляются через LakLak, а заказы из Китая доставляются в выбранный пункт выдачи с подтверждённой ценой в сомони (TJS).",
      },
      {
        id: "faq_payment",
        question: "Как подтверждается оплата заказа?",
        answer:
          "После выбора условий на сайте вы загружаете чек в личном кабинете. Оплата засчитывается только после проверки фактического поступления средств.",
      },
      {
        id: "faq_no_telegram",
        question: "Можно ли обратиться в поддержку без Telegram?",
        answer:
          "Да. Авторизованные покупатели могут открыть обращение прямо на сайте и отслеживать статус в разделе «Входящие».",
      },
    ];
  }

  return [
    {
      id: "faq_delivery",
      question: "Интиқол аз Чин ба Тоҷикистон чӣ гуна анҷом мешавад?",
      answer:
        "Молҳои мавҷуда тавассути LakLak дастрасанд, фармоишҳо аз Чин бошанд бо нархи тасдиқшуда бо сомонӣ (TJS) ба нуқтаи интихобшуда расонида мешаванд.",
    },
    {
      id: "faq_payment",
      question: "Пардохти фармоиш чӣ тавр тасдиқ мешавад?",
      answer:
        "Пас аз тасдиқи шартҳо дар сайт шумо расидро дар кабинети шахсӣ бор мекунед. Пардохт танҳо пас аз тасдиқи воридшавии воқеии маблағ ба ҳисоб гирифта мешавад.",
    },
    {
      id: "faq_no_telegram",
      question: "Оё бе Telegram ба дастгирӣ муроҷиат кардан мумкин аст?",
      answer:
        "Бале. Харидорони воридшуда метавонанд мустақиман дар сайт муроҷиат сабт кунанд ва ҳолатро дар паёмдони сайт (Inbox) пайгирӣ намоянд.",
    },
  ];
}

/**
 * Records an incoming Telegram webhook update ID once. Returns true if this
 * update_id was already processed (duplicate webhook must be a strict no-op).
 */
export async function recordWebhookUpdateOnce(
  db: D1Database,
  input: { updateId: string; kind: "start" | "callback" | "message" },
  now: Date = new Date(),
): Promise<{ accepted: boolean; duplicate: boolean }> {
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO bot_webhook_updates (update_id, kind, received_at)
       VALUES (?, ?, ?)`,
    )
    .bind(input.updateId, input.kind, now.toISOString())
    .run();

  const accepted = (res.meta.changes ?? 0) === 1;
  return { accepted, duplicate: !accepted };
}

/**
 * Issues a short-lived opaque callback token bound to a specific verified
 * customer_id and revocation epoch so forwarded or stale keyboards cannot leak
 * private orders.
 */
export async function issueOwnerScopedBotCallback(
  db: D1Database,
  input: IssueBotCallbackInput,
  now: Date = new Date(),
): Promise<IssuedBotCallback> {
  if (!isAllowedNotificationRoute(input.targetRoute) && input.targetRoute !== "/support" && input.targetRoute !== "/settings" && input.targetRoute !== "/orders") {
    return { ok: false, token: null, expiresAt: null, errorCode: "unsafe_target_route" };
  }

  const customer = await db
    .prepare("SELECT id, status, min_revocation_epoch FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{
      id: string;
      status: "active" | "restricted" | "deleted";
      min_revocation_epoch: number;
    }>();

  if (customer === null) {
    return { ok: false, token: null, expiresAt: null, errorCode: "customer_not_found" };
  }
  if (customer.status === "deleted") {
    return { ok: false, token: null, expiresAt: null, errorCode: "customer_deleted" };
  }

  const ttl = Math.max(60, Math.min(3600, input.ttlSeconds ?? DEFAULT_CALLBACK_TTL_SECONDS));
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttl * 1000).toISOString();
  const token = randomToken("cbk_");

  await db
    .prepare(
      `INSERT INTO bot_callback_tokens (
         token, owner_customer_id, action, target_route, resource_id,
         owner_revocation_epoch, expires_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      token,
      input.customerId,
      input.action,
      input.targetRoute,
      input.resourceId ?? null,
      customer.min_revocation_epoch,
      expiresAt,
      nowIso,
    )
    .run();

  return { ok: true, token, expiresAt, errorCode: null };
}

/**
 * Resolves which customer currently owns the caller's verified Telegram chat
 * (via active notification binding) or verified Telegram login identity.
 */
async function resolveVerifiedTelegramCallerCustomerId(
  db: D1Database,
  telegramChatId: string,
  telegramUserSub?: string | null,
): Promise<string | null> {
  const [destKey, legacyKey] = await Promise.all([
    hashNotificationDestination("telegram", telegramChatId),
    hashNotificationDestination("telegram", `chat:${telegramChatId}`),
  ]);
  const binding = await db
    .prepare(
      `SELECT customer_id
       FROM customer_notification_bindings
       WHERE channel = 'telegram' AND destination_key IN (?, ?) AND status = 'active'
       ORDER BY destination_key = ? DESC`,
    )
    .bind(destKey, legacyKey, destKey)
    .first<{ customer_id: string }>();

  if (binding !== null) return binding.customer_id;

  if (telegramUserSub) {
    const identity = await db
      .prepare(
        `SELECT customer_id
         FROM customer_identities
         WHERE kind = 'verified_telegram' AND subject = ? AND status = 'active'`,
      )
      .bind(telegramUserSub)
      .first<{ customer_id: string }>();
    if (identity !== null) return identity.customer_id;
  }

  return null;
}

/**
 * Handles an incoming Telegram inline-keyboard callback update:
 * - Deduplicates update_id (duplicate webhook creates zero cases/payments).
 * - Checks token existence, expiry, single-use replay, current customer
 *   revocation epoch, and exact current Telegram owner match.
 * - Opening an old or forwarded keyboard as another owner NEVER leaks any
 *   order ID or private details and routes safely to /support.
 */
export async function handleBotCallbackUpdate(
  db: D1Database,
  input: HandleBotCallbackInput,
  now: Date = new Date(),
): Promise<HandleBotCallbackResult> {
  const dedupe = await recordWebhookUpdateOnce(
    db,
    { updateId: input.updateId, kind: "callback" },
    now,
  );
  if (dedupe.duplicate) {
    return {
      ok: true,
      duplicate: true,
      outcome: "duplicate_ignored",
      destinationRoute: "/support",
      disclosedResourceId: null,
      mutatedCaseOrPayment: false,
    };
  }

  const row = await db
    .prepare(
      `SELECT t.token, t.owner_customer_id, t.action, t.target_route, t.resource_id,
              t.owner_revocation_epoch, t.expires_at, t.consumed_at,
              c.status AS customer_status, c.min_revocation_epoch AS current_epoch
       FROM bot_callback_tokens t
       JOIN customers c ON c.id = t.owner_customer_id
       WHERE t.token = ?`,
    )
    .bind(input.callbackToken)
    .first<{
      token: string;
      owner_customer_id: string;
      action: BotCallbackAction;
      target_route: string;
      resource_id: string | null;
      owner_revocation_epoch: number;
      expires_at: string;
      consumed_at: string | null;
      customer_status: "active" | "restricted" | "deleted";
      current_epoch: number;
    }>();

  if (row === null || row.customer_status === "deleted") {
    return {
      ok: false,
      duplicate: false,
      outcome: "invalid_token",
      destinationRoute: "/support",
      disclosedResourceId: null,
      mutatedCaseOrPayment: false,
    };
  }

  if (row.consumed_at !== null) {
    return {
      ok: false,
      duplicate: false,
      outcome: "replayed_token",
      destinationRoute: "/support",
      disclosedResourceId: null,
      mutatedCaseOrPayment: false,
    };
  }

  const nowIso = now.toISOString();
  if (row.expires_at <= nowIso) {
    return {
      ok: false,
      duplicate: false,
      outcome: "expired_retry_web",
      destinationRoute: row.action === "open_order" ? "/orders" : "/support",
      disclosedResourceId: null,
      mutatedCaseOrPayment: false,
    };
  }

  // Verify caller ownership & revocation epoch BEFORE disclosing any target route or resource.
  const callerCustomerId = await resolveVerifiedTelegramCallerCustomerId(
    db,
    input.telegramChatId,
    input.telegramUserSub,
  );

  if (
    callerCustomerId === null ||
    callerCustomerId !== row.owner_customer_id ||
    row.current_epoch > row.owner_revocation_epoch
  ) {
    return {
      ok: false,
      duplicate: false,
      outcome: "owner_mismatch_denied",
      destinationRoute: "/support",
      disclosedResourceId: null,
      mutatedCaseOrPayment: false,
    };
  }

  // Consume token atomically so it cannot be replayed.
  const consume = await db
    .prepare(
      `UPDATE bot_callback_tokens
       SET consumed_at = ?
       WHERE token = ? AND consumed_at IS NULL`,
    )
    .bind(nowIso, row.token)
    .run();

  if ((consume.meta.changes ?? 0) !== 1) {
    return {
      ok: false,
      duplicate: false,
      outcome: "replayed_token",
      destinationRoute: "/support",
      disclosedResourceId: null,
      mutatedCaseOrPayment: false,
    };
  }

  return {
    ok: true,
    duplicate: false,
    outcome: "authorized",
    destinationRoute: row.target_route,
    disclosedResourceId: row.resource_id,
    mutatedCaseOrPayment: false,
  };
}

/**
 * Registers an owner-scoped web (or fallback) support case so an authenticated
 * customer without Telegram—or when Telegram chat fails—retains full support
 * case access. Idempotent per (customerId, operationKey).
 */
export async function createWebSupportCase(
  db: D1Database,
  input: CreateWebSupportCaseInput,
  now: Date = new Date(),
): Promise<CreateWebSupportCaseResult> {
  const subject = input.subject.trim();
  const message = input.message.trim();
  if (
    input.operationKey.trim().length < 8 ||
    subject.length < 2 ||
    message.length < 2
  ) {
    return { ok: false, created: false, supportCase: null, errorCode: "invalid_input" };
  }

  const customer = await db
    .prepare("SELECT id, status FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{ id: string; status: "active" | "restricted" | "deleted" }>();

  if (customer === null) {
    return { ok: false, created: false, supportCase: null, errorCode: "customer_not_found" };
  }
  if (customer.status === "deleted") {
    return { ok: false, created: false, supportCase: null, errorCode: "customer_deleted" };
  }

  const nowIso = now.toISOString();
  const candidateId = randomToken("sup_");
  const channel = input.channel ?? "web";

  const ins = await db
    .prepare(
      `INSERT OR IGNORE INTO support_cases (
         id, customer_id, operation_key, order_ref, channel,
         subject, message, status, exclude_from_public_analytics,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', 1, ?, ?)`,
    )
    .bind(
      candidateId,
      input.customerId,
      input.operationKey.trim(),
      input.orderRef ?? null,
      channel,
      subject,
      message,
      nowIso,
      nowIso,
    )
    .run();

  const created = (ins.meta.changes ?? 0) === 1;
  const row = await db
    .prepare(
      `SELECT id, customer_id, order_ref, channel, subject, message, status, created_at
       FROM support_cases
       WHERE customer_id = ? AND operation_key = ?`,
    )
    .bind(input.customerId, input.operationKey.trim())
    .first<{
      id: string;
      customer_id: string;
      order_ref: string | null;
      channel: "web" | "telegram";
      subject: string;
      message: string;
      status: "open" | "in_progress" | "resolved";
      created_at: string;
    }>();

  if (row === null) {
    throw new Error("failed to load support case");
  }

  return {
    ok: true,
    created,
    errorCode: null,
    supportCase: {
      id: row.id,
      customerId: row.customer_id,
      orderRef: row.order_ref,
      channel: row.channel,
      subject: row.subject,
      message: row.message,
      status: row.status,
      excludeFromPublicAnalytics: true,
      createdAt: row.created_at,
    },
  };
}

export async function listCustomerSupportCases(
  db: D1Database,
  customerId: string,
): Promise<SupportCaseRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, customer_id, order_ref, channel, subject, message, status, created_at
       FROM support_cases
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .bind(customerId)
    .all<{
      id: string;
      customer_id: string;
      order_ref: string | null;
      channel: "web" | "telegram";
      subject: string;
      message: string;
      status: "open" | "in_progress" | "resolved";
      created_at: string;
    }>();

  return rows.results.map((r) => ({
    id: r.id,
    customerId: r.customer_id,
    orderRef: r.order_ref,
    channel: r.channel,
    subject: r.subject,
    message: r.message,
    status: r.status,
    excludeFromPublicAnalytics: true,
    createdAt: r.created_at,
  }));
}
