// Step 3.2. Public operator sign-in ceremonies. Every POST must come from
// SHOP_ORIGIN. A session exists only after a verified passkey assertion.
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import {
  beginLogin,
  beginRegistration,
  finishLogin,
  finishRegistration,
  SESSION_TTL_SECONDS,
} from "../auth/operator";
import { resolveCredential, revokeCredential } from "../auth/credentials";
import { fail, jsonBody, sameOriginWrite, type AppContext, type AppEnv } from "../http";

export const OWNER_COOKIE = "__Host-hsk_shop_owner";

export const operatorAuth = new Hono<AppEnv>();

function rp(c: AppContext) {
  const { origin, rpId } = c.get("config");
  return { origin, rpId };
}

function isCeremonyResponse(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { id?: unknown; type?: unknown; response?: { clientDataJSON?: unknown } };
  return typeof v.id === "string" && v.type === "public-key" && typeof v.response?.clientDataJSON === "string";
}

operatorAuth.use("*", async (c, next) => {
  if (c.req.method !== "POST") return fail(c, "method_not_allowed", { Allow: "POST" });
  if (!sameOriginWrite(c)) return fail(c, "forbidden");
  await next();
});

operatorAuth.post("/login/options", async (c) => {
  const body = await jsonBody(c);
  if (typeof body !== "object" || body === null || Object.keys(body).length > 0) return fail(c, "invalid_request");
  return c.json({ public_key: await beginLogin(c.env.SHOP_DB, rp(c)) }, 200);
});

operatorAuth.post("/login/verify", async (c) => {
  const body = (await jsonBody(c)) as { response?: unknown } | undefined;
  if (!body || Object.keys(body).length !== 1 || !isCeremonyResponse(body.response)) {
    return fail(c, "invalid_request");
  }
  const session = await finishLogin(c.env.SHOP_DB, rp(c), body.response as AuthenticationResponseJSON);
  if (session === null) return fail(c, "unauthorized");
  setCookie(c, OWNER_COOKIE, session.token, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: SESSION_TTL_SECONDS,
  });
  return c.json({ expires_at: session.expiresAt }, 200);
});

operatorAuth.post("/enroll/options", async (c) => {
  const body = (await jsonBody(c)) as { grant?: unknown } | undefined;
  if (!body || Object.keys(body).length !== 1 || typeof body.grant !== "string") return fail(c, "invalid_request");
  const options = await beginRegistration(c.env.SHOP_DB, rp(c), body.grant);
  if (options === null) return fail(c, "unauthorized");
  return c.json({ public_key: options }, 200);
});

operatorAuth.post("/enroll/verify", async (c) => {
  const body = (await jsonBody(c)) as { grant?: unknown; response?: unknown } | undefined;
  if (!body || Object.keys(body).length !== 2 || typeof body.grant !== "string" || !isCeremonyResponse(body.response)) {
    return fail(c, "invalid_request");
  }
  const ok = await finishRegistration(c.env.SHOP_DB, rp(c), body.grant, body.response as RegistrationResponseJSON);
  if (!ok) return fail(c, "unauthorized");
  return c.json({ enrolled: true }, 201);
});

// Ends the current browser session. Safe to repeat.
operatorAuth.post("/logout", async (c) => {
  const token = getCookie(c, OWNER_COOKIE);
  if (token !== undefined) {
    const principal = await resolveCredential(c.env.SHOP_DB, token);
    if (principal !== null && principal.kind === "owner") await revokeCredential(c.env.SHOP_DB, principal.credentialId);
  }
  deleteCookie(c, OWNER_COOKIE, { path: "/", secure: true });
  return c.json({ signed_out: true }, 200);
});
