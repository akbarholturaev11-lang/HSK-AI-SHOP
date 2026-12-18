// Step 3.1: credentials, route groups and revocation on writes, against
// local Miniflare D1.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { errorEnvelopeSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import {
  digestToken,
  issueCredential,
  resolveCredential,
  revokeCredential,
  revokePrincipal,
} from "../src/auth/credentials";
import { guardedWrite } from "../src/db";
import { applyMigrations, localD1, testEnvBindings, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh", "o"]);
});
afterEach(async () => {
  await mf?.dispose();
});

const ORIGIN = "http://localhost:5173";

// Owner routes read the session cookie and need the Shop origin on writes;
// the other groups read a Bearer token.
function call(path: string, token?: string, method = "GET") {
  const headers: Record<string, string> = { Origin: ORIGIN };
  if (token !== undefined) {
    if (path.startsWith("/api/v1/owner")) headers["Cookie"] = `__Host-hsk_shop_owner=${token}`;
    else headers["Authorization"] = `Bearer ${token}`;
  }
  return app.request(path, { method, headers }, testEnvBindings({ SHOP_DB: db }));
}

describe("3.1 credentials", () => {
  it("stores only a digest and resolves the principal from the stored row", async () => {
    const { id, token } = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
    const row = await db.prepare("SELECT * FROM auth_credentials WHERE id = ?").bind(id).first<Record<string, unknown>>();
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.["token_digest"]).toBe(await digestToken(token));
    expect(await resolveCredential(db, token)).toMatchObject({ kind: "owner", ref: "akbarshoh", credentialId: id });
  });

  it("a token whose prefix names another kind than its row is refused", async () => {
    const { token } = await issueCredential(db, { kind: "customer", ref: "cust-a", ttlSeconds: 3600 });
    const forged = "hsko_" + token.slice("hskc_".length);
    expect(await resolveCredential(db, forged)).toBeNull();
  });

  it("expired and revoked credentials resolve to nothing", async () => {
    const past = new Date(Date.now() - 7200_000);
    const expired = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 60, now: past });
    expect(await resolveCredential(db, expired.token)).toBeNull();
    const live = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 });
    expect(await revokeCredential(db, live.id)).toBe(true);
    expect(await revokeCredential(db, live.id)).toBe(false);
    expect(await resolveCredential(db, live.token)).toBeNull();
  });

  it("revoking one agent leaves another agent working (S15.02b)", async () => {
    const a1 = await issueCredential(db, { kind: "agent", ref: "agent-1", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
    const a2 = await issueCredential(db, { kind: "agent", ref: "agent-2", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
    expect(await revokePrincipal(db, "agent", "agent-1")).toBe(1);
    expect(await resolveCredential(db, a1.token)).toBeNull();
    expect(await resolveCredential(db, a2.token)).toMatchObject({ ref: "agent-2", scopes: ["catalog.prepare"] });
  });

  it("only agents carry scopes, in code and in the schema", async () => {
    await expect(issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 60, scopes: ["x"] })).rejects.toThrow();
    await expect(
      db
        .prepare("INSERT INTO auth_credentials (id, principal_kind, principal_ref, token_digest, scopes, issued_at, expires_at) VALUES ('c1','owner','o',?, '[\"x\"]','2026-01-01T00:00:00.000Z','2027-01-01T00:00:00.000Z')")
        .bind("a".repeat(64))
        .run(),
    ).rejects.toThrow();
  });
});

describe("3.1 route groups", () => {
  it("no or malformed token: 401 for every group", async () => {
    for (const group of ["owner", "customer", "agent", "webhook"]) {
      for (const token of [undefined, "nope", "hsko_short"]) {
        const res = await call(`/api/v1/${group}/x`, token);
        expect(res.status).toBe(401);
        expect(errorEnvelopeSchema.safeParse(await res.json()).success).toBe(true);
      }
    }
  });

  it("each kind opens only its own group", async () => {
    const tokens = {
      owner: (await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 })).token,
      customer: (await issueCredential(db, { kind: "customer", ref: "c", ttlSeconds: 3600 })).token,
      agent: (await issueCredential(db, { kind: "agent", ref: "a", ttlSeconds: 3600 })).token,
      webhook: (await issueCredential(db, { kind: "service", ref: "s", ttlSeconds: 3600 })).token,
    };
    for (const group of Object.keys(tokens) as (keyof typeof tokens)[]) {
      for (const [other, token] of Object.entries(tokens)) {
        const res = await call(`/api/v1/${group}/nothing-here`, token, "POST");
        // Right kind passes authentication; no route exists yet, so 404.
        expect(res.status).toBe(other === group ? 404 : 403);
        expect(res.headers.get("cache-control")).toBe("no-store");
      }
    }
  });

  it("the owner group ignores a Bearer header, even with an owner token", async () => {
    const { token } = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 });
    const res = await app.request("/api/v1/owner/me", { headers: { Authorization: `Bearer ${token}` } }, testEnvBindings({ SHOP_DB: db }));
    expect(res.status).toBe(401);
  });

  it("an owner write from another origin is refused before any lookup", async () => {
    const { token } = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 });
    for (const origin of [undefined, "https://evil.example", "http://localhost:5174"]) {
      const headers: Record<string, string> = { Cookie: `__Host-hsk_shop_owner=${token}` };
      if (origin) headers["Origin"] = origin;
      const res = await app.request("/api/v1/owner/pauses/new_orders", { method: "POST", headers }, testEnvBindings({ SHOP_DB: db }));
      expect(res.status).toBe(403);
    }
  });

  it("a revoked token is refused on the next request", async () => {
    const { id, token } = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 });
    expect((await call("/api/v1/owner/x", token)).status).toBe(404);
    await revokeCredential(db, id);
    expect((await call("/api/v1/owner/x", token)).status).toBe(401);
  });
});

describe("3.1 revocation is checked inside the write", () => {
  async function seed() {
    await db.batch([
      db.prepare("CREATE TABLE fixture_item (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, last_operation_key TEXT, label TEXT)"),
      db.prepare("INSERT INTO fixture_item (id, revision, label) VALUES ('item-1', 1, 'start')"),
    ]);
  }
  const write = (credentialId: string | null, key: string) => ({
    table: "fixture_item",
    id: "item-1",
    expectedRevision: 1,
    operation: { key, actor: "owner:o", action: "fixture.relabel", payloadHash: "h1" },
    credentialId,
    set: { label: "new" },
  });

  it("a live credential writes once", async () => {
    await seed();
    const { id } = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 });
    expect(await guardedWrite(db, write(id, "key_live_000000000001"))).toEqual({ outcome: "applied", revision: 2 });
  });

  it("a credential revoked after authorization writes nothing", async () => {
    await seed();
    const { id } = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 });
    await revokeCredential(db, id);
    expect(await guardedWrite(db, write(id, "key_revoked_000000001"))).toEqual({ outcome: "revoked" });
    const row = await db.prepare("SELECT revision, label FROM fixture_item WHERE id = 'item-1'").first();
    expect(row).toEqual({ revision: 1, label: "start" });
    const journal = await db.prepare("SELECT COUNT(*) AS n FROM operation_journal").first<{ n: number }>();
    expect(journal?.n).toBe(0);
  });

  it("an unknown credential id writes nothing", async () => {
    await seed();
    expect(await guardedWrite(db, write("no-such-credential", "key_unknown_000000001"))).toEqual({ outcome: "revoked" });
  });

  it("a stale revision with a live credential is a conflict, not a revocation", async () => {
    await seed();
    const { id } = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 3600 });
    expect(await guardedWrite(db, { ...write(id, "key_stale_00000000001"), expectedRevision: 0 })).toEqual({ outcome: "conflict" });
  });
});
