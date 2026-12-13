## ADDED Requirements

### Requirement: Verified procurement
Owner MUST purchase only authorized goods/funds; actual external purchase facts are recorded even on discrepancy, with reconciliation rather than invented permission or price change.

#### Scenario: Verified procurement acceptance
- **WHEN** Supplier price rises or an out-of-policy purchase is discovered
- **THEN** actual evidence is retained and applicable seller/agency obligations are reconciled

### Requirement: Custody and quantity
Cargo MUST retain independent item/parcel identities, actual custody, attributable billable costs and complete bundle quantities; tracking estimates cannot masquerade as real events.

#### Scenario: Custody and quantity acceptance
- **WHEN** Only some bundle components arrive
- **THEN** the complete kit is not marked received or sellable

### Requirement: Ownership and inventory
Inventory MUST distinguish own sellable, reserved, inbound, damaged and customer-owned units; no second LakLak stock authority or sale of customer-owned goods.

#### Scenario: Ownership and inventory acceptance
- **WHEN** A customer requests return or optional buyout after verified carrier acceptance
- **THEN** supplier return A is unavailable; B requires verified lawful possession/title, eligibility, owner approval and independent customer consent

### Requirement: Replenishment
Backend MUST calculate stock risk from verified sales/availability; owner spending and capacity guards remain, optional first shipment strategy is not mandatory.

#### Scenario: Replenishment acceptance
- **WHEN** Sales or inventory inputs are unknown
- **THEN** the recommendation is qualified or unavailable rather than an invented purchase

### Requirement: Decision S09.01a
Shop MUST apply the complete approved decision [S09.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L169), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): do not lock Shop to one marketplace; Pinduoduo, 1688, Taobao and other eligible suppliers are candidate sources, not confirmed integrations.

Source acceptance (verbatim): multiple eligible sources without duplicated catalog authority, exact verified procurement inputs, changed-listing handling, owner-only financial action, manual fallback, traceable purchase evidence and no unsupported automation.

#### Scenario: S09.01a source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S09.02a
Shop MUST apply the complete approved decision [S09.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L171), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): valid Salam formation or effective Custom authority with applicable sufficient owner-verified funds creates or updates one durable procurement task; background source check is independent for the applicable order/item intent, accessible in authorized admin and through minimal owner notification.

Source acceptance (verbatim): verified funds plus valid contract/authority and verified exact source creates one actionable task; exact supplier/variant/quantity and link; actual purchase reference/cost/evidence; changed-price revalidation; accurate ledger and notification; safe duplicate, ambiguous, cancellation and partial purchase handling.

#### Scenario: S09.02a source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S09.02b
Shop MUST apply the complete approved decision [S09.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L172), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): before valid Salam formation, verify sufficiently supported exact specification/quantity, actual sourcing and credible ability to deliver, FX, freight and attributable costs, fixed delivered total, definite agreed place and deadline, and applicable budget/reserve/capacity under S01.03/S01.04/S08.05a.

Source acceptance (verbatim): unsupported quote not payable, verified new quote and explicit consent, late/partial/overpayment protected, fixed delivered price with increased/decreased cost and negative margin, alternate source without changing agreed specification, actual failure/delay buyer remedies, agency fee/actual expense/unused-funds reconciliation, no double receipt/purchase or unauthorized spend.

#### Scenario: S09.02b critical boundary
- **WHEN** Actual supplier or freight cost rises after valid Salam formation or Custom scope is exceeded
- **THEN** do not reprice or auto-cancel Salam; lawful seller fulfillment/remedies persist; Custom requires renewed authorization/funding for extra expense

### Requirement: Decision S09.03a
Shop MUST apply the complete approved decision [S09.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L174), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): consolidate compatible supplier orders into cargo lots where practical, maintain independent order/item/parcel identities and verified custody/intake evidence, actual dimensions/weight or explicitly estimated values, carrier charges and attributable allocation by billable weight/volume without double counting.

Source acceptance (verbatim): consolidated shipment with independent orders, allocated charges reconcile, real codes, transparent simulated progress distinct from verified status, missing/late/partial/lost/damaged handling, verified warehouse and pickup/delivery completion.

#### Scenario: S09.03a critical boundary
- **WHEN** An order selects an unsupported air route, carrier arrival is unverified, or actual cargo cost changes
- **THEN** only supported route/deadline and fixed eligible total may form Salam; estimates never create real tracking events; actual mandatory freight is seller expense

### Requirement: Decision S09.03b
Shop MUST apply the complete approved decision [S09.03b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L175), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): consolidate multiple compatible orders into one cargo batch under S09.03a; the normal initial workflow associates each order with one batch.

Source acceptance (verbatim): multiple orders in a batch, simple ordinary order association, truthful manually recorded partial arrival and resolution without duplicated cost, lost evidence or premature completion.

#### Scenario: S09.03b source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S09.04a
Shop MUST apply the complete approved decision [S09.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L177), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): maintain independently identifiable stock by actual location, channel, canonical SKU/variant and lot; distinguish verified sellable stock, reserved, inbound, sold/handed over, returned pending inspection, damaged/non-sellable, lost and other evidenced movements.

Source acceptance (verbatim): independent variant balances, inbound excluded from sellable, reserved not deducted twice, return/damage/partial receipt correct, no negative/duplicate movements, source freshness visible, alerts and auditable corrections.

#### Scenario: S09.04a critical boundary
- **WHEN** Custom goods have been accepted by cargo; customer requests supplier return A or optional Shop buyout B
- **THEN** A is unavailable for affected accepted units; B is separate voluntary purchase only after lawful title/qabd, supported economics/route/budget, exact owner approval and independent customer consent; refusal preserves customer title; no customer-owned resale

### Requirement: Decision S09.04b
Shop MUST apply the complete approved decision [S09.04b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L178), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): update Shop-controlled stock automatically from verified receipts, sales and other already approved inventory movements where reliable data is available, or through the existing authorized admin workflow when automated evidence access is unavailable or a correction is necessary.

Source acceptance (verbatim): verified automatic movement and authorized manual correction update the same balance without duplicate counting; stale/unknown LakLak data stays truthful; existing inbound/reserved/kit distinctions are preserved.

#### Scenario: S09.04b critical boundary
- **WHEN** An automatic stock event and manual correction refer to the same actual movement
- **THEN** one reconciled movement affects the proper authority and lot; no negative or duplicate stock

### Requirement: Decision S09.05a
Shop MUST apply the complete approved decision [S09.05a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L180), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): canonical NXT-018 replenishment calculation.

Source acceptance (verbatim): baseline formula verified, independent SKUs, incoming/reservation correctness, late/partial shipment risk, zero/missing demand, MOQ/budget exceptions, slow-stock alert and owner-only purchases.

#### Scenario: S09.05a source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S09.05b
Shop MUST apply the complete approved decision [S09.05b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L181), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): Optional adjustable launch guidance, not mandatory procurement, launch acceptance, inventory, budgeting, assortment or scheduling constraints.

Source acceptance (verbatim): scenarios editable/optional, no hardcoded 60/30/10 or assortment/date/travel gates, zero/unknown demand distinguished, actual approval required before purchase.

#### Scenario: S09.05b source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

