// Step 7.11: Single server guard for active verified notification destination
// and binding revision, separate evidence storage, successor-only switch,
// racing switches, and stale queued recipient suppression (Miniflare D1).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import {
  checkNotificationReadiness,
  createNotificationEligibilityGuard,
  encodeBoundRecipient,
  hashNotificationDestination,
  revokeNotificationBinding,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { runDispatch, type Delivery, type Sender } from "../src/outbox/dispatch";
import { applyMigrations, localD1 } from "./helpers";

const NOW = new Date("2026-12-18T14:00:00.000Z");

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

async function seedCustomer(
  id: string,
  opts: { phone?: string | null; email?: string | null; status?: "active" | "restricted" | "deleted" } = {},
) {
  const nowIso = NOW.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (id, status, contact_phone, contact_email, terms_version, privacy_version, acknowledged_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, '2026-12-17', '2026-12-17', ?, ?, ?)`,
    )
    .bind(
      id,
      opts.status ?? "active",
      opts.phone ?? null,
      opts.email ?? null,
      nowIso,
      nowIso,
      nowIso,
    )
    .run();
}

describe("7.11 notification channel guard and binding revisions", () => {
  it("fails readiness for login identities, phone, browser permission (pending), and Inbox alone, and keeps evidence separate from customer_identities", async () => {
    await seedCustomer("cust_n_01", {
      phone: "+992900000111",
      email: "buyer@example.test",
    });

    // Attach both HSK AI login and verified Telegram login identities.
    const nowIso = NOW.toISOString();
    await db.batch([
      db
        .prepare(
          `INSERT INTO customer_identities (id, customer_id, kind, subject, status, created_at, updated_at)
           VALUES ('cid_hsk_1', 'cust_n_01', 'hsk_ai_issuer', 'hsk_sub_001', 'active', ?, ?)`,
        )
        .bind(nowIso, nowIso),
      db
        .prepare(
          `INSERT INTO customer_identities (id, customer_id, kind, subject, status, created_at, updated_at)
           VALUES ('cid_tg_1', 'cust_n_01', 'verified_telegram', 'tg_user_001', 'active', ?, ?)`,
        )
        .bind(nowIso, nowIso),
    ]);

    // Login + verified Telegram login + phone + Inbox alone all fail readiness.
    const before = await checkNotificationReadiness(db, "cust_n_01");
    expect(before.ready).toBe(false);
    expect(before.reason).toBe("no_verified_destination");
    expect(before.bindingRevision).toBe(0);
    expect(before.activeBinding).toBeNull();

    // Browser notification permission granted (staged pending web push, not yet
    // verified by a device receipt) still fails readiness.
    const pushDest = await hashNotificationDestination("web", "push-endpoint-device-1");
    const stagedPush = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_n_01",
        channel: "web",
        destinationKey: pushDest,
        evidenceRef: "perm_granted_001",
        evidenceProof: "browser-permission-only",
      },
      NOW,
    );
    expect(stagedPush.staged).toBe(true);

    const withPermissionOnly = await checkNotificationReadiness(db, "cust_n_01");
    expect(withPermissionOnly.ready).toBe(false);
    expect(withPermissionOnly.reason).toBe("no_verified_destination");

    // Verify the device receipt -> readiness becomes true.
    if (!stagedPush.staged) return;
    const verified = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_n_01",
        pendingBindingId: stagedPush.bindingId,
        expectedRevision: 0,
        verificationEvidenceRef: "push_receipt_001",
        verificationProof: "verified-push-ack-device-1",
      },
      NOW,
    );
    expect(verified.switched).toBe(true);
    if (!verified.switched) return;
    expect(verified.bindingRevision).toBe(1);

    const ready = await checkNotificationReadiness(db, "cust_n_01");
    expect(ready.ready).toBe(true);
    expect(ready.bindingRevision).toBe(1);
    expect(ready.activeBinding?.channel).toBe("web");
    expect(ready.activeBinding?.evidenceKind).toBe("web_push_device");

    // Device/chat evidence is stored separately and never mutates customer_identities.
    const identities = await db
      .prepare("SELECT COUNT(*) AS cnt FROM customer_identities WHERE customer_id = ?")
      .bind("cust_n_01")
      .first<{ cnt: number }>();
    expect(identities?.cnt).toBe(2);
  });

  it("switches only after successor verifies, preserving the current active destination on failed verification", async () => {
    await seedCustomer("cust_n_02");
    const tgDest = await hashNotificationDestination("telegram", "private_chat_42");
    const webDest = await hashNotificationDestination("web", "push_device_99");

    const first = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_n_02",
        channel: "telegram",
        destinationKey: tgDest,
        evidenceRef: "pair_init_1",
        evidenceProof: "pair-token-1",
      },
      NOW,
    );
    expect(first.staged).toBe(true);
    if (!first.staged) return;

    const activated = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_n_02",
        pendingBindingId: first.bindingId,
        expectedRevision: 0,
        verificationEvidenceRef: "tg_pair_ack_1",
        verificationProof: "private-chat-start-42",
      },
      NOW,
    );
    expect(activated.switched).toBe(true);

    // Stage a successor web push device.
    const successor = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_n_02",
        channel: "web",
        destinationKey: webDest,
        evidenceRef: "push_sub_init_2",
        evidenceProof: "sub-key-2",
      },
      NOW,
    );
    expect(successor.staged).toBe(true);
    if (!successor.staged) return;

    // Unverified successor (empty verification proof) fails and keeps telegram active.
    const failedSwitch = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_n_02",
        pendingBindingId: successor.bindingId,
        expectedRevision: 1,
        verificationEvidenceRef: "push_ack_2",
        verificationProof: "   ",
      },
      NOW,
    );
    expect(failedSwitch.switched).toBe(false);
    if (!failedSwitch.switched) {
      expect(failedSwitch.errorCode).toBe("invalid_verification");
    }

    const stillTelegram = await checkNotificationReadiness(db, "cust_n_02");
    expect(stillTelegram.ready).toBe(true);
    expect(stillTelegram.bindingRevision).toBe(1);
    expect(stillTelegram.activeBinding?.id).toBe(first.bindingId);
    expect(stillTelegram.activeBinding?.channel).toBe("telegram");

    // Once successor verifies, switch commits atomically and supersedes prior binding.
    const completedSwitch = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_n_02",
        pendingBindingId: successor.bindingId,
        expectedRevision: 1,
        verificationEvidenceRef: "push_ack_2",
        verificationProof: "verified-device-receipt-99",
      },
      NOW,
    );
    expect(completedSwitch.switched).toBe(true);
    if (!completedSwitch.switched) return;
    expect(completedSwitch.bindingRevision).toBe(2);

    const afterSwitch = await checkNotificationReadiness(db, "cust_n_02");
    expect(afterSwitch.ready).toBe(true);
    expect(afterSwitch.bindingRevision).toBe(2);
    expect(afterSwitch.activeBinding?.id).toBe(successor.bindingId);
    expect(afterSwitch.activeBinding?.channel).toBe("web");

    const oldRow = await db
      .prepare("SELECT status, revocation_reason FROM customer_notification_bindings WHERE id = ?")
      .bind(first.bindingId)
      .first<{ status: string; revocation_reason: string | null }>();
    expect(oldRow?.status).toBe("superseded");
    expect(oldRow?.revocation_reason).toBe("switched");
  });

  it("races two destination switches and lets only one binding revision win", async () => {
    await seedCustomer("cust_race");
    const initialDest = await hashNotificationDestination("telegram", "chat_initial");
    const nextDestA = await hashNotificationDestination("web", "push_racer_a");
    const nextDestB = await hashNotificationDestination("telegram", "chat_racer_b");

    const init = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_race",
        channel: "telegram",
        destinationKey: initialDest,
        evidenceRef: "init_ref",
        evidenceProof: "init-proof",
      },
      NOW,
    );
    if (!init.staged) throw new Error("expected initial stage");
    const initAct = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_race",
        pendingBindingId: init.bindingId,
        expectedRevision: 0,
        verificationEvidenceRef: "init_ack",
        verificationProof: "init-verified",
      },
      NOW,
    );
    expect(initAct.switched).toBe(true);

    const candA = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_race",
        channel: "web",
        destinationKey: nextDestA,
        evidenceRef: "cand_a_ref",
        evidenceProof: "cand-a-proof",
      },
      NOW,
    );
    const candB = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_race",
        channel: "telegram",
        destinationKey: nextDestB,
        evidenceRef: "cand_b_ref",
        evidenceProof: "cand-b-proof",
      },
      NOW,
    );
    if (!candA.staged || !candB.staged) throw new Error("expected staged candidates");

    // Race both switches against the same expectedRevision = 1.
    const [resA, resB] = await Promise.all([
      verifyAndSwitchNotificationDestination(
        db,
        {
          customerId: "cust_race",
          pendingBindingId: candA.bindingId,
          expectedRevision: 1,
          verificationEvidenceRef: "ack_a",
          verificationProof: "verified-a",
        },
        NOW,
      ),
      verifyAndSwitchNotificationDestination(
        db,
        {
          customerId: "cust_race",
          pendingBindingId: candB.bindingId,
          expectedRevision: 1,
          verificationEvidenceRef: "ack_b",
          verificationProof: "verified-b",
        },
        NOW,
      ),
    ]);

    const winners = [resA, resB].filter((r) => r.switched);
    const losers = [resA, resB].filter((r) => !r.switched);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);

    const winner = winners[0];
    const loser = losers[0];
    if (!winner || !loser || !winner.switched || loser.switched) return;
    expect(winner.bindingRevision).toBe(2);
    expect(loser.errorCode).toBe("revision_conflict");

    // Exactly one active binding exists in D1 and matches the winning revision.
    const activeRows = await db
      .prepare(
        "SELECT id, binding_revision FROM customer_notification_bindings WHERE customer_id = ? AND status = 'active'",
      )
      .bind("cust_race")
      .all<{ id: string; binding_revision: number }>();
    expect(activeRows.results).toHaveLength(1);
    expect(activeRows.results[0]?.id).toBe(winner.activeBindingId);
    expect(activeRows.results[0]?.binding_revision).toBe(2);

    const readiness = await checkNotificationReadiness(db, "cust_race");
    expect(readiness.ready).toBe(true);
    expect(readiness.bindingRevision).toBe(2);
    expect(readiness.activeBinding?.id).toBe(winner.activeBindingId);
  });

  it("suppresses stale queued recipients so they cannot receive a new owner's event", async () => {
    await seedCustomer("cust_owner_1");
    await seedCustomer("cust_owner_2");

    const sharedChatKey = await hashNotificationDestination("telegram", "chat_shared_777");

    // Owner 1 verifies the chat at revision 1.
    const stage1 = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_owner_1",
        channel: "telegram",
        destinationKey: sharedChatKey,
        evidenceRef: "owner1_init",
        evidenceProof: "owner1-init-proof",
      },
      NOW,
    );
    if (!stage1.staged) throw new Error("stage1 failed");
    const act1 = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_owner_1",
        pendingBindingId: stage1.bindingId,
        expectedRevision: 0,
        verificationEvidenceRef: "owner1_ack",
        verificationProof: "owner1-verified",
      },
      NOW,
    );
    if (!act1.switched) throw new Error("act1 failed");

    const owner1StaleRecipient = encodeBoundRecipient({
      customerId: "cust_owner_1",
      bindingId: act1.activeBindingId,
      bindingRevision: act1.bindingRevision,
      destinationKey: sharedChatKey,
    });

    // While Owner 1 is still active on sharedChatKey, Owner 2 cannot steal it.
    const stage2 = await stagePendingNotificationBinding(
      db,
      {
        customerId: "cust_owner_2",
        channel: "telegram",
        destinationKey: sharedChatKey,
        evidenceRef: "owner2_init",
        evidenceProof: "owner2-init-proof",
      },
      NOW,
    );
    if (!stage2.staged) throw new Error("stage2 failed");
    const blockedTakeover = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_owner_2",
        pendingBindingId: stage2.bindingId,
        expectedRevision: 0,
        verificationEvidenceRef: "owner2_ack",
        verificationProof: "owner2-verified",
      },
      NOW,
    );
    expect(blockedTakeover.switched).toBe(false);
    if (!blockedTakeover.switched) {
      expect(blockedTakeover.errorCode).toBe("destination_in_use");
    }

    // Owner 1 revokes their binding; then Owner 2 legitimately verifies the chat.
    const revoked1 = await revokeNotificationBinding(
      db,
      { customerId: "cust_owner_1", reason: "unlinked" },
      NOW,
    );
    expect(revoked1.revoked).toBe(true);

    const act2 = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: "cust_owner_2",
        pendingBindingId: stage2.bindingId,
        expectedRevision: 0,
        verificationEvidenceRef: "owner2_ack",
        verificationProof: "owner2-verified",
      },
      NOW,
    );
    expect(act2.switched).toBe(true);
    if (!act2.switched) return;

    const owner2ActiveRecipient = encodeBoundRecipient({
      customerId: "cust_owner_2",
      bindingId: act2.activeBindingId,
      bindingRevision: act2.bindingRevision,
      destinationKey: sharedChatKey,
    });

    // Insert an operation_journal entry + outbox event belonging to Owner 2 and plan two deliveries:
    // 1. A stale queued delivery pointing to Owner 1's old binding/revision
    // 2. A valid delivery pointing to Owner 2's active verified binding
    const nowIso = NOW.toISOString();
    await db
      .prepare(
        `INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
         VALUES ('op_owner2_order_ready', 'customer:cust_owner_2', 'order.notify', 'h_owner2', 'order', 'ord_owner2', 0, 1)`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO outbox_events (id, operation_key, event_type, resource_type, resource_id, payload, created_at)
         VALUES (101, 'op_owner2_order_ready', 'shop.pause_changed', 'order', 'ord_owner2', ?, ?)`,
      )
      .bind(JSON.stringify({ customer_id: "cust_owner_2", order_id: "ord_owner2" }), nowIso)
      .run();

    const sentDeliveries: Delivery[] = [];
    const mockTelegramSender: Sender = {
      async send(d) {
        sentDeliveries.push(d);
        return { status: "sent", receipt: `tg_msg_${d.id}` };
      },
      async lookup() {
        return { status: "not_sent" };
      },
    };

    const summary = await runDispatch(db, {
      now: NOW,
      senders: { telegram: mockTelegramSender },
      resolvers: {
        "shop.pause_changed": () => [
          { recipient: owner1StaleRecipient, channel: "telegram" },
          { recipient: owner2ActiveRecipient, channel: "telegram" },
        ],
      },
      eligible: createNotificationEligibilityGuard(db),
    });

    expect(summary.planned).toBe(1);
    expect(summary.suppressed).toBe(1);
    expect(summary.sent).toBe(1);
    expect(sentDeliveries).toHaveLength(1);
    expect(sentDeliveries[0]?.recipient).toBe(owner2ActiveRecipient);

    const rows = await db
      .prepare("SELECT recipient, state, last_error_code FROM dispatch_deliveries ORDER BY recipient")
      .all<{ recipient: string; state: string; last_error_code: string | null }>();
    const staleRow = rows.results.find((r) => r.recipient === owner1StaleRecipient);
    const activeRow = rows.results.find((r) => r.recipient === owner2ActiveRecipient);
    expect(staleRow?.state).toBe("SUPPRESSED");
    expect(staleRow?.last_error_code).toBe("not_eligible");
    expect(activeRow?.state).toBe("SENT");
  });
});
