import { z } from "zod";

export const catalogAgentGrantSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  // How long the client stays connected; the owner approves it with the
  // passkey and can switch the client off at any moment. Absent: 8 hours.
  ttl_days: z.union([z.literal(1), z.literal(30), z.literal(90)]).optional(),
}).strict();
export const catalogAgentCredentialSchema = z.object({
  id: z.uuid(),
  name: catalogAgentGrantSchema.shape.name,
  expires_at: z.iso.datetime(),
}).strict();
export type CatalogAgentGrant = z.infer<typeof catalogAgentGrantSchema>;
export type CatalogAgentCredential = z.infer<typeof catalogAgentCredentialSchema>;
