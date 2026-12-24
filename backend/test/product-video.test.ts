// PLAN S12.04g. Product video: file check, owner approval, public streaming.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { adminProductVideoSchema, productVideoSchema, type ProductVideo } from "@hsk-ai-shop/shared";
import { issueCredential } from "../src/auth/credentials";
import { app } from "../src/index";
import { inspectMp4, MAX_VIDEO_BYTES } from "../src/media/mp4";
import { parseRange } from "../src/media/video";
import { reconcileOrphans } from "../src/recovery";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";
import { collectingBucket, contentDigest, id22, mp4, mvex, seedProduct, type Mp4Options } from "./video-fixtures";

const ORIGIN = "http://localhost:5173";
const inspect = (b: Uint8Array) => inspectMp4(b.length, (at, n) => Promise.resolve(b.subarray(at, at + n)));

describe("the file itself", () => {
  it.each<[string, Mp4Options, number]>([
    ["a normal clip", {}, 20],
    ["the shortest", { seconds: 5 }, 5],
    ["the longest", { seconds: 120 }, 120],
    ["a part of a second, rounded up", { seconds: 15.02 }, 16],
    ["Main profile", { profile: 77 }, 20],
    ["a clip without a sound track", { audio: "none" }, 20],
  ])("accepts %s", async (_name, options, durationSeconds) => {
    expect(await inspect(mp4(options))).toEqual({ ok: true, durationSeconds });
  });

  it.each<[string, Mp4Options, string]>([
    ["4 seconds", { seconds: 4 }, "too_short"],
    ["just under 5 seconds", { seconds: 4.9 }, "too_short"],
    ["121 seconds", { seconds: 121 }, "too_long"],
    ["just over 120 seconds", { seconds: 120.1 }, "too_long"],
    ["the movie header at the end", { order: "slow" }, "not_faststart"],
    ["H.265", { video: "hvc1" }, "video_codec"],
    ["10-bit H.264", { profile: 110 }, "video_codec"],
    ["MP3 sound", { audio: "mp3" }, "audio_codec"],
    ["Opus sound", { audio: "opus" }, "audio_codec"],
    ["a fragmented file", { extraMoov: mvex }, "not_mp4"],
    ["a renamed QuickTime movie", { brand: "qt  " }, "not_mp4"],
  ])("refuses %s", async (_name, options, reason) => {
    expect(await inspect(mp4(options))).toEqual({ ok: false, reason });
  });

  it("refuses other bytes, a cut file and every damaged prefix without throwing", async () => {
    const good = mp4({ mediaBytes: 64 });
    for (const bytes of [new Uint8Array(0), new TextEncoder().encode("<html>not a video</html>"), new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]) {
      expect(await inspect(bytes)).toEqual({ ok: false, reason: "not_mp4" });
    }
    for (let n = 1; n < good.length; n += 1) expect((await inspect(good.subarray(0, n))).ok).toBe(false);
    for (let i = 0; i < good.length; i += 1) {
      const damaged = good.slice();
      damaged[i] = 0xff;
      expect(typeof (await inspect(damaged)).ok).toBe("boolean");
    }
  });
});

describe("byte ranges", () => {
  it.each([
    [undefined, null], ["items=0-1", null], ["bytes=0-1,4-5", null],
    ["bytes=0-", { offset: 0, length: 100 }], ["bytes=0-1", { offset: 0, length: 2 }], ["bytes=40-49", { offset: 40, length: 10 }],
    ["bytes=90-500", { offset: 90, length: 10 }], ["bytes=-10", { offset: 90, length: 10 }], ["bytes=-500", { offset: 0, length: 100 }],
    ["bytes=100-", "unsatisfiable"], ["bytes=9-3", "unsatisfiable"], ["bytes=-0", "unsatisfiable"], ["bytes=-", "unsatisfiable"], ["bytes=a-b", "unsatisfiable"],
  ])("%s", (header, expected) => expect(parseRange(header, 100)).toEqual(expected));
});

describe("owner flow and public file", () => {
  let mf: Miniflare; let db: D1Database; let raw: R2Bucket; let bucket: R2Bucket; let cookie = "";
  let seq = 0;
  const key = () => `video_test_${String(++seq).padStart(8, "0")}`;
  const bindings = (flags = '{"catalog.laklak":true}') => testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: bucket, RELEASE_FLAGS: flags });
  const as = (extra: Record<string, string> = {}) => ({ Cookie: `__Host-hsk_shop_owner=${cookie}`, Origin: ORIGIN, ...extra });
  const upload = (product: string, bytes: Uint8Array, headers: Record<string, string> = {}, opKey = key()) =>
    app.request(`/api/v1/owner/products/${id22("prd", product)}/video`, {
      method: "POST", body: bytes,
      headers: as({ "Content-Type": "video/mp4", "Content-Length": String(bytes.length), "Content-Digest": contentDigest(bytes), "Idempotency-Key": opKey, ...headers }),
    }, bindings());
  const write = (path: string, body: unknown, opKey = key(), headers: Record<string, string> = {}) =>
    app.request(`/api/v1/owner${path}`, { method: "POST", body: JSON.stringify(body), headers: as({ "Content-Type": "application/json", "Idempotency-Key": opKey, ...headers }) }, bindings());
  const state = async (product: string) => adminProductVideoSchema.parse(await (await app.request(
    `/api/v1/owner/products/${id22("prd", product)}/video`, { headers: as() }, bindings())).json());
  const uploaded = async (product: string, bytes = mp4()): Promise<ProductVideo> => {
    const res = await upload(product, bytes);
    expect(res.status).toBe(201);
    return productVideoSchema.parse(((await res.json()) as { video: unknown }).video);
  };
  const review = async (v: ProductVideo, product: string, over: Record<string, unknown> = {}, opKey = key()) =>
    write(`/videos/${v.id}/review`, {
      expected_revision: v.revision, expected_product_revision: (await state(product)).product_revision,
      rights_state: "VERIFIED_OWNED", languages: ["ru", "tj"], learning_tags: ["writing", "hsk1"], ...over,
    }, opKey);
  const file = (videoId: string, init: RequestInit = {}, flags?: string) =>
    app.request(`/api/v1/catalog/video/${videoId}.mp4`, init, bindings(flags));
  const objects = async () => (await raw.list({ prefix: "video/" })).objects.map((o) => o.key);

  beforeAll(async () => {
    ({ mf, db, media: raw } = await localStack());
    bucket = collectingBucket(raw);
    await applyMigrations(db);
    await seedOperators(db, ["op_1"]);
    cookie = (await issueCredential(db, { kind: "owner", ref: "op_1", ttlSeconds: 3600 })).token;
    await db.batch(["flow", "swap", "tags", "gate", "bytes", "race"].flatMap((name) => seedProduct(db, { name, tags: ["brush", "hsk2"] })));
    await db.batch([
      ...seedProduct(db, { name: "draft", status: "DRAFT" }),
      ...seedProduct(db, { name: "custom", scope: "custom", status: "DRAFT" }),
      ...seedProduct(db, { name: "nooffer", url: null }),
    ]);
  }, 60_000);
  afterAll(() => mf.dispose());

  it("refuses a wrong upload and keeps nothing of it", async () => {
    const good = mp4();
    const code = async (res: Response) => [res.status, ((await res.json()) as { error?: { code: string }; rejected?: string }).error?.code] as const;
    expect(await code(await upload("flow", good, { "Content-Type": "image/png" }))).toEqual([415, "unsupported_media_type"]);
    expect(await code(await upload("flow", good, { "Content-Length": String(MAX_VIDEO_BYTES + 1) }))).toEqual([413, "payload_too_large"]);
    expect(await code(await upload("flow", good, { "Content-Digest": contentDigest(new Uint8Array(3)) }))).toEqual([400, "invalid_request"]);
    expect(await code(await upload("flow", good, { "Content-Digest": "sha-256=:x:" }))).toEqual([400, "invalid_request"]);
    expect(await code(await upload("flow", good, { "Content-Length": String(good.length + 5) }))).toEqual([400, "invalid_request"]);
    expect(await code(await upload("flow", good, { "Idempotency-Key": "short" }))).toEqual([400, "invalid_request"]);
    expect(await code(await upload("flow", good, { Origin: "https://evil.example" }))).toEqual([403, "forbidden"]);
    expect(await code(await upload("flow", good, { Cookie: "" }))).toEqual([401, "unauthorized"]);
    expect(await code(await upload("missing", good))).toEqual([404, "not_found"]);
    expect(await code(await upload("custom", good))).toEqual([400, "invalid_request"]);
    // Declared as a video, but it is not one.
    const fake = await upload("flow", new TextEncoder().encode("GIF89a-----------------"));
    expect([fake.status, await fake.json()]).toEqual([200, { rejected: "not_mp4" }]);
    expect(await (await upload("flow", mp4({ order: "slow" }))).json()).toEqual({ rejected: "not_faststart" });
    expect(await objects()).toEqual([]);
    expect(await state("flow")).toMatchObject({ approved: null, waiting: null, last_sent: null });
  });

  it("only the owner reaches it: an agent and a customer do not", async () => {
    for (const [kind, scopes] of [["agent", ["catalog.prepare"]], ["customer", []]] as const) {
      const { token } = await issueCredential(db, { kind, ref: `${kind}_x`, ttlSeconds: 600, scopes: [...scopes] });
      const res = await app.request(`/api/v1/owner/products/${id22("prd", "flow")}/video`, { headers: { Cookie: `__Host-hsk_shop_owner=${token}` } }, bindings());
      expect(res.status).toBe(403);
    }
  });

  it("uploads, waits, approves with tags, and answers a retry with the first result", async () => {
    const bytes = mp4({ seconds: 19.4 });
    const opKey = key();
    const first = await upload("flow", bytes, {}, opKey);
    expect(first.status).toBe(201);
    const { video } = (await first.json()) as { video: ProductVideo };
    expect(video).toMatchObject({ status: "PENDING", rights_state: "UNKNOWN", languages: [], duration_seconds: 20, byte_size: bytes.length });
    const again = await upload("flow", bytes, {}, opKey);
    expect([again.status, await again.json()]).toEqual([200, { video }]);
    expect((await upload("flow", mp4({ seconds: 30 }), {}, opKey)).status).toBe(409);
    expect(await objects()).toHaveLength(1);

    // The owner sees it, the public does not.
    const preview = await app.request(`/api/v1/owner/videos/${video.id}/file`, { headers: as({ Range: "bytes=0-7" }) }, bindings());
    expect([preview.status, preview.headers.get("Cache-Control"), (await preview.arrayBuffer()).byteLength]).toEqual([206, "no-store", 8]);
    expect((await app.request(`/api/v1/owner/videos/${video.id}/file`, {}, bindings())).status).toBe(401);
    expect((await file(video.id)).status).toBe(404);

    expect((await review(video, "flow", { languages: [] })).status).toBe(400);
    expect((await review(video, "flow", { learning_tags: ["hsk7"] })).status).toBe(400);
    expect((await review(video, "flow", { expected_product_revision: 99 })).status).toBe(409);
    expect((await state("flow")).waiting).toEqual(video);
    const ok = await review(video, "flow");
    expect(ok.status).toBe(200);
    expect(await state("flow")).toMatchObject({
      waiting: null, product_revision: 2, learning_tags: ["hsk1", "writing"],
      approved: { id: video.id, status: "APPROVED", languages: ["tj", "ru"], revision: 2 },
    });
    // The product's other tags stay.
    expect(await db.prepare("SELECT tags FROM products WHERE id = ?").bind(id22("prd", "flow")).first("tags")).toBe('["brush","hsk1","writing"]');
    expect((await file(video.id)).status).toBe(200);
    const audit = await db.prepare("SELECT action FROM audit_events WHERE action LIKE 'video.%' OR action = 'product.set_learning_tags' ORDER BY id").all<{ action: string }>();
    expect(audit.results.map((r) => r.action).sort()).toEqual(["product.set_learning_tags", "video.review", "video.upload"]);
  });

  it("keeps the current video on air until the new one is approved, then retires it", async () => {
    const one = await uploaded("swap");
    await review(one, "swap");
    const dropped = await uploaded("swap", mp4({ seconds: 11 }));
    const two = await uploaded("swap", mp4({ seconds: 12 }));
    expect(await state("swap")).toMatchObject({ approved: { id: one.id }, waiting: { id: two.id } });
    expect((await review(dropped, "swap")).status).toBe(409);
    expect((await file(one.id)).status).toBe(200);
    expect((await review(two, "swap")).status).toBe(200);
    expect((await file(two.id, { headers: { Range: "bytes=0-1" } })).status).toBe(206);
    expect(await state("swap")).toMatchObject({ approved: { id: two.id }, waiting: null });
    expect([(await file(one.id)).status, (await file(two.id)).status]).toEqual([404, 200]);
    const { results } = await db.prepare("SELECT status FROM product_videos WHERE product_id = ?").bind(id22("prd", "swap")).all<{ status: string }>();
    expect(results.map((r) => r.status).sort()).toEqual(["APPROVED", "RETIRED", "RETIRED"]);
    // Rows stay, and a retired video never comes back.
    await expect(db.prepare("DELETE FROM product_videos WHERE id = ?").bind(one.id).run()).rejects.toThrow(/never deleted/);
    await expect(db.prepare("UPDATE product_videos SET status = 'APPROVED' WHERE id = ?").bind(one.id).run()).rejects.toThrow(/stays retired/);
    await expect(db.prepare("UPDATE product_videos SET sha256 = ? WHERE id = ?").bind("b".repeat(64), two.id).run()).rejects.toThrow(/never changed/);
    // Their files are still referred to, so the orphan check leaves them.
    const later = new Date(Date.now() + 90 * 24 * 3600_000);
    expect((await reconcileOrphans(db, raw, { now: later, prefix: "video/" })).deleted).toEqual([]);
  });

  it("approves nothing without verified rights, and one of two approvals wins", async () => {
    const v = await uploaded("race");
    expect(((await (await review(v, "race", { rights_state: "DENIED" })).json()) as { video: ProductVideo }).video.status).toBe("BLOCKED");
    expect((await file(v.id)).status).toBe(404);
    const blocked = (await state("race")).waiting as ProductVideo;
    const body = { expected_revision: blocked.revision, expected_product_revision: (await state("race")).product_revision, rights_state: "VERIFIED_SUPPLIER_LICENSE", languages: ["uz"], learning_tags: ["hsk3"] };
    const both = await Promise.all([write(`/videos/${v.id}/review`, body), write(`/videos/${v.id}/review`, body)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    // Blocking the one on air while another waits is refused, not a server error.
    await uploaded("race", mp4({ seconds: 9 }));
    const live = (await state("race")).approved as ProductVideo;
    expect((await review(live, "race", { rights_state: "UNKNOWN" })).status).toBe(409);
    expect((await state("race")).approved?.id).toBe(v.id);
  });

  it("stops serving at once when the video, the product or the offer goes", async () => {
    const v = await uploaded("gate");
    await review(v, "gate");
    const open = async (flags?: string) => (await file(v.id, {}, flags)).status;
    expect(await open()).toBe(200);
    expect(await open("{}")).toBe(404);
    const flip = async (sql: string, back: string) => {
      await db.prepare(sql).bind(id22("prd", "gate")).run();
      const closed = await open();
      await db.prepare(back).bind(id22("prd", "gate")).run();
      return [closed, await open()];
    };
    expect(await flip("UPDATE products SET status='UNPUBLISHED' WHERE id=?", "UPDATE products SET status='PUBLISHED' WHERE id=?")).toEqual([404, 200]);
    expect(await flip("UPDATE skus SET status='RETIRED' WHERE product_id=?", "UPDATE skus SET status='ACTIVE' WHERE product_id=?")).toEqual([404, 200]);
    const offers = (s: string) => `UPDATE offers SET status='${s}' WHERE sku_id IN (SELECT id FROM skus WHERE product_id=?)`;
    expect(await flip(offers("UNPUBLISHED"), offers("PUBLISHED"))).toEqual([404, 200]);
    const live = (await state("gate")).approved as ProductVideo;
    expect((await write(`/videos/${live.id}/retire`, { expected_revision: live.revision + 1 })).status).toBe(409);
    expect((await write(`/videos/${live.id}/retire`, { expected_revision: live.revision })).status).toBe(200);
    expect(await open()).toBe(404);
    expect((await app.request(`/api/v1/owner/videos/${v.id}/file`, { headers: as() }, bindings())).status).toBe(404);
    expect(await state("gate")).toMatchObject({ approved: null, waiting: null });
    // A video of a product nobody can see.
    for (const name of ["draft", "nooffer"]) {
      const hidden = await uploaded(name);
      expect((await review(hidden, name)).status).toBe(200);
      expect((await file(hidden.id)).status).toBe(404);
    }
  });

  it("answers GET, HEAD and ranges the way an iPhone asks", async () => {
    const bytes = mp4({ mediaBytes: 9000 });
    const v = await uploaded("bytes", bytes);
    await review(v, "bytes");
    const size = bytes.length;
    const full = await file(v.id);
    expect(Object.fromEntries(["Content-Type", "X-Content-Type-Options", "Cross-Origin-Resource-Policy", "Cache-Control", "Accept-Ranges", "Content-Length", "Set-Cookie"]
      .map((h) => [h, full.headers.get(h)]))).toEqual({
      "Content-Type": "video/mp4", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin",
      "Cache-Control": "public, max-age=3600", "Accept-Ranges": "bytes", "Content-Length": String(size), "Set-Cookie": null,
    });
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(bytes);
    for (const [range, from, to] of [["bytes=0-1", 0, 1], ["bytes=100-4999", 100, 4999], [`bytes=${size - 10}-`, size - 10, size - 1], ["bytes=-7", size - 7, size - 1]] as const) {
      const res = await file(v.id, { headers: { Range: range } });
      expect([res.status, res.headers.get("Content-Range"), res.headers.get("Content-Length")]).toEqual([206, `bytes ${from}-${to}/${size}`, String(to - from + 1)]);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes.slice(from, to + 1));
    }
    const wrong = await file(v.id, { headers: { Range: `bytes=${size}-` } });
    expect([wrong.status, wrong.headers.get("Content-Range"), wrong.headers.get("Cache-Control")]).toEqual([416, `bytes */${size}`, "no-store"]);
    const head = await file(v.id, { method: "HEAD" });
    expect([head.status, head.headers.get("Content-Length"), head.headers.get("Accept-Ranges"), (await head.arrayBuffer()).byteLength]).toEqual([200, String(size), "bytes", 0]);
    const changed = await file(v.id, { headers: { Range: "bytes=0-1", "If-Range": '"another"' } });
    expect(changed.status).toBe(200);
    expect((await file(v.id, { method: "POST" })).status).toBe(405);
    for (const name of [`${v.id}`, "vid_x.mp4", `${v.id}.webm`]) {
      const res = await app.request(`/api/v1/catalog/video/${name}`, {}, bindings());
      expect([res.status, res.headers.get("Cache-Control")]).toEqual([404, "no-store"]);
    }
  });
});
