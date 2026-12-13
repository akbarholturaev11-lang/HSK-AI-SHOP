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

### Requirement: Decision S02.01
Shop MUST apply the complete approved decision [S02.01](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L32), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.01 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S02.01a
Shop MUST apply the complete approved decision [S02.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L33), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.01a source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S02.02
Shop MUST apply the complete approved decision [S02.02](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L34), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.02 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S02.03
Shop MUST apply the complete approved decision [S02.03](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L35), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.03 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S02.04
Shop MUST apply the complete approved decision [S02.04](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L36), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.04 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S02.05
Shop MUST apply the complete approved decision [S02.05](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L37), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S02.05 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

