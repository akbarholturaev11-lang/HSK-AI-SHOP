// The contract terms of a China order (gate G0-05): only the owner records
// them, with a passkey, and without them no price can be sent. The record says
// whether a scholar and a lawyer reviewed them, and never claims a review or a
// document that is not there.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1, seedOperators } from "./helpers";
import { panelDoor } from "./panel-door";
import { issueCredential } from "../src/auth/credentials";
import { CHECKOUT_TERMS_LIVE, CHECKOUT_TERMS_TARGET } from "../src/quotes/checkout-terms";

let db: D1Database, mf: Miniflare, panel: Awaited<ReturnType<typeof panelDoor>>;
const owner = "terms-owner", path = "/api/v1/owner/checkout-terms";
const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const ev = (name: string) => `ev_${name.padEnd(22, "0")}`;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, [owner]);
  panel = await panelDoor(db, owner);
  for (const [id, kind, who, ref] of [["review-1", "supplier_document", "owner", owner], ["review-2", "supplier_document", "owner", owner], ["seller", "supplier_document", "owner", owner],
    ["slip", "delivery_proof", "owner", owner], ["agents", "supplier_document", "agent", "some-agent"]] as const) {
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,?,?,?,'application/pdf',40,?,?,?)`).bind(ev(id), kind, who, ref, "1".repeat(64), `evidence/${id}`, `fixture-${id}`).run();
  }
}, 60_000);
afterEach(async () => { await mf?.dispose(); });

const terms = (change: object = {}) => ({ expected_version: 0, seller_legal_name: "Fixture seller", terms_tj: "Шартҳо", terms_ru: "Условия", review_evidence_ref: ev("review-1"),
  seller_evidence_ref: ev("seller"), payment_collection_approved: true, entrusted_freight_approved: false, valid_until: at(300), reviewed_by_scholar_and_lawyer: true, ...change });
async function send(body: object, key: string, approve: object | null = body, to = path) {
  const action = to === path ? "checkout_terms.record" : "checkout_terms.end";
  const receipt = approve === null ? {} : { "X-Step-Up-Receipt": await panel.receipt(action, CHECKOUT_TERMS_TARGET, approve) };
  return panel.send("POST", to, body, { "Idempotency-Key": key, ...receipt });
}
const code = async (r: Response) => r.status === 200 ? "ok" : ((await r.json()) as { error: { code: string } }).error.code;
const read = async () => ((await (await panel.send("GET", path)).json()) as { terms: Record<string, unknown> | null }).terms;
const live = () => db.prepare(`SELECT ${CHECKOUT_TERMS_LIVE} AS live`).first("live");

it("records the reviewed terms once, with the documents and a passkey for exactly this text", async () => {
  expect([await read(), await live()]).toEqual([null, 0]);
  const body = terms();
  // Not without a document or the passkey, and not with somebody else's document.
  // Terms that nobody reviewed cannot bring a conclusion, and reviewed ones cannot do without it.
  expect(await code(await send(terms({ reviewed_by_scholar_and_lawyer: false }), "checkout-terms-not-reviewed"))).toBe("invalid_request");
  expect(await code(await send(terms({ review_evidence_ref: ev("seller") }), "checkout-terms-one-document"))).toBe("invalid_request");
  expect(await code(await send(terms({ review_evidence_ref: ev("slip") }), "checkout-terms-wrong-kind"))).toBe("invalid_request");
  expect(await code(await send(terms({ review_evidence_ref: ev("agents") }), "checkout-terms-agent-document"))).toBe("invalid_request");
  expect(await code(await send(terms({ valid_until: at(-1) }), "checkout-terms-already-over"))).toBe("invalid_request");
  expect(await code(await send(body, "checkout-terms-no-passkey", null))).toBe("step_up_required");
  expect(await code(await send(body, "checkout-terms-other-text", terms({ terms_ru: "Другие условия" })))).toBe("step_up_required");
  expect(await db.prepare("SELECT count(*) n FROM custom_checkout_policy_versions").first("n")).toBe(0);

  const receipt = { "X-Step-Up-Receipt": await panel.receipt("checkout_terms.record", CHECKOUT_TERMS_TARGET, body) };
  const both = await Promise.all([1, 2].map(() => panel.send("POST", path, body, { "Idempotency-Key": "terms-recorded-01", ...receipt })));
  expect(both.map((r) => r.status)).toContain(200);
  expect(await (await panel.send("POST", path, body, { "Idempotency-Key": "terms-recorded-01", ...receipt })).json()).toEqual({ version: 1 });
  expect(await db.prepare("SELECT count(*) n FROM custom_checkout_policy_versions").first("n")).toBe(1);
  expect(await read()).toMatchObject({ version: 1, state: "active", seller_legal_name: "Fixture seller", terms_tj: "Шартҳо", reviewed_by_scholar_and_lawyer: true, seller_document: true, payment_collection_approved: true, entrusted_freight_approved: false });
  expect(await live()).toBe(1);
  expect(await db.prepare("SELECT approved_by, terms_evidence_ref FROM custom_checkout_policy_versions").first()).toEqual({ approved_by: owner, terms_evidence_ref: ev("review-1") });
});

it("records terms that nobody reviewed as exactly that, and a later review as a new version", async () => {
  const unsaid = { expected_version: 0, seller_legal_name: "Fixture seller", terms_tj: "Шартҳо", terms_ru: "Условия", terms_evidence_ref: ev("review-1"),
    payment_collection_approved: true, entrusted_freight_approved: false, valid_until: at(300), reviewed_by_scholar_and_lawyer: false };
  const own = { ...unsaid, seller_evidence_ref: null };
  expect(await code(await send({ ...own, reviewed_by_scholar_and_lawyer: true }, "checkout-terms-false-claim"))).toBe("invalid_request");
  expect(await code(await send(unsaid, "checkout-terms-no-word-on-seller"))).toBe("invalid_request");
  expect(await code(await send({ ...own, terms_evidence_ref: ev("slip") }, "checkout-terms-own-wrong-kind"))).toBe("invalid_request");
  expect(await code(await send({ ...own, seller_evidence_ref: ev("agents") }, "checkout-terms-own-foreign-seller"))).toBe("invalid_request");
  expect(await code(await send(own, "checkout-terms-own-no-passkey", null))).toBe("step_up_required");
  // A passkey given for reviewed terms does not cover these.
  expect(await code(await send(own, "checkout-terms-own-other-claim", terms()))).toBe("step_up_required");
  expect(await live()).toBe(0);

  expect(await code(await send(own, "checkout-terms-own-decision"))).toBe("ok");
  expect([await read(), await live()]).toMatchObject([{ version: 1, state: "active", reviewed_by_scholar_and_lawyer: false, seller_document: false }, 1]);
  expect(await db.prepare("SELECT approved_by, reviewed_by_scholar_and_lawyer AS reviewed, terms_evidence_ref, seller_evidence_ref FROM custom_checkout_policy_versions").first())
    .toEqual({ approved_by: owner, reviewed: 0, terms_evidence_ref: ev("review-1"), seller_evidence_ref: null });
  // Nobody turns it into a review afterwards, and nobody writes a version without saying which it is.
  await expect(db.prepare("UPDATE custom_checkout_policy_versions SET reviewed_by_scholar_and_lawyer = 1, revoked_at = ?").bind(at(0)).run()).rejects.toThrow("custom_checkout_policy_immutable");
  await expect(db.prepare(`INSERT INTO custom_checkout_policy_versions (version,seller_legal_name,terms_tj,terms_ru,terms_evidence_ref,approved_by,effective_at,valid_until)
    VALUES (2,'Fixture seller','TJ','RU',?,?,?,?)`).bind(ev("review-2"), owner, at(0), at(9)).run()).rejects.toThrow("NOT NULL");

  expect(await code(await send(terms({ expected_version: 1, review_evidence_ref: ev("review-2") }), "checkout-terms-reviewed-later"))).toBe("ok");
  expect(await read()).toMatchObject({ version: 2, state: "active", reviewed_by_scholar_and_lawyer: true, seller_document: true });
});

it("replaces the terms with a new version and ends them, never changes one", async () => {
  expect(await code(await send(terms(), "checkout-terms-first-one"))).toBe("ok");
  expect(await code(await send(terms({ review_evidence_ref: ev("review-2") }), "checkout-terms-stale-form"))).toBe("revision_conflict");
  // New terms need their own conclusion.
  expect(await code(await send(terms({ expected_version: 1, terms_ru: "Новые" }), "checkout-terms-old-review"))).toBe("state_conflict");
  expect(await code(await send(terms({ expected_version: 1, terms_ru: "Новые", review_evidence_ref: ev("review-2") }), "checkout-terms-second-one"))).toBe("ok");
  expect(await read()).toMatchObject({ version: 2, terms_ru: "Новые", state: "active" });
  expect(await db.prepare("SELECT terms_ru FROM custom_checkout_policy_versions WHERE version = 1").first("terms_ru")).toBe("Условия");

  const end = { expected_version: 2 };
  expect(await code(await send(end, "checkout-terms-end-bare", null, `${path}/end`))).toBe("step_up_required");
  expect(await code(await send({ expected_version: 1 }, "checkout-terms-end-old", undefined, `${path}/end`))).toBe("revision_conflict");
  expect(await (await send(end, "checkout-terms-ended-now", end, `${path}/end`)).json()).toEqual({ version: 2 });
  expect(await (await send(end, "checkout-terms-ended-now", null, `${path}/end`)).json()).toEqual({ version: 2 });
  expect([await read(), await live()]).toMatchObject([{ version: 2, state: "ended" }, 0]);
  expect(await code(await send(end, "checkout-terms-end-twice", end, `${path}/end`))).toBe("state_conflict");
});

it("belongs to the owner alone", async () => {
  for (const kind of ["agent", "customer"] as const) {
    const { token } = await issueCredential(db, { kind, ref: "not-the-owner", ttlSeconds: 600, ...(kind === "agent" ? { scopes: ["catalog.prepare", "jobs.run", "routine.work"] } : {}) });
    const r = await panel.send("POST", path, terms(), { "Idempotency-Key": "checkout-terms-by-another", Authorization: `Bearer ${token}` });
    expect([401, 403]).toContain(r.status);
  }
  expect(await live()).toBe(0);
});
