// Step 9.2: Custom inquiry submission service against real local D1 (Miniflare).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import {
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { REQUESTS_ROUTE, submitCustomInquiry } from "../src/inquiry/submit";

let mf: Miniflare;
let db: D1Database;

const NOW = new Date("2026-12-19T09:00:00.000Z");

async function seedCustomer(customerId: string): Promise<void> {
  const nowIso = NOW.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (
         id, status, terms_version, privacy_version, acknowledged_at,
         min_revocation_epoch, created_at, updated_at
       ) VALUES (?, 'active', 'terms-v1', 'privacy-v1', ?, 0, ?, ?)`,
    )
    .bind(customerId, nowIso, nowIso, nowIso)
    .run();
}

async function activateChannel(customerId: string, destinationKey: string): Promise<number> {
  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "telegram",
      destinationKey,
      evidenceRef: `ev_${destinationKey}`,
      evidenceProof: `proof_${destinationKey}`,
    },
    NOW,
  );
  if (!staged.staged) throw new Error(`stage failed: ${staged.errorCode}`);
  const verified = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `ver_${destinationKey}`,
      verificationProof: `vproof_${destinationKey}`,
    },
    NOW,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);
  return verified.bindingRevision;
}

async function seedEvidence(
  id: string,
  ownerRef: string,
  contentType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf" = "image/jpeg",
): Promise<void> {
  const sha = "a".repeat(64);
  await db
    .prepare(
      `INSERT INTO evidence_objects (
         id, kind, owner_kind, owner_ref, content_type, byte_size, sha256,
         object_key, created_at, revision, last_operation_key
       ) VALUES (?, 'listing_capture', 'customer', ?, ?, 2048, ?, ?, ?, 1, 'op_seed_ev_0001')`,
    )
    .bind(id, ownerRef, contentType, sha, `evidence/${id}.jpg`, NOW.toISOString())
    .run();
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.2 Custom inquiry submission", () => {
  it("rejects missing description and foreign attachments with zero writes", async () => {
    await seedCustomer("cust_inq_01");
    await seedCustomer("cust_inq_other");
    await activateChannel("cust_inq_01", "tg_inq_01");
    await seedEvidence("ev_foreign_0001", "cust_inq_other", "image/jpeg");

    const blankDesc = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_01",
        intentKey: "inq_blank_00001",
        originHost: "browser",
        description: "   ",
        quantity: 1,
      },
      NOW,
    );
    expect(blankDesc.ok).toBe(false);
    expect(blankDesc.errorCode).toBe("missing_description");

    const foreignPhoto = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_01",
        intentKey: "inq_foreign_0001",
        originHost: "browser",
        description: "Китоби HSK 4",
        quantity: 1,
        attachmentEvidenceIds: ["ev_foreign_0001"],
      },
      NOW,
    );
    expect(foreignPhoto.ok).toBe(false);
    expect(foreignPhoto.errorCode).toBe("foreign_attachment");

    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?")
      .bind("cust_inq_01")
      .first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it("requires one verified channel, needs no address/phone/payment, accepts owned photo, and routes to Requests once", async () => {
    await seedCustomer("cust_inq_02");
    await seedEvidence("ev_owned_photo1", "cust_inq_02", "image/webp");

    // Without a verified notification channel -> rejected.
    const noChannel = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_02",
        intentKey: "inq_no_chan_0001",
        originHost: "browser",
        description: "Флешкартаҳои HSK 2",
      },
      NOW,
    );
    expect(noChannel.ok).toBe(false);
    expect(noChannel.errorCode).toBe("reachability_required");

    // Activate one verified channel -> succeeds with default qty=1, no address, no phone, no payment.
    const rev = await activateChannel("cust_inq_02", "tg_inq_02");
    const first = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_02",
        intentKey: "inq_valid_00001",
        originHost: "browser",
        expectedNotificationRevision: rev,
        description: "Флешкартаҳои HSK 2",
        attachmentEvidenceIds: ["ev_owned_photo1"],
      },
      NOW,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.outcome).toBe("created");
    expect(first.nextRoute).toBe(REQUESTS_ROUTE);
    expect(first.order.orderKind).toBe("custom_inquiry");
    expect(first.order.contractModel).toBe("wakalah_agency");
    expect(first.order.quotedTotalTjsMinor).toBeNull();
    expect(first.item.quantity).toBe(1);
    expect(first.item.skuId).toBeNull();
    expect(first.item.attachmentEvidenceIds).toEqual(["ev_owned_photo1"]);

    // Retry with same intentKey replays cleanly without creating a duplicate inquiry.
    const retry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_02",
        intentKey: "inq_valid_00001",
        originHost: "miniapp",
        description: "Флешкартаҳои HSK 2",
        attachmentEvidenceIds: ["ev_owned_photo1"],
      },
      NOW,
    );
    expect(retry.ok).toBe(true);
    if (!retry.ok) return;
    expect(retry.outcome).toBe("replayed");
    expect(retry.order.id).toBe(first.order.id);
    expect(retry.nextRoute).toBe(REQUESTS_ROUTE);
  });
});
