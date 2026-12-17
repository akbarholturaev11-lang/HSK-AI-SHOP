// Step 2.4. Isolated Shop Worker with deny-by-default route groups.
import { Hono } from "hono";
import type { Context } from "hono";
import { errorBody, REQUEST_ID_HEADER, type ErrorCode } from "@hsk-ai-shop/shared";
import { BindingError, validateEnv, type Env } from "./env";
import { health } from "./health";

type AppEnv = { Bindings: Env; Variables: { requestId: string } };

const STATUS: Record<ErrorCode, 400 | 401 | 403 | 404 | 405 | 409 | 500> = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  revision_conflict: 409,
  internal_error: 500,
};

function fail(c: Context<AppEnv>, code: ErrorCode, headers?: Record<string, string>) {
  return c.json(errorBody(code), STATUS[code], headers);
}

export const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  // Fail closed before any route touches a binding.
  validateEnv(c.env);
  await next();
  c.header(REQUEST_ID_HEADER, c.get("requestId"));
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});

// Public.
app.get("/api/v1/health", (c) => c.json(health(), 200));
app.all("/api/v1/health", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Private route groups. No authentication exists yet (step 3.1), so every
// request is denied without reading any row.
for (const group of ["owner", "customer", "agent", "webhook"] as const) {
  app.all(`/api/v1/${group}`, (c) => fail(c, "unauthorized"));
  app.all(`/api/v1/${group}/*`, (c) => fail(c, "unauthorized"));
}

app.notFound((c) => fail(c, "not_found"));

app.onError((err, c) => {
  // Never return stack traces, binding names or messages to the client.
  if (err instanceof BindingError) console.error("binding validation failed");
  else console.error("unhandled error");
  if (!c.get("requestId")) c.set("requestId", crypto.randomUUID());
  return fail(c, "internal_error");
});

export default app;
