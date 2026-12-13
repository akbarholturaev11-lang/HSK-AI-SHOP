## ADDED Requirements

### Requirement: Shared customer channels
Browser, Mini App and transactional Telegram bot MUST share one backend and customer/order authority, with verified initData, secure session handoff and authenticated webhooks.

#### Scenario: Shared customer channels acceptance
- **WHEN** A forged or replayed webhook or initData arrives
- **THEN** the request is denied without account or order mutation

### Requirement: Canonical notification
Each notification MUST use one logical event with channel-specific delivery evidence and consent; retries MUST NOT resend confirmed channels.

#### Scenario: Canonical notification acceptance
- **WHEN** Telegram delivery fails while the in-app notice succeeds
- **THEN** the in-app notice remains visible and only eligible unresolved delivery is retried

### Requirement: Decision S05.01a
Shop MUST apply the complete approved decision [S05.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L87), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.01a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S05.02a
Shop MUST apply the complete approved decision [S05.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L89), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.02a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S05.03a
Shop MUST apply the complete approved decision [S05.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L91), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.03a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S05.03b
Shop MUST apply the complete approved decision [S05.03b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L92), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.03b source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S05.04a
Shop MUST apply the complete approved decision [S05.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L94), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.04a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

