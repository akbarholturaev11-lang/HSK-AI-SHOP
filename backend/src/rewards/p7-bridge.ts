// Tasks 18.4 & 18.5 (S10.02a–S10.05a, S14.01a–S14.04a):
// Two-way cryptographic P7 rewards bridge between HSK AI Shop and HSK AI:
//   - Shop → HSK AI (`premium_qr_claim`): signs a short-lived EdDSA
//     `hskai-p7+jwt` carrying `jti = code.id` (never the raw printed QR code)
//     without consuming the code; HSK AI remains the sole Pro offer authority.
//   - HSK AI → Shop (`learner_milestone_proof`): verifies a parent-signed EdDSA
//     `hskai-p7+jwt` with `SHOP_P7_PARENT_PUBLIC_KEY` and binds `claims.sub` to
//     the authenticated customer's active `hsk_ai_issuer` identity before
//     granting a LakLak coupon from the verified pool.
import { digestToken } from "../auth/credentials";
import type { P7RewardsBridgeSettings } from "../env";
import { signParentToken } from "../parent/snapshot";
import type { RewardCampaignRow } from "./campaigns";
import type { ParentMilestoneVerifier } from "./milestone";
import type { PerUnitCodeRow } from "./unit";

export const P7_TOKEN_TYPE = "hskai-p7+jwt";
export const P7_PURPOSE_PREMIUM_QR = "premium_qr_claim";
export const P7_PURPOSE_MILESTONE = "learner_milestone_proof";
export const P7_MAX_TOKEN_CHARS = 16_384;
export const P7_LEEWAY_SECONDS = 60;
export const P7_HANDOFF_TTL_SECONDS = 600;

const SEGMENT_RE = /^[A-Za-z0-9_-]+$/;
const JTI_RE = /^[A-Za-z0-9_-]{16,128}$/;
const SUBJECT_RE = /^[A-Za-z0-9:._-]{1,128}$/;
const MILESTONE_RE = /^[a-z0-9:_-]{2,64}$/;

function decodeBase64Url(segment: string): Uint8Array | null {
  if (!SEGMENT_RE.test(segment)) return null;
  try {
    const pad = "===".slice((segment.length + 3) % 4);
    const bin = atob(segment.replace(/-/g, "+").replace(/_/g, "/") + pad);
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
}

function parseJsonObject(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export type PremiumQrHandoffResult =
  | {
      readonly outcome: "ready";
      readonly handoffToken: string;
      readonly parentClaimUrl: string;
      readonly codeId: string;
      readonly expiresAt: string;
      readonly benefit: {
        readonly titleTj: string;
        readonly titleRu: string;
        readonly summaryTj: string;
        readonly summaryRu: string;
        readonly benefitType: RewardCampaignRow["benefit_type"];
        readonly benefitValue: number;
        readonly expiresAt: string;
      };
    }
  | {
      readonly outcome:
        | "not_found"
        | "already_claimed"
        | "pending_reconcile"
        | "expired"
        | "revoked"
        | "campaign_paused"
        | "parent_unavailable";
    };

/**
 * Prepares a short-lived signed `premium_qr_claim` handoff token for HSK AI.
 * Never consumes or reserves the code in D1: HSK AI enforces atomic single-use
 * claim per `jti` (`code.id`) only after authenticating the learner.
 */
export async function issuePremiumQrClaimHandoff(
  db: D1Database,
  bridge: P7RewardsBridgeSettings | null,
  shopOrigin: string,
  rawCode: string,
  now = new Date(),
): Promise<PremiumQrHandoffResult> {
  if (bridge === null) return { outcome: "parent_unavailable" };
  const normalized = rawCode.trim().toUpperCase();
  if (normalized.length < 8 || normalized.length > 64) return { outcome: "not_found" };

  const digest = await digestToken(`unit-claim:${normalized}`);
  const row = await db
    .prepare(
      `SELECT u.id, u.state, u.expires_at,
              c.campaign_kind, c.state AS campaign_state, c.valid_from, c.valid_until,
              c.title_tj, c.title_ru, c.benefit_summary_tj, c.benefit_summary_ru,
              c.benefit_type, c.benefit_value
       FROM per_unit_claim_codes u
       JOIN reward_campaigns c ON c.id = u.campaign_id
       WHERE u.code_digest = ?
       LIMIT 1`,
    )
    .bind(digest)
    .first<{
      id: string;
      state: PerUnitCodeRow["state"];
      expires_at: string;
      campaign_kind: RewardCampaignRow["campaign_kind"];
      campaign_state: RewardCampaignRow["state"];
      valid_from: string;
      valid_until: string;
      title_tj: string;
      title_ru: string;
      benefit_summary_tj: string;
      benefit_summary_ru: string;
      benefit_type: RewardCampaignRow["benefit_type"];
      benefit_value: number;
    }>();

  if (!row || row.campaign_kind !== "per_unit_pro_qr") return { outcome: "not_found" };
  if (!JTI_RE.test(row.id)) return { outcome: "not_found" };
  if (row.state === "CLAIMED") return { outcome: "already_claimed" };
  if (row.state === "RESERVED" || row.state === "UNKNOWN_PENDING_RECONCILE") {
    return { outcome: "pending_reconcile" };
  }
  if (row.state === "REVOKED") return { outcome: "revoked" };

  const nowIso = now.toISOString();
  if (row.state === "EXPIRED" || nowIso > row.expires_at || nowIso > row.valid_until) {
    return { outcome: "expired" };
  }
  if (row.campaign_state !== "ACTIVE" || nowIso < row.valid_from) {
    return { outcome: "campaign_paused" };
  }

  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + P7_HANDOFF_TTL_SECONDS;
  const handoffToken = await signParentToken(bridge.signingKey, {
    iss: shopOrigin,
    aud: bridge.parentOrigin,
    purpose: P7_PURPOSE_PREMIUM_QR,
    jti: row.id,
    iat,
    exp,
  });

  return {
    outcome: "ready",
    handoffToken,
    // Fragment (#qr=...) keeps the signed token out of server/proxy access logs and Referer headers.
    parentClaimUrl: `${bridge.parentOrigin}/shop-rewards#qr=${handoffToken}`,
    codeId: row.id,
    expiresAt: new Date(exp * 1000).toISOString(),
    benefit: {
      titleTj: row.title_tj,
      titleRu: row.title_ru,
      summaryTj: row.benefit_summary_tj,
      summaryRu: row.benefit_summary_ru,
      benefitType: row.benefit_type,
      benefitValue: row.benefit_value,
      expiresAt: row.expires_at,
    },
  };
}

export interface VerifiedMilestoneClaims {
  readonly sub: string;
  readonly milestone: string;
  readonly jti: string;
  readonly iat: number;
  readonly exp: number;
}

export type VerifyMilestoneProofTokenResult =
  | { readonly ok: true; readonly claims: VerifiedMilestoneClaims }
  | { readonly ok: false; readonly reason: "invalid" | "expired" };

/** Verifies a parent-signed `learner_milestone_proof` EdDSA JWS without any DB I/O. */
export async function verifyParentMilestoneProofToken(
  token: string,
  bridge: P7RewardsBridgeSettings,
  shopOrigin: string,
  now = new Date(),
): Promise<VerifyMilestoneProofTokenResult> {
  if (typeof token !== "string" || token.length === 0 || token.length > P7_MAX_TOKEN_CHARS) {
    return { ok: false, reason: "invalid" };
  }
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "invalid" };
  const [h, p, s] = parts as [string, string, string];
  const headerBytes = decodeBase64Url(h);
  const payloadBytes = decodeBase64Url(p);
  const signature = decodeBase64Url(s);
  if (headerBytes === null || payloadBytes === null || signature === null || signature.length !== 64) {
    return { ok: false, reason: "invalid" };
  }
  const header = parseJsonObject(headerBytes);
  if (header === null || header.alg !== "EdDSA" || header.typ !== P7_TOKEN_TYPE) {
    return { ok: false, reason: "invalid" };
  }

  let verified: boolean;
  try {
    const key = await crypto.subtle.importKey("raw", bridge.parentPublicKey, { name: "Ed25519" }, false, ["verify"]);
    verified = await crypto.subtle.verify({ name: "Ed25519" }, key, signature, new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!verified) return { ok: false, reason: "invalid" };

  const claims = parseJsonObject(payloadBytes);
  if (claims === null) return { ok: false, reason: "invalid" };
  const { iss, aud, purpose, sub, milestone, jti, iat, exp } = claims;
  if (iss !== bridge.parentOrigin || aud !== shopOrigin || purpose !== P7_PURPOSE_MILESTONE) {
    return { ok: false, reason: "invalid" };
  }
  if (
    typeof sub !== "string" || !SUBJECT_RE.test(sub) ||
    typeof milestone !== "string" || !MILESTONE_RE.test(milestone) ||
    typeof jti !== "string" || !JTI_RE.test(jti) ||
    !Number.isSafeInteger(iat) || !Number.isSafeInteger(exp)
  ) {
    return { ok: false, reason: "invalid" };
  }

  const nowS = Math.floor(now.getTime() / 1000);
  const issued = iat as number;
  const expires = exp as number;
  if (issued > nowS + P7_LEEWAY_SECONDS || expires <= issued) {
    return { ok: false, reason: "invalid" };
  }
  if (expires + P7_LEEWAY_SECONDS <= nowS) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, claims: { sub, milestone, jti, iat: issued, exp: expires } };
}

export type VerifyCustomerMilestoneResult =
  | { readonly ok: true; readonly milestone: string; readonly proofRef: string; readonly subject: string }
  | { readonly ok: false; readonly reason: "parent_unavailable" | "invalid" | "expired" | "subject_mismatch" | "milestone_mismatch" };

/**
 * Verifies both the parent EdDSA signature AND that `claims.sub` matches the
 * authenticated Shop customer's active `hsk_ai_issuer` identity row.
 */
export async function verifyCustomerMilestoneProof(
  db: D1Database,
  bridge: P7RewardsBridgeSettings | null,
  shopOrigin: string,
  customerId: string,
  proofToken: string,
  options?: { expectedMilestone?: string; now?: Date },
): Promise<VerifyCustomerMilestoneResult> {
  if (bridge === null) return { ok: false, reason: "parent_unavailable" };
  const verified = await verifyParentMilestoneProofToken(proofToken, bridge, shopOrigin, options?.now);
  if (!verified.ok) return verified;

  if (options?.expectedMilestone && verified.claims.milestone !== options.expectedMilestone) {
    return { ok: false, reason: "milestone_mismatch" };
  }

  const identity = await db
    .prepare(
      `SELECT id FROM customer_identities
       WHERE customer_id = ? AND kind = 'hsk_ai_issuer' AND subject = ? AND status = 'active'
       LIMIT 1`,
    )
    .bind(customerId, verified.claims.sub)
    .first<{ id: string }>();

  if (!identity) return { ok: false, reason: "subject_mismatch" };
  return {
    ok: true,
    milestone: verified.claims.milestone,
    proofRef: verified.claims.jti,
    subject: verified.claims.sub,
  };
}

/** Adapts a verified parent milestone proof into `ParentMilestoneVerifier` for `claimMilestoneCoupon`. */
export function createSignedMilestoneVerifier(
  db: D1Database,
  bridge: P7RewardsBridgeSettings,
  shopOrigin: string,
  proofToken: string,
  now?: Date,
): ParentMilestoneVerifier {
  return {
    async verifyMilestone({ customerId, milestoneCode }) {
      const checked = await verifyCustomerMilestoneProof(db, bridge, shopOrigin, customerId, proofToken, {
        expectedMilestone: milestoneCode,
        ...(now ? { now } : {}),
      });
      if (checked.ok) return { verified: true, proofRef: checked.proofRef };
      return {
        verified: false,
        reason: checked.reason === "parent_unavailable" ? "unknown_suspended" : "not_achieved",
      };
    },
  };
}
