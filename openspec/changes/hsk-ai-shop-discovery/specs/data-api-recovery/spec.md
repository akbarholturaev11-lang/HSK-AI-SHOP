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

### Requirement: S13.01a Atomic database guards
D1 MUST use exact monetary units, stable IDs, constraints and guarded atomic state/ledger/outbox writes. Zero-row conditional update must not permit dependent writes; external calls remain outside SQL transactions. Physical schema and supported atomicity need actual tests.

#### Scenario: S13.01a Atomic database guards acceptance
- **WHEN** Concurrent purchase/cancel or reserve/stock guard rejects a write
- **THEN** no dependent ledger/event/outbox mutation; invariant and injected-failure tests prove conservation and idempotency.

### Requirement: Decision S13.01a
Shop MUST apply the complete approved decision [S13.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L230), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.01a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S13.02a Versioned unified API
One Worker domain API MUST own versioned public/customer/admin/bot/agent/provider/parent/health contracts, role/ownership/field validation, limits, sanitized errors, operation identity and bounded retries. No direct agent DB access; unknown external effect reconciled; provider access verified before relying on it.

#### Scenario: S13.02a Versioned unified API acceptance
- **WHEN** Duplicate request or unavailable carrier/provider
- **THEN** one canonical mutation or safe affected-action hold; existing support/refunds independent; actual endpoint schema/negative tests required before implementation.

### Requirement: Decision S13.02a
Shop MUST apply the complete approved decision [S13.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L232), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.02a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S13.02b REST and MCP authority parity
REST/OpenAPI and thin Remote MCP MUST use same domain services and revocable agent identities, field scopes, idempotency and redacted audit. No arbitrary SQL, unrestricted PII, owner-only finance, credential sharing or permission self-grant; REST fallback only if actually supported.

#### Scenario: S13.02b REST and MCP authority parity acceptance
- **WHEN** Agent calls owner payment confirmation through MCP then REST
- **THEN** both deny identically; actual transport/auth capability remains evidence gate; no separate server.

### Requirement: Decision S13.02b
Shop MUST apply the complete approved decision [S13.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L233), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.02b source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: S13.03a Runtime and cost controls
Backend MUST cache only suitable public data, use indexed bounded D1 queries, versioned invalidation and verified source for checkout. One durable leased queue, bounded Cron/batches/backoff/reconciliation; external runner separately verified. Monitor actual headroom and propose owner-approved capacity, not arbitrary free-tier throttling.

#### Scenario: S13.03a Runtime and cost controls acceptance
- **WHEN** Hard capacity limit or stale private-cache entry
- **THEN** no shared private cache or unsupported new commitment; protect existing obligations, report measured impact, no unauthorized upgrade.

### Requirement: Decision S13.03a
Shop MUST apply the complete approved decision [S13.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L235), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.03a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S13.04a Restore and external effects
Before affected access/writes/dispatch reopen after restore Shop MUST reconcile post-backup external money/purchase/refund effects and current deletion, consent and revocation. Verify D1/R2 references and authorized recovery; delete only proven unreferenced objects under retention rules.

#### Scenario: S13.04a Restore and external effects acceptance
- **WHEN** Restore predates account deletion and real refund; private object missing
- **THEN** block affected access and replay until reconciled, no resurrected permissions or duplicate refund; preserve lawful obligations.

### Requirement: S13.04a Shared account recovery
Release readiness MUST verify actual backup retention, restore method, RPO/RTO and protected access if shared Cloudflare account unavailable, including parent downloads/domain. Isolated local/CI fixtures and existing native recovery preferred; no permanent staging.

#### Scenario: S13.04a Shared account recovery acceptance
- **WHEN** D1 restore or Cloudflare account access fails
- **THEN** test supported recovery and actual limitations; no zero-loss claim or new paid infrastructure without approval.

### Requirement: Decision S13.04a
Shop MUST apply the complete approved decision [S13.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L237), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S13.04a critical boundary
- **WHEN** D1 is restored to before a real supplier transfer, deletion or credential revocation; a private R2 object is missing
- **THEN** block affected actions until reconcile real external effects and current privacy/permissions; recover/verify references; no blind replay or orphan deletion

