// Shared HTTP helpers for the Worker: app types, typed errors, response
// headers and request guards.
import type { Context } from "hono";
import { errorBody, REQUEST_ID_HEADER, type ErrorCode } from "@hsk-ai-shop/shared";
import type { Env, ValidatedEnv } from "./env";
import type { Principal } from "./auth/policy";

export type AppEnv = {
  Bindings: Env;
  // sharedCache: this response names its own Cache-Control for public caches.
  Variables: { requestId: string; principal: Principal; config: ValidatedEnv; sharedCache?: true };
};
export type AppContext = Context<AppEnv>;

export const STATUS: Record<ErrorCode, 400 | 401 | 403 | 404 | 405 | 409 | 413 | 415 | 423 | 500> = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  revision_conflict: 409,
  operation_key_reused: 409,
  paused: 423,
  step_up_required: 403,
  payload_too_large: 413,
  unsupported_media_type: 415,
  lease_lost: 409,
  state_conflict: 409,
  recalculation_required: 409,
  internal_error: 500,
};

export function fail(c: AppContext, code: ErrorCode, headers?: Record<string, string>) {
  return c.json(errorBody(code), STATUS[code], headers);
}

export function responseHeaders(c: AppContext): Record<string, string> {
  return {
    [REQUEST_ID_HEADER]: c.get("requestId"),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
}

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Step 3.2. A browser state change must come from the Shop's own origin
// (CSRF guard next to the SameSite=Strict session cookie).
export function sameOriginWrite(c: AppContext): boolean {
  if (!UNSAFE.has(c.req.method)) return true;
  return c.req.header("Origin") === c.get("config").origin;
}

// Reads a small JSON body. Returns undefined when the body is not JSON or
// exceeds the limit; the caller answers invalid_request.
export async function jsonBody(c: AppContext, maxBytes = 16_384): Promise<unknown> {
  const type = c.req.header("Content-Type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) return undefined;
  const text = await c.req.text();
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

// Step 3.2. Shape of a WebAuthn ceremony response before it reaches a
// verifier or a database bind: id and type are required, as is the client
// data. Shared by sign-in, enrollment and step-up.
export function isCeremonyResponse(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { id?: unknown; type?: unknown; response?: { clientDataJSON?: unknown } };
  return typeof v.id === "string" && v.type === "public-key" && typeof v.response?.clientDataJSON === "string";
}
