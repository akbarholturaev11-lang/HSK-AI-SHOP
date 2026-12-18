// Step 4.5. Owner bridge for the single admin panel (owner decision
// 2026-12-18; register "one admin panel", lines 4 and 5).
//
// The parent Admin PWA backend signs a compact JWS (EdDSA, Ed25519) for its
// signed-in owner. The Shop verifies it with the bridge public key, checks
// issuer, audience, scope and a lifetime of at most two minutes, uses each
// assertion id once, maps the parent subject to an active Shop operator and
// issues its own owner credential for 15 minutes. That credential works only
// as a Bearer token from the parent admin origin, is revocable like any
// other, and ends when the operator is disabled. Every Shop rule still
// applies to every call made with it.
import type { BridgeSettings } from "../env";
import { issueCredential } from "./credentials";

export const BRIDGE = {
  issuer: "hsk-ai-admin",
  audience: "hsk-ai-shop",
  scope: "shop.owner",
  maxLifetimeSeconds: 120,
  skewSeconds: 30,
  credentialTtlSeconds: 15 * 60,
  maxAssertionLength: 2048,
} as const;

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const JTI = /^[A-Za-z0-9_-]{16,64}$/;
const SUBJECT = /^[A-Za-z0-9:._-]{1,128}$/;

function decode(segment: string): Uint8Array | null {
  if (!SEGMENT.test(segment)) return null;
  try {
    const bin = atob(segment.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((segment.length + 3) % 4));
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
}

function json(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface BridgeClaims {
  sub: string;
  jti: string;
  exp: number;
}

// Returns the claims of a valid assertion, or null. Never throws on input.
export async function verifyAssertion(assertion: string, publicKey: Uint8Array, now: Date): Promise<BridgeClaims | null> {
  if (assertion.length > BRIDGE.maxAssertionLength) return null;
  const parts = assertion.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  const headerBytes = decode(h);
  const payloadBytes = decode(p);
  const signature = decode(s);
  if (headerBytes === null || payloadBytes === null || signature === null || signature.length !== 64) return null;
  const header = json(headerBytes);
  if (header === null || header.alg !== "EdDSA" || Object.keys(header).some((k) => k !== "alg" && k !== "typ")) return null;
  if (header.typ !== undefined && header.typ !== "JWT") return null;

  let ok: boolean;
  try {
    const key = await crypto.subtle.importKey("raw", publicKey, { name: "Ed25519" }, false, ["verify"]);
    ok = await crypto.subtle.verify({ name: "Ed25519" }, key, signature, new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return null;
  }
  if (!ok) return null;

  const c = json(payloadBytes);
  if (c === null) return null;
  const nowS = Math.floor(now.getTime() / 1000);
  const { iss, aud, sub, scope, iat, exp, jti } = c;
  if (iss !== BRIDGE.issuer || aud !== BRIDGE.audience || scope !== BRIDGE.scope) return null;
  if (typeof sub !== "string" || !SUBJECT.test(sub) || typeof jti !== "string" || !JTI.test(jti)) return null;
  if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp)) return null;
  const issued = iat as number;
  const expires = exp as number;
  if (expires <= issued || expires - issued > BRIDGE.maxLifetimeSeconds) return null;
  if (issued > nowS + BRIDGE.skewSeconds || expires <= nowS) return null;
  return { sub, jti, exp: expires };
}

export type ExchangeResult =
  | { outcome: "issued"; token: string; expiresAt: string }
  | { outcome: "invalid" | "unknown_subject" | "replayed" };

export async function exchangeAssertion(
  db: D1Database,
  bridge: BridgeSettings,
  assertion: string,
  now: Date = new Date(),
): Promise<ExchangeResult> {
  const claims = await verifyAssertion(assertion, bridge.publicKey, now);
  if (claims === null) return { outcome: "invalid" };
  const operator = await db
    .prepare("SELECT id FROM operators WHERE parent_subject = ? AND status = 'active'")
    .bind(claims.sub)
    .first<{ id: string }>();
  if (operator === null) return { outcome: "unknown_subject" };
  // First use wins; a second use of the same assertion id is refused.
  const used = await db
    .prepare("INSERT INTO bridge_assertions (jti, operator_id, expires_at, used_at) VALUES (?, ?, ?, ?) ON CONFLICT (jti) DO NOTHING")
    .bind(claims.jti, operator.id, new Date(claims.exp * 1000).toISOString(), now.toISOString())
    .run();
  if (used.meta.changes !== 1) return { outcome: "replayed" };
  const { token, expiresAt } = await issueCredential(db, {
    kind: "owner",
    ref: operator.id,
    ttlSeconds: BRIDGE.credentialTtlSeconds,
    via: "bridge",
    now,
  });
  return { outcome: "issued", token, expiresAt };
}
