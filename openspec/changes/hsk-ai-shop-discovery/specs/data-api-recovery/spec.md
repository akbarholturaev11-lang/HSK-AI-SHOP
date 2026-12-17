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

P3 MUST serialize verified issuer and Telegram bindings, preserve local commerce keys and reject stale events after unlink or deletion.

#### Scenario: ID-04 Concurrent migration
- **WHEN** two devices resolve the same proven legacy owner or present contradictory existing mappings
- **THEN** one equivalent mapping wins, conflicts expose no foreign state, retries cannot transfer orders and no learner is auto-created

#### Scenario: ID-04 Binding removal and delayed callbacks
- **WHEN** a customer completes deletion and a delayed login result, restored snapshot or old update attempts to recreate the binding
- **THEN** allow zero active bindings on the deleted customer. Reject stale writes without changing historical ownership. New explicit registration uses a new customer key.

#### Scenario: ID-04 Separate owner and delivery records
- **WHEN** a Google buyer pairs a private chat or two accounts compete for the same recipient
- **THEN** bind the permitted recipient to at most one owner under a versioned write. No new login method, buyer, duplicate order or replacement of conflicting ownership.

#### Scenario: One key across two adapters
- **WHEN** REST commits a checkpoint and an authorized MCP client retries with the same actor, job, operation key and payload after response loss
- **THEN** return the recorded result once. A changed payload conflicts, a revoked actor gets no stored data and no duplicate audit effect or dispatch is created.

#### Scenario: S13.01a Atomic database guards acceptance
- **WHEN** Concurrent purchase/cancel or reserve/stock guard rejects a write
- **THEN** no dependent ledger/event/outbox mutation; invariant and injected-failure tests prove conservation and idempotency.

### Requirement: S13.02a Versioned unified API
One Worker domain API MUST own versioned public/customer/admin/bot/agent/provider/parent/health contracts, role/ownership/field validation, limits, sanitized errors, operation identity and bounded retries. No direct agent DB access; unknown external effect reconciled; provider access verified before relying on it.

#### Scenario: S13.02a Versioned unified API acceptance
- **WHEN** Duplicate request or unavailable carrier/provider
- **THEN** one canonical mutation or safe affected-action hold; existing support/refunds independent; actual endpoint schema/negative tests required before implementation.

### Requirement: S13.02b REST and MCP authority parity
REST/OpenAPI and thin Remote MCP MUST use same domain services and revocable agent identities, field scopes, idempotency and redacted audit. No arbitrary SQL, unrestricted PII, owner-only finance, credential sharing or permission self-grant; REST fallback only if actually supported.

#### Scenario: S13.02b REST and MCP authority parity acceptance
- **WHEN** Agent calls owner payment confirmation through MCP then REST
- **THEN** both deny identically; actual transport/auth capability remains evidence gate; no separate server.

### Requirement: S13.03a Runtime and cost controls
Backend MUST cache only suitable public data, use indexed bounded D1 queries, versioned invalidation and verified source for checkout. One durable leased queue, bounded Cron/batches/backoff/reconciliation; external runner separately verified. Monitor actual headroom and propose owner-approved capacity, not arbitrary free-tier throttling.

#### Scenario: S13.03a Runtime and cost controls acceptance
- **WHEN** Hard capacity limit or stale private-cache entry
- **THEN** no shared private cache or unsupported new commitment; protect existing obligations, report measured impact, no unauthorized upgrade.

### Requirement: S13.04a Restore and external effects
Before affected access/writes/dispatch reopen after restore Shop MUST reconcile post-backup external money/purchase/refund effects and current deletion, consent and revocation. Verify D1/R2 references and authorized recovery; delete only proven unreferenced objects under retention rules.

#### Scenario: S13.04a Restore and external effects acceptance
- **WHEN** Restore predates account deletion and real refund; private object missing
- **THEN** block affected access and replay until reconciled, no resurrected permissions or duplicate refund; preserve lawful obligations.

#### Scenario: S13.04a critical boundary
- **WHEN** D1 is restored to before a real supplier transfer, deletion or credential revocation; a private R2 object is missing
- **THEN** block affected actions until reconcile real external effects and current privacy/permissions; recover/verify references; no blind replay or orphan deletion

### Requirement: S13.04a Shared account recovery
Release readiness MUST verify actual backup retention, restore method, RPO/RTO and protected access if shared Cloudflare account unavailable, including parent downloads/domain. Isolated local/CI fixtures and existing native recovery preferred; no permanent staging. Maintain protected versioned logical export/import with stable IDs, exact monetary/history/evidence/job/dedupe state and verified manifest; test representative fixtures. Keep parent and Shop separate. No dual stack now.

#### Scenario: Future separately authorized Railway migration
- **WHEN** a migration is authorized
- **THEN** the migration MUST dry-run conversion and verify data/constraints, atomic guards, access and external effects, fence source writes/dispatch, preserve one writer and active scheduler/webhook consumer, verify final delta and smoke tests before reopening; rollback after new writes requires reconciliation, not stale source restoration.

#### Scenario: S13.04a Shared account recovery acceptance
- **WHEN** D1 restore or Cloudflare account access fails
- **THEN** test supported recovery and actual limitations; no zero-loss claim or new paid infrastructure without approval.


#### Scenario: S13.04a Future cross-provider cutover
- **WHEN** a future authorized migration has pending payments, jobs or destination writes
- **THEN** verify dry-run and final delta, reconcile actual effects and privacy/revocation state, preserve single writer/dispatcher and prevent stale rollback or duplicate effects; do not reopen until acceptance
