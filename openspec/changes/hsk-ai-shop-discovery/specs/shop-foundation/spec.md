## ADDED Requirements

### Requirement: Independent authorities
Shop MUST use its own Worker/D1 and isolated resources; parent Railway/PostgreSQL and LakLak retain their respective authorities. No shared database, duplicate checkout or permanent extra staging stack.

#### Scenario: Independent authorities acceptance
- **WHEN** Shop becomes unavailable
- **THEN** parent learning and downloads remain independent and external LakLak facts are not fabricated

### Requirement: Resource isolation
Deployments MUST use only authorized Shop bindings and protect parent DNS, release objects, credentials and download URLs; verify actual provider limits and cost before provisioning.

#### Scenario: Resource isolation acceptance
- **WHEN** A deployment attempts to bind a parent release bucket
- **THEN** the change is denied and parent downloads remain unchanged

### Requirement: S02.01 Single Shop deployment
Shop MUST use independent repository, one Worker/D1 authority for website, bot and admin, external media, deterministic Cron/events and scoped secrets; isolated local/CI, no permanent staging, parent DB access or AI server. Verify provider costs, quota monitoring and tested recovery before provisioning.

#### Scenario: S02.01 Single Shop deployment acceptance
- **WHEN** An extra bot database or paid always-on runner is proposed
- **THEN** reject duplication; use shared services; no unapproved cost or resource activation.

### Requirement: Decision S02.01
Shop MUST apply the complete approved decision [S02.01](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L32), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.01 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S02.01a Protect parent resources
Shop MUST have separate named Worker, D1, R2 bindings, private evidence access and scoped credentials in existing Cloudflare account. Record read-only inventory and baseline/post-change download URL, TLS and metadata checks. Rollback affects only authorized Shop resources; parent release buckets/DNS/CORS/lifecycle unchanged.

#### Scenario: S02.01a Protect parent resources acceptance
- **WHEN** Shop deployment attempts to reuse a parent download bucket or broader access
- **THEN** deny change; verify isolated bindings, account quotas/billing and actual parent download invariants; no parent mutation.

### Requirement: Decision S02.01a
Shop MUST apply the complete approved decision [S02.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L33), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.01a source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: S02.02 External fact ownership
Shop MUST preserve external authority with minimal authorized projections, observed time, provenance, stale/unknown labels and reconciliation. LakLak owns its stock/sales/payouts; parent owns learning/entitlements; providers supply actual bank, carrier, source and social evidence. GitHub never stores runtime ledger, secrets or customer data.

#### Scenario: S02.02 External fact ownership acceptance
- **WHEN** Source becomes inaccessible or conflicts with Shop projection
- **THEN** retain verified history as stale; suppress unsupported claims/commitments; no invented external fact or duplicate authority.

### Requirement: Decision S02.02
Shop MUST apply the complete approved decision [S02.02](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L34), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.02 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S02.03 Isolated ecosystem integration
Parent bridge MUST default OFF and use bounded authenticated cached offers, not synchronous per-lesson calls or shared DB. Preserve PWA/Mini App and Android Direct/Play restrictions; desktop unchanged. Parent Admin PWA opens canonical Shop admin; Push/Inbox bridge deferred.

#### Scenario: S02.03 Isolated ecosystem integration acceptance
- **WHEN** Shop or parent fails independently
- **THEN** learning/auth/progress and standalone Shop commerce continue respectively; dependent features defer, no stale eligible claim; verify actual parent source/tests before P7.

### Requirement: Decision S02.03
Shop MUST apply the complete approved decision [S02.03](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L35), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.03 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S02.04 Stable routes and private access
Shop MUST target shop.hskai.app subject to same-account Custom Domain/TLS verification; stable product slug/redirect and QR routes, versioned /api/v1, private /orders and /admin with real auth plus noindex, no PII in public tracking links. Verify reachability and parent DNS rollback before change.

#### Scenario: S02.04 Stable routes and private access acceptance
- **WHEN** Slug changes or custom-domain verification fails
- **THEN** old product links/QR remain valid; private routes stay protected; report routing blocker rather than buy domain or change parent DNS.

### Requirement: Decision S02.04
Shop MUST apply the complete approved decision [S02.04](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L36), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.04 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S02.05 Shared technology contracts
Shop MUST use approved React/Vite, Tailwind, TypeScript/Hono, Worker/D1 and verified R2/Cron/Telegram/Zernio, Vitest/Playwright and Actions foundation. Reuse shared domain contracts and one AGENTS entry; verify dependencies/runtime before implementation, no speculative microservice or duplicate tracker.

#### Scenario: S02.05 Shared technology contracts acceptance
- **WHEN** A provider or runtime incompatibility is discovered
- **THEN** document actual blocker and reconcile minimal alternative explicitly; no unapproved replacement or provisioning.

### Requirement: Decision S02.05
Shop MUST apply the complete approved decision [S02.05](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L37), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.05 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

