// C14.1/C14.2/C14.5. The buyer's Shop settings and account deletion request.
// A verified destination is a database fact, not delivery or device permission.
import { Hono } from "hono";
import { customerDeletionRequestSchema, customerSettingsUpdateSchema, OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { assertCustomerCanStartNewActivity, canAccessRestrictedService, getCustomerSettings } from "../account/deletion";
import { requestDeletion, saveSettings } from "../account/writes";
import { checkNotificationReadiness } from "../notifications/channels";
import { fail, jsonBody, type AppEnv } from "../http";
import { accountWriteError } from "./customer-address-book";

export const customerSettingsPreview = new Hono<AppEnv>();

customerSettingsPreview.get("/", async (c) => {
  const customer = c.get("principal");
  if (!customer) return fail(c, "unauthorized");
  if (customer.kind !== "customer") return fail(c, "forbidden");
  if (Object.keys(c.req.query()).length > 0) return fail(c, "invalid_request");

  const access = await canAccessRestrictedService(c.env.SHOP_DB, customer.ref);
  if (!access.allowed || access.minimalRecoveryOnly) return fail(c, "not_found");
  const [settings, readiness] = await Promise.all([
    getCustomerSettings(c.env.SHOP_DB, customer.ref),
    checkNotificationReadiness(c.env.SHOP_DB, customer.ref),
  ]);

  // An account restricted between the first guard and projection must not
  // receive private settings. No binding/evidence/identity IDs are selected in
  // the JSON response.
  if (readiness.reason === "customer_not_found" || readiness.reason === "customer_not_active") {
    return fail(c, "not_found");
  }

  const binding = readiness.ready ? readiness.activeBinding : null;
  const verified = binding ? Date.parse(binding.verifiedAt) : NaN;
  const destination = binding && Number.isFinite(verified) ? {
    status: "verified_destination" as const,
    channel: binding.channel,
    verified_at: new Date(verified).toISOString(),
  } : { status: "not_verified" as const };

  return c.json({
    preferences: {
      source: settings.updatedAt === null ? "defaults" as const : "saved" as const,
      revision: settings.revision,
      locale: settings.locale,
      order_notifications_enabled: settings.orderNotificationsEnabled,
      promotional_notifications_enabled: settings.promotionalNotificationsEnabled,
    },
    destination,
    ...(c.get("config").telegram ? { telegram_pairing_available: true } : {}),
  }, 200, { "Cache-Control": "private, no-store" });
});
customerSettingsPreview.put("/", async (c) => {
  const customer = c.get("principal");
  if (!(await assertCustomerCanStartNewActivity(c.env.SHOP_DB, customer.ref)).allowed) return fail(c, "not_found");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = customerSettingsUpdateSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const r = await saveSettings(c.env.SHOP_DB, customer, { key: key.data, body: body.data });
  return r.outcome === "applied" || r.outcome === "replayed"
    ? c.json({ revision: r.revision }, 200, { "Cache-Control": "private, no-store" }) : accountWriteError(c, r.outcome);
});
customerSettingsPreview.all("/", (c) => fail(c, "method_not_allowed", { Allow: "GET, PUT" }));

// S15.03a A11: one confirmed request. A restricted account may repeat it to
// check again; the answer never lists which record is still open.
customerSettingsPreview.post("/deletion", async (c) => {
  const customer = c.get("principal");
  if (!(await canAccessRestrictedService(c.env.SHOP_DB, customer.ref)).allowed) return fail(c, "not_found");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success || !customerDeletionRequestSchema.safeParse(await jsonBody(c)).success) return fail(c, "invalid_request");
  const r = await requestDeletion(c.env.SHOP_DB, customer, { key: key.data });
  return r.outcome === "applied" || r.outcome === "replayed"
    ? c.json({ status: r.status }, 200, { "Cache-Control": "private, no-store" }) : accountWriteError(c, r.outcome);
});
customerSettingsPreview.all("/deletion", (c) => fail(c, "method_not_allowed", { Allow: "POST" }));

// C14.3 P: reading the state never requests or finishes a deletion.
// Keep the existing restricted account's ability to understand its own case
// without sending its reason, identifiers or individual obligations.
customerSettingsPreview.get("/deletion-status", async (c) => {
  const customer = c.get("principal");
  if (!customer) return fail(c, "unauthorized");
  if (customer.kind !== "customer") return fail(c, "forbidden");
  if (Object.keys(c.req.query()).length > 0) return fail(c, "invalid_request");
  const row = await c.env.SHOP_DB.prepare(`
    SELECT c.status AS account_status, r.status AS request_status, r.requested_at,
      EXISTS (SELECT 1 FROM account_obligations o WHERE o.customer_id=c.id AND o.status='open') AS open_obligations
    FROM customers c LEFT JOIN account_deletion_requests r ON r.customer_id=c.id
    WHERE c.id=? AND c.status IN ('active','restricted')
  `).bind(customer.ref).first<{
    account_status: "active" | "restricted"; request_status: "pending_obligations" | "completed" | null;
    requested_at: string | null; open_obligations: 0 | 1;
  }>();
  if (!row) return fail(c, "not_found");
  const privateRead = { "Cache-Control": "private, no-store" };
  const requested = row.requested_at ? Date.parse(row.requested_at) : NaN;
  if (row.account_status === "restricted" && row.request_status === "pending_obligations" && Number.isFinite(requested)) {
    return c.json({ status: "pending", requested_at: new Date(requested).toISOString(), open_obligations: row.open_obligations === 1 }, 200, privateRead);
  }
  return c.json({ status: row.request_status === null ? "none" : "unavailable" }, 200, privateRead);
});
customerSettingsPreview.all("/deletion-status", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
