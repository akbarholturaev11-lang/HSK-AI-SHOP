// C13. Only the owning account may read or revise an existing address. The
// legacy unguarded profile writer is never exposed through this router.
import { Hono } from "hono";
import { customerAddressEditRequestSchema, customerAddressIdSchema, customerLocalityDirectorySchema, OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { fail, jsonBody, type AppEnv } from "../http";
import { getProfilePreferences, listLocalities, listSavedAddresses } from "../profile";
import { editOwnedAddress, readOwnedAddressEdit } from "../profile/address-edit";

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

const privateRead={"Cache-Control":"private, no-store"};
customerAddressBook.get("/:id",async(c)=>{
  const p=c.get("principal");
  const id=customerAddressIdSchema.safeParse(c.req.param("id"));
  if(!id.success)return fail(c,"not_found");
  const result=await readOwnedAddressEdit(c.env.SHOP_DB,p,id.data);
  return result?c.json(result,200,privateRead):fail(c,"not_found");
});

customerAddressBook.patch("/:id",async(c)=>{
  const p=c.get("principal");
  const id=customerAddressIdSchema.safeParse(c.req.param("id"));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const patch=customerAddressEditRequestSchema.safeParse(await jsonBody(c,4096));
  if(!id.success)return fail(c,"not_found");
  if(!key.success||!patch.success)return fail(c,"invalid_request");
  const result=await editOwnedAddress(c.env.SHOP_DB,p,id.data,key.data,patch.data);
  if(result.outcome==="applied"||result.outcome==="replayed")return c.json({revision:result.revision,changed:result.changed},200,privateRead);
  if(result.outcome==="not_found")return fail(c,"not_found");
  if(result.outcome==="revoked")return fail(c,"unauthorized");
  if(result.outcome==="key_reused")return fail(c,"operation_key_reused");
  if(result.outcome==="invalid_locality")return fail(c,"invalid_request");
  if(result.outcome==="conflict")return fail(c,"revision_conflict");
  return fail(c,result.outcome);
});
