// Steps 2.3–2.4: local health contract with the parent offline.
import { afterEach, describe, expect, it, vi } from "vitest";
import { errorEnvelopeSchema, healthResponseSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { testEnvBindings } from "./helpers";

const FORBIDDEN = /SHOP_DB|SHOP_MEDIA|RELEASE_FLAGS|stack|token|secret|set-cookie/i;

function request(path: string, init?: RequestInit, env = testEnvBindings()) {
  return app.request(path, init, env);
}

describe("2.4 health", () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  afterEach(() => fetchSpy.mockClear());

  it("GET twice returns 200 {status: ok} matching the schema, with no outbound calls", async () => {
    for (let i = 0; i < 2; i++) {
      const res = await request("/api/v1/health");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ status: "ok" });
      expect(healthResponseSchema.safeParse(body).success).toBe(true);
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(res.headers.get("x-request-id")).toBeTruthy();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("POST returns 405 with Allow: GET and a typed error", async () => {
    const res = await request("/api/v1/health", { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    const body = await res.json();
    expect(body).toEqual({ error: { code: "method_not_allowed" } });
    expect(errorEnvelopeSchema.safeParse(body).success).toBe(true);
  });

  it("leaks no binding names, stack traces or cookies", async () => {
    for (const method of ["GET", "POST"]) {
      const res = await request("/api/v1/health", { method });
      expect(await res.text()).not.toMatch(FORBIDDEN);
    }
  });

  it("fails closed with a generic error when a binding is missing", async () => {
    const env = testEnvBindings();
    delete env["SHOP_DB"];
    const res = await request("/api/v1/health", undefined, env);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "internal_error" } });
    expect(text).not.toMatch(FORBIDDEN);
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("logs only a fixed label and the request id for the missing-binding 500", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const env = testEnvBindings();
      delete env["SHOP_MEDIA"];
      const res = await request("/api/v1/health", undefined, env);
      expect(res.status).toBe(500);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(errorSpy.mock.calls[0]);
      expect(logged).toContain(res.headers.get("x-request-id") ?? "missing");
      expect(logged).not.toMatch(FORBIDDEN);
      expect(logged).not.toMatch(/at \S+ \(|Error:/);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe("2.4 deny-by-default route groups", () => {
  it.each(["owner", "customer", "agent", "webhook"])(
    "denies /api/v1/%s/* without reading rows",
    async (group) => {
      for (const path of [`/api/v1/${group}`, `/api/v1/${group}/orders/1`]) {
        const res = await request(path, { method: "GET" });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: { code: "unauthorized" } });
      }
    },
  );

  it("returns a typed 404 for unknown routes", async () => {
    const res = await request("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found" } });
  });
});
