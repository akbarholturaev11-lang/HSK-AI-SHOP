// Step 2.3 contract checks.
import { describe, expect, it } from "vitest";
import {
  errorBody,
  errorEnvelopeSchema,
  healthResponseSchema,
  operationKeySchema,
} from "../src/index";

describe("2.3 health contract", () => {
  it("accepts the redacted healthy response", () => {
    expect(healthResponseSchema.safeParse({ status: "ok" }).success).toBe(true);
  });

  it("rejects any extra field such as a secret or binding name", () => {
    expect(healthResponseSchema.safeParse({ status: "ok", db: "SHOP_DB" }).success).toBe(false);
    expect(healthResponseSchema.safeParse({ status: "ok", token: "x" }).success).toBe(false);
  });

  it("rejects an invalid status", () => {
    expect(healthResponseSchema.safeParse({ status: "degraded" }).success).toBe(false);
  });
});

describe("2.3 error envelope", () => {
  it("builds a valid typed error", () => {
    expect(errorEnvelopeSchema.safeParse(errorBody("method_not_allowed")).success).toBe(true);
    expect(errorEnvelopeSchema.safeParse(errorBody("not_found", "req_1")).success).toBe(true);
  });

  it("rejects unknown codes and leaked fields", () => {
    expect(errorEnvelopeSchema.safeParse({ error: { code: "boom" } }).success).toBe(false);
    expect(
      errorEnvelopeSchema.safeParse({ error: { code: "internal_error", stack: "at x" } }).success,
    ).toBe(false);
  });
});

describe("2.3 operation key", () => {
  it("accepts a well-formed key and rejects short or unsafe ones", () => {
    expect(operationKeySchema.safeParse("op_0123456789abcdef").success).toBe(true);
    expect(operationKeySchema.safeParse("short").success).toBe(false);
    expect(operationKeySchema.safeParse("op 0123456789abcdef").success).toBe(false);
  });
});
