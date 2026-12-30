// PLAN S12.04g, S14.03a. The signed catalog snapshot for HSK AI.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import worker from "../src/index";
import { PARENT_SNAPSHOT_FLAG, SHOP_PRODUCTION_ORIGIN, validateEnv, type Env } from "../src/env";
import {
  MAX_TOKEN_CHARS, sendParentSnapshot, signParentToken, snapshotClaims, snapshotOffers, type SnapshotClaims, type SnapshotOffer,
} from "../src/parent/snapshot";
import { readSnapshotState } from "../src/parent/state";
import { app } from "../src/index";
import { applyMigrations, localStack, testEnvBindings } from "./helpers";
import { id22, seedPhoto, seedProduct, seedVideo } from "./video-fixtures";

const PARENT = "https://parent.example";
const NOW = new Date("2026-12-24T09:00:00.700Z");
const LAKLAK = { "catalog.laklak": true };
const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");

async function keyPair() {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  return { seed: pkcs8.slice(-32), publicKey: pair.publicKey };
}

async function open(token: string, publicKey: CryptoKey): Promise<{ header: unknown; claims: SnapshotClaims } | null> {
  const [h = "", p = "", s = ""] = token.split(".");
  const ok = await crypto.subtle.verify("Ed25519", publicKey, Buffer.from(s, "base64url"), new TextEncoder().encode(`${h}.${p}`));
  return ok ? { header: JSON.parse(Buffer.from(h, "base64url").toString()), claims: JSON.parse(Buffer.from(p, "base64url").toString()) as SnapshotClaims } : null;
}

// The receiver's own rules (HSK AI shop_catalog_snapshot.py), written again.
const TAGS = ["vocabulary", "characters", "writing", "grammar", "pronunciation", "listening", "hsk1", "hsk2", "hsk3", "hsk4", "hsk5", "hsk6"];
function receiverAccepts(claims: SnapshotClaims, shop: string): void {
  expect(claims.jti).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(claims.revision).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  for (const n of [claims.iat, claims.exp, claims.generated_at]) expect(Number.isInteger(n)).toBe(true);
  expect(claims.offers.length).toBeLessThanOrEqual(500);
  expect(new Set(claims.offers.map((o) => o.ref + o.source)).size).toBe(claims.offers.length);
  for (const o of claims.offers) {
    expect(Object.keys(o).filter((k) => !["ref", "source", "available", "url", "tags", "titles", "video", "photo_url", "price_tjs_minor"].includes(k))).toEqual([]);
    expect(o.ref).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(["laklak", "china_preorder"]).toContain(o.source);
    // Its own seller while it is on sale (HSK AI ``product_page``).
    if (o.available) expect(o.url).toMatch(o.source === "laklak" ? /^https:\/\/laklak\.tj\/(tg|ru|en)\/products\/[1-9][0-9]{0,11}$/ : new RegExp(`^${shop}/p/`));
    expect(o.url.startsWith("https://") && o.url.length <= 500).toBe(true);
    expect(o.tags.length <= 8 && o.tags.every((t) => TAGS.includes(t))).toBe(true);
    expect(Object.keys(o.titles).sort()).toEqual(["ru", "tj"]);
    for (const title of Object.values(o.titles)) expect([...title].length > 0 && [...title].length <= 120).toBe(true);
    if (o.video !== undefined) {
      expect(Object.keys(o.video).sort()).toEqual(["duration_seconds", "languages", "url"]);
      expect(o.video.url).toMatch(new RegExp(`^${shop}/api/v1/catalog/video/vid_[A-Za-z0-9_-]{22}\\.mp4$`));
      expect(o.video.duration_seconds >= 5 && o.video.duration_seconds <= 120).toBe(true);
      expect(o.video.languages.length).toBeGreaterThan(0);
    }
    if (o.photo_url !== undefined) expect(o.photo_url).toMatch(new RegExp(`^${shop}/api/v1/catalog/media/med_[A-Za-z0-9_-]{22}\\.webp$`));
    if (o.price_tjs_minor !== undefined) expect(Number.isInteger(o.price_tjs_minor) && o.price_tjs_minor >= 1 && o.price_tjs_minor <= 100_000_000).toBe(true);
  }
}

let mf: Miniflare; let db: D1Database; let media: R2Bucket;
beforeAll(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  await db.batch([
    ...seedProduct(db, { name: "best", tags: ["hsk1", "writing", "brush"], titleRu: "Ё".repeat(159), titleTj: "字".repeat(120) }, NOW),
    ...seedProduct(db, { name: "plain" }, NOW),
    ...seedProduct(db, { name: "sold", tags: ["grammar"], stock: 0 }, NOW),
    ...seedProduct(db, { name: "stale", expires: "2026-12-24T08:59:30.000Z" }, NOW),
    ...seedProduct(db, { name: "both", china: true, tags: [...TAGS] }, NOW),
    ...seedProduct(db, { name: "wrongurl", url: "https://other.example/tg/products/5" }, NOW),
    ...seedProduct(db, { name: "draft", status: "DRAFT" }, NOW),
    ...seedProduct(db, { name: "custom", scope: "custom", status: "DRAFT" }, NOW),
    ...seedProduct(db, { name: "nooffer", url: null }, NOW),
    seedVideo(db, "best", "best"), seedVideo(db, "plain", "waits", "PENDING"), seedVideo(db, "draft", "draft"),
    // The first approved photo in the owner's order; one that waits or belongs to a sold out product never leaves.
    ...seedPhoto(db, "best", "second", "APPROVED", 2), ...seedPhoto(db, "best", "first", "APPROVED", 1), ...seedPhoto(db, "best", "waiting", "PENDING"),
    ...seedPhoto(db, "plain", "pending", "PENDING"), ...seedPhoto(db, "sold", "soldphoto"), ...seedPhoto(db, "both", "bothphoto"),
  ]);
}, 60_000);
afterAll(() => mf.dispose());

const catalog = (flags: Record<string, boolean> = LAKLAK, laklakLinks?: "direct_product_only") =>
  snapshotOffers(db, { shopOrigin: SHOP_PRODUCTION_ORIGIN, flags, laklakLinks, now: NOW });

describe("what leaves the Shop", () => {
  it("sends public facts only, most useful first, inside the receiver's limits", async () => {
    const offers = await catalog(LAKLAK, "direct_product_only");
    const by = new Map(offers.map((o) => [o.ref.replace(/^prd_a*/, ""), o]));
    expect([...by.keys()].sort()).toEqual(["best", "both", "plain", "sold", "stale", "wrongurl"].map((n) => n.replace(/^a+/, "")).sort());
    expect(offers[0]).toEqual({
      ref: id22("prd", "best"), source: "laklak", available: true, url: expect.stringMatching(/^https:\/\/laklak\.tj\/tg\/products\/9\d+$/) as unknown as string,
      tags: ["hsk1", "writing"], titles: { tj: "字".repeat(120), ru: `${"Ё".repeat(119)}…` },
      video: { url: `${SHOP_PRODUCTION_ORIGIN}/api/v1/catalog/video/${id22("vid", "best")}.mp4`, duration_seconds: 20, languages: ["tj", "ru"] },
      photo_url: `${SHOP_PRODUCTION_ORIGIN}/api/v1/catalog/media/${id22("med", "first")}.webp`, price_tjs_minor: 3900,
    });
    expect(by.get("plain")).toMatchObject({ available: true, price_tjs_minor: 3900 });
    for (const [, o] of [...by].filter(([name, item]) => name === "plain" || !item.available)) expect(o).not.toHaveProperty("photo_url");
    for (const o of offers.filter((item) => !item.available)) expect(o).not.toHaveProperty("price_tjs_minor");
    expect([...by].filter(([, o]) => !o.available).map(([n]) => n).sort()).toEqual(["sold", "stale", "wrongurl"]);
    expect(by.get("plain")).not.toHaveProperty("video");
    expect(by.get("plain")?.tags).toEqual([]);
    expect(by.get("both")?.tags).toHaveLength(8);
    const claims = snapshotClaims(offers, SHOP_PRODUCTION_ORIGIN, PARENT, NOW);
    receiverAccepts(claims, SHOP_PRODUCTION_ORIGIN);
    expect(JSON.stringify(claims)).not.toMatch(/cost|qty|supplier|fixture/);
    // Sold out, stale or with a wrong address: no way to buy, so no way to LakLak either.
    for (const name of ["sold", "stale", "wrongurl"]) expect(by.get(name)?.url).toBe(`${SHOP_PRODUCTION_ORIGIN}/p/v-${name}`);
  });

  it("follows the parent channel switches", async () => {
    expect(await catalog({})).toEqual([]);
    expect((await catalog({ ...LAKLAK, "catalog.china": true })).some((o) => o.source === "china_preorder")).toBe(false);
    const all = await catalog({ ...LAKLAK, "catalog.china": true, "parent.china": true });
    expect(all.filter((o) => o.ref === id22("prd", "both")).map((o) => [o.source, o.available]).sort()).toEqual([["china_preorder", true], ["laklak", true]]);
    // One product, two sellers, two addresses.
    const both = new Map(all.filter((o) => o.ref === id22("prd", "both")).map((o) => [o.source, o.url]));
    expect(both.get("china_preorder")).toBe(`${SHOP_PRODUCTION_ORIGIN}/p/v-both`);
    expect(both.get("laklak")).toMatch(/^https:\/\/laklak\.tj\/tg\/products\/9\d+$/);
    // And two prices with the same photo.
    expect(all.filter((o) => o.ref === id22("prd", "both")).map((o) => [o.source, o.price_tjs_minor, o.photo_url?.slice(-27)]).sort()).toEqual([
      ["china_preorder", 4500, `aaaaa${"a".repeat(8)}bothphoto.webp`], ["laklak", 3900, `aaaaa${"a".repeat(8)}bothphoto.webp`]]);
    receiverAccepts(snapshotClaims(all, SHOP_PRODUCTION_ORIGIN, PARENT, NOW), SHOP_PRODUCTION_ORIGIN);
  });

  it("puts what HSK AI can use before the rest", async () => {
    const order = (await catalog(LAKLAK, "direct_product_only")).map((o) => [o.tags.length > 0, o.available]);
    expect(order).toEqual([...order].sort((a, b) => Number(b[0]) - Number(a[0]) || Number(b[1]) - Number(a[1])));
  });

  it("cuts to 500 offers and to the token size, keeping the first ones", async () => {
    const { seed } = await keyPair();
    const many = (n: number, titles: string): SnapshotOffer[] => Array.from({ length: n }, (_, i) => ({
      ref: `prd_${i}`, source: "laklak", available: true, url: `${SHOP_PRODUCTION_ORIGIN}/p/x${i}`, tags: ["hsk1"], titles: { tj: titles, ru: titles },
      video: { url: `${SHOP_PRODUCTION_ORIGIN}/api/v1/catalog/video/${id22("vid", String(i))}.mp4`, duration_seconds: 20, languages: ["tj"] },
    }));
    const small = snapshotClaims(many(700, "Ном"), SHOP_PRODUCTION_ORIGIN, PARENT, NOW);
    expect(small.offers).toHaveLength(500);
    const big = snapshotClaims(many(700, "Ж".repeat(120)), SHOP_PRODUCTION_ORIGIN, PARENT, NOW);
    const token = await signParentToken(seed, big);
    expect(token.length).toBeLessThanOrEqual(MAX_TOKEN_CHARS);
    // Full, not merely small: one more offer would not fit.
    expect(token.length).toBeGreaterThan(MAX_TOKEN_CHARS - 1200);
    expect(big.offers[0]?.ref).toBe("prd_0");
    expect(big.offers.length).toBeLessThan(500);
  });
});

describe("the token", () => {
  it("is an EdDSA token only the matching public key opens", async () => {
    const [one, two] = [await keyPair(), await keyPair()];
    const claims = snapshotClaims(await catalog(), SHOP_PRODUCTION_ORIGIN, PARENT, NOW);
    const token = await signParentToken(one.seed, claims);
    const opened = await open(token, one.publicKey);
    expect(opened?.header).toEqual({ alg: "EdDSA", typ: "hskai-p7+jwt" });
    expect(opened?.claims).toMatchObject({
      iss: SHOP_PRODUCTION_ORIGIN, aud: PARENT, purpose: "catalog_snapshot", iat: 1798102800, exp: 1798103400,
      revision: "s1798102800", generated_at: 1798102800,
    });
    expect(await open(token, two.publicKey)).toBeNull();
    expect(snapshotClaims([], SHOP_PRODUCTION_ORIGIN, PARENT, NOW).jti).not.toBe(claims.jti);
  });
});

describe("sending", () => {
  beforeEach(() => db.prepare("UPDATE parent_snapshot_state SET attempted_at = NULL, accepted_at = NULL, outcome = NULL, offers = NULL").run());
  const turn = async (answer: () => Promise<Response>, now = NOW) => {
    const { seed, publicKey } = await keyPair();
    const fetcher = vi.fn<typeof fetch>(answer);
    const result = await sendParentSnapshot(db, { parentOrigin: PARENT, signingKey: seed }, { shopOrigin: SHOP_PRODUCTION_ORIGIN, flags: LAKLAK, now, fetch: fetcher });
    return { result, fetcher, publicKey };
  };
  const reply = (status: number, body: unknown = {}) => () => Promise.resolve(Response.json(body, { status }));

  it("posts the agreed request and records the acceptance", async () => {
    const { result, fetcher, publicKey } = await turn(reply(200, { ok: true, status: "stored", revision: "x", offers: 6 }));
    expect(result).toEqual({ outcome: "accepted", offers: 6 });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(`${PARENT}/api/shop/p7/catalog-snapshot`);
    expect(init).toMatchObject({ method: "POST", redirect: "manual", headers: { "Content-Type": "application/json" } });
    const body = JSON.parse(String(init?.body)) as { snapshot: string };
    expect(Object.keys(body)).toEqual(["snapshot"]);
    expect((await open(body.snapshot, publicKey))?.claims.offers).toHaveLength(6);
    expect(await readSnapshotState(db)).toMatchObject({ outcome: "accepted", offers: 6, attempted_at: NOW.toISOString(), accepted_at: NOW.toISOString() });
    const saved = JSON.stringify((await db.batch([
      db.prepare("SELECT * FROM operation_journal"), db.prepare("SELECT * FROM audit_events"), db.prepare("SELECT * FROM parent_snapshot_state"),
    ])).map((r) => r.results));
    expect(saved).not.toContain(body.snapshot.slice(0, 40));
  });

  it.each<[string, () => Promise<Response>, string]>([
    ["unchanged", reply(200, { ok: true, status: "unchanged" }), "accepted"],
    ["another page", () => Promise.resolve(new Response("<html>")), "unavailable"],
    ["a wrong signature", reply(400, { ok: false, error: "p7_token_invalid" }), "rejected"],
    ["a newer one there", reply(409), "stale"],
    ["an expired token", reply(410), "expired"],
    ["too large", reply(413), "rejected"], ["a wrong type", reply(415), "rejected"], ["a wrong field", reply(422), "rejected"],
    ["a closed bridge", reply(503), "unavailable"],
    ["a redirect", () => Promise.resolve(new Response(null, { status: 302, headers: { Location: "https://elsewhere.example" } })), "unavailable"],
    ["no connection", () => Promise.reject(new TypeError("fetch failed")), "unavailable"],
  ])("tries once on %s", async (_name, answer, outcome) => {
    const { result, fetcher } = await turn(answer);
    expect(result).toMatchObject({ outcome });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await readSnapshotState(db)).accepted_at).toBe(outcome === "accepted" ? NOW.toISOString() : null);
  });

  it("goes once an hour, with a later time each turn", async () => {
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    const ok = reply(200, { ok: true, status: "stored" });
    expect((await turn(ok)).result).toMatchObject({ outcome: "accepted" });
    const early = await turn(ok, at(1));
    expect([early.result, early.fetcher.mock.calls.length]).toEqual(["too_soon", 0]);
    expect((await turn(reply(503), at(60))).result).toMatchObject({ outcome: "unavailable" });
    expect(await readSnapshotState(db)).toMatchObject({ outcome: "unavailable", accepted_at: NOW.toISOString() });
  });
});

describe("the switch and the settings", () => {
  const seed = b64u(new Uint8Array(32).fill(7));
  const on = JSON.stringify({ "catalog.laklak": true, [PARENT_SNAPSHOT_FLAG]: true });
  const production = (over: Record<string, unknown> = {}) => testEnvBindings({
    SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN, SHOP_DB: db, SHOP_MEDIA: media, ASSETS: { fetch: () => Promise.resolve(new Response("x")) },
    RELEASE_FLAGS: on, SHOP_P7_PARENT_ORIGIN: PARENT, SHOP_P7_SIGNING_KEY: seed, ...over,
  });
  // The same hourly turn asks the banks for their rates (bank-rates.test.ts).
  const beyondBanks = (calls: readonly (readonly unknown[])[]) => calls.filter(([url]) => !/^https:\/\/(alif|dc|nbt)\.tj\//.test(String(url)));
  const run = (bindings: Record<string, unknown>) => worker.scheduled({} as ScheduledController, bindings as unknown as Env);

  it("opens nothing else: the flag reaches no ambient flag", () => {
    expect(validateEnv(production())).toMatchObject({ releaseFlags: {}, guestShopLaklak: true, parentSnapshot: { parentOrigin: PARENT } });
  });

  it.each<[string, Record<string, unknown>]>([
    ["the flag is off", { RELEASE_FLAGS: '{"catalog.laklak":true,"parent.snapshot":false}' }],
    ["the flag is absent", { RELEASE_FLAGS: '{"catalog.laklak":true}' }],
    ["there is no key", { SHOP_P7_SIGNING_KEY: undefined }],
    ["there is no address", { SHOP_P7_PARENT_ORIGIN: undefined }],
    ["the key is damaged", { SHOP_P7_SIGNING_KEY: "short" }],
    ["the address is damaged", { SHOP_P7_PARENT_ORIGIN: "https://parent.example/path" }],
    ["the address is not https", { SHOP_P7_PARENT_ORIGIN: "http://localhost:9" }],
    ["the address is the Shop", { SHOP_P7_PARENT_ORIGIN: SHOP_PRODUCTION_ORIGIN }],
  ])("sends nothing when %s, and the store keeps working", async (_name, over) => {
    const bindings = Object.fromEntries(Object.entries(production(over)).filter(([, value]) => value !== undefined));
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no request expected"));
    try {
      expect(validateEnv(bindings).parentSnapshot).toBeNull();
      await run(bindings);
      expect(beyondBanks(spy.mock.calls)).toEqual([]);
    } finally { spy.mockRestore(); }
    expect((await app.request(`${SHOP_PRODUCTION_ORIGIN}/api/v1/catalog/home`, {}, bindings)).status).toBe(200);
  });

  it("production sends the LakLak goods the storefront shows; a failure never leaves the turn", async () => {
    await db.prepare("UPDATE parent_snapshot_state SET attempted_at = NULL").run();
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await run(production());
      const sent = beyondBanks(spy.mock.calls).filter(([url]) => String(url).endsWith("/catalog-snapshot"));
      expect(sent).toHaveLength(1);
      const token = (JSON.parse(String((sent[0]?.[1] as RequestInit | undefined)?.body)) as { snapshot: string }).snapshot;
      const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as SnapshotClaims;
      expect(claims.offers.length).toBeGreaterThan(0);
      expect(claims.offers.every((o) => o.source === "laklak")).toBe(true);
      expect((await readSnapshotState(db)).outcome).toBe("unavailable");
      // Even a broken database ends in fixed log lines without the cause.
      await run(production({ SHOP_DB: { prepare() { throw new Error("secret detail"); } } }));
      expect(log.mock.calls).toEqual([["job lease turn failed"], ["reference photo turn failed"], ["account deletion turn failed"], ["quote expiry turn failed"], ["source check schedule turn failed"], ["owner notice turn failed"], ["parent snapshot turn failed"]]);
    } finally { spy.mockRestore(); log.mockRestore(); }
  });
});

// Last: it adds a variant, and an offer is never deleted.
describe("several variants of one product", () => {
  it("leads to the variant on sale, not to the one that is sold out", async () => {
    const at = NOW.toISOString(); const until = "2026-12-24T12:00:00.000Z";
    const sku = id22("sku", "sold2");
    // "sold" has one variant without stock; a second one, later in order, is on sale.
    await db.batch([
      db.prepare(`INSERT INTO skus (id,product_id,variant_key,pack_qty,status,created_by,created_at,updated_at,last_operation_key)
        VALUES (?,?,'pack=5',5,'ACTIVE','fixture',?,?,'op_s_sold2')`).bind(sku, id22("prd", "sold"), at, at),
      db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,destination_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
        VALUES (?,?,'laklak','PUBLISHED',9900,'in_stock',3,'https://laklak.tj/ru/products/777',?,?,'fixture',?,?,'op_l_sold2')`)
        .bind(id22("ofr", "l-sold2"), sku, "2026-12-24T08:59:00.000Z", until, at, at),
      ...seedPhoto(db, "sold2", "sold2photo"),
    ]);
    const sold = (await catalog(LAKLAK, "direct_product_only")).find((o) => o.ref === id22("prd", "sold"));
    // Its own address, price and photo together: never one variant's price under another's picture.
    expect(sold).toMatchObject({ available: true, url: "https://laklak.tj/ru/products/777", price_tjs_minor: 9900,
      photo_url: `${SHOP_PRODUCTION_ORIGIN}/api/v1/catalog/media/${id22("med", "sold2photo")}.webp` });
  });
});
