// The contract terms a buyer accepts with a price from China (PLAN S01.03,
// S08.03a; gate G0-05). Nobody but the owner can put them to use, with a passkey,
// and the record says what is true: either a scholar and a lawyer reviewed them,
// with their conclusion as a document, or nobody did and the owner decided to go
// on (owner, 2027-01-01), with the document the text rests on. Without a live
// record no price can be sent and no money is taken.
//
// A version never changes. New terms are a new version, and a price that was
// sent under the old one and not accepted yet has to be sent again.
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { payloadHash } from "../auth/operator";
import { isOwner, LIVE_OWNER_SQL } from "../auth/owner-guard";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { journalEntry, spendStepUpReceipt } from "../db";
import { loadEvidence } from "../evidence/store";
import { quarantinedSql } from "../recovery/gates";
import { customCheckoutPolicyEligible } from "./checkout-authority";
import { CHECKOUT_POLICY_RELEASE } from "./checkout-policy-release";

export const RECORD_TERMS = "checkout_terms.record", END_TERMS = "checkout_terms.end";
export const CHECKOUT_TERMS_TARGET = "shop-checkout-terms";
const TABLE = "custom_checkout_policy_versions";
const evidenceId = z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/);
const version = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1);
const text = z.string().trim().min(1).max(10_000);

const termsFields = {
  expected_version: version,
  seller_legal_name: z.string().trim().min(2).max(160),
  terms_tj: text, terms_ru: text,
  // The seller's own document; null says that there is none.
  seller_evidence_ref: evidenceId.nullable(),
  payment_collection_approved: z.boolean(), entrusted_freight_approved: z.boolean(),
  valid_until: z.string().datetime({ offset: false }),
};
// Only a real conclusion is called one: terms nobody reviewed name their own document instead.
export const recordTermsBody = z.discriminatedUnion("reviewed_by_scholar_and_lawyer", [
  z.object({ ...termsFields, reviewed_by_scholar_and_lawyer: z.literal(true), review_evidence_ref: evidenceId }).strict(),
  z.object({ ...termsFields, reviewed_by_scholar_and_lawyer: z.literal(false), terms_evidence_ref: evidenceId }).strict(),
]);
export const endTermsBody = z.object({ expected_version: version.min(1) }).strict();

export interface CheckoutTerms {
  version: number; state: "active" | "expired" | "ended"; seller_legal_name: string; terms_tj: string; terms_ru: string;
  reviewed_by_scholar_and_lawyer: boolean; seller_document: boolean; payment_collection_approved: boolean; entrusted_freight_approved: boolean; effective_at: string; valid_until: string;
}

// One row when a price may be sent: the newest version is live and the documents
// it names are still there.
export const CHECKOUT_TERMS_LIVE = `EXISTS (SELECT 1 FROM ${TABLE} policy WHERE ${customCheckoutPolicyEligible})`;

export async function readCheckoutTerms(db: D1Database, p: Principal): Promise<CheckoutTerms | null> {
  if (!isOwner(p)) return null;
  type Flag = "reviewed_by_scholar_and_lawyer" | "seller_document" | "payment_collection_approved" | "entrusted_freight_approved";
  const row = await db.prepare(`SELECT t.version, t.seller_legal_name, t.terms_tj, t.terms_ru, t.reviewed_by_scholar_and_lawyer,
      t.seller_evidence_ref IS NOT NULL AS seller_document, t.payment_collection_approved, t.entrusted_freight_approved,
      t.effective_at, t.valid_until, t.revoked_at, julianday(t.valid_until) > julianday('now') AS in_time
    FROM ${TABLE} t ORDER BY t.version DESC LIMIT 1`).first<Omit<CheckoutTerms, "state" | Flag> & Record<Flag | "in_time", number> & { revoked_at: string | null }>();
  if (row === null) return null;
  const { revoked_at, in_time, ...terms } = row;
  return { ...terms, reviewed_by_scholar_and_lawyer: row.reviewed_by_scholar_and_lawyer === 1, seller_document: row.seller_document === 1,
    payment_collection_approved: row.payment_collection_approved === 1, entrusted_freight_approved: row.entrusted_freight_approved === 1,
    state: revoked_at !== null ? "ended" : in_time === 1 ? "active" : "expired" };
}

type Outcome = { outcome: "saved"; version: number }
  | { outcome: "invalid_request" | "forbidden" | "step_up_required" | "operation_key_reused" | "revision_conflict" | "state_conflict" };

async function begin(db: D1Database, p: Principal, action: typeof RECORD_TERMS | typeof END_TERMS, key: string, body: { expected_version: number }) {
  const allowed = authorize(p, { action, resource: { type: "order" }, operationKey: key, expectedRevision: body.expected_version });
  if (!allowed.allow) return { done: { outcome: "forbidden" } as Outcome };
  const hash = await payloadHash(action, CHECKOUT_TERMS_TARGET, body);
  const old = await journalEntry(db, key);
  if (old === null) return { hash };
  const same = old.actor === actorLabel(p) && old.action === action && old.payload_hash === hash && old.resource_type === TABLE;
  return { done: (same ? { outcome: "saved", version: Number(old.resource_id) } : { outcome: "operation_key_reused" }) as Outcome };
}

const spend = (db: D1Database, p: Principal, action: string, key: string, hash: string, receiptId: string) =>
  spendStepUpReceipt(db, { receiptId, credentialId: p.credentialId, action, payloadHash: hash, operationKey: key });

export async function recordCheckoutTerms(db: D1Database, p: Principal, key: string, raw: unknown, receipt: string | undefined): Promise<Outcome> {
  const parsed = recordTermsBody.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" };
  if (!isOwner(p)) return { outcome: "forbidden" };
  const v = parsed.data;
  const { done, hash } = await begin(db, p, RECORD_TERMS, key, v);
  if (done) return done;
  // Temporary release hold: preserve the already-live commerce requirements.
  // 0105's record format stays intact; do not activate the relaxed policy
  // until the separate business release is expressly approved.
  if ((!CHECKOUT_POLICY_RELEASE.unreviewedTerms && !v.reviewed_by_scholar_and_lawyer) ||
      (!CHECKOUT_POLICY_RELEASE.sellerDocumentOptional && v.seller_evidence_ref === null)) return { outcome: "state_conflict" };
  // What the text rests on: the reviewers' conclusion, or its own document when nobody reviewed it.
  const basis = v.reviewed_by_scholar_and_lawyer ? v.review_evidence_ref : v.terms_evidence_ref, seller = v.seller_evidence_ref;
  if (Date.parse(v.valid_until) <= Date.now() || basis === seller) return { outcome: "invalid_request" };
  for (const id of seller === null ? [basis] : [basis, seller]) {
    const doc = await loadEvidence(db, id);
    if (doc?.kind !== "supplier_document" || doc.owner_kind !== "owner" || doc.owner_ref !== p.ref) return { outcome: "invalid_request" };
  }
  if (!receipt || !(await spend(db, p, RECORD_TERMS, key, hash, receipt))) return { outcome: "step_up_required" };

  const next = v.expected_version + 1, at = new Date().toISOString(), actor = actorLabel(p);
  const own = (n: string) => `EXISTS (SELECT 1 FROM evidence_objects ${n} WHERE ${n}.id = ? AND ${n}.kind = 'supplier_document' AND ${n}.owner_kind = 'owner'
    AND ${n}.owner_ref = ? AND NOT ${quarantinedSql("evidence", `${n}.id`)})`;
  // That document belongs to one version only, so it also tells whose write won.
  const won = `EXISTS (SELECT 1 FROM ${TABLE} WHERE version = ? AND terms_evidence_ref = ?)`;
  const res = await db.batch([
    db.prepare(`INSERT INTO ${TABLE} (version, seller_legal_name, terms_tj, terms_ru, reviewed_by_scholar_and_lawyer, terms_evidence_ref, seller_evidence_ref, approved_by,
        entrusted_freight_approved, payment_collection_approved, effective_at, valid_until)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COALESCE(max(version), 0) FROM ${TABLE}) = ? AND ${LIVE_OWNER_SQL}
          AND ${own("basis")} AND (? IS NULL OR ${own("seller")}) AND NOT EXISTS (SELECT 1 FROM ${TABLE} WHERE terms_evidence_ref = ?)
          AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?) ON CONFLICT DO NOTHING`)
      .bind(next, v.seller_legal_name, v.terms_tj, v.terms_ru, v.reviewed_by_scholar_and_lawyer ? 1 : 0, basis, seller, p.ref,
        v.entrusted_freight_approved ? 1 : 0, v.payment_collection_approved ? 1 : 0, at, v.valid_until, v.expected_version, p.credentialId, p.ref,
        basis, p.ref, seller, seller, p.ref, basis, key),
    journal(db, { key, actor, action: RECORD_TERMS, hash, from: v.expected_version, to: next, won, params: [next, basis] }),
    audit(db, actor, RECORD_TERMS, next),
  ]);
  if (res[0]?.meta.changes === 1) return { outcome: "saved", version: next };
  return lost(db, p, RECORD_TERMS, key, v);
}

export async function endCheckoutTerms(db: D1Database, p: Principal, key: string, raw: unknown, receipt: string | undefined): Promise<Outcome> {
  const parsed = endTermsBody.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" };
  if (!isOwner(p)) return { outcome: "forbidden" };
  const v = parsed.data;
  const { done, hash } = await begin(db, p, END_TERMS, key, v);
  if (done) return done;
  if (!receipt || !(await spend(db, p, END_TERMS, key, hash, receipt))) return { outcome: "step_up_required" };
  const at = new Date().toISOString(), actor = actorLabel(p);
  const res = await db.batch([
    db.prepare(`UPDATE ${TABLE} SET revoked_at = ? WHERE version = ? AND revoked_at IS NULL AND version = (SELECT max(version) FROM ${TABLE})
        AND ${LIVE_OWNER_SQL} AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`)
      .bind(at, v.expected_version, p.credentialId, p.ref, key),
    journal(db, { key, actor, action: END_TERMS, hash, from: v.expected_version, to: v.expected_version, step: 1,
      won: `EXISTS (SELECT 1 FROM ${TABLE} WHERE version = ? AND revoked_at = ?)`, params: [v.expected_version, at] }),
    audit(db, actor, END_TERMS, v.expected_version),
  ]);
  if (res[0]?.meta.changes === 1) return { outcome: "saved", version: v.expected_version };
  return lost(db, p, END_TERMS, key, v);
}

// `to` is the version it left behind. Ending one makes no new version, but the
// journal counts every operation as a step.
const journal = (db: D1Database, j: { key: string; actor: string; action: string; hash: string; from: number; to: number; step?: number; won: string; params: (string | number)[] }) =>
  db.prepare(`INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
    SELECT ?, ?, ?, ?, '${TABLE}', ?, ?, ? WHERE ${j.won} AND changes() = 1`).bind(j.key, j.actor, j.action, j.hash, String(j.to), j.from, j.to + (j.step ?? 0), ...j.params);
const audit = (db: D1Database, actor: string, action: string, to: number) =>
  db.prepare("INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome) SELECT ?, ?, 'checkout_terms', ?, 'applied' WHERE changes() = 1").bind(actor, action, String(to));

async function lost(db: D1Database, p: Principal, action: typeof RECORD_TERMS | typeof END_TERMS, key: string, v: { expected_version: number }): Promise<Outcome> {
  const raced = (await begin(db, p, action, key, v)).done;
  if (raced) return raced;
  const now = await db.prepare(`SELECT COALESCE(max(version), 0) AS v FROM ${TABLE}`).first<number>("v");
  return { outcome: now === v.expected_version ? "state_conflict" : "revision_conflict" };
}
