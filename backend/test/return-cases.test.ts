// Step 12.1. C10.1–C10.4 & A05.1 One case per eligible issue, contract/custody routing,
// support-assisted fallback, no duplicate full refund, and private destination protection tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  completeCaseRefund,
  getReturnCaseForActor,
  openReturnCase,
} from "../src/cases";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let customer: Principal;
let otherCustomer: Principal;

let seq = 0;
let ownerToken: string;
let agentToken: string;
const key = (p: string): string => `k_${p}_${String(++seq).padStart(16, "0")}`;

const T_NOW = "2026-12-10T10:00:00.000Z";

beforeEach(async () => {
  seq = 0;
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh", "codex-ops"]);

  const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  const agentCred = await issueCredential(db, { kind: "agent", ref: "codex-ops", ttlSeconds: 3600 });
  const custCred = await issueCredential(db, { kind: "customer", ref: "cust_ali_01", ttlSeconds: 3600 });
  const otherCred = await issueCredential(db, { kind: "customer", ref: "cust_other_02", ttlSeconds: 3600 });
  ownerToken = ownerCred.token;
  agentToken = agentCred.token;
  const o = await resolveCredential(db, ownerCred.token);
  const a = await resolveCredential(db, agentCred.token);
  const c = await resolveCredential(db, custCred.token);
  const oc = await resolveCredential(db, otherCred.token);
  if (!o || !a || !c || !oc) throw new Error("failed to resolve credentials");
  owner = o;
  agent = a;
  customer = c;
  otherCustomer = oc;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 12.1 C10.1–C10.4 & A05.1 Return/cancellation cases & support fallback", () => {
  it("opens ONE case per issue on repeated submission, routes pre-receipt defect cleanly, and blocks Shop LakLak returns", async () => {
    const first = await openReturnCase(db, customer, {
      key: key("open_1"),
      orderRef: "ORD-CS-1",
      itemRef: "ITEM-1",
      issueKey: "defect_transit",
      authorizedCustomerRef: customer.ref,
      contractKind: "salam",
      formed: true,
      purchased: true,
      custodyState: "in_transit",
      reasonCode: "defect_or_damaged",
      quantity: 1,
      eligibleAmountMinor: 500_00,
      evidenceUnavailable: true,
      privateDestinationRef: "CARD-SECRET-9999",
    });
    expect(first.outcome).toBe("applied");
    if (first.outcome !== "applied") return;
    expect(first.caseView.route).toBe("pre_receipt_remedy_review");
    expect(first.caseView.supportAssisted).toBe(true);
    expect(first.caseView.evidenceStatus).toBe("unavailable_support_fallback");
    expect(first.caseView.privateDestinationRedacted).toBe(true);
    expect(JSON.stringify(first.caseView)).not.toContain("CARD-SECRET-9999");

    // Repeated submission returns the EXACT same case (no duplicate case)
    const repeat = await openReturnCase(db, customer, {
      key: key("open_2"),
      orderRef: "ORD-CS-1",
      itemRef: "ITEM-1",
      issueKey: "defect_transit",
      authorizedCustomerRef: customer.ref,
      contractKind: "salam",
      formed: true,
      purchased: true,
      custodyState: "in_transit",
      reasonCode: "defect_or_damaged",
      quantity: 1,
      eligibleAmountMinor: 500_00,
      evidenceUnavailable: true,
    });
    expect(repeat.outcome).toBe("existing");
    if (repeat.outcome !== "existing") return;
    expect(repeat.caseView.caseId).toBe(first.caseView.caseId);

    // LakLak handoff orders never open a Shop return
    const laklak = await openReturnCase(db, customer, {
      key: key("open_laklak"),
      orderRef: "ORD-LL-1",
      itemRef: "ITEM-1",
      issueKey: "return_1",
      authorizedCustomerRef: customer.ref,
      contractKind: "laklak_handoff",
      formed: true,
      purchased: true,
      custodyState: "received",
      reasonCode: "defect_or_damaged",
      quantity: 1,
      eligibleAmountMinor: 100_00,
    });
    expect(laklak).toEqual({ outcome: "blocked", reason: "laklak_return_not_handled_by_shop" });
  });

  it("allows support-assisted complaint when photo is unavailable and hides case + private destination from other customers", async () => {
    const opened = await openReturnCase(db, agent, {
      key: key("support_open"),
      orderRef: "ORD-SUP-2",
      itemRef: "ITEM-2",
      issueKey: "missing_photo_claim",
      authorizedCustomerRef: customer.ref,
      contractKind: "custom_agency",
      formed: true,
      purchased: true,
      custodyState: "received",
      reasonCode: "wrong_or_missing_item",
      quantity: 2,
      eligibleAmountMinor: 800_00,
      supportAssisted: true,
      privateDestinationRef: "BANK-IBAN-PRIVATE-123",
    });
    expect(opened.outcome).toBe("applied");
    if (opened.outcome !== "applied") return;
    expect(opened.caseView.route).toBe("post_receipt_return_review");
    expect(opened.caseView.supportAssisted).toBe(true);
    expect(opened.caseView.evidenceStatus).toBe("unavailable_support_fallback");

    // Cross-customer read gets not_found
    const crossRead = await getReturnCaseForActor(db, otherCustomer, opened.caseView.caseId);
    expect(crossRead.outcome).toBe("not_found");

    // Authorized customer sees case without private destination
    const ownRead = await getReturnCaseForActor(db, customer, opened.caseView.caseId);
    expect(ownRead.outcome).toBe("ok");
    if (ownRead.outcome !== "ok") return;
    expect(ownRead.caseView.privateDestinationRedacted).toBe(true);
    expect(JSON.stringify(ownRead.caseView)).not.toContain("BANK-IBAN-PRIVATE-123");
  });

  it("requires actual transfer evidence for refund completion and blocks duplicate full refunds", async () => {
    const opened = await openReturnCase(db, customer, {
      key: key("open_ref"),
      orderRef: "ORD-REF-3",
      itemRef: "ITEM-1",
      issueKey: "cancel_pre_buy",
      authorizedCustomerRef: customer.ref,
      contractKind: "salam",
      formed: true,
      purchased: false,
      custodyState: "pre_purchase",
      reasonCode: "cancel_before_purchase",
      quantity: 1,
      eligibleAmountMinor: 400_00,
    });
    if (opened.outcome !== "applied") throw new Error("open failed");
    expect(opened.caseView.route).toBe("pre_purchase_cancellation");

    // Agent cannot complete money transfer (owner-only)
    const byAgent = await completeCaseRefund(db, agent, {
      key: key("ref_agent"),
      caseId: opened.caseView.caseId,
      expectedRevision: opened.caseView.revision,
      amountMinor: 400_00,
      transferEvidenceRef: "ev_bank_transfer_01",
      occurredAt: T_NOW,
    });
    expect(byAgent.outcome).toBe("forbidden");

    // Missing transfer evidence is rejected
    const noEv = await completeCaseRefund(db, owner, {
      key: key("ref_no_ev"),
      caseId: opened.caseView.caseId,
      expectedRevision: opened.caseView.revision,
      amountMinor: 400_00,
      transferEvidenceRef: "",
      occurredAt: T_NOW,
    });
    expect(noEv.outcome).toBe("invalid");

    // Owner completes full refund with actual transfer evidence
    const done = await completeCaseRefund(db, owner, {
      key: key("ref_done"),
      caseId: opened.caseView.caseId,
      expectedRevision: opened.caseView.revision,
      amountMinor: 400_00,
      transferEvidenceRef: "ev_bank_transfer_01",
      occurredAt: T_NOW,
    });
    expect(done.outcome).toBe("applied");
    if (done.outcome !== "applied") return;
    expect(done.caseView.status).toBe("refunded");
    expect(done.caseView.refundedMinor).toBe(400_00);

    // Duplicate full refund is blocked
    const dup = await completeCaseRefund(db, owner, {
      key: key("ref_dup"),
      caseId: opened.caseView.caseId,
      expectedRevision: done.caseView.revision,
      amountMinor: 400_00,
      transferEvidenceRef: "ev_bank_transfer_02",
      occurredAt: T_NOW,
    });
    expect(dup).toEqual({ outcome: "blocked", reason: "duplicate_or_excess_refund" });
  });
});

it("scopes the read-only A05.1 projection and keeps uncertain refunds active without private data", async () => {
  const ref = "cs_read_fixture_case";
  await db.prepare(`INSERT INTO return_cases
    (id,order_ref,item_ref,issue_key,authorized_customer_ref,contract_kind,formed,purchased,custody_state,route,reason_code,quantity,
    eligible_amount_minor,refunded_minor,evidence_status,status,evidence_ref,private_destination_ref,actor_ref,last_operation_key)
    VALUES (?, 'ORD-FIXTURE-01','oi_private_ref','operation-hidden','private-customer','salam',1,1,'in_transit','in_flight_remedy_review',
      'defect_or_damaged',1,1000,1000,'provided','refunded','private-evidence','private-card','private-actor','fixture_setup')`).bind(ref).run();
  const path = "/api/v1/owner/return-cases";
  const env = testEnvBindings({ SHOP_DB: db });
  const get = (query: string, token?: string) => app.request(path + query, { headers: token ? { Cookie: `${OWNER_COOKIE}=${token}` } : {} }, env);
  expect((await get("")).status).toBe(401);
  expect((await get("", agentToken)).status).toBe(403);
  expect((await get("?offset=14", ownerToken)).status).toBe(400);
  const active = await get("", ownerToken);
  expect(active.status).toBe(200);
  expect(active.headers.get("Cache-Control")).toBe("no-store");
  const raw = await active.text();
  expect(raw).not.toMatch(/private-|oi_private|operation-hidden/);
  expect(JSON.parse(raw)).toMatchObject({ items: [{
    case_ref: ref, order_ref: "ORD-FIXTURE-01", reason_code: "defect_or_damaged", status: "unknown_reconciling",
    verified_refunded_minor: null, finance_link: 0,
  }], next_offset: null });
  expect(await (await get("?view=history", ownerToken)).json()).toEqual({ items: [], next_offset: null });
  await db.prepare("UPDATE return_cases SET refund_transfer_evidence_ref = 'verified-private-proof', refunded_at = ? WHERE id = ?").bind(T_NOW, ref).run();
  expect(await (await get("?view=active", ownerToken)).json()).toEqual({ items: [], next_offset: null });
  const history = await (await get("?view=history", ownerToken)).text();
  expect(history).not.toContain("verified-private-proof");
  expect(JSON.parse(history)).toMatchObject({ items: [{ case_ref: ref, status: "refunded", verified_refunded_minor: 1000 }] });
});
