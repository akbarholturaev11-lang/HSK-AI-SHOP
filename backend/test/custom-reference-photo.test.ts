import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import worker, { app } from "../src/index";
import type { Env } from "../src/env";
import { assertEvidenceUsable } from "../src/evidence/store";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { stagePendingNotificationBinding, verifyAndSwitchNotificationDestination } from "../src/notifications/channels";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";

const ORIGIN = "http://localhost:5173";
const INTENT = "intent-reference-fixture";
const PHOTO = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgL0AAAAASUVORK5CYII=", "base64"));
let mf: Miniflare, db: D1Database, media: R2Bucket;
let cust: string, other: string, owner: string, agent: string;

beforeEach(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  await seedOperators(db, ["op-photo"]);
  for (const id of ["ref-customer", "other-customer"]) {
    await db.prepare(`INSERT INTO customers (id, status, terms_version, privacy_version, acknowledged_at)
      VALUES (?, 'active', 'test-terms', 'test-privacy', strftime('%Y-%m-%dT%H:%M:%fZ','now'))`).bind(id).run();
  }
  const staged = await stagePendingNotificationBinding(db, {
    customerId: "ref-customer", channel: "telegram", destinationKey: "test-photo-channel",
    evidenceRef: "ev_photo_config", evidenceProof: "fixture-proof",
  });
  if (!staged.staged) throw new Error(staged.errorCode);
  const binding = await verifyAndSwitchNotificationDestination(db, {
    customerId: "ref-customer", pendingBindingId: staged.bindingId, expectedRevision: 0,
    verificationEvidenceRef: "ev_photo_verified", verificationProof: "fixture-verification",
  });
  if (!binding.switched) throw new Error(binding.errorCode);
  cust = (await issueCredential(db, { kind: "customer", ref: "ref-customer", ttlSeconds: 3600 })).token;
  other = (await issueCredential(db, { kind: "customer", ref: "other-customer", ttlSeconds: 3600 })).token;
  owner = (await issueCredential(db, { kind: "owner", ref: "op-photo", ttlSeconds: 3600 })).token;
  agent = (await issueCredential(db, { kind: "agent", ref: "agent-photo", scopes: ["catalog.prepare"], ttlSeconds: 3600 })).token;
});
afterEach(async () => { await mf?.dispose(); });

function env(fixture = true) {
  return testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media, ...(fixture ? { SHOP_TEST_CUSTOM_REFERENCE_TTL_SECONDS: "600" } : {}) });
}
function upload(token = cust, who: "customer" | "agent" = "customer", options: {
  fixture?: boolean; type?: string; kind?: string; intent?: string; key?: string; expected?: string;
} = {}) {
  const session = who === "agent" ? { Authorization: `Bearer ${token}` } : { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}` };
  const query = new URLSearchParams({ kind: options.kind ?? "custom_reference_photo", intent: options.intent ?? INTENT });
  return app.request(`/api/v1/${who}/evidence?${query}`, {
    method: "POST", body: PHOTO,
    headers: { ...session, Origin: ORIGIN, "Content-Type": options.type ?? "image/png", "Idempotency-Key": options.key ?? "upload-photo-001",
      "X-Shop-Expected-Customer": options.expected ?? "ref-customer" },
  }, env(options.fixture));
}
function submit(id: string, intent = INTENT) {
  return app.request("/api/v1/customer/orders/custom-requests", {
    method: "POST", body: JSON.stringify({ intent_key: intent, request_text: "Reference item", request_media_refs: [id] }),
    headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${cust}`, Origin: ORIGIN, "Content-Type": "application/json",
      "Idempotency-Key": intent, "X-Shop-Expected-Customer": "ref-customer" },
  }, env());
}
function ownerRead(id: string, tail = "", method = "GET") {
  return app.request(`/api/v1/owner/evidence/${id}${tail}`, {
    method, headers: { Cookie: `${OWNER_COOKIE}=${owner}`, Origin: ORIGIN },
  }, env());
}

describe("C05.1 reference photos", () => {
  it("uploads private image once, binds it to the exact inquiry, and does not accept a receipt as a reference", async () => {
    const first = await upload();
    expect(first.status).toBe(201);
    const ref = await first.json() as { id: string; kind: string };
    expect(ref.kind).toBe("custom_reference_photo");
    expect(JSON.stringify(ref)).not.toContain("evidence/");
    expect((await upload()).status).toBe(200);
    expect((await media.list()).objects).toHaveLength(1);
    expect((await ownerRead(ref.id)).status).toBe(404);
    expect((await submit(ref.id, "different-inquiry-intent")).status).toBe(400);
    expect((await upload(cust, "customer", { kind: "payment_receipt", key: "upload-other-purpose" })).status).toBe(201);
    const receipt = await db.prepare("SELECT id FROM evidence_objects WHERE kind='payment_receipt'").first<{ id: string }>();
    if (!receipt) throw new Error("expected fixture receipt");
    expect((await submit(receipt.id)).status).toBe(400);
    const order = await submit(ref.id);
    expect(order.status).toBe(201);
    expect((await submit(ref.id)).status).toBe(200);
    expect((await db.prepare("SELECT COUNT(*) n FROM orders").first<{ n: number }>())?.n).toBe(1);
    expect((await ownerRead(ref.id)).status).toBe(200);
    const queue = await app.request("/api/v1/owner/queue/custom-requests", {
      headers: { Cookie: `${OWNER_COOKIE}=${owner}`, Origin: ORIGIN },
    }, env());
    expect(queue.status).toBe(200);
    expect(await queue.json()).toMatchObject({ requests: [{ reference_photos: [ref.id] }] });
    const operator = await resolveCredential(db, owner);
    expect(operator).not.toBeNull();
    if (!operator) throw new Error("expected fixture owner");
    expect(await assertEvidenceUsable(db, operator, ref.id, ["listing_capture", "payment_receipt"])).toBe(false);
    const issued = await ownerRead(ref.id, "/ticket", "POST");
    expect(issued.status).toBe(201);
    const { token } = await issued.json() as { token: string };
    const fetched = await ownerRead("content", `/${token}`);
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get("Cache-Control")).toContain("no-store");
    expect(fetched.headers.get("Content-Type")).toBe("image/png");
    expect((await ownerRead("content", `/${token}`)).status).toBe(404);
    const foreign = await app.request(`/api/v1/customer/evidence/${ref.id}`, {
      headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${other}` },
    }, env());
    expect(foreign.status).toBe(404);
    const agentRead = await app.request(`/api/v1/agent/evidence/${ref.id}`, { headers: { Authorization: `Bearer ${agent}` } }, env());
    expect(agentRead.status).toBe(404);
    expect((await db.prepare("SELECT COUNT(*) n FROM payment_instructions").first<{ n: number }>())?.n).toBe(0);
  });

  it("expires confirmed bytes and unused tickets without erasing the order or enabling a duplicate", async () => {
    const response = await upload();
    expect(response.status).toBe(201);
    const { id } = await response.json() as { id: string };
    expect((await submit(id)).status).toBe(201);
    const issued = await ownerRead(id, "/ticket", "POST");
    expect(issued.status).toBe(201);
    const { token } = await issued.json() as { token: string };
    expect((await media.list()).objects).toHaveLength(1);
    // Time only the isolated fixture scheduler past the immutable expiry.
    const future = Date.now() + 601_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(future);
    try { await worker.scheduled({} as ScheduledController, env() as unknown as Env); }
    finally { vi.useRealTimers(); }
    expect((await media.list()).objects).toHaveLength(0);
    expect((await ownerRead(id)).status).toBe(404);
    expect((await ownerRead("content", `/${token}`)).status).toBe(404);
    expect((await submit(id)).status).toBe(200);
    expect((await db.prepare("SELECT COUNT(*) n FROM orders").first<{ n: number }>())?.n).toBe(1);
    expect((await upload()).status).toBe(409);
  });

  it("keeps object bytes if D1 committed before the upload response was lost", async () => {
    const realDb = db;
    let lost = false;
    db = new Proxy(realDb, {
      get(target, key, receiver) {
        if (key === "batch") return async (statements: D1PreparedStatement[]) => {
          const result = await target.batch(statements);
          if (!lost) { lost = true; throw new Error("synthetic post-commit response loss"); }
          return result;
        };
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    try { expect((await upload()).status).toBe(500); }
    finally { db = realDb; }
    expect(lost).toBe(true);
    expect((await media.list()).objects).toHaveLength(1);
    const repeat = await upload();
    expect(repeat.status).toBe(200);
    const { id } = await repeat.json() as { id: string };
    expect((await submit(id)).status).toBe(201);
    expect((await db.prepare("SELECT COUNT(*) n FROM evidence_objects").first<{ n: number }>())?.n).toBe(1);
    expect((await media.list()).objects).toHaveLength(1);
  });

  it("fails closed without reviewed fixture configuration, on account change, and on unmatched image type", async () => {
    expect((await upload(cust, "customer", { fixture: false })).status).toBe(403);
    expect((await upload(other)).status).toBe(409);
    expect((await upload(agent, "agent")).status).toBe(403);
    expect((await upload(cust, "customer", { type: "application/pdf" })).status).toBe(415);
    expect((await media.list()).objects).toHaveLength(0);
  });

  it("is open on the live site: kept 180 days, and a new photo clears away expired ones", async () => {
    const site = "https://shop.hskai.app";
    const live = testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media, SHOP_ENV: "production", SHOP_ORIGIN: site,
      ASSETS: { fetch: () => Promise.resolve(new Response(null, { status: 404 })) } });
    const session = await app.request("/api/v1/auth/session", { headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${cust}` } }, live);
    expect(await session.json()).toMatchObject({ authenticated: true, custom_reference_photos: true });
    const send = (key: string) => app.request(`/api/v1/customer/evidence?kind=custom_reference_photo&intent=${INTENT}`, {
      method: "POST", body: PHOTO, headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${cust}`, Origin: site, "Content-Type": "image/png",
        "Idempotency-Key": key, "X-Shop-Expected-Customer": "ref-customer" },
    }, live);
    const old = await db.prepare(`INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, created_at,
      last_operation_key, custom_reference_intent_key, custom_reference_expires_at)
      VALUES ('ev_expired0000000000000000', 'listing_capture', 'customer', 'ref-customer', 'image/png', 3, ?, 'evidence/expired', '2026-01-01T00:00:00.000Z', 'seed', 'older-intent', '2026-06-30T00:00:00.000Z')`)
      .bind("a".repeat(64)).run();
    expect(old.meta.changes).toBeGreaterThan(0);
    await media.put("evidence/expired", PHOTO);
    const first = await send("upload-live-photo-1");
    expect(first.status).toBe(201);
    const { id } = await first.json() as { id: string };
    const row = await db.prepare("SELECT julianday(custom_reference_expires_at) - julianday(created_at) AS days FROM evidence_objects WHERE id = ?").bind(id).first<{ days: number }>();
    expect(Math.round(row?.days ?? 0)).toBe(180);
    expect(await db.prepare("SELECT 1 FROM evidence_objects WHERE id LIKE 'ev_expired%'").first()).toBeNull();
    expect(await media.get("evidence/expired")).toBeNull();
  });
});
