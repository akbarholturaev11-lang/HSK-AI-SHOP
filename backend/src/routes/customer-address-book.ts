// C13 saved addresses. Mount only behind the customer credential group.
import { Hono } from "hono";
import {
  customerAddressCreateSchema, customerAddressDefaultSchema, customerAddressIdSchema, customerAddressUpdateSchema,
  customerLocalityDirectorySchema, OPERATION_KEY_HEADER, operationKeySchema,
} from "@hsk-ai-shop/shared";
import { assertCustomerCanStartNewActivity, canAccessRestrictedService } from "../account/deletion";
import { editAddress, makeDefaultAddress, removeAddress, saveAddress, type AccountWriteOutcome } from "../account/writes";
import { fail, jsonBody, type AppContext, type AppEnv } from "../http";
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
      revision: item.revision,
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

const PRIVATE = { "Cache-Control": "private, no-store" };
const operationKey = (c: AppContext) => operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));

customerAddressBook.use("*", async (c, next) => {
  if (c.req.method !== "GET" && !(await assertCustomerCanStartNewActivity(c.env.SHOP_DB, c.get("principal").ref)).allowed) {
    return fail(c, "not_found");
  }
  await next();
});

export function accountWriteError(c: AppContext, outcome: Exclude<AccountWriteOutcome, "applied" | "replayed">) {
  return fail(c, outcome === "conflict" ? "revision_conflict" : outcome === "key_reused" ? "operation_key_reused"
    : outcome === "limit" ? "state_conflict" : outcome);
}

// The full number and the note are needed only to edit them, so the list never
// carries them: they leave alone, one address at a time.
customerAddressBook.get("/:id/contact", async (c) => {
  const id = customerAddressIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return fail(c, "not_found");
  const row = await c.env.SHOP_DB.prepare(`SELECT a.contact_phone, a.delivery_note FROM customer_addresses a JOIN customers u ON u.id = a.customer_id
    AND u.status = 'active' WHERE a.id = ? AND a.customer_id = ?`).bind(id.data, c.get("principal").ref).first<{ contact_phone: string; delivery_note: string | null }>();
  return row === null ? fail(c, "not_found") : c.json({ contact_phone: row.contact_phone, delivery_note: row.delivery_note }, 200, PRIVATE);
});

customerAddressBook.post("/", async (c) => {
  const key = operationKey(c), body = customerAddressCreateSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const r = await saveAddress(c.env.SHOP_DB, c.get("principal"), { key: key.data, body: body.data });
  if (r.outcome === "applied") return c.json({ id: r.id }, 201, PRIVATE);
  return r.outcome === "replayed" ? c.json({ id: r.id }, 200, PRIVATE) : accountWriteError(c, r.outcome);
});

customerAddressBook.put("/:id", async (c) => {
  const id = customerAddressIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return fail(c, "not_found");
  const key = operationKey(c), body = customerAddressUpdateSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const { expected_revision, ...fields } = body.data;
  const r = await editAddress(c.env.SHOP_DB, c.get("principal"), { key: key.data, id: id.data, expectedRevision: expected_revision, body: fields });
  return r.outcome === "applied" || r.outcome === "replayed" ? c.json({ id: id.data }, 200, PRIVATE) : accountWriteError(c, r.outcome);
});

customerAddressBook.post("/:id/default", async (c) => {
  const id = customerAddressIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return fail(c, "not_found");
  const key = operationKey(c), body = customerAddressDefaultSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const r = await makeDefaultAddress(c.env.SHOP_DB, c.get("principal"), { key: key.data, id: id.data, expectedRevision: body.data.expected_revision });
  return r.outcome === "applied" || r.outcome === "replayed" ? c.json({ id: id.data }, 200, PRIVATE) : accountWriteError(c, r.outcome);
});

customerAddressBook.delete("/:id", async (c) => {
  const id = customerAddressIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return fail(c, "not_found");
  const revision = customerAddressDefaultSchema.safeParse({ expected_revision: Number(c.req.query("revision")) });
  if (!revision.success) return fail(c, "invalid_request");
  const r = await removeAddress(c.env.SHOP_DB, c.get("principal"), { id: id.data, expectedRevision: revision.data.expected_revision });
  return r.outcome === "applied" ? c.json({ removed: r.removed }, 200, PRIVATE) : accountWriteError(c, r.outcome);
});
