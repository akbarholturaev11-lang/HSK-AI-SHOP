// Shop RP adapter for the exact parent token contract. No default fetch: the
// caller explicitly supplies trusted keys, a credential, and a transport
// independently of any token/header.
import {
  issuerAssertionSchema,
  pinnedIssuerConfigSchema,
  SHOP_SIGNIN_PURPOSE,
  verifyIssuerAndKeyCompatibility,
  type PinnedIssuerConfig,
} from "@hsk-ai-shop/shared";
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from "jose";
import type { CodeExchangeAdapter } from "./exchange";

const parentClaims = issuerAssertionSchema.omit({ kid: true, alg: true, extraClaims: true });
const maxResponseBytes = 8192;

interface ExchangeDependencies {
  clientCredential: string;
  trustedJwks: JSONWebKeySet;
  send: (url: URL, init: RequestInit) => Promise<Response>;
  now?: () => Date;
}

async function readToken(response: Response): Promise<string | null> {
  if (!response.ok || response.redirected ||
      !/^application\/json\s*(?:;|$)/i.test(response.headers.get("content-type") ?? "")) return null;
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxResponseBytes) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(part.value, { stream: true });
    }
    const data: unknown = JSON.parse(body + decoder.decode());
    if (typeof data !== "object" || data === null || Array.isArray(data) ||
        Object.keys(data).length !== 3 || !("id_token" in data) || !("token_type" in data) ||
        !("expires_in" in data) || data.token_type !== "Bearer" || data.expires_in !== 300 ||
        typeof data.id_token !== "string") return null;
    return data.id_token;
  } finally {
    reader.releaseLock();
  }
}

export function createParentCodeExchange(
  pinned: PinnedIssuerConfig,
  deps: ExchangeDependencies,
): CodeExchangeAdapter {
  const config = pinnedIssuerConfigSchema.parse(pinned);
  const issuer = new URL(config.issuer);
  const endpoint = new URL("/oauth/token", issuer);
  if (config.issuer !== issuer.origin || config.tokenEndpoint !== endpoint.href ||
      config.jwksUri !== new URL("/.well-known/jwks.json", issuer).href ||
      config.allowedAlgorithms.length !== 1 || config.allowedAlgorithms[0] !== "EdDSA" ||
      !/^[A-Za-z0-9._-]{4,128}$/.test(config.clientId) ||
      !/^[!-~]{32,256}$/.test(deps.clientCredential)) throw new Error("Invalid Shop customer issuer configuration");

  const keyIds = new Set(config.activeKeys.filter((key) =>
    key.status === "active" && key.alg === "EdDSA" && key.kty === "OKP" && key.crv === "Ed25519" && key.use === "sig",
  ).map((key) => key.kid));
  const keys = deps.trustedJwks.keys.filter((key) =>
    typeof key.kid === "string" && keyIds.has(key.kid) && key.alg === "EdDSA" &&
    key.kty === "OKP" && key.crv === "Ed25519" && key.use === "sig" && key.d === undefined,
  );
  if (keys.length === 0 || new Set(keys.map((key) => key.kid)).size !== keys.length) {
    throw new Error("Invalid Shop customer issuer keys");
  }

  const verifyKey = createLocalJWKSet({ keys });
  const authorization = `Basic ${btoa(`${config.clientId}:${deps.clientCredential}`)}`;

  return async (request) => {
    if (!config.registeredCallbacks.includes(request.callbackUri) ||
        !/^[A-Za-z0-9_-]{43}$/.test(request.code) ||
        !/^[A-Za-z0-9_.~-]{16,256}$/.test(request.state) ||
        !/^[A-Za-z0-9._~-]{43,128}$/.test(request.pkceVerifier)) return null;
    try {
      const response = await deps.send(new URL(endpoint), {
        method: "POST",
        // The Workers runtime refuses "error". A redirect stays unfollowed
        // and is not an ok answer, so readToken drops it.
        redirect: "manual",
        headers: { Authorization: authorization, Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: request.code,
          client_id: config.clientId,
          redirect_uri: request.callbackUri,
          code_verifier: request.pkceVerifier,
          state: request.state,
          audience: config.audience,
          purpose: SHOP_SIGNIN_PURPOSE,
        }),
        signal: AbortSignal.timeout(5000),
      });
      const token = await readToken(response);
      if (token === null) return null;
      const now = deps.now?.() ?? new Date();
      const { payload, protectedHeader } = await jwtVerify(token, verifyKey, {
        algorithms: ["EdDSA"],
        typ: "JWT",
        issuer: config.issuer,
        audience: config.audience,
        requiredClaims: ["iat", "exp", "sub"],
        currentDate: now,
        clockTolerance: config.maxClockSkewSeconds,
        maxTokenAge: Math.min(300, config.maxCodeAgeSeconds),
      });
      if (protectedHeader.alg !== "EdDSA" || typeof protectedHeader.kid !== "string" ||
          Object.keys(protectedHeader).some((key) => !["alg", "kid", "typ"].includes(key))) return null;
      const parsed = parentClaims.safeParse(payload);
      if (!parsed.success || parsed.data.nonce !== request.nonce || parsed.data.exp - parsed.data.iat !== 300) return null;
      // Protect approved privacy v2026-12-17 even against stale issuer
      // versions: only explicit verified Telegram login can transmit an alias.
      if (parsed.data.verifiedMethod === "telegram"
          ? !/^[0-9a-f]{64}$/.test(parsed.data.verifiedTelegramSub ?? "")
          : parsed.data.verifiedTelegramSub !== null) return null;
      const assertion = { ...parsed.data, alg: "EdDSA" as const, kid: protectedHeader.kid, extraClaims: [] };
      return verifyIssuerAndKeyCompatibility(config, assertion, Math.floor(now.getTime() / 1000)) === null ? assertion : null;
    } catch {
      // No token, credentials, response content, or transport errors leave the adapter.
      return null;
    }
  };
}
