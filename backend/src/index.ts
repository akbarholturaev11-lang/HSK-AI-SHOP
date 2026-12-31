// Step 2.4. Isolated Shop Worker with deny-by-default route groups.
// Step 3.1 adds one credential kind per group; step 3.2 adds operator
// sign-in, owner session cookies, same-origin writes, pause and step-up.
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { projectCommittedShopOrderNotices } from "./notifications/order-projector";
import { dispatchShopBotNotifications } from "./bot/notification-sender";
import { BindingError, validateEnv, type Env, type ValidatedEnv } from "./env";
import { health } from "./health";
import { isMcpOAuthToken, isMcpUploadToken, resolveCredential, tokenKind } from "./auth/credentials";
import { mcpOAuth, mcpChallenge } from "./routes/mcp-oauth";
import { MCP_PATH, MCP_UPLOAD_PATH, resourceUrl } from "./auth/mcp-oauth-clients";
import type { PrincipalKind } from "./auth/policy";
import { fail, responseHeaders, sameOriginWrite, type AppContext, type AppEnv } from "./http";
import { OWNER_COOKIE, operatorAuth } from "./routes/operator-auth";
import { owner } from "./routes/owner";
import { agentCatalog } from "./routes/agent-catalog";
import { evidence } from "./routes/evidence";
import { pruneExpiredReferencePhotos } from "./evidence/store";
import { jobs } from "./routes/jobs";
import { expireLeases } from "./jobs";
import { ownerLinks, publicLinks } from "./links";
import { ownerAnalytics } from "./analytics";
import { ownerFeedback, runAbandonmentFeedbackTurn } from "./feedback";
import { ownerRecommendations } from "./recommendations";
import { ownerReports } from "./reports";
import { customerRewards, ownerRewards, publicRewards } from "./rewards";
import { dispatchScheduledMarketingPublications, ownerMarketing } from "./marketing";
import { mcp } from "./adapters/mcp";
import { ownerBridge } from "./routes/owner-bridge";
import { publicCatalog } from "./routes/public-catalog";
import { publicChannels } from "./catalog/offers";
import { sendParentSnapshot } from "./parent/snapshot";
import { sendOwnerNotices } from "./parent/owner-notices";
import { remindBuyersToCollect } from "./reports/schedule";
import { processDueExpiredQuotes } from "./quotes/expiry";
import { updateBankRates } from "./pricing/bank-rates";
import { scheduleSystemDueSourceChecks } from "./pricing/source";
import { customerAuth } from "./routes/customer-auth";
import { customerRequests } from "./routes/customer-requests";
import { customerPaymentHistory } from "./routes/customer-payment-history";
import { customerFavorites } from "./routes/customer-favorites";
import { customerReturns } from "./routes/customer-returns";
import { customerAddressBook } from "./routes/customer-address-book";
import { customerInbox } from "./routes/customer-inbox";
import { customerSupport } from "./routes/customer-support";
import { continueAccountDeletions } from "./account/deletion";
import { customerSettingsPreview } from "./routes/customer-settings-preview";
import { CUSTOMER_SESSION_COOKIE } from "./auth/exchange";
import { customerBot } from "./routes/customer-bot";
import { telegramWebhooks } from "./routes/telegram-webhook";
import { seoRoutes } from "./seo";

export const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  // Fail closed before any route touches a binding.
  c.set("config", validateEnv(c.env));
  await next();
  for (const [name, value] of Object.entries(responseHeaders(c))) {
    if (name !== "Cache-Control" || c.get("sharedCache") !== true) c.header(name, value);
  }
});

// Step 4.5. Cross-origin access for the single admin panel: only the parent
// admin origin, only the owner routes and the bridge exchange, Bearer only
// (no cookies are sent or accepted cross-origin).
const BRIDGE_PATHS = /^\/api\/v1\/(owner(\/.*)?|owner-bridge\/?)$/;
app.use("*", async (c, next) => {
  const bridge = c.get("config").bridge;
  const origin = c.req.header("Origin");
  if (bridge === null || origin !== bridge.parentOrigin || !BRIDGE_PATHS.test(c.req.path)) return next();
  const cors = { "Access-Control-Allow-Origin": bridge.parentOrigin, Vary: "Origin" };
  if (c.req.method === "OPTIONS") {
    return c.body(null, 204, {
      ...cors,
      "Access-Control-Allow-Methods": "GET, POST, PATCH",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Content-Digest, Idempotency-Key, X-Step-Up-Receipt",
      "Access-Control-Max-Age": "600",
    });
  }
  await next();
  for (const [name, value] of Object.entries(cors)) c.header(name, value);
  c.header("Access-Control-Expose-Headers", "X-Request-Id, Content-Disposition");
});

// Public.
app.get("/api/v1/health", (c) => c.json(health(), 200));
app.all("/api/v1/health", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));
app.route("/api/v1/catalog", publicCatalog);
app.route("/", mcpOAuth);
app.route("/", seoRoutes);
app.route("/api/v1/auth", customerAuth);
app.route("/api/v1/webhooks", telegramWebhooks);
app.route("/api/v1/operator-auth", operatorAuth);
app.route("/api/v1/owner-bridge", ownerBridge);

// Private route groups. Each group accepts one credential kind.
// - owner: the operator session cookie (set by a passkey sign-in), with every
//   write from SHOP_ORIGIN; or, step 4.5, a bridge owner credential as a
//   Bearer token from the parent admin origin. Each kind of owner credential
//   works only on its own path. A customer, agent or service credential
//   never opens it.
// - customer, agent, webhook (service): a Bearer token of that kind. Customer
//   browser sessions arrive with group 7.
// No credential or a malformed one: 401 without a database read. Unknown,
// revoked or expired: 401. A live credential of another kind: 403. The right
// kind on a path with no route: 404.
function bearer(header: string | undefined): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(header ?? "");
  return match?.[1] ?? null;
}

// Which owner token a request carries: the bridge Bearer token from the
// parent admin origin, otherwise the session cookie with same-origin writes.
function ownerToken(c: AppContext): { token: string | null; bridge: boolean } | "forbidden" {
  const header = c.req.header("Authorization");
  const bridge = c.get("config").bridge;
  // From the parent admin origin only the Bearer path exists, so a cookie the
  // browser might attach there never authenticates.
  if (bridge !== null && c.req.header("Origin") === bridge.parentOrigin) {
    return { token: bearer(header), bridge: true };
  }
  if (!sameOriginWrite(c)) return "forbidden";
  return { token: getCookie(c, OWNER_COOKIE) ?? null, bridge: false };
}

function requireKind(kind: PrincipalKind) {
  return async (c: AppContext, next: () => Promise<void>) => {
    let token: string | null;
    let viaBridge = false;
    if (kind === "owner") {
      const found = ownerToken(c);
      if (found === "forbidden") return fail(c, "forbidden");
      ({ token, bridge: viaBridge } = found);
    } else if (kind === "customer") {
      const headerToken = bearer(c.req.header("Authorization"));
      if (headerToken !== null) {
        token = headerToken;
      } else {
        const cookieToken = getCookie(c, CUSTOMER_SESSION_COOKIE) ?? null;
        if (cookieToken !== null && !sameOriginWrite(c)) return fail(c, "forbidden");
        token = cookieToken;
      }
    } else {
      token = bearer(c.req.header("Authorization"));
    }
    const config = c.get("config");
    const mcpResource = kind === "agent" && c.req.path === MCP_PATH;
    const unauthorized = () => fail(c, "unauthorized", mcpResource && config.mcpOwnerOAuth
      ? { "WWW-Authenticate": mcpChallenge(config.origin, token !== null) } : undefined);
    if (token === null || tokenKind(token) === null) return unauthorized();
    const permit = isMcpUploadToken(token), oauth = permit || isMcpOAuthToken(token);
    const allowed = permit ? c.req.path === MCP_UPLOAD_PATH && c.req.method === "POST" : mcpResource;
    if (oauth && (!allowed || !config.mcpOwnerOAuth)) return unauthorized();
    const principal = await resolveCredential(c.env.SHOP_DB, token);
    if (principal === null) return unauthorized();
    if (oauth && (!principal.mcpOAuth || principal.mcpOAuthResource !== resourceUrl(config.origin))) return unauthorized();
    if (principal.kind !== kind) return fail(c, "forbidden");
    // A bridge credential never works as a cookie, nor a session as a Bearer.
    if (kind === "owner" && (principal.via === "bridge") !== viaBridge) return fail(c, "unauthorized");
    c.set("principal", principal);
    await next();
  };
}

// A message leaves right after the write it is about: the price to the buyer, a
// new request to the owner. The answer never waits for it, and the hourly turn
// repeats what failed.
const TELLS_BUYER = /^\/api\/v1\/(?:owner|agent)\//;
const TELLS_OWNER = /^\/api\/v1\/(?:customer\/(?:orders|returns|support)|agent|webhooks)(?:\/|$)/;
app.use("/api/v1/*", async (c, next) => {
  await next();
  if (c.req.method === "GET" || c.req.method === "OPTIONS" || c.res.status >= 400) return;
  const buyer = TELLS_BUYER.test(c.req.path), owner = TELLS_OWNER.test(c.req.path);
  if (!buyer && !owner) return;
  const { env } = c, config = c.get("config"), now = new Date();
  // Read outside the Worker, in a test that calls the app itself, there is no context.
  let context: Pick<ExecutionContext, "waitUntil">;
  try { context = c.executionCtx; } catch { return; }
  if (buyer) context.waitUntil(buyerNoticeTurn(env, config, now, "new"));
  if (owner) context.waitUntil(ownerNoticeTurn(env, config, now));
});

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
app.route("/", publicLinks);
app.route("/api/v1/public/rewards", publicRewards);
app.route("/api/v1/owner", owner);
app.route("/api/v1/customer/orders", customerRequests);
app.route("/api/v1/customer/bot", customerBot);
app.route("/api/v1/customer/inbox", customerInbox);
app.route("/api/v1/customer/settings", customerSettingsPreview);
app.route("/api/v1/customer/support", customerSupport);
app.route("/api/v1/customer/addresses", customerAddressBook);
app.route("/api/v1/customer/returns", customerReturns);
app.route("/api/v1/customer/favorites", customerFavorites);
app.route("/api/v1/customer/payment-history", customerPaymentHistory);
app.route("/api/v1/customer/rewards", customerRewards);
app.route("/api/v1/owner/links", ownerLinks);
app.route("/api/v1/owner/marketing", ownerMarketing);
app.route("/api/v1/owner/analytics", ownerAnalytics);
app.route("/api/v1/owner/feedback", ownerFeedback);
app.route("/api/v1/owner/recommendations", ownerRecommendations);
app.route("/api/v1/owner/reports", ownerReports);
app.route("/api/v1/owner/rewards", ownerRewards);
// Step 3.3. Private evidence, one router under each group that may use it.
// The webhook (service) group has no evidence route.
for (const group of ["owner", "customer", "agent"]) app.route(`/api/v1/${group}/evidence`, evidence);
// Step 3.7 + P1. Agent job API (REST + Remote MCP) and scoped catalog/intake/media/marketing API.
app.route("/api/v1/agent/jobs", jobs);
app.route("/api/v1/agent/mcp", mcp);
app.route("/api/v1/agent/marketing", ownerMarketing);
app.route("/api/v1/agent", agentCatalog);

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

// Existing upkeep: jobs whose runner went silent, expired reference photos,
// waiting account deletions and already-planned Telegram notices.
async function customerTurn(env: Env, config: ValidatedEnv, now: Date): Promise<void> {
  try {
    await expireLeases(env.SHOP_DB, now);
  } catch {
    // The next claim releases lapsed leases too.
    console.error("job lease turn failed");
  }
  if (config.customReferenceTtlSeconds !== null) {
    try {
      await pruneExpiredReferencePhotos(env.SHOP_DB, env.SHOP_MEDIA, now);
    } catch {
      // An expired photo is not served anyway; the next turn deletes it.
      console.error("reference photo turn failed");
    }
  }
  try {
    await continueAccountDeletions(env.SHOP_DB, now);
  } catch {
    // Planned notices still go out; the next turn tries the deletions again.
    console.error("account deletion turn failed");
  }
  await quoteExpiryTurn(env, now);
  await feedbackTurn(env, config, now);
  await sourceCheckTurn(env, now);
  await buyerNoticeTurn(env, config, now, "all");
  await ownerNoticeTurn(env, config, now, true);
}

// Task 9.4. Expires overdue unpaid quotes (holding unresolved funds and honoring
// auto-renew when enabled). Never throws into sibling Cron turns.
async function quoteExpiryTurn(env: Env, now: Date): Promise<void> {
  try {
    await processDueExpiredQuotes(env.SHOP_DB, now);
  } catch {
    console.error("quote expiry turn failed");
  }
}

// Task 16.5. Opens and dispatches due neutral abandonment feedback attempts.
// Strictly no-op while `feedback_feature_config.enabled = 0` or paused.
async function feedbackTurn(env: Env, config: ValidatedEnv, now: Date): Promise<void> {
  if (config.telegram === null) return;
  try {
    await runAbandonmentFeedbackTurn(env.SHOP_DB, config.telegram, { now });
  } catch {
    console.error("feedback turn failed");
  }
}

async function buyerNoticeTurn(env: Env, { telegram, origin }: ValidatedEnv, now: Date, send: "new" | "all"): Promise<void> {
  if (!telegram?.noticesFrom || now.toISOString() < telegram.noticesFrom) return;
  try {
    if (send === "all") await remindBuyersToCollect(env.SHOP_DB, now);
    const { projected } = await projectCommittedShopOrderNotices(env.SHOP_DB, now, telegram.noticesFrom);
    if (projected > 0 || send === "all") await dispatchShopBotNotifications(env.SHOP_DB, telegram, origin, { now });
  } catch {
    console.error("buyer notice turn failed");
  }
}

async function ownerNoticeTurn(env: Env, config: ValidatedEnv, now: Date, timed = false): Promise<void> {
  try {
    await sendOwnerNotices(env.SHOP_DB, config.parentSnapshot, { shopOrigin: config.origin, now, timed });
  } catch {
    console.error("owner notice turn failed");
  }
}

// PLAN S14.03a. The catalog snapshot for HSK AI. Its failure stays here: the
// log line carries no address, token or catalog.
async function snapshotTurn(env: Env, config: ValidatedEnv, now: Date): Promise<void> {
  try {
    await sendParentSnapshot(env.SHOP_DB, config.parentSnapshot, {
      shopOrigin: config.origin, now, ...publicChannels(config),
    });
  } catch {
    console.error("parent snapshot turn failed");
  }
}

// Panel plan 4.3. Sends queued organic social posts to the accounts the owner
// named, after revalidating price, stock and pause. Stays off until
// marketing.posts is on and SHOP_ZERNIO_API_KEY is configured.
async function marketingTurn(env: Env, config: ValidatedEnv, now: Date): Promise<void> {
  if (config.zernio === null) return;
  try {
    await dispatchScheduledMarketingPublications(env.SHOP_DB, config.zernio, config.origin, { now });
  } catch {
    console.error("marketing publish turn failed");
  }
}

// PLAN S06.04a. Queues overdue 12h/24h monitored supplier sources as
// `catalog.source_check` agent jobs; respects automation pause and dedupes.
async function sourceCheckTurn(env: Env, now: Date): Promise<void> {
  try {
    await scheduleSystemDueSourceChecks(env.SHOP_DB, now);
  } catch {
    console.error("source check schedule turn failed");
  }
}

// No Cron is configured by this patch. A separately approved trigger can
// drain only already-planned customer Telegram deliveries and, when its own
// switch is on, send the catalog snapshot to HSK AI, post queued organic social
// posts to owner-named accounts, queue overdue monitored source checks, and
// look up the banks' rates, never commerce.
export default Object.assign(app, {
  async scheduled(_controller: ScheduledController, env: Env) {
    const config = validateEnv(env);
    const now = new Date();
    if (config.unknownSettings.length > 0) console.error("unknown settings", config.unknownSettings);
    try {
      await customerTurn(env, config, now);
    } finally {
      // The banks' rates never throw; snapshot and social turns run independently.
      await Promise.all([
        config.bankRates ? updateBankRates(env.SHOP_DB) : undefined,
        snapshotTurn(env, config, now),
        marketingTurn(env, config, now),
      ]);
    }
  },
});
