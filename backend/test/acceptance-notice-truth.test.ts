// Scenario acceptance telegram-notifications:54 (S05.03a, task 8.3): an
// approved-but-unpaid refund or an estimated arrival never produces a
// customer notice; only the verified transfer does. Isolated Miniflare D1,
// committed outbox candidates only, no provider call.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import { projectCommittedShopOrderNotices } from "../src/notifications/order-projector";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";

let mf: Miniflare;
let db: D1Database;
const CUTOFF = "2026-12-19T08:00:00.000Z";
const AT = "2026-12-19T09:00:00.000Z";
const NOW = new Date("2026-12-19T11:00:00.000Z");
const cust = "cust_notice_truth";
let seq = 0;

async function candidate(kind: string, resource: string) {
  const op = `notice_truth_${++seq}`;
  await db.batch([
    db.prepare(`INSERT INTO operation_journal
      (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
      VALUES (?, 'fixture', 'fixture', 'fixture', 'fixture', ?, 0, 1)`).bind(op, resource),
    db.prepare(`INSERT INTO outbox_events (operation_key, event_type, resource_type, resource_id, payload, created_at)
      VALUES (?, ?, 'fixture', ?, ?, ?)`).bind(op, SHOP_CUSTOMER_NOTICE_SOURCE, resource, JSON.stringify({ kind }), AT),
  ]);
}
const inbox = async () => Number(await db.prepare("SELECT count(*) n FROM customer_inbox_notifications").first("n"));

beforeAll(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await db.batch([
    db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?, 'active', 0, ?, ?)").bind(cust, AT, AT),
    db.prepare(`INSERT INTO customer_notification_bindings
      (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash)
      VALUES ('nb_notice_truth',?,'web','fixture','web_push_device','fixture','synthetic_fixture_hash_1')`).bind(cust),
    db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,
      origin_host,notification_binding_id,notification_binding_revision,created_at,updated_at,last_operation_key)
      VALUES ('ord_notice_truth','HSK-NOTICE-QA',?,'notice_truth_intent',?,'custom_inquiry','wakalah_agency',
      'browser','nb_notice_truth',1,?,?,'notice_truth_operation')`).bind(cust, "a".repeat(64), AT, AT),
    db.prepare(`INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,title_tj_snapshot,title_ru_snapshot,quantity,inquiry_description,created_at)
      VALUES ('oi_notice_truth','ord_notice_truth',?,1,'custom_inquiry','Санҷиш','Тест',1,'Fixture sourced item',?)`).bind(cust, AT),
    db.prepare(`INSERT INTO return_cases (id,order_ref,item_ref,issue_key,authorized_customer_ref,contract_kind,
      formed,purchased,custody_state,route,reason_code,quantity,eligible_amount_minor,evidence_status,actor_ref,last_operation_key)
      VALUES ('notice_case','HSK-NOTICE-QA','oi_notice_truth','notice_issue',?,'custom_agency',1,1,'received',
      'post_receipt_return_review','defect_or_damaged',1,1200,'provided','fixture','notice_case_operation')`).bind(cust),
    db.prepare(`INSERT INTO refund_intents (id,case_id,customer_id,contract_kind,entitlement_source,amount_minor,destination_version,
      status,transfer_evidence_ref,verified_at,actor_ref,last_operation_key)
      VALUES ('notice_refund','notice_case',?,'custom_agency','agency_12_3',110,1,'approved_pending',NULL,NULL,'fixture','notice_refund_operation')`).bind(cust),
  ]);
});
afterAll(async () => { await mf?.dispose(); });

it("telegram-notifications:54 — an approved-but-unpaid refund produces no refund notice", async () => {
  await candidate("refund_completed", "notice_refund");
  expect(await projectCommittedShopOrderNotices(db, NOW, CUTOFF)).toEqual({ projected: 0, withheld: 1 });
  expect(await inbox()).toBe(0);
});

it("telegram-notifications:54 — an arrival or pickup claim without the canonical fact produces no notice", async () => {
  // No dispatched parcel and no ready release exists for these references.
  await candidate("parcel_dispatched", "parcel_estimated_only");
  await candidate("ready_for_pickup", "release_not_ready");
  await candidate("delivery_delayed", "parcel_estimated_only");
  expect(await projectCommittedShopOrderNotices(db, NOW, CUTOFF)).toEqual({ projected: 0, withheld: 3 });
  expect(await inbox()).toBe(0);
});

it("telegram-notifications:54 — positive control: the verified transfer is what produces the refund notice", async () => {
  await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
    VALUES ('ev_notice_transfer_000000','delivery_proof','owner','fixture-owner','application/pdf',1,?,'evidence/ev_notice_transfer_000000','fixture-notice-ev')`)
    .bind("b".repeat(64)).run();
  await db.prepare("UPDATE refund_intents SET status='verified_refund', transfer_evidence_ref='ev_notice_transfer_000000', verified_at=? WHERE id='notice_refund'")
    .bind(AT).run();
  await candidate("refund_completed", "notice_refund");
  expect(await projectCommittedShopOrderNotices(db, NOW, CUTOFF)).toMatchObject({ projected: 1 });
  expect(await inbox()).toBe(1);
});
