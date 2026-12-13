## ADDED Requirements

### Requirement: Stable order lifecycle
Order payment, procurement, logistics and customer summary MUST remain independently evidenced. One durable intent survives retries, quote revisions and channel handoff.

#### Scenario: Stable order lifecycle acceptance
- **WHEN** A customer submits the same order concurrently
- **THEN** one canonical intent survives with no duplicated reservation or payment

### Requirement: Quote expiry
Direct China quotes MUST use the issued deadline (24h default, configurable), same-order eligible renewal ON/OFF, no acceptance reset and no resurrection of closed or paid obligations.

#### Scenario: Quote expiry acceptance
- **WHEN** An unpaid quote expires while payment is uncertain
- **THEN** funds/reservation evidence is preserved and no automatic renewal or new commitment occurs

### Requirement: Carrier handover
Actual affected units MUST use verified carrier custody, one pickup/delivery intent, separate optional delivery fee and genuine handover evidence; reminders MUST NOT mark receipt. The carrier-direct optional last-mile fee is distinct from mandatory seller-paid Salam freight.

#### Scenario: Carrier handover acceptance
- **WHEN** Delivery request outcome is unknown or receipt reminder fires
- **THEN** no competing dispatch or fabricated handover occurs

### Requirement: External LakLak evidence
LakLak stock, sales and settlement MUST remain external authoritative facts, with verified manual projections and actual zero distinguished from unknown.

#### Scenario: External LakLak evidence acceptance
- **WHEN** LakLak sales evidence becomes stale
- **THEN** unsupported stock or profit is not shown as verified

### Requirement: Decision S07.01a
Shop MUST apply the complete approved decision [S07.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L124), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01b
Shop MUST apply the complete approved decision [S07.01b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L125), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01b source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01c
Shop MUST apply the complete approved decision [S07.01c](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L126), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01c source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01d
Shop MUST apply the complete approved decision [S07.01d](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L127), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01d critical boundary
- **WHEN** A warehouse arrival is verified but customer handover has not occurred
- **THEN** arrival and readiness do not equal receipt; completion requires actual authorized evidence

### Requirement: Decision S07.01e
Shop MUST apply the complete approved decision [S07.01e](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L128), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01e source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01f
Shop MUST apply the complete approved decision [S07.01f](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L129), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01f critical boundary
- **WHEN** A Salam buyer collects from the agreed warehouse or separately chooses last-mile delivery
- **THEN** there is no extra mandatory pickup/international freight charge; any verified optional carrier delivery fee is separately accepted and paid to the carrier on receipt

### Requirement: Decision S07.01g
Shop MUST apply the complete approved decision [S07.01g](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L130), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01g source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01h
Shop MUST apply the complete approved decision [S07.01h](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L131), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01h source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: S07.01i Receipt and storage notices
From applicable verified pickup/delivery milestone without genuine handover, backend MUST send one 24h reminder and surface existing admin attention at 72h. Notify actual paid-storage start once if still uncollected; combine coincident notices where possible, suppress received units.

#### Scenario: S07.01i Receipt and storage notices acceptance
- **WHEN** Paid period ends but customer has not replied
- **THEN** no timed completion, automatic charge/disposition or new retrieval workflow; actual material issue goes to existing admin exception.

### Requirement: Decision S07.01i
Shop MUST apply the complete approved decision [S07.01i](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L132), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.01i critical boundary
- **WHEN** 24 hours and then 72 hours pass after eligible receipt-confirmation conditions without actual handover
- **THEN** send the one applicable reminder then admin attention; never complete from elapsed time alone; suppress after actual receipt

### Requirement: Decision S07.02a
Shop MUST apply the complete approved decision [S07.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L134), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.02a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.02b
Shop MUST apply the complete approved decision [S07.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L135), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.02b source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S07.02c
Shop MUST apply the complete approved decision [S07.02c](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L136), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.02c source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S07.02d Expiry renewal controls
Quote lifetime MUST default to 24h from issuance, prospectively owner-configurable; existing issued expiry immutable. Owner toggle defaults ON, controls only eligible unpaid direct-China quote expiry renewals, not catalog monitoring, formed contracts or payment reconciliation.

#### Scenario: S07.02d Expiry renewal controls acceptance
- **WHEN** Owner turns renewal OFF while automatic source job is queued
- **THEN** stop avoidable source work and publication after current-state check; preserve evidence and reconcile in-flight effects; explicit resume/manual refresh still available.

### Requirement: S07.02d Same-order reissue
Renewal MUST keep stable order/intent history, use sufficient verified evidence first, dedupe per expired revision, require explicit material-term acceptance before new payable instructions, recheck current toggle/ownership/revision/payment/contract at claim and commit.

#### Scenario: S07.02d Same-order reissue acceptance
- **WHEN** ON receives expired unpaid quote with usable unchanged evidence; another quote has uncertain funds
- **THEN** first may reissue without redundant agent call; second remains protected for reconciliation, not auto-renewed.

### Requirement: Decision S07.02d
Shop MUST apply the complete approved decision [S07.02d](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L137), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.02d critical boundary
- **WHEN** The 24-hour issued quote expires with renewal OFF, then the customer returns; alternatively renewal ON encounters uncertain funds
- **THEN** OFF waits for explicit resume or owner refresh; ON only schedules eligible deduplicated renewal; actual or uncertain funds and binding terms are protected

### Requirement: S07.02e One unpaid deadline
Quote acceptance MUST NOT reset its issued deadline. After expiry follow ON/OFF policy, retain old receiving and quote revisions; never demand a second payment while actual or uncertain funds remain. Quote window is not a deferred Salam capital term.

#### Scenario: S07.02e One unpaid deadline acceptance
- **WHEN** Customer accepts at 23h and payment evidence arrives after 24h
- **THEN** same intent preserves and reconciles actual receipt, no automatic formation, duplicate demand or concluded-contract expiry.

### Requirement: Decision S07.02e
Shop MUST apply the complete approved decision [S07.02e](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L138), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.02e critical boundary
- **WHEN** A customer accepts a quote just before expiry and later sends funds
- **THEN** acceptance does not reset expiry; actual late or uncertain receipt is recorded and reconciled, not silently discarded or treated as automatic contract formation

### Requirement: Decision S07.03a
Shop MUST apply the complete approved decision [S07.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L140), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.03a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: Decision S07.04a
Shop MUST apply the complete approved decision [S07.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L142), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S07.04a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

