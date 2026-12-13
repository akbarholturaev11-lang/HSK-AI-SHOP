## ADDED Requirements

### Requirement: Independent sales contracts
Shop MUST distinguish ordinary LakLak sales, fixed delivered-price catalog Salam and authorized Custom agency, with lawful goods, actual authority and funds; no customer-owned resale, interest or disguised seller cost. Eligible Salam requires full capital at valid formation, sufficiently specified goods, definite delivery deadline/place and reviewed electronic timing; ordinary LakLak sales require lawful ownership/qabd.

#### Scenario: Independent sales contracts acceptance
- **WHEN** A customer selects a supported China or external LakLak offer
- **THEN** the applicable contract, price, liability and fulfillment path are distinct and unsupported commitments are blocked

### Requirement: Regional eligibility
Shop MUST display TJS prices in Tajik/Russian, support public browsing and restrict actual delivery to supported Tajikistan addresses; parent account is not required.

#### Scenario: Regional eligibility acceptance
- **WHEN** A visitor browses outside Tajikistan
- **THEN** browsing is available but an unsupported delivery address cannot form an order

### Requirement: Accepted terms
Concluded Salam price and delivery term MUST remain binding; actual freight overrun is seller exposure; Custom expenses require authorized sufficient principal funds and agreed fee.

#### Scenario: Accepted terms acceptance
- **WHEN** Actual supplier or freight cost rises after valid formation
- **THEN** seller cannot surcharge Salam; Custom changes require renewed authorization and funding

### Requirement: Decision S01.01
Shop MUST apply the complete approved decision [S01.01](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L24), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): initial market Tajikistan; audience Chinese-language learners, both HSK AI learners and external customers; Tajik primary language and Russian secondary; customer prices in TJS.

Source acceptance (verbatim): TJ delivery accepted subject to actual coverage, non-TJ delivery not accepted, foreign-IP buyer may order for eligible TJ address, both locales render, prices TJS, guest/non-HSK buyer can purchase with required contact/order verification.

#### Scenario: S01.01 source contract acceptance
- **WHEN** the affected business-scope behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S01.02
Shop MUST apply the complete approved decision [S01.02](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L25), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): initial public retail catalog limited to goods related to learning Chinese or facilitating study; custom-order service has the explicit broader exception in S03.02a; four initial categories: Writing (practice notebooks, pens, LCD writing tablets), Memorization (flashcards, sticky tabs, markers), Books (HSK 2.0/3.0 and supplementary learning guides), and Sets (study bundles).

Source acceptance (verbatim): all four categories available in approved catalog design, admin can add categories within scoped permissions, multi-category/tag filtering works without duplicate SKU, invalid/out-of-scope/unsupported products cannot be published, optional launch assortment decisions respected without hardcoded book exclusions per S09.05b.

#### Scenario: S01.02 source contract acceptance
- **WHEN** the affected business-scope behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S01.03
Shop MUST apply the complete approved decision [S01.03](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L26), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): one canonical product/SKU catalog with two independent sales-channel offers (LakLak in-stock and China preorder).

Source acceptance (verbatim): same product with both offers, separate price/availability, independent stockout, unknown availability, LakLak external checkout only, shared website/Telegram preorder ID, parent feed excludes preorder while its flag is OFF and excludes stale/unverified offers of either channel, no duplicate SKU/order.

#### Scenario: S01.03 critical boundary
- **WHEN** A catalog quote is accepted but the bank receipt is incomplete, uncertain or outside reviewed formation timing
- **THEN** no valid Salam is asserted or supplier purchase authorized; actual funds remain reconciled and protected; full capital, definite terms and scholar-reviewed formation are required

### Requirement: Decision S01.04
Shop MUST apply the complete approved decision [S01.04](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L27), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): initial configurable target contribution margin 30%, minimum 20% after unit-level costs and applicable selling fees.

Source acceptance (verbatim): verified current FX, complete cost components, fee and rounding math, below-floor and missing-input handling, source price distinction, immutable accepted history, pre-contract quote revision and fixed post-contract price. 30%/20% are initial policy defaults, adjustable after actual sales evidence.

#### Scenario: S01.04 critical boundary
- **WHEN** Supplier, FX or mandatory freight cost changes after a binding Salam or a Custom principal pre-funds a lower actual purchase cost
- **THEN** Salam price is unchanged and seller bears its exposure; Custom unused funds are returned, higher authorized expenses require consent and sufficient funding, and the agreed fee milestone is verified purchase

### Requirement: Decision S01.05
Shop MUST apply the complete approved decision [S01.05](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L28), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): LakLak purchases use LakLak payment, delivery and return process, subject to applicable mandatory consumer rights.

Source acceptance (verbatim): before-purchase cancellation, after-purchase change of mind, genuine defect/wrong item, loss, failed sourcing, delayed delivery, mandatory-rights override, prior disclosure, recorded consent, actual purchase evidence, and refund reconciliation.

#### Scenario: S01.05 critical boundary
- **WHEN** An agreed delivery deadline is missed, goods are lost, or the customer requests cancellation after purchase
- **THEN** the actual contract, statutory rights and verified custody determine lawful waiting, cancellation, full Salam capital repayment on valid rescission or agency reconciliation; no automatic forfeiture

### Requirement: Decision S01.06
Shop MUST apply the complete approved decision [S01.06](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L29), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): initial operating model separates owner, external authorized agent and deterministic system.

Source acceptance (verbatim): documented owner/agent/system responsibility matrix; order and notification workflow continues while external agent chat is closed; deterministic computations are reproducible; permission boundaries prevent unauthorized payment confirmation and procurement; monitoring failures surfaced; no duplicate jobs or orders.

#### Scenario: S01.06 source contract acceptance
- **WHEN** the affected business-scope behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

