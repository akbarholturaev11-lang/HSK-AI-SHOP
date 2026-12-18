// Step 2.4. Isolated Shop Worker with deny-by-default route groups.
// Step 3.1 adds one credential kind per group; step 3.2 adds operator
// sign-in, owner session cookies, same-origin writes, pause and step-up.
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { BindingError, validateEnv } from "./env";
import { health } from "./health";
import { resolveCredential, tokenKind } from "./auth/credentials";
import type { PrincipalKind } from "./auth/policy";
import { fail, responseHeaders, sameOriginWrite, type AppContext, type AppEnv } from "./http";
import { OWNER_COOKIE, operatorAuth } from "./routes/operator-auth";
import { owner } from "./routes/owner";
import { evidence } from "./routes/evidence";
import { jobs } from "./routes/jobs";
import { mcp } from "./adapters/mcp";

export const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  // Fail closed before any route touches a binding.
  c.set("config", validateEnv(c.env));
  await next();
  for (const [name, value] of Object.entries(responseHeaders(c))) c.header(name, value);
});

// Public.
app.get("/api/v1/health", (c) => c.json(health(), 200));
app.all("/api/v1/health", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
app.route("/api/v1/operator-auth", operatorAuth);

// Private route groups. Each group accepts one credential kind.
// - owner: the operator session cookie only (set by a passkey sign-in), and
//   every write must come from SHOP_ORIGIN. A customer, agent or service
//   credential never opens it.
// - customer, agent, webhook (service): a Bearer token of that kind. Customer
//   browser sessions arrive with group 7.
// No credential or a malformed one: 401 without a database read. Unknown,
// revoked or expired: 401. A live credential of another kind: 403. The right
// kind on a path with no route: 404.
function bearer(header: string | undefined): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(header ?? "");
  return match?.[1] ?? null;
}

function requireKind(kind: PrincipalKind) {
  return async (c: AppContext, next: () => Promise<void>) => {
    if (kind === "owner" && !sameOriginWrite(c)) return fail(c, "forbidden");
    const token = kind === "owner" ? (getCookie(c, OWNER_COOKIE) ?? null) : bearer(c.req.header("Authorization"));
    if (token === null || tokenKind(token) === null) return fail(c, "unauthorized");
    const principal = await resolveCredential(c.env.SHOP_DB, token);
    if (principal === null) return fail(c, "unauthorized");
    if (principal.kind !== kind) return fail(c, "forbidden");
    c.set("principal", principal);
    await next();
  };
}

const GROUP_KIND: Record<string, PrincipalKind> = {
  owner: "owner",
  customer: "customer",
  agent: "agent",
  webhook: "service",
};
for (const [group, kind] of Object.entries(GROUP_KIND)) {
  app.use(`/api/v1/${group}`, requireKind(kind));
  app.use(`/api/v1/${group}/*`, requireKind(kind));
}
app.route("/api/v1/owner", owner);
// Step 3.3. Private evidence, one router under each group that may use it.
// The webhook (service) group has no evidence route.
for (const group of ["owner", "customer", "agent"]) app.route(`/api/v1/${group}/evidence`, evidence);
// Step 3.7. Agent job API: REST and Remote MCP over the same command code.
app.route("/api/v1/agent/jobs", jobs);
app.route("/api/v1/agent/mcp", mcp);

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
