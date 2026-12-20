import { z } from "zod";

export const customerInboxFilterSchema = z.enum(["all", "orders", "offers"]);
export type CustomerInboxFilter = z.infer<typeof customerInboxFilterSchema>;

export const customerInboxItemSchema = z.object({
  id: z.string().regex(/^inb_[A-Za-z0-9_-]{6,60}$/),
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
