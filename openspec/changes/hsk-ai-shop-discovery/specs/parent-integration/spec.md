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

### Requirement: S14.01a Scoped parent data authority
Bridge MUST exchange only verified milestone proof/scoped identity, eligible catalog/claims and parent confirmation, necessary admin entry/alerts/aggregates and S12.04d signals. Parent owns raw learning, PRO and ranking; Shop owns commerce; LakLak external authority. No shared DB or per-lesson request.

#### Scenario: S14.01a Scoped parent data authority acceptance
- **WHEN** Shop unavailable or parent rejects claim
- **THEN** learning continues, no local entitlement grant; standalone Shop and authorized existing service remain independent.

### Requirement: Decision S14.01a
Shop MUST apply the complete approved decision [S14.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L241), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S14.01a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S14.02a Interservice authentication
Bridge MUST use verified compatible HTTPS server-held scoped directional credentials, sender/recipient/expiry/replay and account binding, rotation/revocation, durable idempotency; no client secrets or custom crypto scheme. Parent admin entry only after verified auth compatibility.

#### Scenario: S14.02a Interservice authentication acceptance
- **WHEN** Credential revoked or replayed milestone proof
- **THEN** deny affected operation, no duplicate grant or cross-account access; independent workflows continue.

### Requirement: Decision S14.02a
Shop MUST apply the complete approved decision [S14.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L243), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S14.02a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S14.03a Asynchronous sync and recovery
Bridge MUST default OFF, use bounded asynchronous versioned eligible snapshots, freshness, durable pending events and owner kill switch. Suppress stale offers, defer dependent claims/Global ID association on outage; recover idempotently and reconcile unknown/conflicts before retry.

#### Scenario: S14.03a Asynchronous sync and recovery acceptance
- **WHEN** Either system fails then recovers
- **THEN** core learning and Shop continue independently; no duplicate identity/grant/order or silent mapping overwrite.

### Requirement: Decision S14.03a
Shop MUST apply the complete approved decision [S14.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L245), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S14.03a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S14.04a Parent client parity
One parent ranking policy MUST cover iPhone PWA, Telegram Mini App, Android Play/Direct with shared account caps/dismissal/source flags; Desktop unchanged. Platform-specific destinations require actual verified rules. Reconcile current parent NXT and auth/promo/checkout/learning contracts before separate approved integration.

#### Scenario: S14.04a Parent client parity acceptance
- **WHEN** Android Play disallows affected outbound action
- **THEN** disable only unsupported action; preserve learning and cross-device cap; no parent mutation without approval/CI.

### Requirement: Decision S14.04a
Shop MUST apply the complete approved decision [S14.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L247), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S14.04a source contract acceptance
- **WHEN** the affected parent-integration behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

