// C14.4 · S04.01n / S05.03b. Website read state is independent of provider delivery.
import { Hono } from "hono";
import { z } from "zod";
import { customerInboxDestinationSchema, customerInboxFilterSchema, customerInboxNotificationIdSchema, customerInboxReadAllSchema, customerInboxSchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { authorize } from "../auth/policy";
import { listInboxNotifications, markInboxNotificationsRead } from "../notifications/events";
import { fail, jsonBody, type AppEnv } from "../http";

const querySchema = z.object({
  filter: customerInboxFilterSchema.default("all"),
}).strict();

export const customerInbox = new Hono<AppEnv>();

customerInbox.get("/", async (c) => {
  const customer = c.get("principal");
  const approved = authorize(customer, { action: "inbox.read", resource: { type: "inbox", ownerRef: customer.ref } });
  if (!approved.allow) return fail(c, approved.code);

  const queries = c.req.queries();
  if (Object.values(queries).some((values) => values?.length !== 1)) return fail(c, "invalid_request");
  const query = querySchema.safeParse(c.req.query());
  if (!query.success) return fail(c, "invalid_request");

  const access = await canAccessRestrictedService(c.env.SHOP_DB, customer.ref);
  if (!access.allowed) return fail(c, "not_found");
  const restricted = access.minimalRecoveryOnly;
  if (restricted && query.data.filter === "offers") return fail(c, "forbidden");
  const { items, unreadCount } = await listInboxNotifications(c.env.SHOP_DB, {
    customerId: customer.ref,
    filter: restricted ? "orders" : query.data.filter,
    limit: 51,
    ...(restricted ? { countCategory: "orders" as const } : {}),
  });

  const projection = customerInboxSchema.safeParse({
    items: items.slice(0, 50).map((item) => ({
      id: item.id, category: item.category, title_tj: item.titleTj, body_tj: item.bodyTj,
      title_ru: item.titleRu, body_ru: item.bodyRu, created_at: item.createdAt, unread: item.unread,
      destination: item.category === "orders" ? "/orders" : "/",
    })),
    unread_count: unreadCount, has_more: items.length > 50, scope: restricted ? "orders_only" : "complete",
  });
  if (!projection.success) return fail(c, "internal_error");
  return c.json(projection.data, 200);
});
customerInbox.get("/:id/destination", async (c) => {
  const customer = c.get("principal");
  const requested = customerInboxNotificationIdSchema.safeParse(c.req.param("id"));
  if (!requested.success || Object.keys(c.req.queries()).length > 0) return fail(c, "not_found");
  const allowed = authorize(customer, { action: "inbox.read", resource: { type: "inbox", ownerRef: customer.ref } });
  if (!allowed.allow) return fail(c, allowed.code);
  const access = await canAccessRestrictedService(c.env.SHOP_DB, customer.ref);
  if (!access.allowed) return fail(c, "not_found");
  // Match the exact order route written by the canonical notice projector;
  // never forward persisted URLs or let a client choose a target. Both the
  // notification and the current order/item must still belong to this owner.
  const row = await c.env.SHOP_DB.prepare(`
    SELECT n.category, n.event_type, o.order_ref, o.order_status, o.order_kind,
      o.contract_model, i.inquiry_description, i.line_no,
      q.status AS quote_status, q.expires_at, q.quoted_total_tjs_minor, q.currency
    FROM customer_inbox_notifications n
    JOIN customers u ON u.id = n.customer_id AND u.status IN ('active', 'restricted')
    LEFT JOIN orders o ON u.status = 'active' AND n.category = 'orders'
      AND n.target_resource_type = 'order' AND n.target_route = ('/orders/' || n.target_resource_id)
      AND o.order_ref = n.target_resource_id AND o.customer_id = n.customer_id
    LEFT JOIN order_items i ON i.order_id = o.id AND i.customer_id = n.customer_id AND i.line_no = 1
    LEFT JOIN quote_versions q ON n.event_type = 'quote.ready' AND q.order_id = o.id
      AND q.quote_revision = o.active_quote_revision AND q.channel = 'custom_inquiry' AND q.contract_model = 'wakalah_agency'
    WHERE n.id = ? AND n.customer_id = ?
  `).bind(requested.data, customer.ref).first<{
    category: "orders" | "offers"; event_type: string; order_ref: string | null; order_status: string | null;
    order_kind: string | null; contract_model: string | null; inquiry_description: string | null; line_no: number | null;
    quote_status: string | null; expires_at: string | null; quoted_total_tjs_minor: number | null; currency: string | null;
  }>();
  if (!row || (access.minimalRecoveryOnly && row.category !== "orders")) return fail(c, "not_found");
  let destination = row.event_type === "support.answered" ? "/support" : row.category === "orders" ? "/orders" : "/";
  if (!access.minimalRecoveryOnly && row.line_no === 1 && row.order_ref !== null && /^HSK-[A-Z0-9-]{4,28}(?![\s\S])/.test(row.order_ref)) {
    if (row.event_type === "quote.ready") {
      const expiry = row.expires_at === null ? NaN : Date.parse(row.expires_at);
      if (row.order_status === "quote_ready" && row.order_kind === "custom_inquiry" && row.contract_model === "wakalah_agency" &&
          row.inquiry_description !== null && row.quote_status === "issued" && row.currency === "TJS" &&
          Number.isSafeInteger(row.quoted_total_tjs_minor) && (row.quoted_total_tjs_minor ?? 0) > 0 && expiry > Date.now()) {
        destination = `/orders/${row.order_ref}/checkout`;
      }
    } else if (["funds.confirmed", "order.purchased", "order.dispatched", "order.delayed", "order.ready_for_pickup", "refund.completed"].includes(row.event_type) &&
        ["awaiting_payment", "active", "completed", "cancelled", "exception"].includes(row.order_status ?? "")) {
      destination = `/orders/${row.order_ref}`;
    }
  }
  return c.json(customerInboxDestinationSchema.parse({ destination }), 200);
});
// Reading is a one-way mark on the buyer's own rows: repeating it changes
// nothing, so it needs no operation key. A restricted account keeps it.
customerInbox.put("/read", async (c) => {
  const customer = c.get("principal");
  const body = customerInboxReadAllSchema.safeParse(await jsonBody(c, 1024));
  if (!body.success) return fail(c, "invalid_request");
  const access = await canAccessRestrictedService(c.env.SHOP_DB, customer.ref);
  if (!access.allowed) return fail(c, "not_found");
  if (access.minimalRecoveryOnly && body.data.filter === "offers") return fail(c, "forbidden");
  const unread = await markInboxNotificationsRead(c.env.SHOP_DB, { customerId: customer.ref, through: body.data.through,
    filter: access.minimalRecoveryOnly ? "orders" : body.data.filter });
  return unread === null ? fail(c, "not_found") : c.json({ unread_count: unread }, 200, { "Cache-Control": "private, no-store" });
});
customerInbox.put("/:id/read", async (c) => {
  const customer = c.get("principal");
  const id = customerInboxNotificationIdSchema.safeParse(c.req.param("id"));
  if (!id.success || !(await canAccessRestrictedService(c.env.SHOP_DB, customer.ref)).allowed) return fail(c, "not_found");
  const unread = await markInboxNotificationsRead(c.env.SHOP_DB, { customerId: customer.ref, only: id.data });
  return unread === null ? fail(c, "not_found") : c.json({ unread_count: unread }, 200, { "Cache-Control": "private, no-store" });
});
customerInbox.all("/", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
customerInbox.all("/:id/destination", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
