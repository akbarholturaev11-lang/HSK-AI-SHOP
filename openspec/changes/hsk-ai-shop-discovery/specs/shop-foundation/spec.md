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

### Requirement: S02.01a Protect parent resources
Shop MUST use distinct Worker/D1/R2 names, private evidence and scoped credentials within existing account. Restrict broader deployment privileges where resource scope unsupported; verify actual bindings, quotas, billing, read-only inventory and baseline/post-change parent downloads/TLS/metadata. Rollback only Shop.

#### Scenario: S02.01a Protect parent resources acceptance
- **WHEN** Shop deployment attempts to reuse a parent download bucket or broader access
- **THEN** deny change; verify isolated bindings, account quotas/billing and actual parent download invariants; no parent mutation.

#### Scenario: S02.01a Protect parent resources cross-stage boundary
- **WHEN** Deployment privilege can reach parent resources even with separate bindings
- **THEN** verify and restrict actual privilege and deployment configuration; no parent bucket/DNS/CORS/lifecycle changes; report residual shared-account risk.

### Requirement: S02.02 External fact ownership
Shop MUST preserve external authority with minimal authorized projections, observed time, provenance, stale/unknown labels and reconciliation. LakLak owns its stock/sales/payouts; parent owns learning/entitlements; providers supply actual bank, carrier, source and social evidence. GitHub never stores runtime ledger, secrets or customer data.

#### Scenario: S02.02 External fact ownership acceptance
- **WHEN** Source becomes inaccessible or conflicts with Shop projection
- **THEN** retain verified history as stale; suppress unsupported claims/commitments; no invented external fact or duplicate authority.

### Requirement: S02.03 Isolated ecosystem integration
Parent bridge MUST default OFF and use bounded authenticated cached offers, not synchronous per-lesson calls or shared DB. Preserve PWA/Mini App and Android Direct/Play restrictions; desktop unchanged. Parent Admin PWA opens canonical Shop admin; Push/Inbox bridge deferred.

#### Scenario: S02.03 Isolated ecosystem integration acceptance
- **WHEN** Shop or parent fails independently
- **THEN** unaffected learning, progress and Shop operations continue. During issuer outages keep public browsing, valid independent Shop proof and recovery. New issuer-only access waits. Defer dependent claims. Recheck parent source in P3 and independently for P7.

### Requirement: S02.04 Stable routes and private access
Shop MUST target shop.hskai.app subject to same-account Custom Domain/TLS verification; stable product slug/redirect and QR routes, versioned /api/v1, private /orders and /admin with real auth plus noindex, no PII in public tracking links. Verify reachability and parent DNS rollback before change.

#### Scenario: S02.04 Stable routes and private access acceptance
- **WHEN** Slug changes or custom-domain verification fails
- **THEN** old product links/QR remain valid; private routes stay protected; report routing blocker rather than buy domain or change parent DNS.

### Requirement: S02.05 Shared technology contracts
Shop MUST use approved React/Vite, Tailwind, TypeScript/Hono, Worker/D1 and verified R2/Cron/Telegram/Zernio, Vitest/Playwright and Actions foundation. Reuse domain contracts and one AGENTS entry. Verify runtime and dependencies. No speculative microservice or duplicate tracker. Keep domain rules, authorization, API and job contracts independent of runtime and SQL dialect with minimal database/transaction, storage, scheduler and runtime/config boundaries; D1 atomic invariants remain mandatory.

#### Scenario: Storage and runtime portability
- **WHEN** building the current D1 implementation
- **THEN** preserve stable routes and IDs, permit future verified R2 access from Railway and test provider-neutral domain contracts against D1 fixtures. No second backend, PostgreSQL adapter, dual writes or Railway provisioning now.

#### Scenario: S02.05 Shared technology contracts acceptance
- **WHEN** A provider or runtime incompatibility is discovered
- **THEN** document actual blocker and reconcile minimal alternative explicitly; no unapproved replacement or provisioning.


#### Scenario: S02.05 Future provider portability
- **WHEN** implementing the initial Shop domain or adding a provider-specific operation
- **THEN** keep provider calls inside minimal adapters, verify actual D1 invariants and unchanged public contracts, without implementing a second runtime or database
