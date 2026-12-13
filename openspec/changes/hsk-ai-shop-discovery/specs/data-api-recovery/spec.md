## ADDED Requirements

### Requirement: Shared domain services
D1, versioned REST/OpenAPI and lightweight Remote MCP MUST share server-side authority, scoped auth, constraints, operation identity and atomic supported state/event/outbox writes.

#### Scenario: Shared domain services acceptance
- **WHEN** A guard fails or a stale lease tries to commit
- **THEN** dependent writes cannot occur and no external effect is replayed

### Requirement: Deterministic backend
Timers, financial calculations, factual reports and notifications MUST run independently of AI through the existing job/outbox foundation.

#### Scenario: Deterministic backend acceptance
- **WHEN** All AI clients are offline
- **THEN** eligible deterministic actions continue without inventing agent work

### Requirement: Recovery and evidence
Recovery MUST reconcile actual post-backup effects, deletion/consent/revocation, D1/R2 integrity, missing and orphan objects; verify RPO/RTO and protected access against common Cloudflare failures.

#### Scenario: Recovery and evidence acceptance
- **WHEN** Restore precedes an actual bank transfer or revoked account
- **THEN** affected access/writes remain blocked until reconciled, without duplicate transfer or resurrected access

### Requirement: Decision S13.01a
Shop MUST apply the complete approved decision [S13.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L230), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.01a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S13.02a
Shop MUST apply the complete approved decision [S13.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L232), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.02a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S13.02b
Shop MUST apply the complete approved decision [S13.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L233), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.02b source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S13.03a
Shop MUST apply the complete approved decision [S13.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L235), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.03a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S13.04a
Shop MUST apply the complete approved decision [S13.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L237), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.04a critical boundary
- **WHEN** D1 is restored to before a real supplier transfer, deletion or credential revocation; a private R2 object is missing
- **THEN** block affected actions until reconcile real external effects and current privacy/permissions; recover/verify references; no blind replay or orphan deletion

