// S04.01k. The buyer's own support cases. A restricted account keeps this
// route: an open order or refund must never lose its way to the shop.
import { Hono } from "hono";
import { customerSupportCreateSchema, customerSupportListSchema, OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { fail, jsonBody, type AppEnv } from "../http";
import { createSupportCase, listOwnSupportCases } from "../support/cases";

const PRIVATE = { "Cache-Control": "private, no-store" };
export const customerSupport = new Hono<AppEnv>();

customerSupport.use("*", async (c, next) => {
  if (!(await canAccessRestrictedService(c.env.SHOP_DB, c.get("principal").ref)).allowed) return fail(c, "not_found");
  await next();
});

customerSupport.get("/", async (c) =>
  c.json(customerSupportListSchema.parse(await listOwnSupportCases(c.env.SHOP_DB, c.get("principal").ref)), 200, PRIVATE));

customerSupport.post("/", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = customerSupportCreateSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const result = await createSupportCase(c.env.SHOP_DB, c.get("principal"), { key: key.data, message: body.data.message, orderRef: body.data.order_ref });
  switch (result.outcome) {
    case "applied": return c.json({ case: result.case }, 201, PRIVATE);
    case "replayed": return c.json({ case: result.case }, 200, PRIVATE);
    case "revoked": return fail(c, "unauthorized");
    case "key_reused": return fail(c, "operation_key_reused");
    case "too_many": return fail(c, "state_conflict");
    default: return fail(c, result.outcome);
  }
});
