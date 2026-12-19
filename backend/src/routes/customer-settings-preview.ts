// C14.1/C14.2/C14.5. Read a minimized Shop account settings projection.
// A verified destination is a database fact, not delivery or device permission.
import { Hono } from "hono";
import { canAccessRestrictedService, getCustomerSettings } from "../account/deletion";
import { checkNotificationReadiness } from "../notifications/channels";
import { fail, type AppEnv } from "../http";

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
      locale: settings.locale,
      order_notifications_enabled: settings.orderNotificationsEnabled,
      promotional_notifications_enabled: settings.promotionalNotificationsEnabled,
    },
    destination,
  }, 200, { "Cache-Control": "private, no-store" });
});
customerSettingsPreview.all("/", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
