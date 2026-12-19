// Step 4.5. POST /api/v1/owner-bridge: exchange a parent admin assertion for
// a short-lived Shop owner credential. Answered only when the bridge is
// configured and the request comes from the parent admin origin. Every
// refusal is the same 401, so a caller cannot tell a bad signature from an
// unknown subject or a reused assertion.
import { Hono } from "hono";
import { exchangeAssertion } from "../auth/bridge";
import { fail, jsonBody, type AppEnv } from "../http";

export const ownerBridge = new Hono<AppEnv>();

ownerBridge.all("/", async (c) => {
  const bridge = c.get("config").bridge;
  if (bridge === null) return fail(c, "not_found");
  if (c.req.method !== "POST") return fail(c, "method_not_allowed", { Allow: "POST" });
  if (c.req.header("Origin") !== bridge.parentOrigin) return fail(c, "forbidden");
  const body = (await jsonBody(c, 4096)) as { assertion?: unknown } | undefined;
  if (!body || Object.keys(body).length !== 1 || typeof body.assertion !== "string") return fail(c, "invalid_request");
  const result = await exchangeAssertion(c.env.SHOP_DB, bridge, body.assertion);
  if (result.outcome !== "issued") return fail(c, "unauthorized");
  return c.json({ token: result.token, expires_at: result.expiresAt }, 200);
});
