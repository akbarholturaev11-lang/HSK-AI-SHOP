// Customer account contract: support cases, saved addresses, settings and the
// account deletion request (PLAN S04.01k–m, S15.03a).
import { z } from "zod";

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional()
  .transform((value) => (value ? value : null));
const revision = z.number().int().min(1);
const customerLocalityIdSchema = z.string().regex(/^loc_[A-Za-z0-9_-]{1,60}$/);

export const supportCaseIdSchema = z.string().regex(/^sup_[A-Za-z0-9_-]{6,60}$/);
export const supportStatusSchema = z.enum(["open", "in_progress", "resolved"]);
export type SupportStatus = z.infer<typeof supportStatusSchema>;
const orderRef = z.string().regex(/^HSK-[A-Z0-9-]{4,28}$/);

export const customerSupportCreateSchema = z.object({
  message: text(2, 2000),
  order_ref: orderRef.optional(),
}).strict();

export const customerSupportCaseSchema = z.object({
  id: supportCaseIdSchema,
  order_ref: z.string().nullable(),
  message: z.string(),
  status: supportStatusSchema,
  reply: z.string().nullable(),
  replied_at: z.string().nullable(),
  created_at: z.string(),
}).strict();
export type CustomerSupportCase = z.infer<typeof customerSupportCaseSchema>;

export const customerSupportListSchema = z.object({
  cases: z.array(customerSupportCaseSchema).max(50),
  has_more: z.boolean(),
}).strict();
export type CustomerSupportList = z.infer<typeof customerSupportListSchema>;

export const ownerSupportCaseSchema = customerSupportCaseSchema.extend({
  revision,
  channel: z.enum(["web", "telegram"]),
  customer_status: z.enum(["active", "restricted", "deleted"]),
}).strict();
export type OwnerSupportCase = z.infer<typeof ownerSupportCaseSchema>;

export const ownerSupportListSchema = z.object({
  cases: z.array(ownerSupportCaseSchema).max(50),
  has_more: z.boolean(),
  open_count: z.number().int().min(0),
}).strict();
export type OwnerSupportList = z.infer<typeof ownerSupportListSchema>;

export const ownerSupportAnswerSchema = z.object({
  expected_revision: revision,
  status: supportStatusSchema,
  reply: text(2, 2000).optional(),
}).strict();
export type OwnerSupportAnswer = z.infer<typeof ownerSupportAnswerSchema>;

export const customerAddressIdSchema = z.string().regex(/^adr_[A-Za-z0-9_-]{6,60}$/);
export const customerPhoneSchema = z.string().trim().max(32)
  .refine((value) => /^\+?[\d\s()-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, "")));
const addressFields = {
  label: text(1, 64),
  recipient_name: text(1, 120),
  contact_phone: customerPhoneSchema,
  locality_id: customerLocalityIdSchema,
  street: optionalText(240),
  delivery_note: optionalText(240),
};
export const customerAddressCreateSchema = z.object(addressFields).strict();
export const customerAddressUpdateSchema = z.object({ ...addressFields, expected_revision: revision }).strict();
export const customerAddressDefaultSchema = z.object({ expected_revision: revision }).strict();

export const customerSettingsUpdateSchema = z.object({
  expected_revision: revision,
  locale: z.enum(["tj", "ru"]).optional(),
  promotional_notifications_enabled: z.boolean().optional(),
}).strict().refine((value) => value.locale !== undefined || value.promotional_notifications_enabled !== undefined);
export type CustomerSettingsUpdate = z.infer<typeof customerSettingsUpdateSchema>;

export const customerDeletionRequestSchema = z.object({ confirmed: z.literal(true) }).strict();
