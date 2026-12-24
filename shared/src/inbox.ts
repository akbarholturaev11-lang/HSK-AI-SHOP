import { z } from "zod";

export const customerInboxFilterSchema = z.enum(["all", "orders", "offers"]);
export type CustomerInboxFilter = z.infer<typeof customerInboxFilterSchema>;

export const customerInboxNotificationIdSchema = z.string().regex(/^inb_[A-Za-z0-9_-]{6,60}$/);

export const customerInboxItemSchema = z.object({
  id: customerInboxNotificationIdSchema,
  category: z.enum(["orders", "offers"]),
  title_tj: z.string().min(1).max(160),
  body_tj: z.string().min(1).max(400),
  title_ru: z.string().min(1).max(160),
  body_ru: z.string().min(1).max(400),
  created_at: z.iso.datetime(),
  unread: z.boolean(),
  // Route groups only; private target IDs and stale URLs never leave the Worker.
  destination: z.enum(["/orders", "/"]),
}).strict();

export const customerInboxSchema = z.object({
  items: z.array(customerInboxItemSchema).max(50),
  unread_count: z.number().int().min(0),
  has_more: z.boolean(),
  scope: z.enum(["complete", "orders_only"]),
}).strict();

export type CustomerInbox = z.infer<typeof customerInboxSchema>;

// A specific route is synthesized on open from the already-public order ref;
// arbitrary stored paths, query strings and internal resource IDs never pass.
export const customerInboxDestinationSchema = z.object({
  destination: z.union([
    z.literal("/"), z.literal("/orders"), z.literal("/support"),
    z.custom<`/orders/HSK-${string}`>((value) => typeof value === "string" && /^\/orders\/HSK-[A-Z0-9-]{4,28}(?:\/checkout)?(?![\s\S])/.test(value)),
  ]),
}).strict();
export type CustomerInboxDestination = z.infer<typeof customerInboxDestinationSchema>["destination"];

// "through" is the newest item the buyer actually saw, so a message that
// arrives meanwhile stays unread.
export const customerInboxReadAllSchema = z.object({
  filter: customerInboxFilterSchema.default("all"),
  through: customerInboxNotificationIdSchema,
}).strict();
export const customerInboxReadResultSchema = z.object({ unread_count: z.number().int().min(0) }).strict();
