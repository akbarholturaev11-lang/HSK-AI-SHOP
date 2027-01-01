// A06.5 Manual merchant-account certification on the exact, already stored
// receiving method. No bank API, secret, real fund transfer or quote charge.
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { payloadHash } from "../auth/operator";
import { isOwner } from "../auth/owner-guard";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { loadEvidence } from "../evidence/store";
import { prefixedHexId } from "../lib/ids";
import { runUpdate, storedResult } from "../operations";
import { customCheckoutPolicyEligible } from "../quotes/checkout-authority";
import { CHECKOUT_POLICY_RELEASE } from "../quotes/checkout-policy-release";
import { quarantinedSql } from "../recovery/gates";
import type { ReceivingMethodRow } from "./instructions";

const activate = "receiving.activate_method";
const deactivate = "receiving.deactivate_method";
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1);
const opening = { state: z.literal("active"), expected_revision: revision, policy_version: revision,
  authorization_valid_until: z.string().datetime(), checked_exact_bank_and_account: z.literal(true) };
// The owner may open an account without a paper from the bank (owner, 2027-01-01).
// Then the record holds none, and nobody says that the bank allowed it.
const bodySchema = z.union([
  z.object({ ...opening, bank_authorization_ref: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/), approved_for_commercial_receipts: z.literal(true) }).strict(),
  z.object({ ...opening, bank_authorization_ref: z.null(), approved_for_commercial_receipts: z.literal(false) }).strict(),
  z.object({ state: z.literal("inactive"), expected_revision: revision }).strict(),
]);
const output = z.object({ version: revision, revision, active: z.boolean() }).strict();

// Reused by future instruction issuance. Legacy verified flags alone are not
// enough for the protected new checkout. Historical instruction reading and
// bank reconciliation retain their original snapshots and do not use this gate.
export const eligibleReviewedReceivingMethod = `EXISTS (SELECT 1 FROM receiving_method_approvals approval
  WHERE approval.receiving_method_id = r.id AND approval.version = r.version AND approval.policy_version = policy.version
    AND julianday(approval.valid_until) > julianday('now')
    -- Preserve pre-0105 bank documentary proof as an eligibility condition.
    AND (${CHECKOUT_POLICY_RELEASE.bankDocumentOptional ? "1" : "approval.bank_authorization_ref IS NOT NULL"})
    AND (approval.bank_authorization_ref IS NULL OR EXISTS (SELECT 1 FROM evidence_objects ev WHERE ev.id = approval.bank_authorization_ref
      AND ev.kind = 'supplier_document' AND ev.owner_kind = 'owner' AND ev.owner_ref = approval.verified_by AND NOT ${quarantinedSql("evidence", "ev.id")})))`;

export async function readReceivingPolicy(db: D1Database) {
  return db.prepare(`SELECT policy.version, policy.seller_legal_name, policy.valid_until FROM custom_checkout_policy_versions policy
    WHERE ${customCheckoutPolicyEligible}`).first<{ version: number; seller_legal_name: string; valid_until: string }>();
}

export async function changeReviewedReceivingMethod(
  db: D1Database, p: Principal, id: string, key: string, raw: unknown, receipt: string | undefined,
) {
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome:"invalid_request" } as const;
  if (!isOwner(p)) return { outcome:"forbidden" } as const;
  const v = parsed.data;
  const action = v.state === "active" ? activate : deactivate;
  const allowed = authorize(p, { action, resource: { type: "payment" }, operationKey: key, expectedRevision: v.expected_revision });
  if (!allowed.allow) return { outcome:allowed.code } as const;
  if (v.state === "active" && !receipt) return { outcome:"step_up_required" } as const;
  const method = await db.prepare(`SELECT * FROM receiving_methods WHERE id = ?`).bind(id).first<ReceivingMethodRow>();
  if (!method) return { outcome:"not_found" } as const;
  const hash = await payloadHash(action,id,v);
  // A same-body retry can succeed even after the account revision changed;
  // use the recorded durable response without re-consuming the native sheet.
  const old = await db.prepare(`SELECT actor, action, payload_hash, resource_id, resource_type, expected_revision, result
    FROM operation_journal WHERE operation_key = ?`).bind(key).first<{ actor: string; action: string; payload_hash: string;
    resource_id: string; resource_type: string; expected_revision: number; result: string | null }>();
  if (old) {
    if (old.actor !== actorLabel(p) || old.action !== action || old.payload_hash !== hash || old.resource_id !== id ||
        old.resource_type !== "receiving_methods" || old.expected_revision !== v.expected_revision) return { outcome:"operation_key_reused" } as const;
    if (!old.result) return { outcome:"state_conflict" } as const;
    return { outcome:"saved", method: output.parse(JSON.parse(old.result)) } as const;
  }
  // This release does not activate the separate bank-paper exemption.
  if (!CHECKOUT_POLICY_RELEASE.bankDocumentOptional && v.state === "active" && v.bank_authorization_ref === null) return { outcome:"state_conflict" } as const;
  if (method.revision !== v.expected_revision) return { outcome:"revision_conflict" } as const;
  if ((v.state === "active" && method.active === 1) || (v.state === "inactive" && method.active !== 1)) return { outcome:"state_conflict" } as const;
  if (v.state === "active") {
    const evidence = v.bank_authorization_ref === null ? null : await loadEvidence(db, v.bank_authorization_ref);
    const policy = await readReceivingPolicy(db);
    const expiry = Date.parse(v.authorization_valid_until);
    // Only the already approved seller is supported by this manual lane. A
    // verified PSP collecting for third parties needs its own agreed contract.
    if ((v.bank_authorization_ref !== null && (evidence?.kind !== "supplier_document" || evidence.owner_kind !== "owner" || evidence.owner_ref !== p.ref)) ||
        !policy || policy.version !== v.policy_version || method.recipient_name.trim() !== policy.seller_legal_name.trim() ||
        !Number.isFinite(expiry) || expiry <= Date.now() || expiry > Date.parse(policy.valid_until)) return { outcome:"state_conflict" } as const;
  }
  const next = method.version + 1;
  const active = v.state === "active" ? 1 : 0;
  const updated = new Date().toISOString();
  const versionFields = { bank_name:method.bank_name, bank_logo_ref:method.bank_logo_ref, recipient_name:method.recipient_name,
    account_or_card:method.account_or_card, qr_evidence_ref:method.qr_evidence_ref, active,
    verified: active === 1 ? 1 : method.verified, version:next, actor_ref:p.ref };
  const saved = { version: next, revision: method.revision+1, active:active === 1 };
  const written = await runUpdate(db, {
    table:"receiving_methods",id, expectedRevision: v.expected_revision, credentialId:p.credentialId,
    operation:{ key,actor:actorLabel(p),action,payloadHash:hash }, resourceType:"payment", result:saved,
    ...(v.state === "active" && receipt ? { stepUpReceiptId:receipt, ...(v.bank_authorization_ref === null ? {} : {
      requireExisting:[{table:"evidence_objects",where:[{column:"id",op:"=",value:v.bank_authorization_ref},{column:"owner_kind",op:"=",value:"owner"},
        {column:"owner_ref",op:"=",value:p.ref},{column:"kind",op:"=",value:"supplier_document"}]}],
      requireAbsent:[{table:"recovery_quarantine",where:[{column:"ref_type",op:"=",value:"evidence"},
        {column:"ref_id",op:"=",value:v.bank_authorization_ref},{column:"state",op:"=",value:"OPEN"}]}] }),
    } : {}),
    set:{ active, verified:versionFields.verified, version:next, actor_ref:p.ref, updated_at:updated },
    conditions:[{column:"active",op:"=",value:method.active},{column:"version",op:"=",value:method.version}],
    rows:[{ table:"receiving_method_versions",values:{id:prefixedHexId("rmv"),receiving_method_id:id,...versionFields} },
      ...(v.state === "active" ? [{ table:"receiving_method_approvals",values:{ id:prefixedHexId("rma"),receiving_method_id:id,version:next,
        policy_version:v.policy_version, bank_authorization_ref:v.bank_authorization_ref, verified_by:p.ref, valid_until:v.authorization_valid_until } }] : [])],
    audit:{active,version:next},
  }).catch((err: unknown) => {
    if (err instanceof Error && (err.message.includes("receiving_approval_exact_gate") || err.message.includes("receiving_method_approvals.bank_authorization_ref"))) {
      return { outcome: "activation_blocked" } as const;
    }
    throw err;
  });
  if (written.outcome === "activation_blocked") return { outcome: "state_conflict" } as const;
  if (written.outcome === "applied" || written.outcome === "replayed") {
    const state = storedResult(written,(value) => output.parse(value));
    return state ? { outcome:"saved", method:state } as const : { outcome:"state_conflict" } as const;
  }
  return { outcome:written.outcome } as const;
}
