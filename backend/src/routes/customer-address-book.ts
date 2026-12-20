// C13 read model. Mount only behind the existing customer credential group;
// do not expose profile-service mutations without guarded revisions/idempotency.
import { Hono } from "hono";
import { customerLocalityDirectorySchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { fail, type AppEnv } from "../http";
import { getProfilePreferences, listLocalities, listSavedAddresses } from "../profile";

export const customerAddressBook = new Hono<AppEnv>();

customerAddressBook.get("/", async (c) => {
  const principal = c.get("principal");
  if (!principal) return fail(c, "unauthorized");
  if (principal.kind !== "customer") return fail(c, "forbidden");
  const db = c.env.SHOP_DB;
  const account = await canAccessRestrictedService(db, principal.ref);
  if (!account.allowed || account.minimalRecoveryOnly) return fail(c, "not_found");
  const [addressPage, preference] = await Promise.all([
    listSavedAddresses(db, principal.ref, 51), getProfilePreferences(db, principal.ref),
  ]);
  const items = addressPage.slice(0, 50);
  const ids = [...new Set([...items.map((item) => item.localityId), ...(preference.defaultLocalityId ? [preference.defaultLocalityId] : [])])];
  const activeLocalities = ids.length === 0 ? [] : (await db.prepare(
    `SELECT id, label_tj, label_ru FROM delivery_localities WHERE status = 'ACTIVE' AND id IN (${ids.map(() => "?").join(",")})`,
  ).bind(...ids).all<{ id: string; label_tj: string; label_ru: string }>()).results;
  const active = new Set(activeLocalities.map((item) => item.id));
  const locality = activeLocalities.find((item) => item.id === preference.defaultLocalityId);
  return c.json({
    addresses: items.map((item) => ({
      id: item.id,
      label: item.label,
      recipient_name: item.recipientName,
      masked_phone: item.maskedPhone,
      locality: {
        id: item.localityId, label_tj: item.localityLabelTj, label_ru: item.localityLabelRu,
        available: active.has(item.localityId),
      },
      street: item.streetDetails,
      is_default: item.isDefault,
    })),
    has_more: addressPage.length > 50,
    default_locality: locality ?? null,
    default_locality_unavailable: preference.defaultLocalityId !== null && !locality,
  }, 200, { "Cache-Control": "private, no-store" });
});

// C06.2/C13 locality search: reuse the one owner-managed directory, never
// infer carrier coverage, availability of shipments or a payable rate.
customerAddressBook.get("/localities", async (c) => {
  const customer = c.get("principal");
  if (!customer) return fail(c, "unauthorized");
  if (customer.kind !== "customer") return fail(c, "forbidden");
  const access = await canAccessRestrictedService(c.env.SHOP_DB, customer.ref);
  if (!access.allowed || access.minimalRecoveryOnly) return fail(c, "not_found");
  const rows = await listLocalities(c.env.SHOP_DB, 501);
  return c.json(customerLocalityDirectorySchema.parse({
    localities: rows.slice(0, 500).map((row) => ({
      id: row.id, label_tj: row.labelTj, label_ru: row.labelRu, region_tj: row.regionTj, region_ru: row.regionRu,
    })),
    has_more: rows.length > 500,
  }), 200, { "Cache-Control": "private, no-store" });
});
