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
  // Step 3.3.
  "payload_too_large",
  "unsupported_media_type",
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

// GET /api/v1/owner/me (A01.2 access): the signed-in operator. Never the
// session token or its digest.
export const ownerMeSchema = z
  .object({
    display_name: z.string().nullable(),
    session_expires_at: z.string(),
  })
  .strict();
export type OwnerMe = z.infer<typeof ownerMeSchema>;

// Step 3.3. Private evidence (receipts, listing captures, delivery proof,
// supplier documents). Bytes are never in a JSON response: a client asks for
// a short-lived, single-use ticket and fetches the content with it.
export const evidenceKindSchema = z.enum([
  "payment_receipt",
  "listing_capture",
  "delivery_proof",
  "supplier_document",
]);
export type EvidenceKind = z.infer<typeof evidenceKindSchema>;

export const evidenceContentTypeSchema = z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
export type EvidenceContentType = z.infer<typeof evidenceContentTypeSchema>;

export const evidenceRecordSchema = z
  .object({
    id: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
    kind: evidenceKindSchema,
    content_type: evidenceContentTypeSchema,
    byte_size: z.number().int().min(1).max(10 * 1024 * 1024),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    created_at: z.string(),
  })
  .strict();
export type EvidenceRecord = z.infer<typeof evidenceRecordSchema>;

export const evidenceTicketSchema = z
  .object({
    token: z.string().regex(/^evt_[A-Za-z0-9_-]{43}$/),
    expires_at: z.string(),
  })
  .strict();
export type EvidenceTicket = z.infer<typeof evidenceTicketSchema>;
