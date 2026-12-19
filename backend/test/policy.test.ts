// Step 3.1: actor, resource, action and field policy (pure, no I/O).
import { describe, expect, it } from "vitest";
import {
  assertPolicyTable,
  authorize,
  POLICY,
  type Principal,
  type Rule,
} from "../src/auth/policy";

const NOW = new Date("2026-12-18T06:00:00.000Z");
const LATER = "2026-12-18T07:00:00.000Z";
const KEY = "key_0123456789abcdef";

function principal(kind: Principal["kind"], ref: string, extra: Partial<Principal> = {}): Principal {
  return { kind, ref, credentialId: `cred-${ref}`, expiresAt: LATER, scopes: [], ...extra };
}
const owner = principal("owner", "akbarshoh");
const customerA = principal("customer", "cust-a");
const customerB = principal("customer", "cust-b");
const agent = principal("agent", "agent-1", { scopes: ["catalog.prepare"] });
const agentNoScope = principal("agent", "agent-2");
const service = principal("service", "outbox");

describe("3.1 ownership", () => {
  it("customer A reads its own order", () => {
    const d = authorize(customerA, { action: "order.read", resource: { type: "order", ownerRef: "cust-a" } }, NOW);
    expect(d.allow).toBe(true);
  });

  it("customer A cannot read customer B's order and learns nothing (404)", () => {
    const d = authorize(customerA, { action: "order.read", resource: { type: "order", ownerRef: "cust-b" } }, NOW);
    expect(d).toMatchObject({ allow: false, code: "not_found" });
  });

  it("customer cannot read an order with no customer owner", () => {
    const d = authorize(customerB, { action: "order.read", resource: { type: "order", ownerRef: null } }, NOW);
    expect(d).toMatchObject({ allow: false, code: "not_found" });
  });

  it("owner reads any order", () => {
    const d = authorize(owner, { action: "order.read", resource: { type: "order", ownerRef: "cust-b" } }, NOW);
    expect(d.allow).toBe(true);
  });

  it("customer creates its own custom request; owner, agent and service cannot submit for it", () => {
    const req = {
      action: "order.submit_custom_request",
      resource: { type: "order" as const },
      fields: ["request_text", "request_quantity"],
      operationKey: KEY,
    };
    expect(authorize(customerA, req, NOW).allow).toBe(true);
    for (const p of [owner, agent, service]) {
      expect(authorize(p, req, NOW)).toMatchObject({ allow: false, code: "forbidden" });
    }
  });
});

describe("3.1 agent and money", () => {
  const prepare = {
    action: "offer.prepare_draft",
    resource: { type: "offer" as const },
    fields: ["title_tj", "title_ru"],
    operationKey: KEY,
    expectedRevision: 2,
  };

  it("an agent with the task scope may prepare a draft", () => {
    expect(authorize(agent, prepare, NOW).allow).toBe(true);
  });

  it("an agent without the scope may not", () => {
    expect(authorize(agentNoScope, prepare, NOW)).toMatchObject({ allow: false, code: "forbidden" });
  });

  it("an agent cannot confirm money or approve a refund, even with every scope", () => {
    const greedy = principal("agent", "agent-3", { scopes: ["catalog.prepare", "payment", "refund", "*"] });
    for (const [action, type] of [
      ["payment.confirm_receipt", "payment"],
      ["refund.approve", "refund"],
    ] as const) {
      const d = authorize(greedy, { action, resource: { type }, operationKey: KEY, expectedRevision: 1 }, NOW);
      expect(d).toMatchObject({ allow: false, code: "forbidden" });
    }
  });

  it("only the owner confirms money", () => {
    const req = { action: "payment.confirm_receipt", resource: { type: "payment" as const }, operationKey: KEY, expectedRevision: 1 };
    expect(authorize(owner, req, NOW).allow).toBe(true);
    for (const p of [customerA, service]) expect(authorize(p, req, NOW).allow).toBe(false);
  });

  it("a policy table that lets an agent touch money fails to load", () => {
    const bad: Record<string, Rule> = {
      "payment.sneak": { resource: "payment", actors: ["owner", "agent"], fields: [], write: "update", money: true, agentScope: "x" },
    };
    expect(() => assertPolicyTable(bad)).toThrow(/owner-only/);
    expect(() => authorize(agent, { action: "payment.sneak", resource: { type: "payment" }, operationKey: KEY, expectedRevision: 1 }, NOW, bad)).not.toThrow();
    expect(authorize(principal("agent", "a", { scopes: ["x"] }), { action: "payment.sneak", resource: { type: "payment" }, operationKey: KEY, expectedRevision: 1 }, NOW, bad)).toMatchObject({ allow: false, code: "forbidden" });
  });

  it("the shipped table loads and every agent rule has a scope", () => {
    expect(() => assertPolicyTable(POLICY)).not.toThrow();
  });
});

describe("3.1 forged role, expired session, extra field", () => {
  const verify = {
    action: "offer.verify_laklak",
    resource: { type: "offer" as const },
    fields: ["price_tjs_minor", "availability_state"],
    operationKey: KEY,
    expectedRevision: 3,
  };

  it("a body that claims a role is refused, even for the owner", () => {
    for (const field of ["role", "actor", "principal_kind", "customer_id", "owner_ref"]) {
      const d = authorize(owner, { ...verify, fields: [...verify.fields, field] }, NOW);
      expect(d).toMatchObject({ allow: false, code: "invalid_request" });
    }
  });

  it("a customer cannot reach an owner action by any body field", () => {
    const d = authorize(customerA, { ...verify, fields: ["role"] }, NOW);
    expect(d).toMatchObject({ allow: false, code: "forbidden" });
  });

  it("an unknown principal kind is refused", () => {
    const forged = { ...owner, kind: "admin" } as unknown as Principal;
    expect(authorize(forged, verify, NOW)).toMatchObject({ allow: false, code: "unauthorized" });
  });

  it("an expired or missing session is refused", () => {
    expect(authorize(principal("owner", "o", { expiresAt: NOW.toISOString() }), verify, NOW)).toMatchObject({ allow: false, code: "unauthorized" });
    expect(authorize(principal("owner", "o", { expiresAt: "not a date" }), verify, NOW)).toMatchObject({ allow: false, code: "unauthorized" });
    expect(authorize(null, verify, NOW)).toMatchObject({ allow: false, code: "unauthorized" });
  });

  it("an extra field is refused", () => {
    const d = authorize(owner, { ...verify, fields: [...verify.fields, "discount"] }, NOW);
    expect(d).toMatchObject({ allow: false, code: "invalid_request" });
  });

  it("an unknown action, inherited key or mismatched resource is refused", () => {
    expect(authorize(owner, { ...verify, action: "offer.delete" }, NOW)).toMatchObject({ allow: false, code: "forbidden" });
    expect(authorize(owner, { ...verify, action: "constructor" }, NOW)).toMatchObject({ allow: false, code: "forbidden" });
    expect(authorize(owner, { ...verify, resource: { type: "order" } }, NOW)).toMatchObject({ allow: false, code: "forbidden" });
  });

  it("an update without a key or a valid expected revision is refused", () => {
    const base = { action: verify.action, resource: verify.resource, fields: verify.fields };
    const noKey = { ...base, expectedRevision: 3 };
    const noRev = { ...base, operationKey: KEY };
    expect(authorize(owner, noKey, NOW)).toMatchObject({ code: "invalid_request" });
    expect(authorize(owner, noRev, NOW)).toMatchObject({ code: "invalid_request" });
    expect(authorize(owner, { ...verify, expectedRevision: -1 }, NOW)).toMatchObject({ code: "invalid_request" });
    expect(authorize(owner, { ...verify, expectedRevision: 1.5 }, NOW)).toMatchObject({ code: "invalid_request" });
  });

  it("a read needs neither key nor revision", () => {
    expect(authorize(owner, { action: "order.read", resource: { type: "order", ownerRef: null } }, NOW).allow).toBe(true);
  });
});
