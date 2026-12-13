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

Source focus (verbatim): Cloudflare D1 is the canonical Shop operational database; parent HSK AI retains independent Railway/PostgreSQL authority and integrates through bounded authenticated APIs only.

Source acceptance (verbatim): one authoritative database per domain, no duplicate orders/events, correct currency and rounding, auditable mutations, independent outage behavior, backup/restore and integrity tests.

#### Scenario: S13.01a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S13.02a
Shop MUST apply the complete approved decision [S13.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L232), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): website and Telegram Mini App share the canonical frontend and Shop backend; bot, admin and authorized agents use the same Cloudflare Worker domain services and bounded APIs, proposed first-party base shop.hskai.app/api/v1 per S02.04.

Source acceptance (verbatim): one canonical backend and domain rules, scoped agent access, secure data isolation, duplicate prevention, independent failure handling and verified endpoint contracts/tests.

#### Scenario: S13.02a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S13.02b
Shop MUST apply the complete approved decision [S13.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L233), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): one canonical versioned Shop REST API with documented machine-readable OpenAPI contracts and one thin standards-compatible remote MCP adapter (proposed first-party /mcp endpoint, final path/transport/version/auth contract OPEN).

#### Scenario: S13.02b source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S13.03a
Shop MUST apply the complete approved decision [S13.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L235), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): serve optimized static assets and public catalog/media through appropriate Cloudflare caching, with bounded pagination, indexed D1 queries, versioned cache keys, source freshness and explicit invalidation; never cache private customer, admin, payment or entitlement responses in shared public cache.

Source acceptance (verbatim): bounded query/asset loads, safe public-only cache, supported pre-contract quote without false stock claims, deduplicated jobs and retries, measured quota alerts, preservation of useful functions and safe handling of actual hard constraints, owner-controlled spend, and critical workflow isolation.

#### Scenario: S13.03a source contract acceptance
- **WHEN** the affected data-api-recovery behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S13.04a
Shop MUST apply the complete approved decision [S13.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L237), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): local development and isolated test fixtures -> mandatory GitHub CI/S1 pass -> main -> Cloudflare release under existing release authorization.

Source acceptance (verbatim): no permanent extra environment, test/production isolation, CI before main, known-good release and verified data recovery, no unauthorized paid resources.

#### Scenario: S13.04a critical boundary
- **WHEN** D1 is restored to before a real supplier transfer, deletion or credential revocation; a private R2 object is missing
- **THEN** block affected actions until reconcile real external effects and current privacy/permissions; recover/verify references; no blind replay or orphan deletion

