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

Source focus (verbatim): follow S07.03 supported quote, customer consent, reserved capacity, verified actual funds and valid Salam formation or effective Custom authority before owner purchase; pre-formation revisions only, post-formation seller exposure/agency authorization handled under S09.02b -> owner purchases exact supplier goods -> verified carrier acceptance for actual affected units at China cargo warehouse -> confirmed dispatch toward Tajikistan with real tracking data -> verified arrival at Tajik cargo warehouse -> confirm release/ready for collection -> customer chooses self-pickup at that cargo warehouse OR requests verified cargo-company-operated local delivery where available under S07.01e–g -> verified handover/receipt -> completion and financial reporting.

#### Scenario: S07.01a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01b
Shop MUST apply the complete approved decision [S07.01b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L125), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): the Tajik cargo warehouse employee hands the parcel directly to the customer for self-pickup; no separate Shop employee or Shop-owned warehouse is required for this scenario.

#### Scenario: S07.01b source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01c
Shop MUST apply the complete approved decision [S07.01c](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L126), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): customer provides the recipient telephone number to the cargo warehouse employee; in some cases the recipient name is also required; some carriers instead or additionally issue a special carrier-issued QR code (owner clarification, 2026-12-11).

#### Scenario: S07.01c source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01d
Shop MUST apply the complete approved decision [S07.01d](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L127), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): both cargo warehouse self-pickup and local delivery use one authoritative Shop order completion workflow.

#### Scenario: S07.01d critical boundary
- **WHEN** A warehouse arrival is verified but customer handover has not occurred
- **THEN** arrival and readiness do not equal receipt; completion requires actual authorized evidence

### Requirement: Decision S07.01e
Shop MUST apply the complete approved decision [S07.01e](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L128), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): Shop offers local delivery from the Tajik cargo warehouse only when the selected cargo company itself provides a verified delivery service for the customer's destination and parcel.

#### Scenario: S07.01e source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01f
Shop MUST apply the complete approved decision [S07.01f](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L129), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): when carrier-operated delivery is verified and selected per S07.01e, show the actual verified delivery fee in TJS and clear localized instructions in the shared website and Telegram bot that the customer pays that amount directly to the cargo company's delivery driver/taxi when receiving the parcel.

#### Scenario: S07.01f critical boundary
- **WHEN** A Salam buyer collects from the agreed warehouse or separately chooses last-mile delivery
- **THEN** there is no extra mandatory pickup/international freight charge; any verified optional carrier delivery fee is separately accepted and paid to the carrier on receipt

### Requirement: Decision S07.01g
Shop MUST apply the complete approved decision [S07.01g](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L130), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): the customer requests delivery in the shared Shop website/Telegram flow; the request appears in the existing Orders/Batches admin workflow.

#### Scenario: S07.01g source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01h
Shop MUST apply the complete approved decision [S07.01h](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L131), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): one canonical Shop order has separately maintained payment, supplier procurement and logistics/fulfillment states, each driven by its own authorized verified evidence and valid transitions.

#### Scenario: S07.01h source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.01i
Shop MUST apply the complete approved decision [S07.01i](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L132), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): when collection/handover confirmation is due (verified ready-for-collection for pickup, or applicable actual delivery milestone for carrier delivery) and neither verified carrier handover nor authenticated customer receipt exists, send one deduplicated customer reminder after 24 hours using the existing S05.03 mechanism.

Source acceptance (verbatim): one reminder at 24h if eligible, outstanding case visible at 72h, no reminder after verified receipt, no fabricated completion or duplicate notification.

#### Scenario: S07.01i critical boundary
- **WHEN** 24 hours and then 72 hours pass after eligible receipt-confirmation conditions without actual handover
- **THEN** send the one applicable reminder then admin attention; never complete from elapsed time alone; suppress after actual receipt

### Requirement: Decision S07.02a
Shop MUST apply the complete approved decision [S07.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L134), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): require verified account ownership for private order actions; preserve one durable purchase intent and stable order reference across duplicate taps, concurrent requests, retries, connection loss and website/Telegram handoff; enforce server-side atomic uniqueness/idempotency and reconcile ambiguous outcomes before new submission or payment.

#### Scenario: S07.02a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S07.02b
Shop MUST apply the complete approved decision [S07.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L135), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): model one canonical order header and related order-item records in separate relational tables (conceptual names orders and order_items), with stable ownership, order and item identities.

Source acceptance (verbatim): initial one-line positive-quantity order and correct total, immutable accepted item terms despite catalog edits, valid foreign-key ownership, no orphan items or duplicate purchase intent, future one-to-many schema extension without rewriting historical ownership; no initial cart/multi-line customer workflow.

#### Scenario: S07.02b source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S07.02c
Shop MUST apply the complete approved decision [S07.02c](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L136), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): preserve an auditable history of material changes to canonical order and item records, quote revisions, payment/procurement/fulfillment transitions, recipient/fulfillment amendments and exceptions using the existing shared audit/event mechanisms, not a parallel complex history system.

Source acceptance (verbatim): trace who/when/what/why for material changes and corrections, preserve accepted history across catalog edits, distinguish independently evidenced lifecycle transitions, no duplicate material event for identical retry, no unauthorized sensitive access.

#### Scenario: S07.02c source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S07.02d
Shop MUST apply the complete approved decision [S07.02d](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L137), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): owner-confirmed 2026-12-13 A09: default validity of an issued direct China quote is 24 hours from issuance, configurable by the authorized owner in existing admin settings.

Source acceptance (verbatim): default 24-hour validity, owner configuration and default ON toggle, ON eligible renewal on expiry, OFF expiry/explicit resume, expired quote retained, eligible unchanged quote reissued without duplicate order, material change requires acceptance, no usable basis held, supported pre-contract quote renews, pending/received funds protected, and REST/MCP/website/bot share the same domain rules. quote validity/renewal applies to nonbinding offers before valid contract formation; no stale-evidence payment bypass, repricing of concluded Salam or expiry of concluded obligations.

#### Scenario: S07.02d critical boundary
- **WHEN** The 24-hour issued quote expires with renewal OFF, then the customer returns; alternatively renewal ON encounters uncertain funds
- **THEN** OFF waits for explicit resume or owner refresh; ON only schedules eligible deduplicated renewal; actual or uncertain funds and binding terms are protected

### Requirement: Decision S07.02e
Shop MUST apply the complete approved decision [S07.02e](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L138), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accepting a direct China quote does not start a new timer; use the remaining validity of that issued quote (24 hours by default, owner-configurable under S07.02d) for the unpaid payment instructions.

Source acceptance (verbatim): accepting near expiry does not reset deadline; unpaid expired quote follows ON/OFF policy, same order resumes; changed price requires customer acceptance; pending/received/late funds remain reconcilable and no duplicate payment or procurement occurs.

#### Scenario: S07.02e critical boundary
- **WHEN** A customer accepts a quote just before expiry and later sends funds
- **THEN** acceptance does not reset expiry; actual late or uncertain receipt is recorded and reconciled, not silently discarded or treated as automatic contract formation

### Requirement: Decision S07.03a
Shop MUST apply the complete approved decision [S07.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L140), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): Backend handles deterministic order/payment/receipt/notification/reconciliation/report operations per S08.02; owner or authorized agent prepares verified source/quote/procurement/logistics evidence per S06.07a, including exact supplier link/SKU/quantity.

Source acceptance (verbatim): clear owner actionable tasks, verified payment before procurement, purchase receipt evidence, genuine tracking code fallback, shared order state, automatic eligible follow-up, safe exceptional escalation and no duplicate spend.

#### Scenario: S07.03a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S07.04a
Shop MUST apply the complete approved decision [S07.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L142), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): use manual entry and verification of LakLak listing URL, actual price, sellable availability and necessary aggregate sales/settlement evidence in existing Shop admin workflows at launch; automatic LakLak API synchronization is deferred, not a launch dependency.

#### Scenario: S07.04a source contract acceptance
- **WHEN** the affected orders-and-quotes behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

