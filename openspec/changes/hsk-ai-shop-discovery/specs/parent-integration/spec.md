## ADDED Requirements

### Requirement: Bounded bridge
P7 MUST use separate authority and minimum authenticated, replay-safe data exchange; no raw learner data, shared database or per-lesson network dependency. Default OFF until accepted.

#### Scenario: Bounded bridge acceptance
- **WHEN** Either service or integration is unavailable
- **THEN** the other remains independently operational without fabricated eligibility

### Requirement: Platform compatibility
Parent integration MUST preserve approved Android/PWA/Mini App parity, desktop unchanged, and exclude Shop-only identity from learning cohorts.

#### Scenario: Platform compatibility acceptance
- **WHEN** A Shop customer obtains a Global ID without learning enrollment
- **THEN** learner registration and conversion denominators are unchanged

### Requirement: Decision S14.01a
Shop MUST apply the complete approved decision [S14.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L241), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): retain independent HSK AI Railway/PostgreSQL and Shop Cloudflare/D1 systems.

Source acceptance (verbatim): scoped exchange of only required metadata/proofs, parent-only learning evidence, independent ownership, optional China channel policy enforced, secure single admin entry, no cross-DB dependency and tested outage isolation.

#### Scenario: S14.01a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S14.02a
Shop MUST apply the complete approved decision [S14.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L243), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): reuse existing verified authentication/security mechanisms where compatible; no standalone authorization server or extra permanent infrastructure.

Source acceptance (verbatim): scoped authenticated access only, no client secret exposure, safe replay/idempotency, revocation and rotation, account isolation and no new auth infrastructure.

#### Scenario: S14.02a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S14.03a
Shop MUST apply the complete approved decision [S14.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L245), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): use existing Shop and parent backend mechanisms for bounded asynchronous synchronization, versioned eligible catalog snapshots, freshness checks, durable pending events and reconciliation; no separate synchronization server or permanent infrastructure.

Source acceptance (verbatim): independent outage scenarios in both directions, stale offer suppression, safe pending claims/rewards, recovery without duplicates, verified owner control, no extra server and no per-lesson synchronous dependency.

#### Scenario: S14.03a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S14.04a
Shop MUST apply the complete approved decision [S14.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L247), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): use a single canonical parent recommendation algorithm and backend policy for iPhone PWA, Telegram Mini App shared path, Android Play and Android Direct; Desktop remains unchanged.

Source acceptance (verbatim): consistent cross-device recommendation policy and frequency caps, safe per-platform gating, existing learning and account features preserved, Desktop unchanged, isolated outage and rollback, actual mobile-device/platform verification before launch.

#### Scenario: S14.04a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

