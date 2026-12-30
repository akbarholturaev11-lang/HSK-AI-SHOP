// Panel plan, task 4.3: Zernio organic social posting adapter, isolated
// scheduled dispatch, and routine.work MCP post_list / post_save tools.
import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { SHOP_PRODUCTION_ORIGIN, type Env } from "../src/env";
import worker, { app } from "../src/index";
import {
  createZernioPublishAdapter,
  dispatchScheduledMarketingPublications,
  listPublicationsForMaterial,
  registerSocialDestination,
  ZERNIO_POSTS_ENDPOINT,
  ZERNIO_TIMEZONE,
} from "../src/marketing";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;

const T0 = new Date("2026-12-30T08:00:00.000Z");

async function makeOwner(): Promise<Principal> {
  const { token } = await issueCredential(db, {
    kind: "owner",
    ref: "op_owner",
    ttlSeconds: 86400 * 30,
    scopes: [],
    now: new Date(T0.getTime() - 60_000),
  });
  const p = await resolveCredential(db, token, T0);
  if (!p) throw new Error("owner missing");
  return p;
}

async function seedPublishedProduct() {
  const now = T0.toISOString();
  const expires = new Date(T0.getTime() + 24 * 3_600_000).toISOString();
  const productId = "prd_zernio_book_0000000001";
  const skuId = "sku_zernio_book_0000000001";
  const offerId = "ofr_zernio_laklak_00000001";
  const evId = "ev_zernio_photo_0000000001";
  const mediaId = "med_zernio_photo_000000001";

  await db.batch([
    db
      .prepare(
        `INSERT INTO products (
          id, slug, title_tj, title_ru, scope, category_ids, status,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, 'hsk-4-workbook', 'Китоби машқии HSK 4', 'Рабочая тетрадь HSK 4', 'educational', '["cat_books"]', 'PUBLISHED', 'owner:op_owner', ?, ?, 1, 'seed-prd-z1')`,
      )
      .bind(productId, now, now),
    db
      .prepare(
        `INSERT INTO skus (
          id, product_id, variant_key, variant_attributes, pack_qty, status,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, 'pack=1', '{}', 1, 'ACTIVE', 'owner:op_owner', ?, ?, 1, 'seed-sku-z1')`,
      )
      .bind(skuId, productId, now, now),
    db
      .prepare(
        `INSERT INTO offers (
          id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, observed_at, expires_at,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, 'laklak', 'PUBLISHED', 12000, 'in_stock', 6, ?, ?, 'owner:op_owner', ?, ?, 1, 'seed-ofr-z1')`,
      )
      .bind(offerId, skuId, now, expires, now, now),
    db
      .prepare(
        `INSERT INTO evidence_objects (
          id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, created_at, revision, last_operation_key
        ) VALUES (?, 'listing_capture', 'owner', 'op_owner', 'image/webp', 2048, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'evidence/z1.webp', ?, 1, 'seed-ev-z1')`,
      )
      .bind(evId, now),
    db
      .prepare(
        `INSERT INTO sku_media (
          id, sku_id, evidence_id, rights_state, accuracy_state, status,
          alt_tj, alt_ru, webp_object_key, webp_width, webp_height, webp_byte_size, webp_sha256,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, ?, 'VERIFIED_OWNED', 'APPROVED', 'APPROVED',
          'Китоби HSK 4', 'Тетрадь HSK 4', 'media/z1.webp', 800, 800, 10240,
          'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
          'owner:op_owner', ?, ?, 1, 'seed-med-z1')`,
      )
      .bind(mediaId, skuId, evId, now, now),
  ]);
  return { productId, skuId, offerId, mediaId };
}

async function seedDestinations(owner: Principal) {
  const ig = await registerSocialDestination(db, owner, {
    platform: "instagram",
    provider: "zernio",
    handle: "@hskai.shop",
    externalAccountRef: "acc_zernio_ig_01",
    enabled: true,
    capabilityState: "VERIFIED",
    now: T0,
  });
  const tg = await registerSocialDestination(db, owner, {
    platform: "telegram",
    provider: "zernio",
    handle: "@hskaishop",
    externalAccountRef: "acc_zernio_tg_01",
    enabled: true,
    capabilityState: "VERIFIED",
    now: T0,
  });
  if (ig.outcome !== "created" || tg.outcome !== "created") {
    throw new Error("failed to register destinations");
  }
  return { igDestId: ig.destination.id, tgDestId: tg.destination.id };
}

async function mcpCall(
  token: string,
  name: string,
  args: Record<string, unknown>,
  envOverrides: Record<string, unknown> = {},
) {
  const res = await app.request(
    "http://localhost:5173/api/v1/agent/mcp",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    },
    testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media, ...envOverrides }),
  );
  const body = (await res.json()) as {
    result: { isError?: boolean; structuredContent: Record<string, unknown> };
  };
  return body.result;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  const stack = await localStack();
  mf = stack.mf;
  db = stack.db;
  media = stack.media;
  await applyMigrations(db);
  await seedOperators(db, ["op_owner"]);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await mf.dispose();
});

describe("4.3 Zernio HTTP publish adapter", () => {
  it("sends pinned Zernio V2 payload with Idempotency-Key, media URLs, publishNow or scheduledFor, and maps outcomes safely", async () => {
    const calls: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
    const responses: Array<Response | Error> = [
      Response.json(
        {
          post: {
            id: "zpost_ig_001",
            status: "published",
            platforms: [
              {
                platform: "instagram",
                platformPostId: "ig_media_9001",
                platformPostUrl: "https://instagram.com/p/abc123",
              },
            ],
          },
        },
        { status: 201 },
      ),
      Response.json({ id: "zpost_tg_sched_002", status: "scheduled" }, { status: 201 }),
      Response.json({ error: "rate limited" }, { status: 429 }),
      Response.json({ id: "zpost_dup_003", status: "published" }, { status: 409 }),
      Response.json({ error: "duplicate without id" }, { status: 409 }),
      Response.json({ post: { id: "zpost_fail_004", status: "failed" } }, { status: 200 }),
      Response.json({ error: "bad media" }, { status: 400 }),
      Response.json({ error: "upstream outage" }, { status: 503 }),
      new TypeError("network reset"),
    ];

    const transport: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      });
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next ?? new Response(null, { status: 500 });
    };

    const adapter = createZernioPublishAdapter(
      { apiKey: "test-zernio-adapter_01" },
      SHOP_PRODUCTION_ORIGIN,
      transport,
      () => T0,
    );
    expect(adapter.isLiveNetwork).toBe(true);

    const baseReq = {
      operationKey: "dlk_operation_key_0001",
      publicationId: "mpub_0001",
      materialId: "mat_0001",
      destinationId: "dst_0001",
      channel: "instagram" as const,
      externalAccountRef: "acc_zernio_ig_01",
      handle: "@hskai.shop",
      locale: "tg" as const,
      headline: "Китоби HSK 4",
      bodyCopy: "Дастрас дар shop.hskai.app",
      mediaRefs: ["med_zernio_photo_000000001"],
      activeOfferId: "ofr_1",
      scheduledFor: null as string | null,
    };
    const signal = new AbortController().signal;

    const r1 = await adapter.publish(baseReq, signal);
    expect(r1).toEqual({
      status: "confirmed",
      receiptRef: "zernio:zpost_ig_001",
      externalPostId: "ig_media_9001",
      externalPostUrl: "https://instagram.com/p/abc123",
    });
    expect(calls[0]?.url).toBe(ZERNIO_POSTS_ENDPOINT);
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer test-zernio-adapter_01");
    expect(calls[0]?.headers.get("Idempotency-Key")).toBe("dlk_operation_key_0001");
    expect(calls[0]?.body).toEqual({
      content: "Китоби HSK 4\n\nДастрас дар shop.hskai.app",
      mediaItems: [{ type: "image", url: `${SHOP_PRODUCTION_ORIGIN}/api/v1/catalog/media/med_zernio_photo_000000001.webp` }],
      platforms: [{ platform: "instagram", accountId: "acc_zernio_ig_01" }],
      publishNow: true,
    });

    const future = new Date(T0.getTime() + 3_600_000).toISOString();
    const r2 = await adapter.publish(
      { ...baseReq, channel: "telegram", externalAccountRef: "acc_zernio_tg_01", mediaRefs: [], scheduledFor: future },
      signal,
    );
    expect(r2).toEqual({ status: "confirmed", receiptRef: "zernio:zpost_tg_sched_002", externalPostId: "zpost_tg_sched_002" });
    expect(calls[1]?.body).toEqual({
      content: "Китоби HSK 4\n\nДастрас дар shop.hskai.app",
      platforms: [{ platform: "telegram", accountId: "acc_zernio_tg_01" }],
      scheduledFor: future,
      timezone: ZERNIO_TIMEZONE,
    });

    expect(await adapter.publish(baseReq, signal)).toEqual({ status: "retryable", code: "rate_limited" });
    expect(await adapter.publish(baseReq, signal)).toEqual({
      status: "confirmed",
      receiptRef: "zernio:zpost_dup_003",
      externalPostId: "zpost_dup_003",
    });
    expect(await adapter.publish(baseReq, signal)).toEqual({ status: "unknown", code: "duplicate_conflict" });
    expect(await adapter.publish(baseReq, signal)).toEqual({ status: "rejected", code: "zernio_failed" });
    expect(await adapter.publish(baseReq, signal)).toEqual({ status: "rejected", code: "http_400" });
    expect(await adapter.publish(baseReq, signal)).toEqual({ status: "unknown", code: "http_503" });
    expect(await adapter.publish(baseReq, signal)).toEqual({ status: "unknown", code: "network_error" });
    expect(await adapter.lookupByOperationKey("dlk_operation_key_0001", "acc_zernio_ig_01", signal)).toEqual({ status: "unknown" });
  });
});

describe("4.3 MCP post_list / post_save and scheduled Zernio dispatch", () => {
  it("stays off until marketing.posts is enabled and owner-named accounts exist, and enforces routine.work scope", async () => {
    const owner = await makeOwner();
    const { productId } = await seedPublishedProduct();
    const plain = await issueCredential(db, { kind: "agent", ref: "agent_plain", ttlSeconds: 3600, scopes: ["catalog.prepare", "jobs.run"] });
    const routine = await issueCredential(db, { kind: "agent", ref: "agent_routine", ttlSeconds: 3600, scopes: ["catalog.prepare", "jobs.run", "routine.work"] });

    // Without routine.work: refused.
    expect((await mcpCall(plain.token, "post_list", {})).structuredContent).toMatchObject({ error: { code: "forbidden" } });
    expect((await mcpCall(plain.token, "post_save", {
      operation_key: "post-op-no-scope-001", product_id: productId, locale: "tg", headline: "Китоб", body_copy: "Тафсилот",
    })).structuredContent).toMatchObject({ error: { code: "forbidden" } });

    // Switch OFF by default: post_list shows enabled: false; post_save writes zero rows.
    expect((await mcpCall(routine.token, "post_list", {})).structuredContent).toEqual({
      enabled: false,
      posting_switch_on: false,
      destinations: [],
      posts: [],
    });
    const offSave = await mcpCall(routine.token, "post_save", {
      operation_key: "post-op-switch-off-01", product_id: productId, locale: "tg", headline: "Китоби HSK 4", body_copy: "Дар мағоза дастрас аст.",
    });
    expect(offSave.isError).toBe(false);
    expect(offSave.structuredContent).toMatchObject({ queued: false, material_id: null, waits_for_owner: [expect.stringContaining("marketing.posts")] });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM marketing_publications").first("n")).toBe(0);

    // Switch ON + Zernio key set, but NO owner-named accounts yet -> still stays off!
    const postsOn = { RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "test-zernio-fixture_01" };
    expect((await mcpCall(routine.token, "post_list", {}, postsOn)).structuredContent).toEqual({
      enabled: false,
      posting_switch_on: true,
      destinations: [],
      posts: [],
    });
    const noAccountsSave = await mcpCall(routine.token, "post_save", {
      operation_key: "post-op-no-acct-001", product_id: productId, locale: "tg", headline: "Китоби HSK 4", body_copy: "Дар мағоза дастрас аст.",
    }, postsOn);
    expect(noAccountsSave.structuredContent).toMatchObject({ queued: false, material_id: null, waits_for_owner: [expect.stringContaining("social accounts")] });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM marketing_publications").first("n")).toBe(0);

    // Once owner names verified accounts, post_list exposes handles (not externalAccountRef).
    const { igDestId } = await seedDestinations(owner);
    const readyList = await mcpCall(routine.token, "post_list", {}, postsOn);
    expect(readyList.structuredContent).toEqual({
      enabled: true,
      posting_switch_on: true,
      destinations: [
        { id: igDestId, platform: "instagram", handle: "@hskai.shop" },
        { id: expect.any(String), platform: "telegram", handle: "@hskaishop" },
      ],
      posts: [],
    });
    expect(JSON.stringify(readyList.structuredContent)).not.toContain("acc_zernio_");
  });

  it("revalidates stock and price before posting: out-of-stock holds the post with 0 Zernio calls, in-stock posts cleanly and isolates customer Telegram deliveries", async () => {
    const owner = await makeOwner();
    const { productId, offerId } = await seedPublishedProduct();
    const { igDestId, tgDestId } = await seedDestinations(owner);
    const routine = await issueCredential(db, { kind: "agent", ref: "agent_routine", ttlSeconds: 3600, scopes: ["catalog.prepare", "jobs.run", "routine.work"] });
    const postsOn = { RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "test-zernio-fixture_01" };

    // Insert an unrelated pending customer Telegram delivery to prove marketing dispatch never touches it.
    const nowIso = T0.toISOString();
    await db.batch([
      db.prepare("INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision, created_at) VALUES ('op_cust_tg_0001', 'service:test', 'customer.notice', 'h', 'order', 'ord_1', 0, 1, ?)").bind(nowIso),
      db.prepare("INSERT INTO outbox_events (id, operation_key, event_type, resource_type, resource_id, payload, created_at, planned_at) VALUES (9001, 'op_cust_tg_0001', 'quote.ready', 'order', 'ord_1', '{}', ?, ?)").bind(nowIso, nowIso),
      db.prepare("INSERT INTO dispatch_deliveries (id, event_id, recipient, channel, operation_key, state, next_attempt_at, created_at, updated_at) VALUES ('dl_cust_tg_9001', 9001, 'cust_1:bind_1:dest_1:1', 'telegram', 'dlk_cust_tg_9001', 'PENDING', ?, ?, ?)").bind(nowIso, nowIso, nowIso),
    ]);

    // 1. Queue a post for Instagram while in stock (120 TJS exact price claim)
    const future = new Date(T0.getTime() + 600_000).toISOString();
    const queued = await mcpCall(routine.token, "post_save", {
      operation_key: "post-op-stock-hold-01",
      product_id: productId,
      offer_id: offerId,
      locale: "tg",
      headline: "Китоби HSK 4",
      body_copy: "Нарх: 120 TJS. Дар shop.hskai.app",
      destination_ids: [igDestId],
      scheduled_for: future,
    }, postsOn);
    expect(queued.isError).toBe(false);
    expect(queued.structuredContent).toMatchObject({ queued: true, to_fix: [], waits_for_owner: [] });
    const mat1 = String(queued.structuredContent.material_id);

    // Idempotent replay with same operation_key returns exact same payload with 0 extra rows.
    const replay = await mcpCall(routine.token, "post_save", {
      operation_key: "post-op-stock-hold-01",
      product_id: productId,
      offer_id: offerId,
      locale: "tg",
      headline: "Китоби HSK 4",
      body_copy: "Нарх: 120 TJS. Дар shop.hskai.app",
      destination_ids: [igDestId],
      scheduled_for: future,
    }, postsOn);
    expect(replay.structuredContent).toEqual(queued.structuredContent);

    // Before scheduled_for arrives: scheduled dispatch plans it but sends 0 calls!
    const zernioCalls: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      zernioCalls.push(`${String(input)}:${String(init?.body)}`);
      return Response.json({ post: { id: "zpost_live_100", status: "published" } }, { status: 201 });
    };

    await dispatchScheduledMarketingPublications(db, { apiKey: "test-zernio-fixture_01" }, SHOP_PRODUCTION_ORIGIN, {
      fetch: mockFetch,
      now: new Date(T0.getTime() + 60_000),
    });
    expect(zernioCalls).toHaveLength(0);
    expect((await listPublicationsForMaterial(db, mat1))[0]?.state).toBe("QUEUED");

    // Offer goes OUT OF STOCK before scheduled_for -> due dispatch HOLDS the post with 0 Zernio calls!
    await db.prepare("UPDATE offers SET availability_state = 'out_of_stock', available_qty = 0 WHERE id = ?").bind(offerId).run();
    await dispatchScheduledMarketingPublications(db, { apiKey: "test-zernio-fixture_01" }, SHOP_PRODUCTION_ORIGIN, {
      fetch: mockFetch,
      now: new Date(T0.getTime() + 660_000),
    });
    expect(zernioCalls).toHaveLength(0);
    expect((await listPublicationsForMaterial(db, mat1))[0]).toMatchObject({
      state: "HELD",
      blockerCode: "offer_out_of_stock",
      publishedAt: null,
    });

    // Unrelated customer Telegram delivery was NEVER touched by marketing dispatch!
    expect(await db.prepare("SELECT state, attempts FROM dispatch_deliveries WHERE id = 'dl_cust_tg_9001'").first()).toEqual({
      state: "PENDING",
      attempts: 0,
    });

    // 2. Restock offer, queue a Telegram post, and run full worker.scheduled()!
    const restockTime = new Date(T0.getTime() + 700_000);
    vi.setSystemTime(restockTime);
    await db.prepare("UPDATE offers SET availability_state = 'in_stock', available_qty = 4, observed_at = ? WHERE id = ?")
      .bind(restockTime.toISOString(), offerId).run();

    const queued2 = await mcpCall(routine.token, "post_save", {
      operation_key: "post-op-live-send-02",
      product_id: productId,
      offer_id: offerId,
      locale: "ru",
      headline: "Рабочая тетрадь HSK 4",
      body_copy: "Цена: 120 TJS. Доступна на shop.hskai.app",
      destination_ids: [tgDestId],
    }, postsOn);
    expect(queued2.structuredContent).toMatchObject({ queued: true });
    const mat2 = String(queued2.structuredContent.material_id);

    // Stub global fetch and verify worker.scheduled() skips when switch is OFF, and sends when switch is ON!
    const zernioPosts: string[] = [];
    const fetchSpy = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url !== ZERNIO_POSTS_ENDPOINT) return new Response(null, { status: 503 });
      zernioPosts.push(url);
      return Response.json(
        { post: { id: "zpost_tg_501", status: "published", platforms: [{ platform: "telegram", platformPostId: "tg_501", platformPostUrl: "https://t.me/hskaishop/501" }] } },
        { status: 201 },
      );
    });
    vi.stubGlobal("fetch", fetchSpy);

    const baseWorkerEnv = testEnvBindings({
      SHOP_DB: db,
      SHOP_MEDIA: media,
      SHOP_ENV: "production",
      SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN,
      ASSETS: { fetch: () => Promise.resolve(new Response(null, { status: 404 })) },
      RELEASE_FLAGS: "{}",
      SHOP_ZERNIO_API_KEY: "zernio_live_fixture_key_0001",
    }) as unknown as Env;

    // Switch OFF -> 0 calls to Zernio!
    await worker.scheduled({} as ScheduledController, baseWorkerEnv);
    expect(zernioPosts).toHaveLength(0);

    // Switch ON -> sends queued Telegram post to Zernio and records receipt + URL!
    await worker.scheduled({} as ScheduledController, {
      ...baseWorkerEnv,
      RELEASE_FLAGS: '{"marketing.posts":true}',
    });
    expect(zernioPosts).toEqual([ZERNIO_POSTS_ENDPOINT]);
    expect((await listPublicationsForMaterial(db, mat2))[0]).toMatchObject({
      state: "PUBLISHED",
      zernioReceiptRef: "zernio:zpost_tg_501",
      externalPostId: "tg_501",
      externalPostUrl: "https://t.me/hskaishop/501",
    });

    // Running scheduled again sends 0 duplicate requests!
    await worker.scheduled({} as ScheduledController, {
      ...baseWorkerEnv,
      RELEASE_FLAGS: '{"marketing.posts":true}',
    });
    expect(zernioPosts).toHaveLength(1);
  });

  it("refuses prohibited claims, personal data, or unapproved accounts in post_save", async () => {
    const owner = await makeOwner();
    const { productId, offerId } = await seedPublishedProduct();
    await seedDestinations(owner);
    const routine = await issueCredential(db, { kind: "agent", ref: "agent_routine", ttlSeconds: 3600, scopes: ["catalog.prepare", "jobs.run", "routine.work"] });
    const postsOn = { RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "test-zernio-fixture_01" };

    const badCopy = await mcpCall(routine.token, "post_save", {
      operation_key: "post-op-bad-copy-01",
      product_id: productId,
      offer_id: offerId,
      locale: "ru",
      headline: "Только сегодня! 100% гарантия сдачи HSK",
      body_copy: "Звоните +992900112233",
    }, postsOn);
    expect(badCopy.structuredContent).toMatchObject({
      queued: false,
      material_id: null,
      to_fix: expect.arrayContaining([
        expect.stringContaining("outcome guarantees"),
        expect.stringContaining("phone numbers"),
      ]),
    });

    const badDest = await mcpCall(routine.token, "post_save", {
      operation_key: "post-op-bad-dest-01",
      product_id: productId,
      offer_id: offerId,
      locale: "tg",
      headline: "Китоби HSK 4",
      body_copy: "Тафсилот дар сомона",
      destination_ids: ["dst_not_named_by_owner"],
    }, postsOn);
    expect(badDest.structuredContent).toMatchObject({
      queued: false,
      to_fix: [expect.stringContaining("post_list")],
    });
  });

  it("lets only the owner update social destination state with revision fencing and reports posting_enabled on GET", async () => {
    const { token: ownerToken } = await issueCredential(db, { kind: "owner", ref: "op_owner", ttlSeconds: 3600 });
    const { token: agentToken } = await issueCredential(db, { kind: "agent", ref: "agent_m", ttlSeconds: 3600, scopes: ["marketing.publish", "routine.work"] });
    const ownerHeaders = {
      Cookie: `__Host-hsk_shop_owner=${ownerToken}`,
      Origin: "http://localhost:5173",
      "Content-Type": "application/json",
    };
    const envOff = testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media });
    const envOn = testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media, RELEASE_FLAGS: '{"marketing.posts":true}', SHOP_ZERNIO_API_KEY: "test-zernio-fixture_01" });

    // Owner creates an UNVERIFIED destination first.
    const created = await app.request("http://localhost:5173/api/v1/owner/marketing/destinations", {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        platform: "instagram",
        provider: "zernio",
        handle: "@hskai.shop",
        external_account_ref: "acc_zernio_ig_state_1",
        capability_state: "UNVERIFIED",
        enabled: false,
      }),
    }, envOff);
    expect(created.status).toBe(201);
    const { destination } = (await created.json()) as { destination: { id: string; revision: number; enabled: boolean; capabilityState: string } };
    expect(destination).toMatchObject({ revision: 1, enabled: false, capabilityState: "UNVERIFIED" });

    // GET reports posting_enabled accurately.
    expect(await (await app.request("http://localhost:5173/api/v1/owner/marketing/destinations", { headers: ownerHeaders }, envOff)).json())
      .toMatchObject({ posting_enabled: false });
    expect(await (await app.request("http://localhost:5173/api/v1/owner/marketing/destinations", { headers: ownerHeaders }, envOn)).json())
      .toMatchObject({ posting_enabled: true });

    // Agents cannot mutate destination state.
    const agentTry = await app.request(`http://localhost:5173/api/v1/agent/marketing/destinations/${destination.id}/state`, {
      method: "POST",
      headers: { Authorization: `Bearer ${agentToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ expected_revision: 1, enabled: true, capability_state: "VERIFIED" }),
    }, envOn);
    expect(agentTry.status).toBe(403);

    // Enabling while still UNVERIFIED is refused.
    const badEnable = await app.request(`http://localhost:5173/api/v1/owner/marketing/destinations/${destination.id}/state`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ expected_revision: 1, enabled: true }),
    }, envOn);
    expect(badEnable.status).toBe(400);

    // Owner verifies and enables with expected_revision 1 -> revision 2.
    const verified = await app.request(`http://localhost:5173/api/v1/owner/marketing/destinations/${destination.id}/state`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ expected_revision: 1, capability_state: "VERIFIED", enabled: true }),
    }, envOn);
    expect(verified.status).toBe(200);
    expect(await verified.json()).toMatchObject({ destination: { id: destination.id, revision: 2, enabled: true, capabilityState: "VERIFIED" } });

    // Stale expected_revision 1 returns 409 revision_conflict.
    const stale = await app.request(`http://localhost:5173/api/v1/owner/marketing/destinations/${destination.id}/state`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ expected_revision: 1, enabled: false }),
    }, envOn);
    expect(stale.status).toBe(409);

    // Pausing disables automatically and bumps revision to 3.
    const paused = await app.request(`http://localhost:5173/api/v1/owner/marketing/destinations/${destination.id}/state`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ expected_revision: 2, capability_state: "PAUSED" }),
    }, envOn);
    expect(paused.status).toBe(200);
    expect(await paused.json()).toMatchObject({ destination: { id: destination.id, revision: 3, enabled: false, capabilityState: "PAUSED" } });
  });
});
