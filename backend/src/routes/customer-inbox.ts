// C14.4 · S04.01n / S05.03b. Website read state is independent of provider delivery.
import { Hono } from "hono";
import { z } from "zod";
import { customerInboxFilterSchema, customerInboxSchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { authorize } from "../auth/policy";
import { listInboxNotifications } from "../notifications/events";
import { fail, type AppEnv } from "../http";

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
customerInbox.all("/", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
