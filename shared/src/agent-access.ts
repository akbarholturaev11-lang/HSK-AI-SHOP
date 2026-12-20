import { z } from "zod";

export const catalogAgentGrantSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export const catalogAgentCredentialSchema = z.object({
  id: z.uuid(),
  name: catalogAgentGrantSchema.shape.name,
  expires_at: z.iso.datetime(),
}).strict();
export type CatalogAgentGrant = z.infer<typeof catalogAgentGrantSchema>;
export type CatalogAgentCredential = z.infer<typeof catalogAgentCredentialSchema>;
