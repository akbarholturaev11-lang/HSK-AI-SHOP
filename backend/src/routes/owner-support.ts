// S04.01k. The owner reads buyers' messages and answers them.
import { Hono } from "hono";
import { OPERATION_KEY_HEADER, operationKeySchema, ownerSupportAnswerSchema, ownerSupportListSchema, supportCaseIdSchema } from "@hsk-ai-shop/shared";
import { fail, jsonBody, type AppEnv } from "../http";
import { answerSupportCase, listSupportCases } from "../support/cases";

export const ownerSupport = new Hono<AppEnv>();

ownerSupport.get("/support", async (c) => {
  const view = c.req.query("view") ?? "open";
  if (view !== "open" && view !== "resolved") return fail(c, "invalid_request");
  return c.json(ownerSupportListSchema.parse(await listSupportCases(c.env.SHOP_DB, view)), 200);
});

ownerSupport.post("/support/:id", async (c) => {
  const id = supportCaseIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return fail(c, "not_found");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = ownerSupportAnswerSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const result = await answerSupportCase(c.env.SHOP_DB, c.get("principal"), { key: key.data, id: id.data, body: body.data });
  switch (result.outcome) {
    case "applied": case "replayed": return c.json({ case: result.case }, 200);
    case "conflict": return fail(c, "revision_conflict");
    case "key_reused": return fail(c, "operation_key_reused");
    default: return fail(c, result.outcome);
  }
});
