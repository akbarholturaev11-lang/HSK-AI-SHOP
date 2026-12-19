// Step 7.8: Server-side legal acknowledgements binding and mid-flow version
// change checks (Miniflare D1).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential } from "../src/auth/credentials";
import {
  CURRENT_LEGAL_DOCS,
  checkCustomerAcknowledgements,
  recordCustomerAcknowledgements,
} from "../src/auth/terms";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import type { Env } from "../src/env";
import { app } from "../src/index";
import { applyMigrations, localD1, seedOperators } from "./helpers";

const NOW = new Date("2026-12-18T12:00:00.000Z");

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

function makeEnv(): Env {
  return {
    SHOP_DB: db,
    SHOP_MEDIA: {} as R2Bucket,
    SHOP_ENV: "test",
    RELEASE_FLAGS: "{}",
    SHOP_ORIGIN: "http://localhost:5173",
  };
}

describe("7.8 server-side legal document acknowledgements", () => {
  it("blocks new private action when terms or privacy are missing, rejects unchecked or stale versions, and binds current versions to the verified owner", async () => {
    await db
      .prepare(
        `INSERT INTO customers (id, status, created_at, updated_at)
         VALUES ('cust_ack_001', 'active', ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString())
      .run();

    const session = await issueCredential(db, {
      kind: "customer",
      ref: "cust_ack_001",
      ttlSeconds: 3600,
      now: NOW,
    });

    // Missing acknowledgements block new private action.
    const before = await checkCustomerAcknowledgements(db, "cust_ack_001", CURRENT_LEGAL_DOCS);
    expect(before.allowed).toBe(false);
    expect(before.reason).toBe("acknowledgements_required");
    expect(before.missingTerms).toBe(true);
    expect(before.missingPrivacy).toBe(true);

    // Unchecked privacy control is rejected.
    const unchecked = await recordCustomerAcknowledgements(
      db,
      {
        sessionToken: session.token,
        termsAccepted: true,
        privacyAccepted: false,
        termsVersion: CURRENT_LEGAL_DOCS.termsVersion,
        privacyVersion: CURRENT_LEGAL_DOCS.privacyVersion,
      },
      CURRENT_LEGAL_DOCS,
      NOW,
    );
    expect(unchecked.accepted).toBe(false);
    expect(unchecked.errorCode).toBe("acknowledgements_required");

    // Stale document version (e.g., document changed mid-flow) is rejected.
    const stale = await recordCustomerAcknowledgements(
      db,
      {
        sessionToken: session.token,
        termsAccepted: true,
        privacyAccepted: true,
        termsVersion: "2025-01-01",
        privacyVersion: CURRENT_LEGAL_DOCS.privacyVersion,
      },
      CURRENT_LEGAL_DOCS,
      NOW,
    );
    expect(stale.accepted).toBe(false);
    expect(stale.errorCode).toBe("stale_document_version");

    // Accepting both exact current versions succeeds and binds to the verified owner.
    const accepted = await recordCustomerAcknowledgements(
      db,
      {
        sessionToken: session.token,
        termsAccepted: true,
        privacyAccepted: true,
        termsVersion: CURRENT_LEGAL_DOCS.termsVersion,
        privacyVersion: CURRENT_LEGAL_DOCS.privacyVersion,
      },
      CURRENT_LEGAL_DOCS,
      NOW,
    );
    expect(accepted.accepted).toBe(true);
    if (!accepted.accepted) return;
    expect(accepted.customerId).toBe("cust_ack_001");

    const after = await checkCustomerAcknowledgements(db, "cust_ack_001", CURRENT_LEGAL_DOCS);
    expect(after.allowed).toBe(true);
    expect(after.missingTerms).toBe(false);
    expect(after.missingPrivacy).toBe(false);

    // If a newer privacy document publishes later, only the missing privacy doc is flagged as stale.
    const updatedDocs = {
      termsVersion: CURRENT_LEGAL_DOCS.termsVersion,
      privacyVersion: "2027-01-01",
    };
    const afterDocBump = await checkCustomerAcknowledgements(db, "cust_ack_001", updatedDocs);
    expect(afterDocBump.allowed).toBe(false);
    expect(afterDocBump.reason).toBe("stale_document_version");
    expect(afterDocBump.missingTerms).toBe(false);
    expect(afterDocBump.missingPrivacy).toBe(true);
  });

  it("exposes POST /api/v1/auth/acknowledgements with CSRF and customer-only credential checks", async () => {
    await seedOperators(db, ["akbarshoh"]);
    const ownerCred = await issueCredential(db, {
      kind: "owner",
      ref: "akbarshoh",
      ttlSeconds: 3600,
    });

    await db
      .prepare(
        `INSERT INTO customers (id, status, created_at, updated_at)
         VALUES ('cust_http_ack', 'active', ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString())
      .run();
    const custCred = await issueCredential(db, {
      kind: "customer",
      ref: "cust_http_ack",
      ttlSeconds: 3600,
    });

    const env = makeEnv();

    // Owner credential cannot acknowledge as customer.
    const wrongKind = await app.fetch(
      new Request("http://localhost:5173/api/v1/auth/acknowledgements", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerCred.token}`,
        },
        body: JSON.stringify({
          terms_accepted: true,
          privacy_accepted: true,
          terms_version: CURRENT_LEGAL_DOCS.termsVersion,
          privacy_version: CURRENT_LEGAL_DOCS.privacyVersion,
        }),
      }),
      env,
    );
    expect(wrongKind.status).toBe(401);

    // Valid customer cookie succeeds.
    const ok = await app.fetch(
      new Request("http://localhost:5173/api/v1/auth/acknowledgements", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          "Content-Type": "application/json",
          Cookie: `${CUSTOMER_SESSION_COOKIE}=${custCred.token}`,
        },
        body: JSON.stringify({
          terms_accepted: true,
          privacy_accepted: true,
          terms_version: CURRENT_LEGAL_DOCS.termsVersion,
          privacy_version: CURRENT_LEGAL_DOCS.privacyVersion,
        }),
      }),
      env,
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { accepted: boolean; customer_id: string };
    expect(body.accepted).toBe(true);
    expect(body.customer_id).toBe("cust_http_ack");
  });
});
