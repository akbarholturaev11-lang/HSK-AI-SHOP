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
  // Step 3.7. Job API (REST and MCP share them).
  "lease_lost",
  "state_conflict",
  "recalculation_required",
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
// A browser's intended inquiry owner is only a write precondition, never a credential.
export const EXPECTED_INQUIRY_OWNER_HEADER = "X-Shop-Expected-Customer" as const;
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
  "custom_reference_photo",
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

// Step 3.7. Agent job API. REST and the Remote MCP adapter validate with the
// same schemas, so a bad request is refused the same way on both.
export const jobIdSchema = z.string().regex(/^job_[A-Za-z0-9_-]{22}$/);
export const jobStateSchema = z.enum(["QUEUED", "RUNNING", "RETRY_WAIT", "BLOCKED", "SUCCEEDED", "FAILED", "CANCELLED"]);
export const jobEffectSchema = z.enum(["NONE", "PENDING", "UNKNOWN", "DONE"]);
const leaseSecondsSchema = z.number().int().min(30).max(3600);
const policyRevisionsSchema = z.record(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), z.number().int().min(0));
const holderFields = {
  generation: z.number().int().min(1),
  expected_revision: z.number().int().min(0),
};

// Without job_id the next job by priority; with it that one job, if it is free.
export const jobClaimRequestSchema = z.object({ job_id: jobIdSchema.optional(), lease_seconds: leaseSecondsSchema.optional() }).strict();
export const jobListViewSchema = z.enum(["ready", "open", "mine", "finished"]);
export const jobListRequestSchema = z.object({ view: jobListViewSchema.optional() }).strict();
export type JobListRequest = z.infer<typeof jobListRequestSchema>;
export const jobRenewRequestSchema = z.object({ ...holderFields, lease_seconds: leaseSecondsSchema.optional() }).strict();
export const jobOutputInputSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
    value: z.json(),
    basis: z.enum(["unverified", "verified", "effect"]),
    policy: policyRevisionsSchema.optional(),
    committed: z.boolean().optional(),
    evidence_id: z.string().regex(/^ev_[A-Za-z0-9_-]{7,61}$/).optional(),
  })
  .strict();
export const jobCheckpointRequestSchema = z
  .object({
    ...holderFields,
    checkpoint: z.record(z.string(), z.json()),
    next_action: z.string().min(1).max(200).optional(),
    outputs: z.array(jobOutputInputSchema).max(32).optional(),
    effect: jobEffectSchema.optional(),
  })
  .strict();
export const jobReleaseRequestSchema = z.object(holderFields).strict();
export const jobUnblockRequestSchema = z.object({ expected_revision: holderFields.expected_revision }).strict();
export const jobCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
export const jobBlockRequestSchema = z.object({ ...holderFields, code: jobCodeSchema }).strict();
export const jobRetryRequestSchema = z.object({ ...holderFields, code: jobCodeSchema }).strict();
export const jobFailRequestSchema = z.object({ ...holderFields, code: jobCodeSchema }).strict();
export const jobCompleteRequestSchema = z
  .object({ ...holderFields, result_ref: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/).optional() })
  .strict();
export type JobClaimRequest = z.infer<typeof jobClaimRequestSchema>;
export type JobRenewRequest = z.infer<typeof jobRenewRequestSchema>;
export type JobCheckpointRequest = z.infer<typeof jobCheckpointRequestSchema>;
export type JobReleaseRequest = z.infer<typeof jobReleaseRequestSchema>;
export type JobBlockRequest = z.infer<typeof jobBlockRequestSchema>;
export type JobRetryRequest = z.infer<typeof jobRetryRequestSchema>;
export type JobFailRequest = z.infer<typeof jobFailRequestSchema>;
export type JobCompleteRequest = z.infer<typeof jobCompleteRequestSchema>;

export const jobViewSchema = z
  .object({
    id: jobIdSchema,
    state: jobStateSchema,
    priority: z.number().int().min(0).max(4),
    revision: z.number().int().min(1),
    lease_generation: z.number().int().min(0),
    lease_owner: z.string().nullable(),
    lease_until: z.string().nullable(),
    attempts: z.number().int().min(0),
    checkpoint_seq: z.number().int().min(0),
    not_before: z.string().nullable(),
    blocker_code: z.string().nullable(),
    external_effect_state: jobEffectSchema,
  })
  .strict();
export type JobViewBody = z.infer<typeof jobViewSchema>;
export const jobListItemSchema = jobViewSchema.extend({
  kind: z.string(), target_kind: z.string(), target_ref: z.string(), next_action: z.string().nullable(), created_at: z.string(), updated_at: z.string(),
}).strict();
export const jobListSchema = z.object({ jobs: z.array(jobListItemSchema).max(50), has_more: z.boolean() }).strict();
export type JobList = z.infer<typeof jobListSchema>;
export const jobReadRequestSchema = z.object({}).strict();

// Step 3.7. Remote MCP tools for the same job commands. Arguments are the
// REST body plus job_id (the path id on REST) and operation_key (the
// Idempotency-Key header on REST).
const jobIdArg = { job_id: jobIdSchema };
const operationKeyArg = { operation_key: operationKeySchema };
export const MCP_JOB_TOOLS = {
  job_list: {
    command: "job.list",
    description: "List jobs in your scope, up to 50. view: ready = can be claimed now, open = everything unfinished (default), mine = held by you, finished.",
    args: jobListRequestSchema,
  },
  job_read: {
    command: "job.read",
    description: "Read one job you may see: state, lease, checkpoint and current outputs.",
    args: jobReadRequestSchema.extend(jobIdArg),
  },
  job_claim: {
    command: "job.claim",
    description: "Take a job: the next one by priority, or the one named by job_id. Returns job null when none is ready; work names its kind and target, job_read has the saved progress. Send its latest lease_generation (as generation) and revision (as expected_revision) with every later call on it.",
    args: jobClaimRequestSchema.extend(operationKeyArg),
  },
  job_renew: {
    command: "job.renew",
    description: "Extend the lease on a job you hold.",
    args: jobRenewRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
  job_checkpoint: {
    command: "job.checkpoint",
    description: "Save progress, partial outputs and the external effect state on a job you hold.",
    args: jobCheckpointRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
  job_release: {
    command: "job.release",
    description: "Give a job you hold back to the queue. Its checkpoint and outputs stay for the next runner.",
    args: jobReleaseRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
  job_block: {
    command: "job.block",
    description: "Hold a job you hold with a blocker code when evidence, approval or an external dependency is missing.",
    args: jobBlockRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
  job_unblock: {
    command: "job.unblock",
    description: "Put a BLOCKED job back in the queue once what it was missing is there. Refused while an external effect is unresolved.",
    args: jobUnblockRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
  job_retry: {
    command: "job.retry",
    description: "Schedule a safe retry with backoff on a job you hold when no external effect is unresolved.",
    args: jobRetryRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
  job_fail: {
    command: "job.fail",
    description: "Mark a job you hold as permanently failed with a verified reason code.",
    args: jobFailRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
  job_complete: {
    command: "job.complete",
    description: "Finish a job you hold. Refused while an external effect is unresolved or outputs need recalculation.",
    args: jobCompleteRequestSchema.extend({ ...jobIdArg, ...operationKeyArg }),
  },
} as const;
export type McpJobToolName = keyof typeof MCP_JOB_TOOLS;

export function mcpJobToolList(): { name: McpJobToolName; description: string; inputSchema: Record<string, unknown> }[] {
  return (Object.keys(MCP_JOB_TOOLS) as McpJobToolName[]).map((name) => {
    const inputSchema = z.toJSONSchema(MCP_JOB_TOOLS[name].args) as Record<string, unknown>;
    delete inputSchema.$schema;
    return { name, description: MCP_JOB_TOOLS[name].description, inputSchema };
  });
}

// Both entry points reuse product.create; only the existing owner form
// accepts optional localized descriptions. No input can publish or open an offer.
const catalogProductDraftFields = z.object({
  slug: z.string().max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title_tj: z.string().trim().min(1).max(160),
  title_ru: z.string().trim().min(1).max(160),
  categories: z.array(z.string().max(48)).min(1).max(8),
}).strict();

export const ownerCreateProductDraftRequestSchema = catalogProductDraftFields.extend({
  slug: catalogProductDraftFields.shape.slug.min(2),
  description_tj: z.string().trim().min(1).max(4000).optional(),
  description_ru: z.string().trim().min(1).max(4000).optional(),
});
export type OwnerCreateProductDraftRequest = z.infer<typeof ownerCreateProductDraftRequestSchema>;
export const ownerCreateProductDraftResponseSchema = z.object({ product_id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/) }).strict();

// The owner corrects a product's names, descriptions and category. The slug,
// and so the public address, never changes.
export const ownerEditProductTextRequestSchema = z.object({
  expected_revision: z.number().int().min(1),
  title_tj: catalogProductDraftFields.shape.title_tj,
  title_ru: catalogProductDraftFields.shape.title_ru,
  description_tj: z.string().trim().min(1).max(4000).nullable(),
  description_ru: z.string().trim().min(1).max(4000).nullable(),
  categories: catalogProductDraftFields.shape.categories,
}).strict();
export type OwnerEditProductTextRequest = z.infer<typeof ownerEditProductTextRequestSchema>;

// Keep the existing agent tool's input contract and scope unchanged.
export const MCP_CATALOG_DRAFT_TOOL = "catalog_create_product_draft";
export const mcpCatalogDraftArgsSchema = z.object({ operation_key: operationKeySchema, ...catalogProductDraftFields.shape }).strict();

// Step 4.5. A01.1 overview of the Shop section of the single admin panel:
// exactly four sections and one owner attention queue (S11.01a, S11.03a).
// A count is a whole number when it was read from a canonical record and
// null when it is unknown (its module is not built yet or the read failed);
// unknown is never shown as zero.
export const ADMIN_SECTIONS = ["products", "orders", "finance", "demand"] as const;
export const adminSectionSchema = z.enum(ADMIN_SECTIONS);
export type AdminSection = z.infer<typeof adminSectionSchema>;

export const adminCountSchema = z.number().int().min(0).nullable();

export const adminSectionOverviewSchema = z
  .object({
    section: adminSectionSchema,
    // false while the section's canonical records do not exist yet.
    available: z.boolean(),
    counts: z.record(z.string(), adminCountSchema),
    as_of: z.string().nullable(),
  })
  .strict();
export type AdminSectionOverview = z.infer<typeof adminSectionOverviewSchema>;

export const ownerQueueRecordRefSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);

export const QUEUE_REASONS = ["effect_unknown", "blocked", "owner_holding", "receipt_pending", "refund_pending"] as const;
const adminQueueFields = {
  action_id: z.string(),
  section: adminSectionSchema,
  blocker_code: z.string().nullable(),
  priority: z.number().int().min(0).max(4),
  created_at: z.string(),
  age_seconds: z.number().int().min(0),
};
const ownerFinanceQueueFields = {
  ...adminQueueFields,
  section: z.literal("finance"),
  job_id: z.null(), // A domain obligation is not an agent job.
  target_ref: ownerQueueRecordRefSchema,
  order_ref: ownerQueueRecordRefSchema,
};
export const adminQueueItemSchema = z.union([
  z.object({ ...adminQueueFields, job_id: z.string(), kind: z.string(), target_kind: z.string(), target_ref: z.string(),
    order_ref: ownerQueueRecordRefSchema.optional(), // Exact Custom order, resolved by the owner read model.
    reason: z.enum(["effect_unknown", "blocked", "owner_holding"]) }).strict(),
  z.object({ ...ownerFinanceQueueFields, kind: z.literal("payment_receipt_review"), target_kind: z.literal("payment"),
    reason: z.enum(["receipt_pending", "blocked"]) }).strict(),
  z.object({ ...ownerFinanceQueueFields, kind: z.literal("refund_review"), target_kind: z.literal("refund"),
    case_ref: ownerQueueRecordRefSchema, reason: z.enum(["refund_pending", "effect_unknown"]) }).strict(),
  // Money owed to a buyer beside a cancelled order; target_ref is the debt.
  z.object({ ...ownerFinanceQueueFields, kind: z.literal("buyer_payback"), target_kind: z.literal("refund"),
    reason: z.literal("refund_pending") }).strict(),
]);
export type AdminQueueItem = z.infer<typeof adminQueueItemSchema>;

export const adminOverviewSchema = z
  .object({
    generated_at: z.string(),
    sections: z.array(adminSectionOverviewSchema).length(4),
    queue: z.object({ total: z.number().int().min(0), items: z.array(adminQueueItemSchema).max(50) }).strict(),
    pauses: z.array(pauseStateSchema),
  })
  .strict();
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

// Step 4.6. A02.1 product list and A02.2 offer editor (S06.01a, S11.02a).
export const catalogChannelSchema = z.enum(["laklak", "china"]);
export type CatalogChannel = z.infer<typeof catalogChannelSchema>;

export const catalogStatusSchema = z.enum(["DRAFT", "PUBLISHED", "UNPUBLISHED"]);
export type CatalogStatus = z.infer<typeof catalogStatusSchema>;

export const availabilityStateSchema = z.enum(["unknown", "in_stock", "out_of_stock"]);
export type AvailabilityState = z.infer<typeof availabilityStateSchema>;

export const adminProductSummarySchema = z
  .object({
    id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/),
    slug: z.string(),
    title_tj: z.string(),
    title_ru: z.string(),
    scope: z.enum(["educational", "custom"]),
    status: catalogStatusSchema,
    categories: z.array(z.string()),
    revision: z.number().int().min(1),
    updated_at: z.string(),
    sku_count: z.number().int().min(0),
    variant_keys: z.array(z.string()).optional(),
    offer_count: z.number().int().min(0),
    published_offer_count: z.number().int().min(0),
    stale_offer_count: z.number().int().min(0),
    pending_evidence_count: z.number().int().min(0),
    // The first approved photo and the price a buyer sees, for the owner's list.
    photo_id: z.string().regex(/^med_[A-Za-z0-9_-]{22}$/).nullable().optional(),
    price_tjs_minor: z.number().int().min(0).nullable().optional(),
  })
  .strict();
export type AdminProductSummary = z.infer<typeof adminProductSummarySchema>;

export const adminOfferSchema = z
  .object({
    id: z.string().regex(/^ofr_[A-Za-z0-9_-]{22}$/),
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    channel: catalogChannelSchema,
    status: catalogStatusSchema,
    price_tjs_minor: z.number().int().min(0).max(100_000_000).nullable(),
    availability_state: availabilityStateSchema,
    available_qty: z.number().int().min(0).nullable(),
    observed_at: z.string().nullable(),
    expires_at: z.string().nullable(),
    fresh: z.boolean(),
    eta_min_days: z.number().int().min(0).max(365).nullable(),
    eta_max_days: z.number().int().min(0).max(365).nullable(),
    destination_ref: z.string().nullable(),
    revision: z.number().int().min(1),
    updated_at: z.string(),
  })
  .strict();
export type AdminOffer = z.infer<typeof adminOfferSchema>;

export const adminSourceSummarySchema = z
  .object({
    id: z.string().regex(/^src_[A-Za-z0-9_-]{22}$/),
    provider: z.string(),
    listing_ref: z.string(),
    exact_variant_ref: z.string(),
    status: z.string(),
    verification_state: z.string(),
    price_minor: z.number().int().nullable(),
    currency: z.string().nullable(),
    availability: availabilityStateSchema,
    qty: z.number().int().nullable(),
    observed_at: z.string().nullable(),
    expires_at: z.string().nullable(),
    usable: z.boolean(),
    monitor_interval_hours: z.union([z.literal(12), z.literal(24)]).nullable().optional(),
    revision: z.number().int().min(1),
  })
  .strict();
export type AdminSourceSummary = z.infer<typeof adminSourceSummarySchema>;

// A variant's short names, by attribute: what buyers read in place of the value.
export const variantNamesSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  z.object({ tj: z.string().trim().min(1).max(40), ru: z.string().trim().min(1).max(40) }).strict(),
);
export type VariantNames = z.infer<typeof variantNamesSchema>;

export const adminSkuSchema = z
  .object({
    id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    variant_key: z.string(),
    attributes: z.record(z.string(), z.string()),
    names: variantNamesSchema.optional(),
    pack_qty: z.number().int().min(1),
    barcode: z.string().nullable(),
    weight_g: z.number().int().nullable(),
    status: z.enum(["ACTIVE", "RETIRED"]),
    revision: z.number().int().min(1),
    offers: z.array(adminOfferSchema),
    sources: z.array(adminSourceSummarySchema),
  })
  .strict();
export type AdminSku = z.infer<typeof adminSkuSchema>;

export const adminPendingJobSchema = z
  .object({
    id: jobIdSchema,
    kind: z.string(),
    state: jobStateSchema,
    target_kind: z.string(),
    target_ref: z.string(),
    blocker_code: z.string().nullable(),
  })
  .strict();
export type AdminPendingJob = z.infer<typeof adminPendingJobSchema>;

export const adminProductDetailSchema = z
  .object({
    id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/),
    slug: z.string(),
    title_tj: z.string(),
    title_ru: z.string(),
    description_tj: z.string().nullable(),
    description_ru: z.string().nullable(),
    scope: z.enum(["educational", "custom"]),
    status: catalogStatusSchema,
    categories: z.array(z.string()),
    tags: z.array(z.string()),
    revision: z.number().int().min(1),
    updated_at: z.string(),
    skus: z.array(adminSkuSchema),
    pending_jobs: z.array(adminPendingJobSchema),
  })
  .strict();
export type AdminProductDetail = z.infer<typeof adminProductDetailSchema>;

const exactVariantValue = z.string().trim().min(1).max(64).refine((v) => {
  try { encodeURIComponent(v.normalize("NFKC")); return true; } catch { return false; }
});

export const ownerResolveVariantRequestSchema = z.object({
  pack_qty: z.number().int().min(1).max(10_000),
  attributes: z.object({
    color: exactVariantValue.optional(),
    size: exactVariantValue.optional(),
    model: exactVariantValue.optional(),
    edition: exactVariantValue.optional(),
  }).strict(),
  barcode: z.string().regex(/^[0-9]{8,14}$/).optional(),
}).strict();
export type OwnerResolveVariantRequest = z.infer<typeof ownerResolveVariantRequestSchema>;
export const ownerResolveVariantResponseSchema = z.object({
  sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
  outcome: z.enum(["created", "matched", "replayed"]),
}).strict();
export type OwnerResolveVariantResponse = z.infer<typeof ownerResolveVariantResponseSchema>;

export const createOfferRequestSchema = z
  .object({
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    channel: catalogChannelSchema,
  })
  .strict();
export type CreateOfferRequest = z.infer<typeof createOfferRequestSchema>;

export const editOfferRequestSchema = z
  .object({
    expected_revision: z.number().int().min(1),
    status: catalogStatusSchema.optional(),
    price_tjs_minor: z.number().int().min(1).max(100_000_000).nullable().optional(),
    availability_state: availabilityStateSchema.optional(),
    available_qty: z.number().int().min(0).max(1_000_000).nullable().optional(),
    observed_at: z.string().min(1).max(64).nullable().optional(),
    expires_at: z.string().min(1).max(64).nullable().optional(),
    eta_min_days: z.number().int().min(0).max(365).nullable().optional(),
    eta_max_days: z.number().int().min(0).max(365).nullable().optional(),
    destination_ref: z.string().min(1).max(2048).nullable().optional(),
    reason: z.string().trim().min(1).max(200).optional(),
  })
  .strict();
export type EditOfferRequest = z.infer<typeof editOfferRequestSchema>;

// Step 5.1. A02.3 verified owner intake (S06.02a, S06.06).
export const intakePriceBasisSchema = z.enum(["normal_payable", "discounted_floor", "reference_unverified"]);
export type IntakePriceBasis = z.infer<typeof intakePriceBasisSchema>;

export const intakeMissingFieldSchema = z.enum([
  "channel",
  "product",
  "pack_qty",
  "evidence",
  "source_url",
  "source_identity",
  "non_discounted_price",
  "currency",
  "availability",
  "cargo_cost",
]);
export type IntakeMissingField = z.infer<typeof intakeMissingFieldSchema>;

export const intakeBlockerCodeSchema = z.enum([
  "missing_channel",
  "unapproved_domain",
  "channel_mismatch",
  "ambiguous_pack",
  "unsupported_costing",
  "missing_evidence",
  "missing_product",
  "missing_fields",
]);
export type IntakeBlockerCode = z.infer<typeof intakeBlockerCodeSchema>;

export const intakeDraftSchema = z
  .object({
    job_id: jobIdSchema,
    state: jobStateSchema,
    revision: z.number().int().min(1),
    channel: catalogChannelSchema.nullable(),
    product_id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/).nullable(),
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/).nullable(),
    offer_id: z.string().regex(/^ofr_[A-Za-z0-9_-]{22}$/).nullable(),
    source_id: z.string().regex(/^src_[A-Za-z0-9_-]{22}$/).nullable(),
    source_url: z.string().nullable(),
    provider: z.string().nullable(),
    listing_ref: z.string().nullable(),
    exact_variant_ref: z.string().nullable(),
    pack_qty: z.number().int().min(1).max(10000).nullable(),
    attributes: z.record(z.string(), z.string()),
    price_minor: z.number().int().min(1).max(100_000_000).nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
    price_basis: intakePriceBasisSchema.nullable(),
    cargo_cost_minor: z.number().int().min(0).max(100_000_000).nullable(),
    availability_state: availabilityStateSchema,
    available_qty: z.number().int().min(0).max(1_000_000).nullable(),
    evidence_ids: z.array(z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/)),
    missing_fields: z.array(intakeMissingFieldSchema),
    chinese_keywords: z.array(z.string()),
    blocker_code: z.string().nullable(),
    mismatch_warning: z.string().nullable(),
    candidate_product_ids: z.array(z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/)),
    candidate_sku_ids: z.array(z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/)),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .strict();
export type IntakeDraft = z.infer<typeof intakeDraftSchema>;

const intakeCommonFields = {
  channel: catalogChannelSchema.nullable().optional(),
  product_id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/).nullable().optional(),
  query: z.string().trim().min(1).max(160).optional(),
  source_url: z.string().trim().min(1).max(2048).nullable().optional(),
  provider: z.string().trim().min(2).max(32).nullable().optional(),
  listing_ref: z.string().trim().min(1).max(128).nullable().optional(),
  exact_variant_ref: z.string().trim().min(1).max(128).nullable().optional(),
  pack_qty: z.number().int().min(1).max(10000).nullable().optional(),
  attributes: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/), z.string().min(1).max(64)).optional(),
  barcode: z.string().regex(/^[0-9]{8,14}$/).nullable().optional(),
  price_minor: z.number().int().min(1).max(100_000_000).nullable().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
  price_basis: intakePriceBasisSchema.nullable().optional(),
  cargo_cost_minor: z.number().int().min(0).max(100_000_000).nullable().optional(),
  availability_state: availabilityStateSchema.optional(),
  available_qty: z.number().int().min(0).max(1_000_000).nullable().optional(),
  evidence_ids: z.array(z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/)).max(16).optional(),
  observed_at: z.string().min(1).max(64).optional(),
};

export const submitIntakeRequestSchema = z.object(intakeCommonFields).strict();
export type SubmitIntakeRequest = z.infer<typeof submitIntakeRequestSchema>;

export const resumeIntakeRequestSchema = z
  .object({
    expected_revision: z.number().int().min(1),
    ...intakeCommonFields,
  })
  .strict();
export type ResumeIntakeRequest = z.infer<typeof resumeIntakeRequestSchema>;

export const intakeSearchProductSchema = z
  .object({
    id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/),
    slug: z.string(),
    title_tj: z.string(),
    title_ru: z.string(),
    scope: z.enum(["educational", "custom"]),
    status: catalogStatusSchema,
    skus: z.array(
      z
        .object({
          id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
          variant_key: z.string(),
          pack_qty: z.number().int().min(1),
          channels: z.array(catalogChannelSchema),
        })
        .strict(),
    ),
  })
  .strict();
export type IntakeSearchProduct = z.infer<typeof intakeSearchProductSchema>;

// Step 5.2. SKU media provenance, rights and approved square 1:1 WebP (S06.05a).
export const mediaRightsStateSchema = z.enum(["UNKNOWN", "VERIFIED_OWNED", "VERIFIED_SUPPLIER_LICENSE", "DENIED"]);
export type MediaRightsState = z.infer<typeof mediaRightsStateSchema>;

export const mediaAccuracyStateSchema = z.enum(["PENDING", "APPROVED", "MISMATCHED"]);
export type MediaAccuracyState = z.infer<typeof mediaAccuracyStateSchema>;

export const mediaAccuracyBlockerSchema = z.enum([
  "color_mismatch",
  "accessory_added",
  "qty_mismatch",
  "spec_mismatch",
  "ai_altered_content",
]);
export type MediaAccuracyBlocker = z.infer<typeof mediaAccuracyBlockerSchema>;

export const mediaStatusSchema = z.enum(["PENDING", "APPROVED", "BLOCKED", "RETIRED"]);
export type MediaStatus = z.infer<typeof mediaStatusSchema>;

export const skuMediaSchema = z
  .object({
    id: z.string().regex(/^med_[A-Za-z0-9_-]{22}$/),
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    evidence_id: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
    source_id: z.string().regex(/^src_[A-Za-z0-9_-]{22}$/).nullable(),
    source_material_revision: z.number().int().min(1).nullable(),
    rights_state: mediaRightsStateSchema,
    rights_note: z.string().max(300).nullable(),
    accuracy_state: mediaAccuracyStateSchema,
    accuracy_blocker: mediaAccuracyBlockerSchema.nullable(),
    status: mediaStatusSchema,
    exact_color: z.string().max(32).nullable(),
    alt_tj: z.string().max(240).nullable(),
    alt_ru: z.string().max(240).nullable(),
    webp_width: z.number().int().min(1).nullable(),
    webp_height: z.number().int().min(1).nullable(),
    webp_byte_size: z.number().int().min(1).nullable(),
    webp_sha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    preserved_rgb: z.string().regex(/^#[0-9a-f]{6}$/).nullable(),
    public_renderable: z.boolean(),
    sort_order: z.number().int().min(0).max(100),
    revision: z.number().int().min(1),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .strict();
export type SkuMedia = z.infer<typeof skuMediaSchema>;

export const publicSkuMediaSchema = z
  .object({
    id: z.string().regex(/^med_[A-Za-z0-9_-]{22}$/),
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    alt_tj: z.string().min(1).max(240),
    alt_ru: z.string().min(1).max(240),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    sort_order: z.number().int().min(0).max(100),
  })
  .strict();
export type PublicSkuMedia = z.infer<typeof publicSkuMediaSchema>;

// PLAN S12.04g. One short product video for the HSK AI limit window.
export const videoLanguageSchema = z.enum(["tj", "ru", "uz"]);
export type VideoLanguage = z.infer<typeof videoLanguageSchema>;
// The only tags HSK AI matches with a learner's level and recent mistakes.
export const learningTagSchema = z.enum([
  "hsk1", "hsk2", "hsk3", "hsk4", "hsk5", "hsk6",
  "vocabulary", "characters", "writing", "grammar", "pronunciation", "listening",
]);
export type LearningTag = z.infer<typeof learningTagSchema>;
export const MAX_LEARNING_TAGS = 8;
export const videoRejectionSchema = z.enum([
  "not_mp4", "not_faststart", "video_codec", "audio_codec", "too_short", "too_long",
]);
export type VideoRejection = z.infer<typeof videoRejectionSchema>;
// RFC 9530: the client names the SHA-256 of the file, storage verifies it.
export const CONTENT_DIGEST_HEADER = "Content-Digest" as const;

const videoIdSchema = z.string().regex(/^vid_[A-Za-z0-9_-]{22}$/);
const distinct = (values: readonly string[]) => new Set(values).size === values.length;
export const productVideoSchema = z
  .object({
    id: videoIdSchema,
    product_id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/),
    status: mediaStatusSchema,
    rights_state: mediaRightsStateSchema,
    languages: z.array(videoLanguageSchema).max(3),
    duration_seconds: z.number().int().min(5).max(120),
    byte_size: z.number().int().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    revision: z.number().int().min(1),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .strict();
export type ProductVideo = z.infer<typeof productVideoSchema>;

export const parentSnapshotOutcomeSchema = z.enum(["accepted", "stale", "expired", "rejected", "unavailable"]);
export type ParentSnapshotOutcome = z.infer<typeof parentSnapshotOutcomeSchema>;
export const adminProductVideoSchema = z
  .object({
    // The video learners may see now, and a newer one waiting for the owner.
    approved: productVideoSchema.nullable(),
    waiting: productVideoSchema.nullable(),
    product_revision: z.number().int().min(1),
    learning_tags: z.array(learningTagSchema),
    last_sent: z.object({ at: z.string(), outcome: parentSnapshotOutcomeSchema }).strict().nullable(),
  })
  .strict();
export type AdminProductVideo = z.infer<typeof adminProductVideoSchema>;

export const videoUploadResponseSchema = z.union([
  z.object({ video: productVideoSchema }).strict(),
  z.object({ rejected: videoRejectionSchema }).strict(),
]);
export type VideoUploadResponse = z.infer<typeof videoUploadResponseSchema>;

export const reviewProductVideoRequestSchema = z
  .object({
    expected_revision: z.number().int().min(1),
    expected_product_revision: z.number().int().min(1),
    rights_state: mediaRightsStateSchema,
    languages: z.array(videoLanguageSchema).min(1).max(3).refine(distinct),
    learning_tags: z.array(learningTagSchema).max(MAX_LEARNING_TAGS).refine(distinct),
  })
  .strict();
export type ReviewProductVideoRequest = z.infer<typeof reviewProductVideoRequestSchema>;
export const retireProductVideoRequestSchema = z.object({ expected_revision: z.number().int().min(1) }).strict();

export const bindSkuMediaRequestSchema = z
  .object({
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    evidence_id: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
    source_id: z.string().regex(/^src_[A-Za-z0-9_-]{22}$/).optional(),
    rights_state: mediaRightsStateSchema.optional(),
    rights_note: z.string().trim().min(1).max(300).optional(),
    exact_color: z.string().trim().min(1).max(32).optional(),
    alt_tj: z.string().trim().min(1).max(240).optional(),
    alt_ru: z.string().trim().min(1).max(240).optional(),
    sort_order: z.number().int().min(0).max(100).optional(),
  })
  .strict();
export type BindSkuMediaRequest = z.infer<typeof bindSkuMediaRequestSchema>;

export const reviewSkuMediaRequestSchema = z
  .object({
    expected_revision: z.number().int().min(1),
    rights_state: mediaRightsStateSchema,
    rights_note: z.string().trim().min(1).max(300).nullable().optional(),
    accuracy_state: mediaAccuracyStateSchema,
    accuracy_blocker: mediaAccuracyBlockerSchema.nullable().optional(),
    exact_color: z.string().trim().min(1).max(32).nullable().optional(),
    alt_tj: z.string().trim().min(1).max(240).nullable().optional(),
    alt_ru: z.string().trim().min(1).max(240).nullable().optional(),
    sort_order: z.number().int().min(0).max(100).optional(),
    // The square WebP made from the original photo; the public picture.
    square_evidence_id: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/).optional(),
  })
  .strict();
export type ReviewSkuMediaRequest = z.infer<typeof reviewSkuMediaRequestSchema>;

// Step 5.3. Verified non-discounted source cost selection and 12/24h monitoring (S06.04a, S01.04).
export const sourcePriceBasisSchema = z.enum([
  "normal_payable",
  "listing_minimum",
  "discounted_only",
  "reference_unverified",
]);
export type SourcePriceBasis = z.infer<typeof sourcePriceBasisSchema>;

export const sourceCostRejectReasonSchema = z.enum([
  "retired",
  "unverified",
  "unsupported_source",
  "expired_evidence",
  "availability_unknown",
  "out_of_stock",
  "insufficient_qty",
  "missing_price",
  "listing_minimum_only",
  "discounted_only",
  "unverified_price",
  "currency_mismatch",
  "below_moq",
]);
export type SourceCostRejectReason = z.infer<typeof sourceCostRejectReasonSchema>;

export const verifiedSourceCostSchema = z
  .object({
    source_id: z.string().regex(/^src_[A-Za-z0-9_-]{22}$/),
    provider: z.string(),
    unit_cost_minor: z.number().int().min(1),
    total_cost_minor: z.number().int().min(1),
    currency: z.string().regex(/^[A-Z]{3}$/),
    quantity: z.number().int().min(1),
    moq: z.number().int().min(1).nullable(),
    observed_at: z.string(),
    expires_at: z.string(),
    evidence_ref: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
    material_revision: z.number().int().min(1),
    observed_coupon_price_minor: z.number().int().min(1).nullable(),
  })
  .strict();
export type VerifiedSourceCost = z.infer<typeof verifiedSourceCostSchema>;

export const sourceCostSelectionSchema = z
  .object({
    status: z.enum(["verified", "pending"]),
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    quantity: z.number().int().min(1),
    selected: verifiedSourceCostSchema.nullable(),
    reasons: z.array(sourceCostRejectReasonSchema),
    rejected_sources: z.array(
      z
        .object({
          source_id: z.string().regex(/^src_[A-Za-z0-9_-]{22}$/),
          provider: z.string(),
          reasons: z.array(sourceCostRejectReasonSchema),
        })
        .strict(),
    ),
  })
  .strict();
export type SourceCostSelection = z.infer<typeof sourceCostSelectionSchema>;

export const configureSourceMonitorRequestSchema = z
  .object({
    expected_revision: z.number().int().min(1),
    monitor_interval_hours: z.union([z.literal(12), z.literal(24), z.null()]),
  })
  .strict();
export type ConfigureSourceMonitorRequest = z.infer<typeof configureSourceMonitorRequestSchema>;

export const scheduleSourceChecksRequestSchema = z
  .object({
    only_when_needed: z.boolean().optional(),
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/).optional(),
  })
  .strict();
export type ScheduleSourceChecksRequest = z.infer<typeof scheduleSourceChecksRequestSchema>;

export const customerLocalityDirectorySchema = z.object({
  localities: z.array(z.object({
    id: z.string().min(5).max(64),
    label_tj: z.string().min(1).max(80),
    label_ru: z.string().min(1).max(80),
    region_tj: z.string().min(1).max(80),
    region_ru: z.string().min(1).max(80),
  }).strict()).max(500),
  has_more: z.boolean(),
}).strict();
export type CustomerLocalityDirectory = z.infer<typeof customerLocalityDirectorySchema>;

// Read-only C05.3/C06 handoff for the owning customer. No bank or supplier evidence leaves this endpoint.
const customCheckoutIdentitySchema = z.object({
  public_ref: z.string(),
  item_label: z.string(),
  quantity: z.number().int().positive(),
});
export const customerCustomCheckoutSchema = z.discriminatedUnion("status", [
  customCheckoutIdentitySchema.extend({ status: z.literal("pending") }).strict(),
  customCheckoutIdentitySchema.extend({ status: z.literal("expired") }).strict(),
  customCheckoutIdentitySchema.extend({ status: z.literal("held") }).strict(),
  customCheckoutIdentitySchema.extend({ status: z.literal("accepted") }).strict(),
  customCheckoutIdentitySchema.extend({ status: z.literal("rejected") }).strict(),
  customCheckoutIdentitySchema.extend({
    status: z.literal("review"),
    quote_revision: z.number().int().positive(),
    exact_total_minor: z.number().int().positive(),
    service_fee_minor: z.number().int().positive().optional(),
    shipping_estimate_minor: z.number().int().positive().optional(),
    currency: z.literal("TJS"),
    deadline: z.string(),
    agreement_configured: z.literal(true).optional(),
  }).strict(),
]);
export type CustomerCustomCheckout = z.infer<typeof customerCustomCheckoutSchema>;

// S07.04a / S11.03a: read-only snapshots for the existing owner-only workspace.
export const ownerLakLakSnapshotSchema = z.object({
  currency: z.literal("TJS"),
  sale_count: z.number().int().nonnegative(),
  return_count: z.number().int().nonnegative(),
  settlement_count: z.number().int().nonnegative(),
  gross_sales_minor: z.number().int().nonnegative().nullable(),
  returns_minor: z.number().int().nonnegative().nullable(),
  known_fees_minor: z.number().int().nonnegative().nullable(),
  settlements_minor: z.number().int().nullable(),
  receivable_minor: z.number().int().nonnegative().nullable(),
  has_unknown_fee: z.boolean(),
  latest_financial_fact_at: z.string().nullable(),
  latest_stock: z.object({
    sku: z.string(),
    quantity: z.number().int().nonnegative().nullable(),
    observed_at: z.string(),
  }).strict().nullable(),
}).strict();
export type OwnerLakLakSnapshot = z.infer<typeof ownerLakLakSnapshotSchema>;

export const ownerCustomRequestQueueSchema = z.object({
  requests: z.array(z.object({
    public_ref: z.string().min(1),
    text: z.string().min(1),
    quantity: z.number().int().positive(),
    created_at: z.string(),
    status: z.enum(["inquiry_submitted", "quote_pending"]),
    sourcing: z.enum(["pending", "prepared", "not_available"]),
    reference_photos: z.array(z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/)).max(8).optional(),
  }).strict()).max(50),
  has_more: z.boolean(),
}).strict();
export type OwnerCustomRequestQueue = z.infer<typeof ownerCustomRequestQueueSchema>;

// Step 5.4. Scoped autonomous website publication eligibility (S06.03a, S06.03b).
export const publicationBlockerSchema = z.enum([
  "custom_scope",
  "no_active_category",
  "prohibited_or_unlawful_goods",
  "missing_localized_copy",
  "unsupported_claim",
  "sku_retired",
  "invalid_channel",
  "missing_channel_destination",
  "missing_verified_source_cost",
  "not_available",
  "stale_availability",
  "missing_price",
  "missing_or_revoked_media_rights",
  "enhancer_requires_owner_authority",
  "enhancer_unverified",
  "price_policy_unwired",
  "missing_margin_policy",
  "below_min_margin",
  "missing_source_cost",
  "invalid_price",
  // For agents only: the owner took it down, or today's number is used up.
  "removed_by_owner",
  "daily_limit",
]);
export type PublicationBlocker = z.infer<typeof publicationBlockerSchema>;

export const offerEnhancerSchema = z
  .object({
    kind: z.enum(["none", "digital_guide", "hsk_qr", "verified_bundle"]),
    title_tj: z.string().trim().min(1).max(160).optional(),
    title_ru: z.string().trim().min(1).max(160).optional(),
    requires_paid_entitlement: z.boolean().optional(),
    requires_new_physical_spend: z.boolean().optional(),
    verified_rights: z.boolean().optional(),
    verified_access: z.boolean().optional(),
  })
  .strict();
export type OfferEnhancer = z.infer<typeof offerEnhancerSchema>;

export const publishWebsiteOfferRequestSchema = z
  .object({
    expected_revision: z.number().int().min(1),
    dry_run: z.boolean().optional(),
    dispatch_social: z.boolean().optional(),
    enhancer: offerEnhancerSchema.optional(),
  })
  .strict();
export type PublishWebsiteOfferRequest = z.infer<typeof publishWebsiteOfferRequestSchema>;

// The existing Shop owner review can bind the exact parent and SKU it read.
export const ownerPublishWebsiteOfferRequestSchema = publishWebsiteOfferRequestSchema.extend({
  expected_product_revision: z.number().int().min(1).optional(),
  expected_sku_revision: z.number().int().min(1).optional(),
});

// Step 6.2. Public customer catalog home projection (C01.1, S01.01, S04.01a).
export const publicCategorySchema = z
  .object({
    slug: z.string(),
    label_tj: z.string(),
    label_ru: z.string(),
    sort_order: z.number().int().min(0),
  })
  .strict();
export type PublicCategory = z.infer<typeof publicCategorySchema>;

export const publicOfferActionSchema = z.union([
  z.object({ kind: z.literal("link_out"), url: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("preorder") }).strict(),
]);
export type PublicOfferAction = z.infer<typeof publicOfferActionSchema>;

// Opt-in storefront projection. Legacy API clients keep the original keys.
const publicGalleryPhotoSchema = z.object({
  url: z.string().min(1),
  alt_tj: z.string().min(1).max(240),
  alt_ru: z.string().min(1).max(240),
}).strict();

export const publicCatalogCardSchema = z
  .object({
    product_id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/),
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    slug: z.string(),
    title_tj: z.string(),
    title_ru: z.string(),
    categories: z.array(z.string()),
    image_url: z.string().nullable(),
    image_alt_tj: z.string().nullable(),
    image_alt_ru: z.string().nullable(),
    gallery: z.array(publicGalleryPhotoSchema).optional(),
    lowest_price: z.object({
      price_tjs_minor: z.number().int().positive(),
      expires_at: z.string(),
    }).strict().optional(),
    channel: catalogChannelSchema,
    sold_by: z.enum(["laklak", "hsk_ai_shop"]),
    price_tjs_minor: z.number().int().min(0).nullable(),
    price_preliminary: z.boolean(),
    availability: availabilityStateSchema,
    available_qty: z.number().int().min(0).nullable(),
    fresh: z.boolean(),
    observed_at: z.string().nullable(),
    stale_after: z.string().nullable(),
    eta_min_days: z.number().int().min(0).max(365).nullable(),
    eta_max_days: z.number().int().min(0).max(365).nullable(),
    action: publicOfferActionSchema.nullable(),
  })
  .strict();
export type PublicCatalogCard = z.infer<typeof publicCatalogCardSchema>;

export const publicHomeResponseSchema = z
  .object({
    generated_at: z.string(),
    market: z
      .object({
        currency: z.literal("TJS"),
        delivery_country: z.literal("TJ"),
        public_browse: z.literal(true),
      })
      .strict(),
    active_category: z.string().nullable(),
    categories: z.array(publicCategorySchema),
    has_verified_laklak_stock: z.boolean(),
    laklak_items: z.array(publicCatalogCardSchema),
    recommendations: z.array(publicCatalogCardSchema),
  })
  .strict();
export type PublicHomeResponse = z.infer<typeof publicHomeResponseSchema>;

// Step 6.3. Public customer catalog search, filters, sort and verified no-match (C02.1-C02.3, S04.01b).
export const publicSearchSortSchema = z.enum(["relevance", "price_asc", "price_desc"]);
export type PublicSearchSort = z.infer<typeof publicSearchSortSchema>;

export const publicSearchOutcomeSchema = z.enum(["results", "filter_empty", "no_match"]);
export type PublicSearchOutcome = z.infer<typeof publicSearchOutcomeSchema>;

export const publicSearchResponseSchema = z
  .object({
    generated_at: z.string(),
    mode: catalogChannelSchema,
    query: z.string(),
    applied_filters: z
      .object({
        category: z.string().nullable(),
        min_price_tjs: z.number().int().min(0).nullable(),
        max_price_tjs: z.number().int().min(0).nullable(),
        in_stock_only: z.boolean(),
        sort: publicSearchSortSchema,
      })
      .strict(),
    has_active_filters: z.boolean(),
    total_count: z.number().int().min(0),
    outcome: publicSearchOutcomeSchema,
    items: z.array(publicCatalogCardSchema),
    similar_items: z.array(publicCatalogCardSchema),
  })
  .strict();
export type PublicSearchResponse = z.infer<typeof publicSearchResponseSchema>;

// Step 6.4. Canonical public product detail with exact SKU media and independent offers (C03.1-C04.1, S04.01c).
export const publicProductMediaItemSchema = z
  .object({
    id: z.string().regex(/^med_[A-Za-z0-9_-]{22}$/),
    url: z.string().min(1),
    alt_tj: z.string().min(1).max(240),
    alt_ru: z.string().min(1).max(240),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    sort_order: z.number().int().min(0).max(100),
    // An approved public media ID for the same derivative bytes, not a private hash.
    gallery_id: z.string().regex(/^med_[A-Za-z0-9_-]{22}$/).optional(),
  })
  .strict();
export type PublicProductMediaItem = z.infer<typeof publicProductMediaItemSchema>;

export const publicProductOfferSchema = z
  .object({
    offer_id: z.string().regex(/^ofr_[A-Za-z0-9_-]{22}$/),
    channel: catalogChannelSchema,
    sold_by: z.enum(["laklak", "hsk_ai_shop"]),
    price_tjs_minor: z.number().int().min(0).nullable(),
    price_preliminary: z.boolean(),
    availability: availabilityStateSchema,
    available_qty: z.number().int().min(0).nullable(),
    fresh: z.boolean(),
    observed_at: z.string().nullable(),
    stale_after: z.string().nullable(),
    eta_min_days: z.number().int().min(0).max(365).nullable(),
    eta_max_days: z.number().int().min(0).max(365).nullable(),
    action: publicOfferActionSchema.nullable(),
  })
  .strict();
export type PublicProductOffer = z.infer<typeof publicProductOfferSchema>;

export const publicProductSkuSchema = z
  .object({
    sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
    pack_qty: z.number().int().min(1),
    attributes: z.record(z.string(), z.string()),
    // Sent only when the variant has them: an open page of the release before
    // this field refuses a key it does not know.
    names: variantNamesSchema.optional(),
    media: z.array(publicProductMediaItemSchema),
    offers: z.array(publicProductOfferSchema),
    primary: catalogChannelSchema.nullable(),
    route_reason: z.literal("local_stockout").nullable(),
  })
  .strict();
export type PublicProductSku = z.infer<typeof publicProductSkuSchema>;

export const publicProductDetailResponseSchema = z
  .object({
    generated_at: z.string(),
    market: z
      .object({
        currency: z.literal("TJS"),
        delivery_country: z.literal("TJ"),
        public_browse: z.literal(true),
      })
      .strict(),
    product_id: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/),
    slug: z.string(),
    title_tj: z.string(),
    title_ru: z.string(),
    description_tj: z.string().nullable(),
    description_ru: z.string().nullable(),
    categories: z.array(z.string()),
    skus: z.array(publicProductSkuSchema),
    default_sku_id: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/).optional(),
    similar_items: z.array(publicCatalogCardSchema),
  })
  .strict();
export type PublicProductDetailResponse = z.infer<typeof publicProductDetailResponseSchema>;

// Shop My Orders, restricted to public references and verified order-state facts.
export const customerOrderRecordSchema = z.object({
  ref: z.string().regex(/^HSK-[A-Z0-9-]{4,28}$/),
  source: z.enum(["china_catalog", "custom_inquiry"]),
  title_tj: z.string(),
  title_ru: z.string(),
  quantity: z.number().int().positive(),
  status: z.enum(["active", "exception", "completed", "cancelled", "awaiting_payment"]),
  logistics: z.enum(["not_started", "cargo_accepted", "in_transit", "arrived_tj", "ready_for_collection", "delivery_requested", "out_for_delivery", "received", "exception"]),
  payment: z.enum(["not_started", "awaiting_payment", "pending_verification", "partially_paid", "verified_paid", "refund_pending", "refunded", "exception"]),
  case_open: z.boolean(),
  updated_at: z.string(),
}).strict();
export const customerOrderRecordsSchema = z.object({
  orders: z.array(customerOrderRecordSchema).max(50),
  has_more: z.boolean(),
}).strict();

export type CustomerOrderRecord = z.infer<typeof customerOrderRecordSchema>;
export const customerPaymentResultSchema = z.object({
  amount_tjs_minor: z.number().int().positive(),
  received_at: z.iso.datetime(),
  method: z.string().trim().min(2).max(120),
}).strict();

export const customerOrderTrackingSchema = customerOrderRecordSchema.extend({
  // Optional on older Worker/frontend version pairs during a rolling release.
  payment_result: customerPaymentResultSchema.nullable().optional(),
  parcels: z.array(z.object({
    tracking_code: z.string().max(120).nullable(),
    accepted_at: z.string().nullable(),
    dispatched_at: z.string().nullable(),
    arrived_at: z.string().nullable(),
    eta_at: z.string().nullable(),
  }).strict()).max(8),
  has_more_parcels: z.boolean(),
}).strict();
export type CustomerOrderTracking = z.infer<typeof customerOrderTrackingSchema>;
