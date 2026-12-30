// S04.01e: an owning customer may submit an inquiry, never authorize payment.
// Real issuer and notification activation remain separately gated.
import { Hono } from "hono";
import { z } from "zod";
import { EXPECTED_INQUIRY_OWNER_HEADER, OPERATION_KEY_HEADER, operationKeySchema, type CustomerCustomCheckout } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { authorize } from "../auth/policy";
import { fail, jsonBody, type AppEnv } from "../http";
import { checkNotificationReadiness } from "../notifications/channels";
import { bindOrderAcquisition } from "../analytics/acquisition";
import { submitCustomInquiry } from "../inquiry/submit";
import { customerOrderRecords } from "./customer-order-records";
import { acceptCustomerReviewedQuote, readCustomerCheckoutAgreement, readCustomerPickupPreview } from "../quotes/customer-checkout";
import { prepareReviewedCustomerPayment, readReviewedCustomerPayment, submitReviewedCustomerReceipt } from "../payments/customer-reviewed-payment";

const inquirySchema = z.object({
  intent_key: operationKeySchema,
  request_text: z.string().trim().min(1).max(2000),
  request_quantity: z.number().int().min(1).max(99).optional(),
  request_preferences: z.string().trim().max(1000).optional(),
  request_source_url: z.string().trim().max(1000).url().refine((value) => /^https:\/\//i.test(value)).optional(),
  request_media_refs: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)).max(8).optional(),
  acquisition_link_slug: z.string().regex(/^[a-z0-9-]{3,48}$/).optional(),
  acquisition_event_id: z.string().regex(/^ple_[A-Za-z0-9_-]{6,60}$/).optional(),
}).strict();

export const customerRequests = new Hono<AppEnv>();
customerRequests.route("/", customerOrderRecords);

customerRequests.post("/custom-requests", async (c) => {
  const customer = c.get("principal");
  const expectedOwner = c.req.header(EXPECTED_INQUIRY_OWNER_HEADER);
  // A same-origin session cookie may change in another tab after verification.
  // Compare the intended owner to the authenticated principal before reading or writing the draft.
  if (expectedOwner !== undefined && expectedOwner !== customer.ref) return fail(c, "state_conflict");
  const parsed = inquirySchema.safeParse(await jsonBody(c, 8192));
  if (!parsed.success) return fail(c, "invalid_request");
  const { intent_key, ...body } = parsed.data;
  if (body.request_media_refs?.length && c.get("config").customReferenceTtlSeconds === null) return fail(c, "forbidden");
  if (body.request_media_refs?.length && expectedOwner !== customer.ref) return fail(c, "invalid_request");
  const operationKey = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!operationKey.success || operationKey.data !== intent_key) return fail(c, "invalid_request");
  const decision = authorize(customer, {
    action: "order.submit_custom_request",
    resource: { type: "order" },
    operationKey: intent_key,
    fields: Object.keys(body),
  });
  if (!decision.allow) return fail(c, decision.code);

  const result = await submitCustomInquiry(c.env.SHOP_DB, {
    customerId: customer.ref,
    credentialId: customer.credentialId,
    intentKey: intent_key,
    originHost: "browser",
    description: body.request_text,
    ...(body.request_quantity === undefined ? {} : { quantity: body.request_quantity }),
    ...(body.request_preferences === undefined ? {} : { preferences: body.request_preferences }),
    ...(body.request_source_url === undefined ? {} : { sourceUrl: body.request_source_url }),
    ...(body.request_media_refs === undefined ? {} : { attachmentEvidenceIds: body.request_media_refs }),
  });
  if (!result.ok) {
    switch (result.errorCode) {
      case "invalid_attachment":
        return c.json({ error_code: "invalid_attachment" }, 400);
      case "paused":
        return fail(c, "paused");
      case "intent_conflict":
        return fail(c, "operation_key_reused");
      case "stale_notification_channel":
      case "session_changed":
        return fail(c, "state_conflict");
      case "account_deleted":
      case "account_deletion_pending":
      case "reachability_required":
      case "customer_not_found":
        return c.json({ error_code: result.errorCode }, 403);
      default:
        return fail(c, "invalid_request");
    }
  }
  if (result.outcome === "created" && body.acquisition_link_slug) {
    await bindOrderAcquisition(c.env.SHOP_DB, {
      orderId: result.order.id,
      orderRef: result.order.orderRef,
      linkSlug: body.acquisition_link_slug,
      ...(body.acquisition_event_id ? { linkEventId: body.acquisition_event_id } : {}),
      direction: "china_agency",
      observedAt: result.order.createdAt,
    }).catch(() => undefined);
  }
  return c.json({
    public_ref: result.order.orderRef,
    // Stable submission receipt. For current state the client reads the list.
    order_status: "inquiry_submitted",
    revision: 1,
    request_text: result.item.inquiryDescription,
    request_quantity: result.item.quantity,
  }, result.outcome === "created" ? 201 : 200);
});

customerRequests.get("/custom-requests", async (c) => {
  const customer = c.get("principal");
  const decision = authorize(customer, {
    action: "order.read",
    resource: { type: "order", ownerRef: customer.ref },
  });
  if (!decision.allow) return fail(c, decision.code);
  if (!(await canAccessRestrictedService(c.env.SHOP_DB, customer.ref)).allowed) return fail(c, "not_found");

  // Bounded, owner-scoped read. Older clients retain the original receipt
  // shape; only the exact owner rejection on this revision can explain it.
  const outcomes = c.req.query("outcomes") === "1";
  const outcomeColumn = outcomes ? `, CASE
    WHEN o.order_status = 'cancelled' AND o.contract_model = 'wakalah_agency' THEN (
      SELECT CASE e.reason WHEN 'source_unavailable' THEN 'not_found'
        WHEN 'unsupported_item' THEN 'unsupported' END
      FROM order_material_events e WHERE e.order_id = o.id AND e.operation_key = o.last_operation_key
        AND e.event_type = 'quote_rejected_by_owner' AND e.actor_type = 'owner'
      LIMIT 1
    ) END AS quote_unavailable_reason` : "";
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT o.order_ref AS public_ref, o.order_status, o.revision,
            i.inquiry_description AS request_text, i.quantity AS request_quantity${outcomeColumn}
     FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id
     WHERE o.customer_id = ? AND o.order_kind = 'custom_inquiry' AND i.line_no = 1
     ORDER BY o.created_at DESC, o.id DESC LIMIT 51`,
  ).bind(customer.ref).all();
  return c.json({ requests: rows.results.slice(0, 50), has_more: rows.results.length > 50,
    // A request sent before a channel was connected waits for one tap.
    ...(outcomes ? { reachable: (await checkNotificationReadiness(c.env.SHOP_DB, customer.ref)).ready } : {}) });
});

// Older issued versions use zero for both an unspecified cost and an
// explicit zero. No immutable evidence distinguishes them, so omit both.
function hasDisclosedQuoteCost(value: number | null): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

customerRequests.get("/custom-requests/:ref/checkout", async (c) => {
  const customer = c.get("principal");
  const ref = c.req.param("ref");
  if (!/^[A-Z0-9-]{8,64}$/.test(ref)) return fail(c, "not_found");
  const decision = authorize(customer, { action: "order.read", resource: { type: "order", ownerRef: customer.ref } });
  if (!decision.allow) return fail(c, decision.code);
  if (!(await canAccessRestrictedService(c.env.SHOP_DB, customer.ref)).allowed) return fail(c, "not_found");
  const row = await c.env.SHOP_DB.prepare(
    `SELECT o.order_ref, o.order_status, i.inquiry_description, i.quantity, q.quote_revision,
            q.status AS quote_status, q.expires_at, q.quoted_total_tjs_minor, q.currency,
            q.quantity AS offered_quantity, q.service_fee_tjs_minor, q.shipping_estimate_tjs_minor,
            EXISTS (SELECT 1 FROM custom_quote_checkout_bindings a WHERE a.quote_id = q.id AND a.order_id = o.id) AS agreement_configured,
            EXISTS (SELECT 1 FROM custom_quote_checkout_acceptances a WHERE a.quote_id = q.id AND a.order_id = o.id
              AND a.customer_id = o.customer_id AND q.accepted_at IS NOT NULL) AS agreement_accepted,
            (SELECT e.event_type FROM order_material_events e WHERE e.order_id = o.id
              AND e.event_type IN ('quote_held_by_owner', 'quote_rejected_by_owner', 'quote_issued', 'quote_reissued')
              ORDER BY e.created_at DESC, e.rowid DESC LIMIT 1) AS owner_decision
     FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id
     LEFT JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
        AND q.channel = 'custom_inquiry' AND q.contract_model = 'wakalah_agency'
     WHERE o.customer_id = ? AND o.order_ref = ? AND o.order_kind = 'custom_inquiry'
       AND o.contract_model = 'wakalah_agency' AND i.line_no = 1 AND i.inquiry_description IS NOT NULL`,
  ).bind(customer.ref, ref).first<{
    order_ref: string; order_status: string; inquiry_description: string; quantity: number;
    quote_revision: number | null; quote_status: string | null; expires_at: string | null; offered_quantity: number | null;
    quoted_total_tjs_minor: number | null; currency: string | null;
    service_fee_tjs_minor: number | null; shipping_estimate_tjs_minor: number | null; owner_decision: string | null; agreement_configured: number; agreement_accepted: number;
  }>();
  if (row === null) return fail(c, "not_found");
  const decisionStates = c.req.query("decisions") === "1";
  const identity = { public_ref: row.order_ref, item_label: row.inquiry_description, quantity: row.quantity };
  // An expired offer cannot be newly accepted. But its already committed
  // consent is historical evidence and must never look expired or payable.
  if (decisionStates && row.agreement_accepted === 1) {
    return c.json({ ...identity, status: "accepted" } satisfies CustomerCustomCheckout, 200);
  }
  if (decisionStates && row.order_status === "cancelled" && row.owner_decision === "quote_rejected_by_owner") {
    return c.json({ public_ref: row.order_ref, item_label: row.inquiry_description, quantity: row.quantity, status: "rejected" } satisfies CustomerCustomCheckout, 200);
  }
  if (!["inquiry_submitted", "quote_pending", "quote_ready", "awaiting_payment", "expired"].includes(row.order_status)) {
    return fail(c, "state_conflict");
  }
  const deadline = row.expires_at === null ? NaN : Date.parse(row.expires_at);
  let result: CustomerCustomCheckout;
  if (decisionStates && row.order_status === "quote_pending" && row.owner_decision === "quote_held_by_owner") {
    result = { ...identity, status: "held" };
  } else if (row.order_status === "expired" || row.quote_status === "expired" ||
      (Number.isFinite(deadline) && deadline <= Date.now() && ["issued", "accepted"].includes(row.quote_status ?? ""))) {
    result = { ...identity, status: "expired" };
  } else if ((row.order_status === "quote_ready" || row.order_status === "awaiting_payment") &&
      (row.quote_status === "issued" || row.quote_status === "accepted") && row.currency === "TJS" &&
      typeof row.quote_revision === "number" && Number.isSafeInteger(row.quoted_total_tjs_minor) &&
      typeof row.offered_quantity === "number" && Number.isSafeInteger(row.offered_quantity) && row.offered_quantity > 0 &&
      (row.quoted_total_tjs_minor ?? 0) > 0 && Number.isFinite(deadline) && row.expires_at !== null) {
    // Old storefront builds strictly validate the original response shape.
    const includeBreakdown = c.req.query("breakdown") === "1";
    result = {
      ...identity, quantity: row.offered_quantity, status: "review", currency: "TJS", quote_revision: row.quote_revision,
      exact_total_minor: row.quoted_total_tjs_minor as number, deadline: new Date(deadline).toISOString(),
      ...(decisionStates && row.agreement_configured === 1 ? { agreement_configured: true } : {}),
      ...(includeBreakdown && hasDisclosedQuoteCost(row.service_fee_tjs_minor)
        ? { service_fee_minor: row.service_fee_tjs_minor } : {}),
      ...(includeBreakdown && hasDisclosedQuoteCost(row.shipping_estimate_tjs_minor)
        ? { shipping_estimate_minor: row.shipping_estimate_tjs_minor } : {}),
    };
  } else {
    result = { ...identity, status: "pending" };
  }
  return c.json(result, 200);
});

const pickupPreviewQuery = z.object({
  pickup_preview: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  order_revision: z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)),
  quote_revision: z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)),
}).strict();

customerRequests.get("/custom-requests/:ref/agreement", async (c) => {
  const principal = c.get("principal");
  const ref = c.req.param("ref");
  if (!/^[A-Z0-9-]{8,64}$/.test(ref)) return fail(c, "not_found");
  const auth = authorize(principal, { action: "order.read", resource: { type: "order", ownerRef: principal.ref } });
  if (!auth.allow) return fail(c, auth.code);
  if (!(await canAccessRestrictedService(c.env.SHOP_DB, principal.ref)).allowed) return fail(c, "not_found");
  const queries = c.req.queries();
  if ("pickup_preview" in queries || "order_revision" in queries || "quote_revision" in queries) {
    if (Object.values(queries).some((values) => values?.length !== 1)) return fail(c, "invalid_request");
    const request = pickupPreviewQuery.safeParse(c.req.query());
    if (!request.success) return fail(c, "invalid_request");
    const v = request.data;
    return c.json(await readCustomerPickupPreview(c.env.SHOP_DB, principal, ref, v.pickup_preview, v.order_revision, v.quote_revision),
      200, { "Cache-Control": "private, no-store" });
  }
  const agreement = await readCustomerCheckoutAgreement(c.env.SHOP_DB, principal, ref);
  return c.json(agreement, 200, { "Cache-Control": "private, no-store" });
});

customerRequests.post("/custom-requests/:ref/agreement", async (c) => {
  const ref = c.req.param("ref");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!/^[A-Z0-9-]{8,64}$/.test(ref)) return fail(c, "not_found");
  if (!key.success) return fail(c, "invalid_request");
  const result = await acceptCustomerReviewedQuote(c.env.SHOP_DB, c.get("principal"), ref, key.data, await jsonBody(c));
  if (result.outcome === "applied" || result.outcome === "replayed") {
    return c.json({ order_revision: result.order_revision, state: "accepted" }, 200, { "Cache-Control": "private, no-store" });
  }
  return fail(c, result.outcome);
});

customerRequests.get("/custom-requests/:ref/payment", async (c) => {
  const ref = c.req.param("ref");
  const principal = c.get("principal");
  if (!/^[A-Z0-9-]{8,64}$/.test(ref) || !(await canAccessRestrictedService(c.env.SHOP_DB, principal.ref)).allowed) return fail(c, "not_found");
  const receiptKey = operationKeySchema.optional().safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!receiptKey.success) return fail(c, "invalid_request");
  return c.json(await readReviewedCustomerPayment(c.env.SHOP_DB, principal, ref, receiptKey.data), 200, { "Cache-Control": "private, no-store" });
});

customerRequests.post("/custom-requests/:ref/payment", async (c) => {
  const ref = c.req.param("ref");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!/^[A-Z0-9-]{8,64}$/.test(ref)) return fail(c, "not_found");
  if (!key.success || !z.object({}).strict().safeParse(await jsonBody(c, 1024)).success) return fail(c, "invalid_request");
  const result = await prepareReviewedCustomerPayment(c.env.SHOP_DB, c.get("principal"), ref, key.data);
  if (!result) return fail(c, "not_found");
  return c.json(result, 200, { "Cache-Control": "private, no-store" });
});

customerRequests.post("/custom-requests/:ref/payment/receipt", async (c) => {
  const ref = c.req.param("ref");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = z.object({ evidence_ref: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/) }).strict().safeParse(await jsonBody(c, 1024));
  if (!/^[A-Z0-9-]{8,64}$/.test(ref)) return fail(c, "not_found");
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const r = await submitReviewedCustomerReceipt(c.env.SHOP_DB, c.get("principal"), ref, key.data, body.data.evidence_ref);
  if (r.outcome === "recorded" || r.outcome === "deduplicated") return c.json({ state: "review" }, 200, { "Cache-Control": "private, no-store" });
  if (r.outcome === "not_found" || r.outcome === "evidence_missing") return fail(c, "not_found");
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, "state_conflict");
});
