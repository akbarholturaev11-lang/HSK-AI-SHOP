// Step 2.3: v1 response and error envelope plus the public health read.
// PLAN S13.02a (versioned unified API) and S02.04 (stable routes, private access).
import { z } from "zod";

export const API_VERSION = "v1" as const;

// Typed error codes. Add a code only together with its contract test.
export const errorCodeSchema = z.enum([
  "method_not_allowed",
  "not_found",
  "unauthorized",
  "forbidden",
  "invalid_request",
  "revision_conflict",
  "internal_error",
  // Step 3.2.
  "operation_key_reused",
  "paused",
  "step_up_required",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

// Error envelope. `strict` rejects any extra field, so stack traces, binding
// names or secrets cannot leak through an unreviewed property.
export const errorEnvelopeSchema = z
  .object({
    error: z
      .object({
        code: errorCodeSchema,
        // Correlates a client report with a server log line. Never a secret.
        request_id: z.string().min(1).max(64).optional(),
      })
      .strict(),
  })
  .strict();
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

// GET /api/v1/health. A local process check only; provider readiness needs
// separate evidence (design.md, "First local test cases").
export const healthResponseSchema = z.object({ status: z.literal("ok") }).strict();
export type HealthResponse = z.infer<typeof healthResponseSchema>;

// Mutations carry an operation key (idempotency) and the expected revision.
// Reads never need one. Bound to actor, action and payload hash in step 3.4.
export const OPERATION_KEY_HEADER = "Idempotency-Key" as const;
export const operationKeySchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

export const REQUEST_ID_HEADER = "X-Request-Id" as const;

export function errorBody(code: ErrorCode, requestId?: string): ErrorEnvelope {
  return requestId === undefined
    ? { error: { code } }
    : { error: { code, request_id: requestId } };
}

// Step 3.2. Owner pause controls (PLAN S11.06a, A01.2). new_orders stops new
// customer commitments; automation stops agent and service writes. Paid
// orders, support, refunds and important notices continue in both.
export const pauseScopeSchema = z.enum(["new_orders", "automation"]);
export type PauseScope = z.infer<typeof pauseScopeSchema>;

export const pauseStateSchema = z
  .object({
    scope: pauseScopeSchema,
    active: z.boolean(),
    revision: z.number().int().min(1),
    reason: z.string().max(200).nullable(),
    changed_at: z.string().nullable(),
  })
  .strict();
export type PauseState = z.infer<typeof pauseStateSchema>;

export const setPauseRequestSchema = z
  .object({
    active: z.boolean(),
    expected_revision: z.number().int().min(1),
    reason: z.string().trim().min(1).max(200).optional(),
  })
  .strict();
export type SetPauseRequest = z.infer<typeof setPauseRequestSchema>;

// Owner sessions list (A01.2 access): never the token or its digest.
export const ownerSessionSchema = z
  .object({
    id: z.string(),
    issued_at: z.string(),
    expires_at: z.string(),
    current: z.boolean(),
  })
  .strict();
export type OwnerSession = z.infer<typeof ownerSessionSchema>;
