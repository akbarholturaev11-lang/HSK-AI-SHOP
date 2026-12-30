-- Tasks 18.3, 18.4, 18.5 (P7 Shop-side QR Reward Campaigns, Per-Unit Pro QR Claims,
-- and Achievement Milestone LakLak Coupons; PLAN L715-717, L740; spec qr-and-rewards
-- S10.02a, S10.03a, S10.04a, S10.05a).
--
-- Strictly gated OFF by default behind release flag `p7.rewards` (`false` in production).
-- Independently switchable without affecting P3 customer sign-in or standalone commerce.
-- Enforces atomic capacity/budget bounds, opaque random per-unit code digests (no raw
-- codes stored), distinct UNKNOWN_PENDING_RECONCILE reconciliation state, and one
-- milestone coupon grant per account & milestone.

CREATE TABLE reward_campaigns (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rcmp_*' AND length(id) BETWEEN 10 AND 64),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  campaign_kind TEXT NOT NULL CHECK (campaign_kind IN ('per_unit_pro_qr', 'milestone_laklak_coupon')),
  title_tj TEXT NOT NULL CHECK (length(trim(title_tj)) BETWEEN 2 AND 160),
  title_ru TEXT NOT NULL CHECK (length(trim(title_ru)) BETWEEN 2 AND 160),
  benefit_summary_tj TEXT NOT NULL CHECK (length(trim(benefit_summary_tj)) BETWEEN 2 AND 300),
  benefit_summary_ru TEXT NOT NULL CHECK (length(trim(benefit_summary_ru)) BETWEEN 2 AND 300),
  benefit_type TEXT NOT NULL CHECK (benefit_type IN ('pro_days', 'pro_discount_pct', 'laklak_coupon')),
  benefit_value INTEGER NOT NULL CHECK (benefit_value > 0),
  milestone_code TEXT CHECK (milestone_code IS NULL OR length(trim(milestone_code)) BETWEEN 2 AND 64),
  eligibility_rule TEXT NOT NULL CHECK (eligibility_rule IN ('new_or_free', 'all_verified_accounts', 'milestone_verified')),
  max_grants INTEGER NOT NULL CHECK (max_grants > 0),
  granted_count INTEGER NOT NULL DEFAULT 0 CHECK (granted_count >= 0 AND granted_count <= max_grants),
  reserved_count INTEGER NOT NULL DEFAULT 0 CHECK (reserved_count >= 0 AND reserved_count + granted_count <= max_grants),
  budget_tjs_minor INTEGER NOT NULL CHECK (budget_tjs_minor > 0),
  unit_cost_tjs_minor INTEGER NOT NULL CHECK (unit_cost_tjs_minor > 0),
  spent_tjs_minor INTEGER NOT NULL DEFAULT 0 CHECK (spent_tjs_minor >= 0 AND spent_tjs_minor <= budget_tjs_minor),
  valid_from TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')),
  evidence_ref TEXT NOT NULL CHECK (length(trim(evidence_ref)) BETWEEN 3 AND 160),
  owner_approval_ref TEXT CHECK (owner_approval_ref IS NULL OR length(trim(owner_approval_ref)) BETWEEN 3 AND 160),
  no_chance_or_gambling INTEGER NOT NULL DEFAULT 1 CHECK (no_chance_or_gambling = 1),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (valid_from < valid_until),
  CHECK (
    (campaign_kind = 'per_unit_pro_qr' AND benefit_type IN ('pro_days', 'pro_discount_pct'))
    OR (campaign_kind = 'milestone_laklak_coupon' AND benefit_type = 'laklak_coupon' AND milestone_code IS NOT NULL)
  )
);

CREATE INDEX idx_reward_campaigns_state_kind
  ON reward_campaigns (state, campaign_kind, valid_until);

CREATE TRIGGER trg_reward_campaigns_no_delete
BEFORE DELETE ON reward_campaigns
BEGIN
  SELECT RAISE(ABORT, 'reward_campaigns cannot be deleted');
END;

-- Task 18.4: Opaque random per-unit PRO QR claim codes (digested with SHA-256).
-- Scanning NEVER consumes or mutates state; only authenticated idempotent claims
-- reserve and wait for verified parent authority confirmation.
CREATE TABLE per_unit_claim_codes (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'pqc_*' AND length(id) BETWEEN 10 AND 64),
  campaign_id TEXT NOT NULL REFERENCES reward_campaigns (id),
  code_digest TEXT NOT NULL UNIQUE CHECK (length(code_digest) = 64),
  code_hint TEXT NOT NULL CHECK (length(code_hint) BETWEEN 2 AND 12),
  product_id TEXT REFERENCES products (id),
  stock_lot_id TEXT CHECK (stock_lot_id IS NULL OR length(stock_lot_id) BETWEEN 1 AND 64),
  state TEXT NOT NULL DEFAULT 'ISSUED' CHECK (
    state IN ('ISSUED', 'RESERVED', 'CLAIMED', 'UNKNOWN_PENDING_RECONCILE', 'EXPIRED', 'REVOKED')
  ),
  claimed_by_customer_id TEXT CHECK (claimed_by_customer_id IS NULL OR length(claimed_by_customer_id) BETWEEN 4 AND 128),
  parent_account_tier TEXT CHECK (parent_account_tier IS NULL OR parent_account_tier IN ('new', 'free', 'trial', 'pro')),
  parent_grant_ref TEXT CHECK (parent_grant_ref IS NULL OR length(parent_grant_ref) BETWEEN 3 AND 160),
  claim_idempotency_key TEXT UNIQUE CHECK (claim_idempotency_key IS NULL OR length(claim_idempotency_key) BETWEEN 8 AND 160),
  reserved_at TEXT,
  claimed_at TEXT,
  expires_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (state <> 'CLAIMED' OR (claimed_by_customer_id IS NOT NULL AND parent_grant_ref IS NOT NULL AND claimed_at IS NOT NULL))
);

CREATE INDEX idx_per_unit_claim_campaign_state
  ON per_unit_claim_codes (campaign_id, state);

CREATE INDEX idx_per_unit_claim_customer
  ON per_unit_claim_codes (claimed_by_customer_id)
  WHERE claimed_by_customer_id IS NOT NULL;

CREATE TRIGGER trg_per_unit_claim_codes_no_delete
BEFORE DELETE ON per_unit_claim_codes
BEGIN
  SELECT RAISE(ABORT, 'per_unit_claim_codes cannot be deleted');
END;

-- Task 18.5: Owner-managed verified LakLak coupon pool for milestone rewards.
CREATE TABLE milestone_coupon_pool (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'mcp_*' AND length(id) BETWEEN 10 AND 64),
  campaign_id TEXT NOT NULL REFERENCES reward_campaigns (id),
  coupon_code TEXT NOT NULL UNIQUE CHECK (length(trim(coupon_code)) BETWEEN 4 AND 80),
  evidence_ref TEXT NOT NULL CHECK (length(trim(evidence_ref)) BETWEEN 3 AND 160),
  state TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (state IN ('AVAILABLE', 'ASSIGNED', 'REVOKED', 'EXPIRED')),
  assigned_grant_id TEXT CHECK (assigned_grant_id IS NULL OR length(assigned_grant_id) BETWEEN 10 AND 64),
  valid_until TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_milestone_coupon_pool_campaign_state
  ON milestone_coupon_pool (campaign_id, state, valid_until);

CREATE TRIGGER trg_milestone_coupon_pool_no_delete
BEFORE DELETE ON milestone_coupon_pool
BEGIN
  SELECT RAISE(ABORT, 'milestone_coupon_pool cannot be deleted');
END;

-- Task 18.5: Verified milestone coupon grants — strictly ONE grant per (campaign, customer, milestone).
-- Copy/view actions never mark redemption; redeemed_verified_at is written only from actual evidence.
CREATE TABLE milestone_coupon_grants (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'mcg_*' AND length(id) BETWEEN 10 AND 64),
  campaign_id TEXT NOT NULL REFERENCES reward_campaigns (id),
  customer_id TEXT NOT NULL CHECK (length(customer_id) BETWEEN 4 AND 128),
  milestone_code TEXT NOT NULL CHECK (length(trim(milestone_code)) BETWEEN 2 AND 64),
  parent_milestone_proof_ref TEXT NOT NULL CHECK (length(trim(parent_milestone_proof_ref)) BETWEEN 3 AND 160),
  coupon_pool_id TEXT NOT NULL UNIQUE REFERENCES milestone_coupon_pool (id),
  state TEXT NOT NULL DEFAULT 'GRANTED' CHECK (state IN ('GRANTED', 'UNKNOWN_PENDING_RECONCILE', 'REDEEMED_VERIFIED')),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 160),
  granted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  redeemed_verified_at TEXT,
  UNIQUE (campaign_id, customer_id, milestone_code)
);

CREATE INDEX idx_milestone_coupon_grants_customer
  ON milestone_coupon_grants (customer_id, granted_at DESC);

CREATE TRIGGER trg_milestone_coupon_grants_no_delete
BEFORE DELETE ON milestone_coupon_grants
BEGIN
  SELECT RAISE(ABORT, 'milestone_coupon_grants cannot be deleted');
END;
