// C14.5 / B01.3: use the signed-in browser to start and finish delivery
// pairing. No endpoint changes login identities or submits a pending order.
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { CUSTOMER_SESSION_COOKIE } from "../auth/exchange";
import { confirmGoogleOnlyPairCode, startBotChatPairing } from "../bot/pair";
import { checkNotificationReadiness, revokeNotificationBinding } from "../notifications/channels";
import { fail, jsonBody, sameOriginWrite, type AppContext, type AppEnv } from "../http";

function browserCredential(c: AppContext): string | null {
  // Use the original browser credential only; do not issue a challenge through a service or agent.
  if (c.req.header("Authorization") !== undefined) return null;
  return getCookie(c, CUSTOMER_SESSION_COOKIE) ?? null;
}

export const customerBot = new Hono<AppEnv>();
customerBot.use("*", async (c, next) => {
  if (browserCredential(c) === null) return fail(c, "unauthorized");
  if (!sameOriginWrite(c)) return fail(c, "forbidden");
  await next();
});

// Pairing needs the live bot configuration. Reading or revoking one's stored
// Shop delivery choice is local and must still work after configuration is lost.
customerBot.use("/pair/*", async (c, next) => {
  if (!c.get("config").telegram) return fail(c, "forbidden");
  await next();
});

const challengeSchema = z.string().regex(/^bpr_[a-f0-9]{32}$/);
const confirmSchema = z.object({ return_code: z.string().trim().regex(/^BPC-[A-Z2-9]{4}-[A-Z2-9]{4}$/) }).strict();
const revokeSchema = z.object({ binding_revision: z.number().int().positive() }).strict();

customerBot.post("/pair/start", async (c) => {
  const sessionToken = browserCredential(c);
  const telegram = c.get("config").telegram;
  if (!sessionToken || !telegram) return fail(c, "forbidden");
  if (!z.object({}).strict().safeParse(await jsonBody(c, 1024)).success) return fail(c, "invalid_request");
  const result = await startBotChatPairing(c.env.SHOP_DB, { sessionToken });
  if (!result.ok) return fail(c, result.errorCode === "unauthorized" ? "unauthorized" : "forbidden");
  return c.json({ challenge_id: result.challengeId, mode: result.mode, bot_username: telegram.username,
    start_payload: result.startPayload, expires_at: result.expiresAt }, 201);
});

customerBot.get("/pair/status", async (c) => {
  const id = challengeSchema.safeParse(c.req.query("challenge_id"));
  if (!id.success) return fail(c, "invalid_request");
  const principal = c.get("principal");
  const row = await c.env.SHOP_DB.prepare(
    `SELECT status, expires_at, pending_binding_id FROM shop_bot_pair_challenges
     WHERE id = ? AND customer_id = ? AND initiating_credential_id = ?`,
  ).bind(id.data, principal.ref, principal.credentialId).first<{
    status: string; expires_at: string; pending_binding_id: string | null;
  }>();
  if (!row) return fail(c, "not_found");
  if (row.status === "confirmed" && row.pending_binding_id) {
    const verified = await checkNotificationReadiness(c.env.SHOP_DB, principal.ref);
    if (verified.ready && verified.activeBinding?.id === row.pending_binding_id && verified.activeBinding.channel === "telegram") {
      return c.json({ status: "confirmed", binding_revision: verified.bindingRevision });
    }
    return c.json({ status: "unavailable" });
  }
  if (row.expires_at <= new Date().toISOString() || !["pending", "awaiting_return_code"].includes(row.status)) {
    return c.json({ status: "unavailable" });
  }
  return c.json({ status: row.status });
});

customerBot.post("/pair/confirm", async (c) => {
  const token = browserCredential(c);
  if (!token) return fail(c, "unauthorized");
  const body = confirmSchema.safeParse(await jsonBody(c, 1024));
  if (!body.success) return fail(c, "invalid_request");
  const result = await confirmGoogleOnlyPairCode(c.env.SHOP_DB, { sessionToken: token, returnCode: body.data.return_code });
  if (!result.ok) return fail(c, result.errorCode === "owner_mismatch" ? "forbidden" :
    result.errorCode === "invalid_return_code" ? "invalid_request" : "state_conflict");
  return c.json({ status: "confirmed", binding_revision: result.bindingRevision }, 200);
});

customerBot.get("/binding", async (c) => {
  const current = await checkNotificationReadiness(c.env.SHOP_DB, c.get("principal").ref);
  return c.json({ binding_revision: current.ready && current.activeBinding?.channel === "telegram" ? current.bindingRevision : null });
});

customerBot.post("/binding/revoke", async (c) => {
  const body = revokeSchema.safeParse(await jsonBody(c, 1024));
  if (!body.success) return fail(c, "invalid_request");
  const customerId = c.get("principal").ref;
  const active = await checkNotificationReadiness(c.env.SHOP_DB, customerId);
  if (!active.ready || active.activeBinding?.channel !== "telegram") return fail(c, "state_conflict");
  const result = await revokeNotificationBinding(c.env.SHOP_DB, {
    customerId, bindingId: active.activeBinding.id, expectedRevision: body.data.binding_revision, reason: "customer_requested",
  });
  if (!result.revoked) return fail(c, "revision_conflict");
  return c.json({ status: "revoked" });
});
