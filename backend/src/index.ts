// Step 2.4. Isolated Shop Worker with deny-by-default route groups.
import { Hono } from "hono";
import type { Context } from "hono";
import { errorBody, REQUEST_ID_HEADER, type ErrorCode } from "@hsk-ai-shop/shared";
import { BindingError, validateEnv, type Env } from "./env";
import { health } from "./health";
import { resolveCredential, tokenKind } from "./auth/credentials";
import type { Principal, PrincipalKind } from "./auth/policy";

type AppEnv = { Bindings: Env; Variables: { requestId: string; principal: Principal } };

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

function responseHeaders(c: Context<AppEnv>): Record<string, string> {
  return {
    [REQUEST_ID_HEADER]: c.get("requestId"),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
}

app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  // Fail closed before any route touches a binding.
  validateEnv(c.env);
  await next();
  for (const [name, value] of Object.entries(responseHeaders(c))) c.header(name, value);
});

// Public.
app.get("/api/v1/health", (c) => c.json(health(), 200));
app.all("/api/v1/health", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Private route groups (step 3.1). Each group accepts one credential kind.
// No header or a malformed token: 401 without a database read. Unknown,
// revoked or expired token: 401. A live token of another kind: 403. A live
// token of the right kind reaches the group; a path with no route is 404.
// Customer browser sessions arrive with group 7; until then every group
// reads a Bearer token.
const GROUP_KIND: Record<string, PrincipalKind> = {
  owner: "owner",
  customer: "customer",
  agent: "agent",
  webhook: "service",
};

function bearer(header: string | undefined): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(header ?? "");
  return match?.[1] ?? null;
}

for (const [group, kind] of Object.entries(GROUP_KIND)) {
  app.use(`/api/v1/${group}`, requireKind(kind));
  app.use(`/api/v1/${group}/*`, requireKind(kind));
}

function requireKind(kind: PrincipalKind) {
  return async (c: Context<AppEnv>, next: () => Promise<void>) => {
    const token = bearer(c.req.header("Authorization"));
    if (token === null || tokenKind(token) === null) return fail(c, "unauthorized");
    const principal = await resolveCredential(c.env.SHOP_DB, token);
    if (principal === null) return fail(c, "unauthorized");
    if (principal.kind !== kind) return fail(c, "forbidden");
    c.set("principal", principal);
    await next();
  };
}

app.notFound((c) => fail(c, "not_found"));

app.onError((err, c) => {
  if (!c.get("requestId")) c.set("requestId", crypto.randomUUID());
  const requestId = c.get("requestId");
  // Log only a fixed label and the request id: never binding names,
  // messages, secrets or stack traces.
  console.error(err instanceof BindingError ? "binding validation failed" : "unhandled error", {
    requestId,
  });
  // The middleware may have thrown before adding these, so set them here.
  return fail(c, "internal_error", responseHeaders(c));
});

export default app;
