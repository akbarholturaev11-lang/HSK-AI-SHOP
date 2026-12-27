// Step 7.6 & 7.8. Customer authentication HTTP endpoints (PLAN §3A, S03.02c, S14.02a, ID-02).
// Every auth response carries Cache-Control: no-store and Referrer-Policy: no-referrer.
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import {
  REQUIRED_CALLBACK_HEADERS,
  type PinnedIssuerConfig,
} from "@hsk-ai-shop/shared";
import {
  AUTH_TX_COOKIE,
  AUTH_TX_TTL_SECONDS,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_TTL_SECONDS,
  completeCustomerAuthCallback,
  logoutCustomerSession,
  lookupCustomerSession,
  rotateCustomerSession,
  startCustomerAuth,
  validateReturnPath,
  type CodeExchangeAdapter,
} from "../auth/exchange";
import { createParentCodeExchange } from "../auth/parent-code-exchange";
import { createParentTelegramSubjectResolver } from "../auth/parent-telegram-subject";
import {
  CURRENT_LEGAL_DOCS,
  recordCustomerAcknowledgements,
  type CurrentLegalDocs,
} from "../auth/terms";
import { verifyMiniAppLaunch } from "../bot/launch";
import { digestToken } from "../auth/credentials";
import { fail, jsonBody, sameOriginWrite, type AppContext, type AppEnv } from "../http";

const logoutBodySchema = z.object({ all_devices: z.literal(true) }).strict();
const startBodySchema = z
  .object({
    method_hint: z.enum(["google", "telegram"]).optional(),
    return_path: z.string().max(256).optional(),
    draft_handle: z.string().min(1).max(128).optional(),
    acknowledgements_accepted: z.boolean().optional(),
    terms_version: z.string().min(1).max(64).optional(),
    privacy_version: z.string().min(1).max(64).optional(),
    prompt_none: z.boolean().optional(),
  })
  .strict();

const SHOP_SIGNED_OUT_COOKIE = "shop_signed_out";
const miniAppLaunchBody = z.object({
  init_data: z.string().min(1).max(8192),
  respect_signed_out: z.boolean().optional(),
}).strict();

const acknowledgementsBodySchema = z
  .object({
    terms_accepted: z.boolean(),
    privacy_accepted: z.boolean(),
    terms_version: z.string().min(1).max(64),
    privacy_version: z.string().min(1).max(64),
  })
  .strict();

function customerTokenFromRequest(c: AppContext): string | null {
  const header = c.req.header("Authorization");
  const match = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(header ?? "");
  if (match?.[1]) return match[1];
  return getCookie(c, CUSTOMER_SESSION_COOKIE) ?? null;
}

function acceptsBrowserDocument(accept: string, fetchMode: string | undefined): boolean {
  const entries = accept.split(",").map((entry) => {
    const [type, ...params] = entry.trim().split(";");
    const q = params.find((p) => /^q\s*=/i.test(p.trim()))?.split("=")[1];
    return { type: type?.trim().toLowerCase(), quality: q === undefined ? 1 : Number(q) };
  });
  const qualityOf = (type: string) => Math.max(0, ...entries
    .filter((entry) => entry.type === type && entry.quality >= 0 && entry.quality <= 1)
    .map((entry) => entry.quality));
  const html = qualityOf("text/html");
  if (html === 0) return false;
  if (fetchMode === "navigate") return true;
  return html > qualityOf("application/json");
}

// A browser callback returns to the saved customer screen, not to a JSON
// document with an authorization code still visible in the address bar.
function browserCustomerDestination(savedPath: string): string {
  const safe = validateReturnPath(savedPath);
  const ru = safe === "/ru" || safe?.startsWith("/ru/") === true;
  const prefix = ru ? "/ru" : "";
  const path = safe === "/ru" ? "/" : safe?.slice(prefix.length);
  const customerPages = new Set(["/", "/order", "/orders", "/orders/catalog/checkout",
    "/profile", "/favorites", "/addresses", "/payments", "/returns", "/notifications",
    "/settings", "/settings/notifications", "/catalog", "/search", "/support"]);
  if (path && (customerPages.has(path) || /^\/p\/[a-z0-9][a-z0-9-]{1,79}$/.test(path)
    || /^\/orders\/HSK-[A-Z0-9-]{4,48}(?:\/checkout)?$/.test(path)
    || /^\/catalog\/[a-z][a-z0-9-]{1,47}$/.test(path)
    || /^\/hsk\/[1-6]$/.test(path))) return path === "/" && ru ? prefix : prefix + path;
  return prefix + "/profile";
}

export interface CustomerAuthRouteOptions {
  issuerConfig?: PinnedIssuerConfig | null;
  exchangeCode?: CodeExchangeAdapter;
  callbackUri?: string;
  currentLegalDocs?: CurrentLegalDocs;
}

// A failed browser sign-in returns to the sign-in page with a reason only,
// never with the code, the state or anything about the account.
type SignInNotice = "failed" | "documents" | "switch";
function browserSignInPage(savedPath: string | null, notice: SignInNotice): string {
  const ru = savedPath === "/ru" || savedPath?.startsWith("/ru/") === true;
  return `${ru ? "/ru" : ""}/auth?auth=${notice}`;
}

export function createCustomerAuthRoutes(options: CustomerAuthRouteOptions = {}): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const legalDocs = options.currentLegalDocs ?? CURRENT_LEGAL_DOCS;

  // Explicit options win. Without them sign-in opens only from the validated
  // environment, that is the customer.signin switch with all its settings.
  const issuerOf = (c: AppContext) => options.issuerConfig ?? c.get("config").customerSignIn?.issuer ?? null;
  const exchangeOf = (c: AppContext): CodeExchangeAdapter | undefined => {
    if (options.exchangeCode) return options.exchangeCode;
    const settings = c.get("config").customerSignIn;
    return settings ? createParentCodeExchange(settings.issuer, {
      clientCredential: settings.clientCredential,
      trustedJwks: settings.trustedJwks,
      send: (url, init) => fetch(url, init),
    }) : undefined;
  };

  router.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", REQUIRED_CALLBACK_HEADERS.cacheControl);
    c.header("Referrer-Policy", REQUIRED_CALLBACK_HEADERS.referrerPolicy);
  });

  router.post("/miniapp/launch", async (c) => {
    if (!sameOriginWrite(c) || c.req.header("Authorization")) return fail(c, "forbidden");
    const telegram = c.get("config").telegram;
    if (!telegram) return fail(c, "forbidden");
    const body = miniAppLaunchBody.safeParse(await jsonBody(c, 16_384));
    if (!body.success) return fail(c, "invalid_request");
    const activeSession = await lookupCustomerSession(c.env.SHOP_DB, getCookie(c, CUSTOMER_SESSION_COOKIE) ?? null);
    const signIn = c.get("config").customerSignIn;
    const resolveTelegramSubject = signIn
      ? createParentTelegramSubjectResolver(signIn.issuer.issuer, signIn.issuer.clientId,
        signIn.clientCredential, (url, init) => fetch(url, init))
      : undefined;
    const result = await verifyMiniAppLaunch(c.env.SHOP_DB, {
      rawInitData: body.data.init_data,
      shopBotSecret: telegram.token,
      ...(resolveTelegramSubject ? { resolveTelegramSubject } : {}),
      respectSignedOut: body.data.respect_signed_out === true || getCookie(c, SHOP_SIGNED_OUT_COOKIE) === "1",
      activeShopCustomerId: activeSession?.customerId ?? null,
    });
    if (!result.ok) return fail(c, result.errorCode === "owner_switch_required" ? "state_conflict" : "unauthorized");
    if (result.authenticated) {
      setCookie(c, CUSTOMER_SESSION_COOKIE, result.sessionToken, {
        path: "/", secure: true, httpOnly: true, sameSite: "Strict", maxAge: CUSTOMER_SESSION_TTL_SECONDS,
      });
    }
    return c.json({ authenticated: result.authenticated, destination: result.destination });
  });

  // POST /api/v1/auth/start
  router.post("/start", async (c) => {
    if (!sameOriginWrite(c)) return fail(c, "forbidden");
    const issuerConfig = issuerOf(c);
    if (issuerConfig === null) return fail(c, "forbidden");

    const rawBody = await jsonBody(c);
    const parsed = startBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) return fail(c, "invalid_request");
    // PLAN §3A: the server checks the document versions before a membership can exist.
    if (parsed.data.acknowledgements_accepted === true &&
        (parsed.data.terms_version !== legalDocs.termsVersion || parsed.data.privacy_version !== legalDocs.privacyVersion)) {
      return fail(c, "state_conflict");
    }

    const activeToken = customerTokenFromRequest(c);
    const activeSession = await lookupCustomerSession(c.env.SHOP_DB, activeToken);
    const callbackUri = options.callbackUri ?? issuerConfig.registeredCallbacks[0];
    if (!callbackUri) return fail(c, "forbidden");

    const started = await startCustomerAuth(c.env.SHOP_DB, issuerConfig, {
      callbackUri,
      methodHint: parsed.data.method_hint ?? null,
      ...(parsed.data.return_path !== undefined ? { returnPath: parsed.data.return_path } : {}),
      draftHandle: parsed.data.draft_handle ?? null,
      expectedCustomerId: activeSession?.customerId ?? null,
      acknowledgementsAccepted: parsed.data.acknowledgements_accepted ?? false,
      termsVersion: parsed.data.terms_version ?? null,
      privacyVersion: parsed.data.privacy_version ?? null,
      promptNone: parsed.data.prompt_none ?? false,
    });

    if (!started.ok) return fail(c, "invalid_request");

    setCookie(c, AUTH_TX_COOKIE, started.value.browserToken, {
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
      maxAge: AUTH_TX_TTL_SECONDS,
    });

    return c.json(
      {
        authorization_url: started.value.authorizationUrl,
        expires_at: started.value.expiresAt,
      },
      200,
    );
  });

  // GET /api/v1/auth/callback
  router.get("/callback", async (c) => {
    const issuerConfig = issuerOf(c);
    const exchangeCode = exchangeOf(c);
    if (issuerConfig === null || exchangeCode === undefined) return fail(c, "forbidden");

    const state = c.req.query("state");
    const code = c.req.query("code");
    const browser = acceptsBrowserDocument(c.req.header("Accept") ?? "", c.req.header("Sec-Fetch-Mode"));
    const confirmSwitch = !browser && c.req.query("confirm_switch") === "1";
    if (!state || !code || state.length > 256 || code.length > 512) {
      return browser ? c.redirect(browserSignInPage(null, "failed"), 303) : fail(c, "invalid_request");
    }

    const browserToken = getCookie(c, AUTH_TX_COOKIE) ?? null;
    const activeSessionToken = customerTokenFromRequest(c);
    const callbackUri = options.callbackUri ?? c.get("config").origin + "/api/v1/auth/callback";

    const result = await completeCustomerAuthCallback(c.env.SHOP_DB, issuerConfig, {
      state,
      code,
      callbackUri,
      browserToken,
      activeSessionToken,
      explicitSwitchConfirmed: confirmSwitch,
      exchangeCode,
    });

    deleteCookie(c, AUTH_TX_COOKIE, { path: "/", secure: true });

    if (!result.accepted) {
      if (browser) {
        return c.redirect(browserSignInPage(result.returnPath,
          result.outcome === "require_acknowledgements" ? "documents"
            : result.outcome === "require_switch_confirmation" ? "switch" : "failed"), 303);
      }
      if (result.outcome === "require_switch_confirmation") {
        return c.json(
          {
            outcome: result.outcome,
            error_code: result.errorCode,
          },
          409,
        );
      }
      if (result.outcome === "require_acknowledgements") {
        return c.json(
          {
            outcome: result.outcome,
            error_code: result.errorCode,
          },
          409,
        );
      }
      return c.json(
        {
          outcome: result.outcome,
          error_code: result.errorCode,
        },
        401,
      );
    }

    deleteCookie(c, SHOP_SIGNED_OUT_COOKIE, { path: "/", secure: true });
    setCookie(c, CUSTOMER_SESSION_COOKIE, result.sessionToken, {
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
      maxAge: CUSTOMER_SESSION_TTL_SECONDS,
    });

    if (browser) return c.redirect(browserCustomerDestination(result.returnPath) + "?auth=complete", 303);

    return c.json(
      {
        outcome: result.outcome,
        customer_id: result.customerId,
        expires_at: result.expiresAt,
        return_path: result.returnPath,
        draft_handle: result.draftHandle,
        rotated: result.rotated,
      },
      200,
    );
  });

  // GET /api/v1/auth/session
  router.get("/session", async (c) => {
    const token = customerTokenFromRequest(c);
    const session = await lookupCustomerSession(c.env.SHOP_DB, token, new Date(), legalDocs);
    const fixture = c.get("config").customReferenceFixtureTtlSeconds !== null;
    // Present only while sign-in is open, with the documents it asks to accept.
    const signIn = issuerOf(c) === null ? {} : {
      sign_in: { terms_version: legalDocs.termsVersion, privacy_version: legalDocs.privacyVersion },
    };
    // S04.01k: the one contact link, present only while the Shop bot is connected.
    const bot = c.get("config").telegram;
    const contact = bot === null ? {} : { telegram_contact: `https://t.me/${bot.username}` };
    if (session === null) {
      return c.json({ authenticated: false, ...signIn, ...contact, ...(fixture ? { custom_reference_photos: true } : {}) }, 200);
    }
    return c.json(
      {
        authenticated: true,
        customer_id: session.customerId,
        status: session.status,
        acknowledgements_accepted: session.acknowledgementsAccepted,
        expires_at: session.expiresAt,
        ...signIn,
        ...contact,
        ...(fixture && session.status === "active" ? { custom_reference_photos: true } : {}),
        // The verified row has independent random metadata. Scope that
        // metadata for a browser draft only; never expose its ID or derive
        // this from the bearer or token_digest. It confers no authorization.
        checkout_draft_scope: await digestToken(JSON.stringify(["shop-checkout-draft-v1", session.credentialId])),
      },
      200,
    );
  });

  // POST /api/v1/auth/rotate
  router.post("/rotate", async (c) => {
    if (!sameOriginWrite(c)) return fail(c, "forbidden");
    const token = customerTokenFromRequest(c);
    if (token === null) return fail(c, "unauthorized");
    const rotated = await rotateCustomerSession(c.env.SHOP_DB, token);
    if (rotated === null) return fail(c, "unauthorized");

    setCookie(c, CUSTOMER_SESSION_COOKIE, rotated.token, {
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
      maxAge: CUSTOMER_SESSION_TTL_SECONDS,
    });

    return c.json(
      {
        customer_id: rotated.customerId,
        expires_at: rotated.expiresAt,
        rotated: true,
      },
      200,
    );
  });

  // POST /api/v1/auth/acknowledgements
  router.post("/acknowledgements", async (c) => {
    if (!sameOriginWrite(c)) return fail(c, "forbidden");
    const token = customerTokenFromRequest(c);
    if (token === null) return fail(c, "unauthorized");
    const rawBody = await jsonBody(c);
    const parsed = acknowledgementsBodySchema.safeParse(rawBody);
    if (!parsed.success) return fail(c, "invalid_request");

    const result = await recordCustomerAcknowledgements(
      c.env.SHOP_DB,
      {
        sessionToken: token,
        termsAccepted: parsed.data.terms_accepted,
        privacyAccepted: parsed.data.privacy_accepted,
        termsVersion: parsed.data.terms_version,
        privacyVersion: parsed.data.privacy_version,
      },
      legalDocs,
    );

    if (!result.accepted) {
      if (result.errorCode === "unauthorized") return fail(c, "unauthorized");
      return c.json({ accepted: false, error_code: result.errorCode }, 409);
    }

    return c.json(
      {
        accepted: true,
        customer_id: result.customerId,
        terms_version: result.termsVersion,
        privacy_version: result.privacyVersion,
        acknowledged_at: result.acknowledgedAt,
      },
      200,
    );
  });

  // POST /api/v1/auth/logout
  router.post("/logout", async (c) => {
    if (!sameOriginWrite(c)) return fail(c, "forbidden");
    // S04.01m: this device by default; every Shop session only when asked.
    // The HSK AI account and its own sessions are not touched either way.
    const everywhere = logoutBodySchema.safeParse(await jsonBody(c, 1024));
    const token = customerTokenFromRequest(c);
    await logoutCustomerSession(c.env.SHOP_DB, token, new Date(), everywhere.success);
    deleteCookie(c, CUSTOMER_SESSION_COOKIE, { path: "/", secure: true });
    deleteCookie(c, AUTH_TX_COOKIE, { path: "/", secure: true });
    // Local sign-out must suppress automatic Mini App re-entry on this
    // browser even when the Telegram host offers fresh signed initData.
    setCookie(c, SHOP_SIGNED_OUT_COOKIE, "1", {
      path: "/", secure: true, httpOnly: true, sameSite: "Strict", maxAge: CUSTOMER_SESSION_TTL_SECONDS,
    });
    return c.json({ signed_out: true }, 200);
  });

  return router;
}

export const customerAuth = createCustomerAuthRoutes();
