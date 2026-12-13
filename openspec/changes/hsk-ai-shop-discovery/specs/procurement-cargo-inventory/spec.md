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

### Requirement: S09.01a Multi-source assisted buying
Procurement MUST use permitted manual-assisted verified supplier access, exact SKU/qty/current cost/quality/rights, canonical multi-source mapping and owner-only spending. No required marketplace API, anti-bot bypass or silent substitution.

#### Scenario: S09.01a Multi-source assisted buying acceptance
- **WHEN** Primary listing changes or disappears
- **THEN** revalidate exact alternative, preserve binding Salam price or obtain Custom authority; record real supplier order ID/receipt.

### Requirement: Decision S09.01a
Shop MUST apply the complete approved decision [S09.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L169), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.01a source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S09.02a Procurement and actual facts
Owner-only procurement MUST retain exact variant/quantity, supplier source, valid authority/funds, approved ceiling and cargo instructions; record actual order ID/cost/currency/quantity/time/evidence. Unknown purchase outcome reconciles before retry; actual discrepancies stay factual.

#### Scenario: S09.02a Procurement and actual facts acceptance
- **WHEN** Supplier confirmation arrives after timeout or cancellation race
- **THEN** no blind retry or fabricated success; reconcile actual purchase and lawful cancellation/settlement through existing domain rules.

### Requirement: Decision S09.02a
Shop MUST apply the complete approved decision [S09.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L171), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.02a source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S09.02b Precontract versus binding exposure
Before valid Salam formation Shop MUST verify exact goods, credible supply/delivery, fixed price/deadline/place and capacity; reissue material changes with consent. After formation seller bears actual cost changes including negative margin; seek exact compliant alternatives.

#### Scenario: S09.02b Precontract versus binding exposure acceptance
- **WHEN** Supplier price exceeds minimum-margin basis after valid formation
- **THEN** no compulsory surcharge or auto-cancel; owner resolves seller obligation and buyer remedy; Custom extra scope requires new authorization/funds.

### Requirement: Decision S09.02b
Shop MUST apply the complete approved decision [S09.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L172), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.02b critical boundary
- **WHEN** Actual supplier or freight cost rises after valid Salam formation or Custom scope is exceeded
- **THEN** do not reprice or auto-cancel Salam; lawful seller fulfillment/remedies persist; Custom requires renewed authorization/funding for extra expense

### Requirement: S09.03a Carrier and locality configuration
Existing Cargo/Carriers registry MUST support versioned provider/service ordinary or air, tariffs/billing/coverage/warehouses/ETA/restrictions, priority and shared stable locality list, without code redeploy. Disable/archive stops new offers only; accepted history and in-flight service preserved.

#### Scenario: S09.03a Carrier and locality configuration acceptance
- **WHEN** A carrier is disabled while a parcel is in transit
- **THEN** no automatic reassignment; maintain actual obligations; new quote uses verified eligible alternative or support.

### Requirement: S09.03a Verified tracking and route cost
Tracking MUST distinguish verified dispatch/arrival/custody and labeled schematic ETA/progress. Missing evidence is indeterminate; estimate stays below completion until verified arrival, freezes/revises on contradiction. Never trigger financial or receipt events from estimate.

#### Scenario: S09.03a Verified tracking and route cost acceptance
- **WHEN** Visual progress reaches estimated end but actual arrival is unknown
- **THEN** show uncertainty, no arrival or completion notice; carrier-issued evidence governs real state.

### Requirement: S09.03a Storage fields and cutoff evidence
Registry MUST add only free-storage days and paid-storage days to existing carrier/service configuration; actual terms via existing evidence, no storage tariff/payee/calculator. Actual carrier acceptance of affected units, not booking or destination arrival, controls disposition cutoff.

#### Scenario: S09.03a Storage fields and cutoff evidence acceptance
- **WHEN** Only part of parcel is accepted and storage terms change
- **THEN** apply cutoff to accepted units only; preserve versioned actual terms and timestamps; one actual paid-start notice, no automatic expiry disposal.

### Requirement: Decision S09.03a
Shop MUST apply the complete approved decision [S09.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L174), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.03a critical boundary
- **WHEN** An order selects an unsupported air route, carrier arrival is unverified, or actual cargo cost changes
- **THEN** only supported route/deadline and fixed eligible total may form Salam; estimates never create real tracking events; actual mandatory freight is seller expense

### Requirement: S09.03b Simple batch association
Initial normal order MUST associate one compatible cargo batch; multiple orders may share batch. Actual partial/split exceptions handled manually in existing workflow with received/outstanding qty and cost evidence. Extensible relationships, no automated splitting or separate orchestrator.

#### Scenario: S09.03b Simple batch association acceptance
- **WHEN** One consignment arrives partly in different batch
- **THEN** record actual affected parcels/qty and attribution; no full receipt or duplicate cost.

### Requirement: Decision S09.03b
Shop MUST apply the complete approved decision [S09.03b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L175), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.03b source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S09.04a Custody and title boundaries
Shop MUST distinguish owner, custody, verified qabd and affected quantity. Invoice, payment, physical arrival or tracking alone cannot establish title/qabd. Principal goods remain outside Shop sellable stock/FIFO until separate valid buyout and possession.

#### Scenario: S09.04a Custody and title boundaries acceptance
- **WHEN** Custom goods arrive at carrier warehouse but title remains principal's
- **THEN** no Shop stock or resale; preserve customer delivery/collection rights.

### Requirement: S09.04a Supplier return cutoff
Ordinary change-of-mind return A MUST be available only before actual verified CARGO_ACCEPTED for affected units with principal authority and supplier feasibility. At/after acceptance hide and deny for all actors, no override; mandatory defect/wrong-goods/legal remedies remain separate.

#### Scenario: S09.04a Supplier return cutoff acceptance
- **WHEN** Partial cargo acceptance and unknown earlier return outcome
- **THEN** block new ordinary A for accepted units; reconcile pending outcome before conflicting action; assess eligible unaccepted units separately.

### Requirement: S09.04a Voluntary buyout eligibility
B MUST require eligible lawful goods, verified principal title/qabd and transferability, condition, approved resale route and actual LakLak eligibility, credible demand/revenue, supported costs/fees, current margin and budget/reserve. Owner approves exact proposal, customer independently agrees; no guaranteed buyout.

#### Scenario: S09.04a Voluntary buyout eligibility acceptance
- **WHEN** Non-educational Custom goods lack approved resale route or buyer declines
- **THEN** no B offer or forced disposal; customer keeps title and lawful collection; no customer-owned resale service.

### Requirement: S09.04a Separate buyout payment
Owner MUST personally verify and make B bank transfer externally and record actual settlement through existing Finance. No new retry lock, unknown-transfer workflow, additional confirmation or automatic payout. Unconfirmed payable remains open; record each distinct actual transfer once.

#### Scenario: S09.04a Separate buyout payment acceptance
- **WHEN** One B transfer is unconfirmed or two distinct actual transfers occurred
- **THEN** no fictitious paid status or new special retry blocker; owner verifies externally; record both actual transfers and reconcile excess through existing Finance.

### Requirement: S09.04a Shop-owned resale and FIFO
Shop MUST verify valid Salam rescission, full refundable capital settlement, lawful title/qabd, retrieval, inspection and actual sellable LakLak intake before resale. Prefer verified sale-to-lot evidence, otherwise deterministic FIFO among eligible reconciled same-SKU lots at sale time by intake time and stable tie ID.

#### Scenario: S09.04a Shop-owned resale and FIFO acceptance
- **WHEN** Verified sale of 12 units; first lot 10 at 20 TJS, next 10 at 35 TJS, both eligible
- **THEN** FIFO attributed cost 270 TJS; no future/damaged/principal units; return reverses traceable original allocation; later exact evidence corrects via auditable adjustment.

### Requirement: Decision S09.04a
Shop MUST apply the complete approved decision [S09.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L177), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.04a critical boundary
- **WHEN** Custom goods have been accepted by cargo; customer requests supplier return A or optional Shop buyout B
- **THEN** A is unavailable for affected accepted units; B is separate voluntary purchase only after lawful title/qabd, supported economics/route/budget, exact owner approval and independent customer consent; refusal preserves customer title; no customer-owned resale

### Requirement: S09.04b Shared stock update paths
Verified automatic movements and authorized manual corrections MUST use same Shop inventory and reconciliation, idempotency and nonnegative balances. LakLak only verified timestamped external projections; no second WMS or inferred stock.

#### Scenario: S09.04b Shared stock update paths acceptance
- **WHEN** Manual correction repeats an already recorded receipt
- **THEN** no double movement; preserve inbound/reserved/kit distinctions, owner-only actual spend/disposition.

### Requirement: Decision S09.04b
Shop MUST apply the complete approved decision [S09.04b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L178), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.04b critical boundary
- **WHEN** An automatic stock event and manual correction refer to the same actual movement
- **THEN** one reconciled movement affects the proper authority and lot; no negative or duplicate stock

### Requirement: S09.05a Replenishment formulas
Backend MUST derive d=net units/in-stock days (7/30d), initial L=30 S=7 R=7, ROP=ceil(d*(L+S)), target=ceil(d*(L+S+R)), position=sellable+confirmed incoming-reservations not already deducted, Q=max(0,target-position). Bound by actual ETA/MOQ/budget/reserve/margin; principal goods excluded.

#### Scenario: S09.05a Replenishment formulas acceptance
- **WHEN** 10 sold over 10 in-stock days; sellable 15 incoming 5, no reservation
- **THEN** d=1 ROP=37 target=44 position=20 Q=24 theoretical; arrival timing and constraints may reduce or block recommendation; unknown not zero.

### Requirement: Decision S09.05a
Shop MUST apply the complete approved decision [S09.05a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L180), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.05a source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S09.05b Optional first shipment
Initial assortment/hand-carry, flashcard test, delayed books, 60/30/10 allocation and seven-day review MUST remain optional hypotheses, not hardcoded launch, travel, budget or purchase gates. Owner decides based on actual cash, demand, risk and logistics.

#### Scenario: S09.05b Optional first shipment acceptance
- **WHEN** Owner chooses different assortment or ratio
- **THEN** allow eligible proposal under existing controls, no automated purchase or compulsory schedule.

### Requirement: Decision S09.05b
Shop MUST apply the complete approved decision [S09.05b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L181), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S09.05b source contract acceptance
- **WHEN** the affected procurement-cargo-inventory behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

