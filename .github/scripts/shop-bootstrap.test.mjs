import assert from "node:assert/strict";
import test from "node:test";
import { uploadMode, workerRead, closedDomain } from "./shop-bootstrap.mjs";

const workerId = "a5680683ccf94546995ccbe6f931b7dd";
const deployment = "beffccab-4275-4af1-9316-c8f9ea9870ef";
const version = "d46d3b12-fca9-4ee9-90be-39408e2df2c1";
const wrong = "33333333-3333-4333-8333-333333333333";
const script = "/scripts/hsk-ai-shop-api";
const idPath = "/workers/" + workerId;
const versionPath = idPath + "/versions/" + version;
const fixtures = () => ({
  [idPath]: {
    id: workerId,
    name: "hsk-ai-shop-api",
    references: { domains: [{ id: "5ffd562d9df1ec1d2c85d4d8b22ec3b99712bec2", hostname: "shop.hskai.app" }] },
    subdomain: { enabled: false, previews_enabled: false },
  },
  [script + "/deployments"]: { deployments: [{
    id: deployment, source: "api", strategy: "percentage",
    annotations: { "workers/triggered_by": "upload" },
    versions: [{ version_id: version, percentage: 100 }],
  }] },
  [versionPath]: { id: version, number: 1 },
  [script + "/schedules"]: { schedules: [] },
  [script + "/settings"]: {
    compatibility_date: "2026-12-01", compatibility_flags: [], tail_consumers: [], logpush: false,
    bindings: [
      { name: "SHOP_ORIGIN", type: "plain_text", text: "https://shop.hskai.app" },
      { name: "SHOP_ENV", type: "plain_text", text: "production" },
      { name: "SHOP_DB", type: "d1", database_id: "6740e001-430a-4734-b965-943fd21ce190" },
      { name: "SHOP_MEDIA", type: "r2_bucket", bucket_name: "hsk-ai-shop-media" },
      { name: "RELEASE_FLAGS", type: "plain_text", text: "{}" },
    ],
  },
});
const closed = async () => true;
const unexpectedRead = async () => assert.fail("Should not read Cloudflare");
const readFixture = (f) => async (path) => {
  assert.ok(Object.hasOwn(f, path), "unexpected Worker endpoint " + path);
  return f[path];
};

test("only the reviewed pinned closed Worker can use the bootstrap upload", async () => {
  const f = fixtures();
  assert.equal(await uploadMode(readFixture(f), closed), "bootstrap");
  // Legacy settings may now reflect the newly uploaded (not active) candidate.
  const readAfterUpload = async (path) => {
    assert.notEqual(path, script + "/settings");
    return readFixture(f)(path);
  };
  assert.equal(await uploadMode(readAfterUpload, closed, true), "bootstrap");
});

test("different, stale or rolled-back deployment uses strict and never fetches bootstrap state", async () => {
  const endpoint = script + "/deployments";
  for (const deployments of [
    [{ id: wrong, versions: [{ version_id: version, percentage: 100 }] }],
    [{ id: wrong }, { id: deployment }],
    [{ id: deployment }, { id: wrong }],
  ]) {
    assert.equal(await uploadMode(readFixture({ [endpoint]: { deployments } }), unexpectedRead), "strict");
  }
});

test("unknown history or changed exact version cannot bootstrap", async () => {
  const f = fixtures();
  f[script + "/deployments"].deployments[0].versions[0].version_id = wrong;
  await assert.rejects(uploadMode(readFixture(f), closed), /original API deployment/);
  f[script + "/deployments"].deployments = [];
  await assert.rejects(uploadMode(readFixture(f), closed), /Missing Shop Worker deployment history/);
});

test("modified deploy source, identity, preview, traffic or domain fail even immediately before promotion", async () => {
  for (const mutate of [
    (f) => { f[idPath].id = wrong; },
    (f) => { f[idPath].name = "different-worker"; },
    (f) => { f[idPath].subdomain.enabled = true; },
    (f) => { f[idPath].subdomain.previews_enabled = true; },
    (f) => { f[idPath].references.domains.push({ hostname: "extra.example.com" }); },
    (f) => { f[idPath].references.domains[0].id = wrong; },
    (f) => { f[idPath].references.domains[0].hostname = "different.example.com"; },
    (f) => { f[script + "/deployments"].deployments[0].source = "wrangler"; },
    (f) => { f[script + "/deployments"].deployments[0].versions[0].percentage = 90; },
    (f) => { f[versionPath].number = 2; },
    (f) => { f[script + "/schedules"].schedules.push({ cron: "* * * * *" }); },
  ]) {
    const f = fixtures();
    mutate(f);
    await assert.rejects(uploadMode(readFixture(f), closed, true), /Shop bootstrap/);
  }
  await assert.rejects(uploadMode(readFixture(fixtures()), async () => false), /custom domain closed/);
});

test("foreign data, secrets, extra or duplicate bindings, flags and settings block preflight", async () => {
  for (const mutate of [
    (s) => { s.bindings[2].database_id = wrong; },
    (s) => { s.bindings[3].bucket_name = "foreign-r2"; },
    (s) => { s.bindings[4].text = '{"customer_payments":true}'; },
    (s) => { s.bindings[0].type = "secret_text"; },
    (s) => { s.bindings[0] = s.bindings[1]; },
    (s) => { s.bindings.push({ name: "UNEXPECTED", type: "secret_text" }); },
    (s) => { s.compatibility_flags.push("nodejs_compat"); },
    (s) => { s.logpush = true; },
  ]) {
    const f = fixtures();
    mutate(f[script + "/settings"]);
    await assert.rejects(uploadMode(readFixture(f), closed), /bindings or settings/);
  }
});

test("failed Cloudflare read cannot fall back to non-strict upload", async () => {
  await assert.rejects(uploadMode(async () => { throw Error("Worker read failed"); }, closed), /Worker read failed/);
});

test("Cloudflare reads are scoped and never follow redirects", async (t) => {
  const read = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/workers\/scripts\/hsk-ai-shop-api\/subdomain$/);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer mock");
    return new globalThis.Response(JSON.stringify({ success: true, result: { enabled: false } }));
  });
  assert.deepEqual(await workerRead(script + "/subdomain", "mock", "previews"), { enabled: false });
  assert.equal(read.mock.callCount(), 1);
  await assert.rejects(workerRead(script + "/subdomain", "", "previews"), /Missing Shop Worker/);
});

test("public maintenance check sends no Cloudflare credential and requires exact headers", async (t) => {
  let robots = "noindex, nofollow";
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://shop.hskai.app/api/v1/health");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers, undefined);
    return new globalThis.Response(null, { status: 503, headers: { "cache-control": "no-store", "x-robots-tag": robots } });
  });
  assert.equal(await closedDomain(), true);
  robots = "noindex";
  assert.equal(await closedDomain(), false);
});
