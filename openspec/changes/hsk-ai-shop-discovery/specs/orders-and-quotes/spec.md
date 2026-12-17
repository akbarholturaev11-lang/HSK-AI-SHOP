## ADDED Requirements

### Requirement: Stable order lifecycle
Order payment, procurement, logistics and customer summary MUST remain independently evidenced. One durable intent survives retries, quote revisions and channel handoff.

#### Scenario: Contact check loses a race
- **WHEN** the last verified channel is revoked after review but before the first new order commit or first payable instruction
- **THEN** preserve the draft and existing intent, reject the affected new action and leave no new reservation, payable instruction or duplicate outbox event. Existing receipts and refunds remain accessible.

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

### Requirement: S07.01a Warehouse lifecycle
Direct orders MUST retain consent, capacity, actual funds and valid authority before owner purchase; verify affected-unit carrier acceptance, dispatch, arrival, readiness, customer pickup or eligible carrier delivery and actual receipt separately. Preserve accepted service, place/deadline and independent financial/custody evidence.

#### Scenario: S07.01a Warehouse lifecycle acceptance
- **WHEN** Carrier arrives but release not confirmed
- **THEN** arrival does not authorize ready/complete; show verified instructions only after readiness, no extra mandatory Salam pickup fee.

### Requirement: S07.01b Direct warehouse pickup
Self-pickup MUST use actual Tajik cargo warehouse employee handover, no Shop employee or warehouse. Verify actual release terms, especially Salam seller-paid freight, and preserve handover evidence.

#### Scenario: S07.01b Direct warehouse pickup acceptance
- **WHEN** Customer selects self-pickup before release
- **THEN** show actual pending/readiness state; no completion or invented carrier capability.

### Requirement: S07.01c Carrier identification
Pickup MUST show only verified required recipient phone, name plus phone or genuine carrier-issued QR privately to authorized customer. No substitute Shop QR or universal pickup-code assumption; identifier is neither auth nor handover proof.

#### Scenario: S07.01c Carrier identification acceptance
- **WHEN** Carrier requires QR but none issued
- **THEN** do not generate fake code; hold affected release instructions for verified evidence.

### Requirement: S07.01d Common receipt authority
Pickup and delivery MUST share one completion workflow from verified actual carrier handover or authenticated customer receipt when carrier confirmation unavailable. Preserve partial quantity, disputes, actor/time and evidence; no elapsed-time completion or waiver of rights.

#### Scenario: S07.01d Common receipt authority acceptance
- **WHEN** Carrier event covers one of two parcels
- **THEN** only evidenced quantity completed; no false full receipt or inferred carrier fee payment.

#### Scenario: S07.01d critical boundary
- **WHEN** A warehouse arrival is verified but customer handover has not occurred
- **THEN** arrival and readiness do not equal receipt; completion requires actual authorized evidence

### Requirement: S07.01e Carrier-only local delivery
Local delivery MUST be offered only for verified same cargo company's parcel/destination coverage, actual fee and terms; otherwise warehouse pickup. No separate courier service/workforce. Existing accepted delivery failure requires explicit resolution.

#### Scenario: S07.01e Carrier-only local delivery acceptance
- **WHEN** Carrier withdraws accepted service
- **THEN** notify customer and reconcile obligation without silent downgrade, surcharge or completion.

### Requirement: S07.01f Direct last-mile fee
Optional last-mile fee MUST be verified TJS, explicitly accepted before dispatch and paid directly to carrier driver/taxi on receipt; informational in Shop, not Shop payment intent/revenue or rewritten snapshot. Unknown fee blocks confirmed delivery; material changes require acceptance.

#### Scenario: S07.01f Direct last-mile fee acceptance
- **WHEN** Carrier quotes different fee
- **THEN** obtain renewed consent; no duplicate mandatory Salam freight or Shop advance for Custom.

#### Scenario: S07.01f critical boundary
- **WHEN** A Salam buyer collects from the agreed warehouse or separately chooses last-mile delivery
- **THEN** there is no extra mandatory pickup/international freight charge; any verified optional carrier delivery fee is separately accepted and paid to the carrier on receipt

### Requirement: S07.01g Manual delivery request
Customer delivery request MUST use one effective handover intent per parcel in Orders/Batches. Operator verifies carrier coverage, fee and consent before dispatch, records actual request/result and shares minimum data. After possible dispatch, reconcile outcome and verify cancellation/no competing delivery before pickup or retry. No assumed carrier QR revocation.

#### Scenario: S07.01g Manual delivery request acceptance
- **WHEN** Carrier response is pending or uncertain
- **THEN** show genuine pending; reconcile before repeat; no confirmed dispatch without evidence.

#### Scenario: S07.01g Manual delivery request cross-stage boundary
- **WHEN** A carrier delivery request may have been sent and the customer switches to pickup
- **THEN** keep the existing intent pending resolution; no competing pickup or repeat request until verified safe; real handover reconciles.

### Requirement: S07.01h Independent lifecycle dimensions
Order MUST retain separate payment, procurement and logistics states with own authorized evidence and cross-prerequisites; derived customer summary shows material exceptions. Refund or logistics failure never rewrites actual payment/purchase/shipping facts.

#### Scenario: S07.01h Independent lifecycle dimensions acceptance
- **WHEN** Paid order lost in transit
- **THEN** verified payment remains; loss and remedy states recorded independently, no false completion.

### Requirement: S07.01i Receipt and storage notices
From applicable verified pickup/delivery milestone without genuine handover, backend MUST send one 24h reminder and surface existing admin attention at 72h. Notify actual paid-storage start once if still uncollected; combine coincident notices where possible, suppress received units.

#### Scenario: S07.01i Receipt and storage notices acceptance
- **WHEN** Paid period ends but customer has not replied
- **THEN** no timed completion, automatic charge/disposition or new retrieval workflow; actual material issue goes to existing admin exception.

#### Scenario: S07.01i critical boundary
- **WHEN** 24 hours and then 72 hours pass after eligible receipt-confirmation conditions without actual handover
- **THEN** send the one applicable reminder then admin attention; never complete from elapsed time alone; suppress after actual receipt

### Requirement: S07.02a Order intent and consent
Server MUST enforce stable order/purchase intent, ownership, atomic idempotency, exact SKU/qty, supported fulfillment, issued quote total/expiry and consent revision. Unknown outcome reconciles before retry; UI disable is not sole protection; separate optional carrier fee.

#### Scenario: S07.02a Order intent and consent acceptance
- **WHEN** Two simultaneous web and Telegram submissions with stale quote
- **THEN** one intent, stale terms blocked, actual funds protected; no silent substitution, duplicate order or payment.

### Requirement: S07.02b Order item foundation
Order header/items MUST preserve stable ownership, positive qty, accepted variant/price/currency and quote snapshot; one selected SKU line at launch, bundle composition versioned. Custom need not have invented SKU. Future one-to-many schema not cart authorization.

#### Scenario: S07.02b Order item foundation acceptance
- **WHEN** Quantity three of one SKU vs mixed distinct SKU
- **THEN** one valid line with correct total; mixed cart rejected, no orphan items or rekeyed history.

### Requirement: S07.02c Order material audit
Order MUST record material changes with stable order/item, actor/time/reason and necessary before/after or evidence reference; accepted terms and actual financial/custody facts immutable. Corrections new events, redacted scoped admin access; no unchanged retry event.

#### Scenario: S07.02c Order material audit acceptance
- **WHEN** Same correction replayed or recipient edits saved profile
- **THEN** one audited actual change only; historical snapshot remains; private data not exposed.

### Requirement: S07.02d Expiry renewal controls
Quote lifetime MUST default to 24h from issuance, prospectively owner-configurable; existing issued expiry immutable. Owner toggle defaults ON, controls only eligible unpaid direct-China quote expiry renewals, not catalog monitoring, formed contracts or payment reconciliation.

#### Scenario: S07.02d Expiry renewal controls acceptance
- **WHEN** Owner turns renewal OFF while automatic source job is queued
- **THEN** stop avoidable source work and publication after current-state check; preserve evidence and reconcile in-flight effects; explicit resume/manual refresh still available.

#### Scenario: S07.02d critical boundary
- **WHEN** The 24-hour issued quote expires with renewal OFF, then the customer returns; alternatively renewal ON encounters uncertain funds
- **THEN** OFF waits for explicit resume or owner refresh; ON only schedules eligible deduplicated renewal; actual or uncertain funds and binding terms are protected

### Requirement: S07.02d Same-order reissue
Renewal MUST keep stable order/intent history, use sufficient verified evidence first, dedupe per expired revision, require material-term acceptance before new payable instructions and recheck current toggle/ownership/revision/payment/contract at claim and commit. Stop closed or otherwise ineligible requests; bounded backoff, no endless retry or arbitrary renewal count.

#### Scenario: S07.02d Same-order reissue acceptance
- **WHEN** An eligible expired unpaid quote has sufficient evidence; other requests are closed or have uncertain funds
- **THEN** first may reissue without redundant agent call; other requests cannot auto-renew; no automatic acceptance or charge.

### Requirement: S07.02e One unpaid deadline
Quote acceptance MUST NOT reset its issued deadline. After expiry follow ON/OFF policy, retain old receiving and quote revisions; never demand a second payment while actual or uncertain funds remain. Quote window is not a deferred Salam capital term.

#### Scenario: S07.02e One unpaid deadline acceptance
- **WHEN** Customer accepts at 23h and payment evidence arrives after 24h
- **THEN** same intent preserves and reconciles actual receipt, no automatic formation, duplicate demand or concluded-contract expiry.

#### Scenario: S07.02e critical boundary
- **WHEN** A customer accepts a quote just before expiry and later sends funds
- **THEN** acceptance does not reset expiry; actual late or uncertain receipt is recorded and reconciled, not silently discarded or treated as automatic contract formation

### Requirement: S07.03a Three routine owner actions
Owner MUST verify actual funds, personally purchase verified source and enter genuine tracking code where automatic access unavailable. Agent prepares evidence, backend handles deterministic transitions and owner queue. Source verification can occur before payment but grants no purchase authority.

#### Scenario: S07.03a Three routine owner actions acceptance
- **WHEN** Agent prepares in-bounds purchase during pending receipt
- **THEN** no extra routine approval loop and no spend until valid authority/funds; owner records actual purchase and tracking evidence.

### Requirement: S07.04a Manual marketplace and commission
LakLak launch MUST use verified manual listing URL/price/availability and aggregate sales/settlement evidence, not required API. Owner manages effective-dated extensible commission profiles initially three reported types, verified rates/basis/applicability; actual statement fee governs reconciliation. Unknown mapping not zero.

#### Scenario: S07.04a Manual marketplace and commission acceptance
- **WHEN** Commission profile changes or source stale
- **THEN** preserve historical version; suppress unsupported stock; forecast unknown where mapping absent; no invented sale or duplicate checkout.

