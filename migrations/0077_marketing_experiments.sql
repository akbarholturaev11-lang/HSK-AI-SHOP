-- Step 16.8. Evidence-led marketing iteration & phased growth experiments
-- (PLAN L279-296; spec quality-and-release S17.03d, S17.03i).
--
-- Reuses existing reporting/analytics tables (no new dashboard or scheduler).
-- Strictly excludes standalone free lead magnets, B2B education outreach, and
-- automatic spend (`auto_spend_applied = 0`).

CREATE TABLE marketing_experiments (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'exp_*' AND length(id) BETWEEN 10 AND 64),
  experiment_kind TEXT NOT NULL CHECK (
    experiment_kind IN (
      'approved_copy_revision',
      'relevant_kit_offer',
      'approved_pro_bonus',
      'learning_first_recommendation',
      'repeat_referral_check'
    )
  ),
  material_id TEXT NOT NULL REFERENCES marketing_materials (id),
  baseline_revision INTEGER NOT NULL CHECK (baseline_revision >= 1),
  variant_revision INTEGER NOT NULL CHECK (variant_revision > baseline_revision),
  hypothesis TEXT NOT NULL CHECK (length(hypothesis) BETWEEN 10 AND 500),
  baseline_start TEXT NOT NULL,
  baseline_end TEXT NOT NULL,
  variant_start TEXT NOT NULL,
  variant_end TEXT NOT NULL,
  bounded_cost_tjs_minor INTEGER NOT NULL DEFAULT 0 CHECK (bounded_cost_tjs_minor >= 0),
  owner_approval_ref TEXT CHECK (owner_approval_ref IS NULL OR length(owner_approval_ref) <= 128),
  auto_spend_applied INTEGER NOT NULL DEFAULT 0 CHECK (auto_spend_applied = 0),
  outcome_status TEXT NOT NULL DEFAULT 'unknown_insufficient_evidence' CHECK (
    outcome_status IN ('retain', 'revise', 'revert', 'unknown_insufficient_evidence')
  ),
  actual_outcome_json TEXT NOT NULL CHECK (json_valid(actual_outcome_json)),
  limitations_note TEXT NOT NULL CHECK (length(limitations_note) BETWEEN 5 AND 500),
  next_adjustment TEXT NOT NULL CHECK (length(next_adjustment) BETWEEN 5 AND 500),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  evaluated_at TEXT NOT NULL
);

CREATE INDEX marketing_experiments_material_idx
  ON marketing_experiments (material_id, evaluated_at DESC);
