import { beforeAll, describe, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JWK, type JWTHeaderParameters, type JWTPayload } from "jose";
import type { PinnedIssuerConfig } from "@hsk-ai-shop/shared";
import { createParentCodeExchange } from "../src/auth/parent-code-exchange";

const now = new Date("2026-12-18T12:00:00Z");
const iat = Math.floor(now.getTime() / 1000);
const issuer = "https://parent.hskai.example";
const kid = "synthetic-parent-key";
const clientCredential = "synthetic-client-credential-fixture";
const callback = "https://shop.hskai.example/api/v1/auth/callback";
const config: PinnedIssuerConfig = {
  issuer, clientId: "shop-fixture", audience: "shop-customers-fixture",
  tokenEndpoint: issuer + "/oauth/token", jwksUri: issuer + "/.well-known/jwks.json",
  registeredCallbacks: [callback], allowedAlgorithms: ["EdDSA"],
  activeKeys: [{ kid, alg: "EdDSA", kty: "OKP", crv: "Ed25519", use: "sig", status: "active" }],
  maxClockSkewSeconds: 10, maxCodeAgeSeconds: 300,
};
const request = {
  code: "c".repeat(43), state: "s".repeat(43), callbackUri: callback,
  pkceVerifier: "v".repeat(43), pkceChallenge: "p".repeat(43), nonce: "n".repeat(32),
};
const claims = {
  iss: issuer, sub: "synthetic_opaque_owner", aud: config.audience, azp: config.clientId,
  purpose: "shop_customer_signin", scope: "openid", nonce: request.nonce,
  iat, exp: iat + 300, authTime: iat - 10, revocationEpoch: 2, accountStatus: "active",
  hasLearnerProfile: false, verifiedMethod: "google", verifiedTelegramSub: null,
};
let privateKey: CryptoKey;
let otherKey: CryptoKey;
let jwk: JWK;
beforeAll(async () => {
  const pair = await generateKeyPair("Ed25519", { extractable: true });
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair("Ed25519")).privateKey;
  jwk = { ...await exportJWK(pair.publicKey), kid, alg: "EdDSA", use: "sig" };
});

function sign(payload: JWTPayload = claims, key = privateKey, header: JWTHeaderParameters = { kid, alg: "EdDSA", typ: "JWT" }): Promise<string> {
  return new SignJWT(payload).setProtectedHeader(header).sign(key);
}

function exchange(send: (url: URL, init: RequestInit) => Promise<Response>) {
  return createParentCodeExchange(config, { clientCredential, trustedJwks: { keys: [jwk] }, send, now: () => now });
}

function tokenResponse(idToken: string): Response {
  return Response.json({ id_token: idToken, token_type: "Bearer", expires_in: 300 });
}

describe("exact parent customer token exchange (synthetic)", () => {
  it("sends only the pinned parent token request and verifies the signed assertion", async () => {
    const idToken = await sign();
    const send = vi.fn(async (_url: URL, init: RequestInit) => {
      // The parent does not issue a token if the original authorization state is absent or different.
      if (!(init.body instanceof URLSearchParams) || init.body.get("state") !== request.state) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return tokenResponse(idToken);
    });
    await expect(exchange(send)(request)).resolves.toEqual({ ...claims, kid, alg: "EdDSA", extraClaims: [] });
    await expect(exchange(send)({ ...request, state: "different_original_state" })).resolves.toBeNull();
    const first = send.mock.calls[0];
    expect(first?.[0].href).toBe(issuer + "/oauth/token");
    expect(first?.[1]).toMatchObject({ method: "POST", redirect: "manual" });
    expect(new Headers(first?.[1].headers).get("authorization")).toBe(`Basic ${btoa(`${config.clientId}:${clientCredential}`)}`);
    const body = first?.[1].body;
    expect(body instanceof URLSearchParams ? Object.fromEntries(body) : body).toEqual({
      grant_type: "authorization_code", code: request.code, client_id: config.clientId, redirect_uri: callback,
      code_verifier: request.pkceVerifier, state: request.state, audience: config.audience, purpose: "shop_customer_signin",
    });
    await expect(exchange(send)({ ...request, callbackUri: "https://another.example/callback" })).resolves.toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["unrelated issuer", { iss: "https://another.example" }],
    ["unrelated audience", { aud: "wrong-audience" }],
    ["wrong client", { azp: "wrong-client" }],
    ["another purpose", { purpose: "learner_login" }],
    ["wrong nonce", { nonce: "unrelated_nonce" }],
    ["expired assertion", { iat: iat - 400, exp: iat - 100 }],
    ["expired inside allowed clock skew", { iat: iat - 301, exp: iat - 1 }],
    ["extra role claim", { role: "owner" }],
  ])("rejects a signed assertion with %s", async (_label, override) => {
    const idToken = await sign({ ...claims, ...override });
    await expect(exchange(async () => tokenResponse(idToken))(request)).resolves.toBeNull();
  });

  it("rejects a different signing key and never follows token-supplied locations", async () => {
    const wrongKey = await sign(claims, otherKey);
    const extraHeader = await sign(claims, privateKey, { kid, alg: "EdDSA", typ: "JWT", jku: "https://another.example/keys" });
    for (const idToken of [wrongKey, extraHeader]) {
      const send = vi.fn(async () => tokenResponse(idToken));
      await expect(exchange(send)(request)).resolves.toBeNull();
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("rejects redirects, unapproved key configuration, oversized response and transport failure", async () => {
    const send = vi.fn(async () => Response.redirect("https://another.example/oauth/token", 302));
    await expect(exchange(send)(request)).resolves.toBeNull();
    await expect(exchange(async () => Response.json({ id_token: "x".repeat(9000) }))(request)).resolves.toBeNull();
    await expect(exchange(async () => { throw new Error("synthetic outage"); })(request)).resolves.toBeNull();
    const deps = { clientCredential, trustedJwks: { keys: [jwk] }, send };
    expect(() => createParentCodeExchange({ ...config, tokenEndpoint: "https://another.example/oauth/token" }, deps)).toThrow();
    expect(() => createParentCodeExchange({ ...config, activeKeys: config.activeKeys.map((key) => ({ ...key, status: "retired" })) }, deps)).toThrow();
    expect(send).toHaveBeenCalledExactlyOnceWith(new URL(config.tokenEndpoint), expect.objectContaining({ redirect: "manual" }));
  });
});
