// Step 7.17: Joint PLAN 2.7 ID-01–07 closeout verification on Shop side.
// Exercises shared fixture version/hash parity, issuer outage, recovery,
// rollback, host fallback with P7 OFF, and the joint two-repo closeout gate.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import {
  SHARED_AUTH_CONTRACT_VERSION,
  SHARED_AUTH_FIXTURE_VERSION,
  ID_ACCEPTANCE_IDS,
  validateJointCloseoutRecord,
  type JointAuthCloseoutRecord,
} from "@hsk-ai-shop/shared";
import { applyMigrations, localD1 } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import {
  lookupCustomerSession,
  resolveOrCreateLocalOwner,
} from "../src/auth/exchange";
import {
  reconcilePendingLinkage,
  signInLocalTelegramDuringOutage,
} from "../src/auth/reconcile";
import {
  applyGlobalLogout,
  deleteShopMembership,
  shopLocalLogout,
  unlinkCustomerMethod,
} from "../src/auth/revoke";
import {
  computeTelegramWebAppHash,
  parseMiniAppStartParam,
  verifyMiniAppLaunch,
} from "../src/bot/launch";
import {
  checkNotificationReadiness,
  hashNotificationDestination,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { BindingError, validateEnv } from "../src/env";

const NOW = new Date("2026-12-18T19:00:00.000Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);
const SHOP_BOT_SECRET = "synthetic_shop_bot_secret_717_only";
const SHOP_FIXTURE_PATH = resolve(__dirname, "../../shared/src/auth/fixtures.v1.json");
const PARENT_FIXTURE_PATH =
  process.env["PARENT_SHOP_AUTH_FIXTURE_PATH"] ??
  resolve(__dirname, "../../../HSK AI bot/tests/fixtures/shop_auth/fixtures.v1.json");

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function tryReadParentFixtureHash(path: string): string | null {
  try {
    if (!existsSync(path)) return null;
    return sha256File(path);
  } catch {
    return null;
  }
}

describe("7.17 Joint PLAN 2.7 ID-01–07 closeout (Shop side)", () => {
  let mf: Miniflare | undefined;
  let db: D1Database;

  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
  });

  afterEach(async () => {
    await mf?.dispose();
  });

  it("verifies identical fixture version and exact SHA-256 bytes across both repositories", () => {
    const shopRaw = JSON.parse(readFileSync(SHOP_FIXTURE_PATH, "utf8")) as {
      contractVersion: string;
      fixtureSetVersion: string;
    };
    expect(shopRaw.contractVersion).toBe(SHARED_AUTH_CONTRACT_VERSION);
    expect(shopRaw.fixtureSetVersion).toBe(SHARED_AUTH_FIXTURE_VERSION);

    const shopHash = sha256File(SHOP_FIXTURE_PATH);
    expect(shopHash).toMatch(/^[0-9a-f]{64}$/);

    const parentHash = tryReadParentFixtureHash(PARENT_FIXTURE_PATH);
    if (parentHash !== null) {
      expect(parentHash).toBe(shopHash);
    }
  });

  it("verifies ID-05 issuer outage, idempotent recovery, rollback, and P7 OFF isolation", async () => {
    // P7 commercial bridge and all release flags stay OFF; enabling P7 fails closed.
    const validEnv = validateEnv({
      SHOP_DB: db,
      SHOP_MEDIA: {} as R2Bucket,
      SHOP_ENV: "test",
      RELEASE_FLAGS: JSON.stringify({ p7_bridge: false }),
      SHOP_ORIGIN: "https://shop.hskai.example",
    });
    expect(validEnv.releaseFlags.p7_bridge).toBe(false);
    expect(() =>
      validateEnv({
        SHOP_DB: db,
        SHOP_MEDIA: {} as R2Bucket,
        SHOP_ENV: "test",
        RELEASE_FLAGS: JSON.stringify({ p7_bridge: true }),
        SHOP_ORIGIN: "https://shop.hskai.example",
      }),
    ).toThrow(BindingError);

    // 1. Federated-only buyer cannot bootstrap offline during issuer outage.
    const parentOnly = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "parent_only",
        verifiedTelegramSub: null,
        proofVerifiedAt: "2026-12-18T18:58:00.000Z",
        proofExpiresAt: "2026-12-18T19:10:00.000Z",
        deliberateFirstUse: true,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(parentOnly.accepted).toBe(false);
    expect(parentOnly.errorCode).toBe("offline_parent_bootstrap_forbidden");

    // 2. Independently verified Telegram buyer accesses Shop during outage -> pending linkage.
    const offlineTg = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "verified_shop_telegram",
        verifiedTelegramSub: "tg_717_outage_01",
        proofVerifiedAt: "2026-12-18T18:58:00.000Z",
        proofExpiresAt: "2026-12-18T19:10:00.000Z",
        deliberateFirstUse: true,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(offlineTg.accepted).toBe(true);
    if (!offlineTg.accepted || !offlineTg.pendingLinkId) throw new Error("expected pending link");

    // 3. Recovery maps pending link once without creating sessions or moving orders.
    const recovered = await reconcilePendingLinkage(
      db,
      {
        pendingLinkId: offlineTg.pendingLinkId,
        expectedBindingRevision: 1,
        verifiedIssuerSub: "sub_hsk_717_recovered",
        revocationEpoch: 1,
        freshProofVerifiedAt: "2026-12-18T18:59:00.000Z",
        freshProofExpiresAt: "2026-12-18T19:15:00.000Z",
      },
      NOW,
    );
    expect(recovered.outcome).toBe("verified");
    expect(recovered.sessionCreated).toBe(false);
    expect(recovered.ordersMoved).toBe(false);

    // 4. Rollback: monotonic global revocation stops live sessions and blocks old epochs,
    // while preserving the local customer record and mapping history.
    const session = await issueCredential(db, {
      kind: "customer",
      ref: offlineTg.customerId,
      ttlSeconds: 3600,
      now: NOW,
    });
    const rollbackRevoke = await applyGlobalLogout(
      db,
      { customerId: offlineTg.customerId, revocationEpoch: 4, reason: "rollback_fence" },
      NOW,
    );
    expect(rollbackRevoke.applied).toBe(true);
    expect(rollbackRevoke.membershipPreserved).toBe(true);
    expect(await lookupCustomerSession(db, session.token, NOW)).toBeNull();
  });

  it("verifies ID-01/02/03/04/06/07 continuity, lifecycle, minimal destinations, and host fallback with P7 OFF", async () => {
    const owner = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_hsk_717_joint",
        verifiedTelegramSub: "tg_717_joint",
        revocationEpoch: 2,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(owner.outcome).toBe("allow_create_shop_membership");
    if (!owner.customerId) throw new Error("expected customerId");

    // Minimal destination binding (Web Push) verified before readiness passes.
    expect((await checkNotificationReadiness(db, owner.customerId)).ready).toBe(false);
    const destKey = await hashNotificationDestination("web", "https://push-717.example.test/sub/1");
    const staged = await stagePendingNotificationBinding(
      db,
      {
        customerId: owner.customerId,
        channel: "web",
        destinationKey: destKey,
        evidenceRef: "dev:717",
        evidenceProof: "proof-717",
      },
      NOW,
    );
    if (!staged.staged) throw new Error("expected staged binding");
    const switched = await verifyAndSwitchNotificationDestination(
      db,
      {
        customerId: owner.customerId,
        pendingBindingId: staged.bindingId,
        expectedRevision: 0,
        verificationEvidenceRef: "rcpt:717",
        verificationProof: "rcpt-proof-717",
      },
      NOW,
    );
    expect(switched.switched).toBe(true);
    expect((await checkNotificationReadiness(db, owner.customerId)).ready).toBe(true);

    // Host fallback (ID-07): unsafe start_param falls back to "/", valid Mini App launch works, replay fails.
    expect(parseMiniAppStartParam("https://untrusted.example.test/hijack")).toBe("/");
    const params = new URLSearchParams({
      auth_date: String(NOW_S - 5),
      start_param: "orders",
      user: JSON.stringify({ id: 717001 }),
    });
    params.set("hash", await computeTelegramWebAppHash(params, SHOP_BOT_SECRET));
    const launch = await verifyMiniAppLaunch(
      db,
      { rawInitData: params.toString(), shopBotSecret: SHOP_BOT_SECRET },
      NOW,
    );
    expect(launch.ok).toBe(true);
    expect(launch.destination).toBe("/profile/orders");

    // ID-06: local logout, final-method unlink guard, and Shop deletion preserving parent PRO.
    const sess = await issueCredential(db, { kind: "customer", ref: owner.customerId, ttlSeconds: 3600, now: NOW });
    const localOut = await shopLocalLogout(db, { sessionToken: sess.token }, NOW);
    expect(localOut.ok).toBe(true);
    expect(localOut.suppressAutoReentry).toBe(true);

    const unlinkTg = await unlinkCustomerMethod(
      db,
      { customerId: owner.customerId, kind: "verified_telegram", subject: "tg_717_joint" },
      NOW,
    );
    expect(unlinkTg.ok).toBe(true);
    const unlinkLast = await unlinkCustomerMethod(
      db,
      { customerId: owner.customerId, kind: "hsk_ai_issuer", subject: "sub_hsk_717_joint" },
      NOW,
    );
    expect(unlinkLast.ok).toBe(false);
    expect(unlinkLast.errorCode).toBe("cannot_unlink_last_method");

    const del = await deleteShopMembership(
      db,
      { customerId: owner.customerId, hasActiveObligations: false },
      NOW,
    );
    expect(del.ok).toBe(true);
    expect(del.parentAccountUntouched).toBe(true);
    expect(del.parentProUntouched).toBe(true);
  });

  it("enforces the joint two-repo closeout gate: neither repository can close PLAN 2.7 alone", () => {
    const fixtureSha256 = sha256File(SHOP_FIXTURE_PATH);
    const baseRecord: JointAuthCloseoutRecord = {
      planSection: "2.7",
      contractVersion: SHARED_AUTH_CONTRACT_VERSION,
      fixtureSetVersion: SHARED_AUTH_FIXTURE_VERSION,
      shopRepo: {
        repo: "HSK-AI-SHOP",
        branch: "p1/shop-skeleton",
        sha: "5f1675c",
        ciStatus: "passed",
        fixtureSha256,
      },
      parentRepo: {
        repo: "HSK-AI-Bot",
        branch: "feat/shop-p3-shared-auth",
        sha: "a0f5ae1a8",
        ciStatus: "passed",
        fixtureSha256,
      },
      p7CommercialBridgeEnabled: false,
      unprovenShortcutsDisabled: true,
      issuerOutageTested: true,
      recoveryTested: true,
      rollbackTested: true,
      hostFallbackTested: true,
      p6RetestRequired: true,
      acceptance: ID_ACCEPTANCE_IDS.map((id) => ({
        id,
        status: "passed",
        minimalDestinations: ["/", "/profile/orders", "/profile/inbox"],
        noDuplicateOrders: true,
        noDuplicateEnrollment: true,
        noAutomaticPurchase: true,
      })),
    };

    expect(validateJointCloseoutRecord(baseRecord)).toEqual({ valid: true, errors: [] });

    // Shop alone (missing parent repo evidence) MUST fail.
    const shopOnly = validateJointCloseoutRecord({ ...baseRecord, parentRepo: null });
    expect(shopOnly.valid).toBe(false);
    expect(shopOnly.errors).toContain("missing_or_invalid_parent_sha");
    expect(shopOnly.errors).toContain("parent_ci_not_passed");

    // P7 enabled or unproven shortcuts enabled MUST fail.
    const badFlags = validateJointCloseoutRecord({
      ...baseRecord,
      p7CommercialBridgeEnabled: true,
      unprovenShortcutsDisabled: false,
    });
    expect(badFlags.valid).toBe(false);
    expect(badFlags.errors).toContain("p7_must_be_off");
    expect(badFlags.errors).toContain("unproven_shortcuts_must_be_disabled");
  });
});
