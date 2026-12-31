// Panel plan, task 3.1: one guard for the owner's two doors. Routine work is
// open to both; through the panel, money, limits, receiving accounts,
// publishing and removal also need a passkey for exactly this content.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { disableOperator } from "../src/auth/operator";
import { panelApprovalBody } from "../src/auth/owner-guard";
import { actorLabel } from "../src/auth/policy";
import { CATALOG_AGENT_SCOPES, createStepUpBody, guardedStepUpCreate } from "../src/db";
import { app } from "../src/index";
import { applyMigrations, localD1, seedOperators } from "./helpers";
import { panelDoor } from "./panel-door";

const OWNER = "akbarshoh";
const API = "/api/v1/owner/";
let mf: Miniflare;
let db: D1Database;
let panel: Awaited<ReturnType<typeof panelDoor>>;
let n = 0;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, [OWNER]);
  panel = await panelDoor(db, OWNER);
});
afterEach(async () => {
  await mf.dispose();
});

const key = () => `owner-guard-operation-${String(++n).padStart(6, "0")}`;
const answer = async (res: Response) =>
  res.status < 400 ? "accepted" : ((await res.json()) as { error: { code: string } }).error.code;

// Every owner write the Shop has, sorted once. A new write fails this test
// until somebody decides whether the panel asks for a passkey for it.
const PASSKEY = [
  "POST checkout-terms",
  "POST checkout-terms/end",
  "POST custom-commerce/money-back/:id",
  "POST custom-commerce/payments/:ref/bank-review",
  "POST custom-commerce/payments/:ref/receipts/:id/reject",
  "POST custom-commerce/purchases/:ref",
  "POST custom-commerce/quotes/:ref/issuance",
  "POST finance/settings",
  "POST marketplace/laklak/commission-profiles",
  "POST marketing/destinations/:id/state",
  "POST marketing/publications",
  "POST marketing/publications/:id/continue",
  "POST offers/:id",
  "POST offers/:id/publish",
  "POST pauses/:scope",
  "POST receiving-methods/:id/state",
  "POST receiving-methods/drafts",
  "POST return-cases/:case/refund-approval",
  "POST return-cases/:case/refund-destination-review",
  "POST return-cases/:case/refunds/:intent/transfer",
  "POST rewards/campaigns/:id/state",
];
const SHOP_ONLY = [
  "POST agent-access/catalog",
  "POST agent-access/catalog/:id/revoke",
  "POST mcp-oauth/grant",
  "POST mcp-oauth/grants/:id/revoke",
];
const ROUTINE = [
  "PATCH feedback/config",
  "PATCH links/:id",
  "PATCH marketing/materials/:id",
  "POST analytics/aggregates/rebuild",
  "POST analytics/events",
  "POST carrier-directory/:id/coverage",
  "POST carrier-directory/:id/state",
  "POST carrier-directory/drafts",
  "POST carrier-directory/route-localities",
  "POST catalog/jobs/:id",
  "POST custom-commerce/quotes/:ref/decision",
  "POST custom-commerce/quotes/:ref/draft",
  "POST custom-commerce/quotes/:ref/issuance/source",
  "POST evidence",
  "POST evidence/:id/ticket",
  "POST feedback/episodes/:id/reply",
  "POST feedback/episodes/:id/suppress",
  "POST feedback/insights",
  "POST finance/owner-work-time",
  "POST finance/rates",
  "POST intake",
  "POST intake/:id/resume",
  "POST links",
  "POST logistics/batches/:batch/parcels/:parcel/delivery",
  "POST logistics/batches/:batch/parcels/:parcel/handover",
  "POST logistics/batches/:batch/parcels/:parcel/pickup-ready",
  "POST logistics/batches/:batch/parcels/:parcel/tracking",
  "POST marketing/destinations",
  "POST marketplace/laklak/facts",
  "POST marketing/materials",
  "POST marketing/private-drafts",
  "POST media",
  "POST media/:id/review",
  "POST offers",
  "POST products",
  "POST products/:id",
  "POST products/:id/variants",
  "POST products/:id/video",
  "POST queue/custom-requests/:ref/prepare",
  "POST recommendations/complementary",
  "POST recommendations/exclusions",
  "POST recommendations/rank",
  "POST recommendations/reviewed-complementary",
  "POST reports/alerts/:id/acknowledge",
  "POST reports/alerts/:id/resolve",
  "POST reports/experiments/evaluate",
  "POST reports/generate",
  "POST reports/generate-reviewed",
  "POST reports/quotas",
  "POST reports/telegram-channel",
  "POST return-cases/:case/review",
  "POST rewards/campaigns",
  "POST rewards/campaigns/:id/coupons",
  "POST rewards/campaigns/:id/unit-codes",
  "POST rewards/unit-claims/:id/reconcile",
  "POST skus/:skuId/bundle",
  "POST skus/:skuId/media",
  "POST skus/:skuId/stock-ledger/:lotId/freeze",
  "POST skus/:skuId/stock-ledger/intake",
  "POST skus/:skuId/stock-ledger/pack",
  "POST sources/:id/monitor",
  "POST sources/schedule-checks",
  "POST step-up/bridge",
  "POST step-up/options",
  "POST step-up/verify",
  "POST support/:id",
  "POST videos/:id/retire",
  "POST videos/:id/review",
];

describe("the owner's writes", () => {
  it("are all sorted into routine, passkey and Shop-only", () => {
    const writes = new Set(app.routes
      .filter((r) => r.path.startsWith(API) && ["POST", "PATCH", "PUT", "DELETE"].includes(r.method))
      .map((r) => `${r.method} ${r.path.slice(API.length)}`));
    expect([...writes].sort()).toEqual([...PASSKEY, ...SHOP_ONLY, ...ROUTINE].sort());
  });

  it("never turn the panel away as such, except for agent connections", async () => {
    const refused: string[] = [];
    for (const route of [...PASSKEY, ...ROUTINE]) {
      const [method, path] = route.split(" ") as [string, string];
      const res = await panel.send(method, API + path.replace(/:[a-z]+/gi, "x"), {}, { "Idempotency-Key": key() });
      // The Shop's own passkey ceremony is for the Shop's own session.
      if (!path.startsWith("step-up/") && await answer(res) === "forbidden") refused.push(route);
    }
    expect(refused).toEqual([]);
    const limiter = { limit: () => Promise.resolve({ success: true }) };
    const agents = { ...panel.env, RELEASE_FLAGS: JSON.stringify({ "agent.mcp_oauth": true }), SHOP_MCP_OAUTH_IP_LIMIT: limiter, SHOP_MCP_OAUTH_GLOBAL_LIMIT: limiter };
    for (const route of SHOP_ONLY) {
      const res = await panel.send("POST", API + route.slice(5).replace(/:[a-z]+/gi, "x"), {}, { "Idempotency-Key": key() }, agents);
      expect([route, await answer(res)]).toEqual([route, "forbidden"]);
    }
  });
});

it("a passkey from the panel cannot make an agent connection even inside the database", async () => {
  const k = key(), session = await resolveCredential(db, panel.token);
  if (session === null) throw new Error("no session");
  const body = { name: "fixture", digest: "a".repeat(64) };
  const stepUpReceiptId = await panel.receipt("credential.grant_catalog", "fixture", createStepUpBody(k, body));
  const made = await guardedStepUpCreate(db, {
    table: "auth_credentials", id: crypto.randomUUID(), credentialId: session.credentialId, stepUpReceiptId,
    operation: { key: k, actor: actorLabel(session), action: "credential.grant_catalog" }, approval: { target: "fixture", body },
    values: { principal_kind: "agent", principal_ref: "fixture", via: "direct", token_digest: body.digest, scopes: CATALOG_AGENT_SCOPES, expires_at: "2099-01-01T00:00:00.000Z" },
  });
  expect(made.outcome).toBe("step_up_required");
  // The OAuth grant is the other kind; the refusal comes before its columns matter.
  const k2 = key();
  const grant = await guardedStepUpCreate(db, {
    table: "mcp_oauth_grants", id: crypto.randomUUID(), credentialId: session.credentialId,
    stepUpReceiptId: await panel.receipt("credential.grant_mcp_oauth", "fixture", createStepUpBody(k2, body)),
    operation: { key: k2, actor: actorLabel(session), action: "credential.grant_mcp_oauth" }, approval: { target: "fixture", body }, values: {},
  });
  expect(grant.outcome).toBe("step_up_required");
  expect(await db.prepare("SELECT count(*) AS n FROM auth_credentials WHERE principal_kind = 'agent'").first("n")).toBe(0);
});

it("every section of the owner can be read from the panel, except agent connections", async () => {
  const reads = [...new Set(app.routes.filter((r) => r.path.startsWith(API) && r.method === "GET").map((r) => r.path.slice(API.length)))];
  expect(reads.length).toBeGreaterThan(50);
  const refused: string[] = [];
  for (const path of reads) {
    if (await answer(await panel.send("GET", API + path.replace(/:[a-z]+/gi, "x"))) === "forbidden") refused.push(path);
  }
  expect(refused.filter((path) => !/^(agent-access|mcp-oauth)\//.test(path))).toEqual([]);
});

const id22 = "A".repeat(22);
const ordinary = (operationKey: string, body: unknown) => ({ operationKey, body }).body;
// Each action with a passkey: where it is sent, what the passkey covers, and
// another content that the same passkey must not cover. Bank entries and
// refunds need a whole order; quote-checkout-agreement.test.ts takes one
// through the panel from the quote to the refund.
const ACTIONS: {
  action: string; path: string; target: string; body: Record<string, unknown>; other: Record<string, unknown>;
  bound: (operationKey: string, body: unknown) => unknown;
}[] = [
  { action: "offer.set_status", path: `offers/ofr_${id22}`, target: `ofr_${id22}`, bound: panelApprovalBody,
    body: { expected_revision: 2, status: "UNPUBLISHED" }, other: { expected_revision: 2, status: "PUBLISHED" } },
  { action: "offer.publish_website", path: `offers/ofr_${id22}/publish`, target: `ofr_${id22}`, bound: panelApprovalBody,
    body: { expected_revision: 2 }, other: { expected_revision: 3 } },
  { action: "order.issue_reviewed_quote", path: "custom-commerce/quotes/ORDER0001/issuance", target: "ORDER0001", bound: panelApprovalBody,
    body: { expected_order_revision: 1 }, other: { expected_order_revision: 2 } },
  { action: "payment.reject_receipt", path: "custom-commerce/payments/ORDER0001/receipts/prs_aaaaaaaaaaaa/reject", target: "prs_aaaaaaaaaaaa", bound: panelApprovalBody,
    body: { expected_revision: 1, reason_code: "unreadable_image" }, other: { expected_revision: 2, reason_code: "unreadable_image" } },
  { action: "receiving.deactivate_method", path: "receiving-methods/rm_aaaaaaaaaaaa/state", target: "rm_aaaaaaaaaaaa", bound: panelApprovalBody,
    body: { state: "inactive", expected_revision: 2 }, other: { state: "inactive", expected_revision: 3 } },
  { action: "refunds.destination_review", path: "return-cases/cs_aaaaaaaaaaaa/refund-destination-review", target: "cs_aaaaaaaaaaaa", bound: panelApprovalBody,
    body: { bank_account: "1" }, other: { bank_account: "2" } },
  { action: "marketing.publish", path: "marketing/destinations/dst_aaaaaaaaaaaa/state", target: "dst_aaaaaaaaaaaa", bound: panelApprovalBody,
    body: { expected_revision: 1, enabled: true, capability_state: "VERIFIED" }, other: { expected_revision: 2, enabled: true, capability_state: "VERIFIED" } },
  { action: "marketing.publish", path: "marketing/publications", target: "mat_aaaaaaaaaaaa", bound: panelApprovalBody,
    body: { material_id: "mat_aaaaaaaaaaaa", destination_ids: ["dst_aaaaaaaa"] }, other: { material_id: "mat_aaaaaaaaaaaa", destination_ids: ["dst_bbbbbbbb"] } },
  { action: "marketing.publish", path: "marketing/publications/pub_aaaaaaaaaaaa/continue", target: "pub_aaaaaaaaaaaa", bound: panelApprovalBody,
    body: { action: "resume_held" }, other: { action: "resume_held", external_post_id: "7" } },
  { action: "laklak.commission_profile", path: "marketplace/laklak/commission-profiles", target: "laklak-commission-profile", bound: panelApprovalBody,
    body: { profile_code: "LL-2027-A", category_key: "books", rate_bps: 500, basis: "gross_sale", effective_from: "2027-07-01T00:00:00.000Z", evidence_ref: "laklak-tariff-2027" },
    other: { profile_code: "LL-2027-A", category_key: "books", rate_bps: 900, basis: "gross_sale", effective_from: "2027-07-01T00:00:00.000Z", evidence_ref: "laklak-tariff-2027" } },
  { action: "rewards.campaign_activate", path: "rewards/campaigns/rcmp_aaaaaaaaaaaa/state", target: "rcmp_aaaaaaaaaaaa", bound: panelApprovalBody,
    body: { expected_revision: 1, state: "ACTIVE", owner_approval_ref: "apr_001" },
    other: { expected_revision: 2, state: "ACTIVE", owner_approval_ref: "apr_001" } },
  { action: "finance.settings_update", path: "finance/settings", target: "shop-finance-settings", bound: createStepUpBody as (k: string, b: unknown) => unknown,
    body: { expected_version: 0, budget_tjs_minor: null, protected_reserve_tjs_minor: null, min_margin_bps: 2000, target_margin_bps: 3000 },
    other: { expected_version: 0, budget_tjs_minor: null, protected_reserve_tjs_minor: null, min_margin_bps: 1000, target_margin_bps: 3000 } },
  { action: "receiving.prepare_draft", path: "receiving-methods/drafts", target: "shop-receiving-draft", bound: createStepUpBody as (k: string, b: unknown) => unknown,
    body: { bank_name: "Fixture Bank", recipient_name: "Fixture Receiver", account_or_card: "TEST00001234" },
    other: { bank_name: "Fixture Bank", recipient_name: "Fixture Receiver", account_or_card: "TEST00005678" } },
  { action: "shop.set_pause", path: "pauses/new_orders", target: "new_orders", bound: ordinary,
    body: { active: false, expected_revision: 2 }, other: { active: false, expected_revision: 1 } },
];

describe.each(ACTIONS)("$action at $path through the panel", ({ action, path, target, body, other, bound }) => {
  const send = (k: string, content: unknown, receipt?: string, env?: Record<string, unknown>) =>
    panel.send("POST", API + path, content, { "Idempotency-Key": k, ...(receipt ? { "X-Step-Up-Receipt": receipt } : {}) }, env);
  beforeEach(async () => {
    if (action !== "shop.set_pause") return;
    const paused = await panel.send("POST", `${API}pauses/new_orders`, { active: true, expected_revision: 1 }, { "Idempotency-Key": key() });
    expect(paused.status).toBe(200);
  });

  it("is refused without a passkey, for other content, twice, from another session, with the bridge closed and for a disabled owner", async () => {
    const k = key(), k2 = key();
    expect(await answer(await send(k, body))).toBe("step_up_required");
    expect(await answer(await send(k, body, "not-a-receipt"))).toBe("step_up_required");
    const receipt = await panel.receipt(action, target, bound(k, body));
    expect(await answer(await send(k, other, receipt))).toBe("step_up_required");
    if (bound !== ordinary) expect(await answer(await send(k2, body, receipt))).toBe("step_up_required");
    const { token } = await issueCredential(db, { kind: "owner", ref: OWNER, ttlSeconds: 600, via: "bridge" });
    const session = await panel.send("POST", API + path, body, { "Idempotency-Key": k, "X-Step-Up-Receipt": receipt, Authorization: `Bearer ${token}` });
    expect(await answer(session)).toBe("step_up_required");

    // The approval is still whole after every refusal above, and works once.
    const first = await answer(await send(k, body, receipt));
    expect(first).not.toBe("step_up_required");
    // Saved limits have moved on, so the same content is refused before the receipt.
    expect(action === "finance.settings_update" ? "revision_conflict" : "step_up_required").toBe(await answer(await send(k2, body, receipt)));

    const closed = await send(key(), body, receipt, { ...panel.env, PARENT_ADMIN_ORIGIN: undefined, PARENT_BRIDGE_PUBLIC_KEY: undefined });
    expect([401, 403]).toContain(closed.status);
    await disableOperator(db, OWNER);
    expect((await send(key(), body, receipt)).status).toBe(401);
  });
});

describe("routine work through the panel", () => {
  it("makes a product, corrects its texts and adds a variant without another passkey", async () => {
    const created = await panel.send("POST", `${API}products`, {
      slug: "daftari-khitoy", title_tj: "Дафтари хитоӣ", title_ru: "Тетрадь для иероглифов", categories: ["books"],
    }, { "Idempotency-Key": key() });
    expect(created.status, await created.clone().text()).toBe(201);
    const { product_id } = (await created.json()) as { product_id: string };
    const path = `${API}products/${product_id}`;
    const { product } = (await (await panel.send("GET", path)).json()) as { product: { revision: number } };
    const edited = await panel.send("POST", path, {
      expected_revision: product.revision, title_tj: "Дафтари иероглиф", title_ru: "Тетрадь", description_tj: null, description_ru: null, categories: ["books"],
    }, { "Idempotency-Key": key() });
    expect(edited.status, await edited.clone().text()).toBe(200);
    const variant = await panel.send("POST", `${path}/variants`, { attributes: { color: "red" }, pack_qty: 1 }, { "Idempotency-Key": key() });
    expect(variant.status, await variant.clone().text()).toBe(201);
  });

  it("changes a price without a passkey, and what the buyer can see only with one", async () => {
    const path = `${API}offers/ofr_${id22}`;
    expect(await answer(await panel.send("POST", path, { expected_revision: 1, price_tjs_minor: 5000 }, { "Idempotency-Key": key() }))).toBe("not_found");
    expect(await answer(await panel.send("POST", path, { expected_revision: 1, price_tjs_minor: 5000, status: "PUBLISHED" }, { "Idempotency-Key": key() }))).toBe("step_up_required");
  });

  it("checks a publication first without a passkey", async () => {
    expect(await answer(await panel.send("POST", `${API}offers/ofr_${id22}/publish`, { expected_revision: 1, dry_run: true }, { "Idempotency-Key": key() }))).toBe("not_found");
  });
});

it("a lost answer finds its first result with the same approval", async () => {
  const k = key(), body = { active: true, expected_revision: 1 };
  expect((await panel.send("POST", `${API}pauses/new_orders`, body, { "Idempotency-Key": k })).status).toBe(200);
  const target = "rm_aaaaaaaaaaaa", close = { state: "inactive", expected_revision: 1 };
  await db.prepare(`INSERT INTO receiving_methods (id, bank_name, recipient_name, account_or_card, active, verified, version, revision, actor_ref, last_operation_key)
    VALUES (?, 'Fixture Bank', 'Fixture Receiver', 'TEST00001234', 1, 1, 1, 1, ?, 'fixture-receiving-method')`).bind(target, OWNER).run();
  const k2 = key(), receipt = await panel.approval("receiving.deactivate_method", target, k2, close);
  const send = () => panel.send("POST", `${API}receiving-methods/${target}/state`, close, { "Idempotency-Key": k2, "X-Step-Up-Receipt": receipt });
  const first = await send();
  expect(first.status, await first.clone().text()).toBe(200);
  const again = await send();
  expect([again.status, await again.json()]).toEqual([200, await first.json()]);
  expect(await db.prepare("SELECT version, active FROM receiving_methods WHERE id = ?").bind(target).first()).toEqual({ version: 2, active: 0 });
});
