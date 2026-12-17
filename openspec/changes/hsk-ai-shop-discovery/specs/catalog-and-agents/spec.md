## ADDED Requirements

### Requirement: Canonical catalog
Product, SKU, channel Offer, verified sources, versioned bundle components and material revisions MUST preserve stable identity, historical accepted orders and media rights.

#### Scenario: Canonical catalog acceptance
- **WHEN** A second supplier or a bundle component changes
- **THEN** the existing SKU is reused and prior accepted snapshots remain unchanged

### Requirement: Verified agent intake
Authorized agents MUST verify price, availability, provenance and publication claims; configurable 12/24-hour monitoring requires actual supported runners and sources. Unknown data MUST NOT become sellable stock.

#### Scenario: Verified agent intake acceptance
- **WHEN** Source verification fails
- **THEN** affected offer remains unverified and owner can finish the same draft using actual evidence

### Requirement: Shared durable execution
Agents MUST use one leased job/checkpoint and scoped REST/MCP authority, prioritize paid obligations with fair progress, revalidate current revisions, automatically fail over eligible runners and allow owner takeover without AI.

#### Scenario: Shared durable execution acceptance
- **WHEN** Primary runner fails after partial output or the policy changes
- **THEN** the same job and evidence survive; stale writes are denied and only affected uncommitted outputs are recalculated

### Requirement: Actual runner proof
Agent acceptance MUST demonstrate two compatible subscription-first clients, verified trigger/failover and common dependency failures, without mandatory paid model API or permanent AI server.

#### Scenario: Actual runner proof acceptance
- **WHEN** All eligible runners or their common source access fail
- **THEN** one actionable escalation and safe manual continuation or truthful blocker remain

### Requirement: S06.01a Catalog field authority
Product MUST hold stable localized common identity, SKU exact variant/pack and associated media, Offer independent channel price/availability/ETA/source/time/publication. Admin procurement cost/FX/margin private; route-derived China total not duplicate offer by city. Historical accepted snapshots immutable.

#### Scenario: S06.01a Catalog field authority acceptance
- **WHEN** Supplier variant or local availability changes
- **THEN** correct offer/SKU updates only; local stockout not China stockout; no private source/margin leakage.

### Requirement: S06.01b Multiple exact sources
SKU MUST support multiple independently verified supplier/listing/variant references with price/currency/MOQ/availability/dimensions/quality/fulfillment evidence. Compare total cost, exact specification and reliability, not lowest display price; no silent incompatible pack substitution.

#### Scenario: S06.01b Multiple exact sources acceptance
- **WHEN** Primary supplier unavailable; alternative pack differs
- **THEN** reject mismatched source, assess verified exact alternate without duplicate SKU or purchase; accepted terms/history intact.

### Requirement: S06.01c Bundle stock and cost
Bundle MUST have versioned exact component SKUs and positive qty; potential assembly=min floor(free eligible units/required units), not physical stock. Evidenced atomic prepacking removes components into kit stock with cost/lot trace. No cycles, double reservation or external LakLak stock mutation.

#### Scenario: S06.01c Bundle stock and cost acceptance
- **WHEN** Components A free 10 need 2, B free 3 need 1
- **THEN** potential 3 kits, not additional marketplace quantity; packing 2 consumes A4/B2; competing single-item/kit commitments cannot double-count.

### Requirement: S06.01c Bundle version and channel
Bundle fulfillment MUST verify each required China component or supplier kit; preserve accepted composition and price. Bind shipment quantity to exact order item, kit/component SKU and unit basis. Component receipt is not finished-kit handover until full accepted composition is actually handed over. LakLak remains external authority.

#### Scenario: S06.01c Bundle version and channel acceptance
- **WHEN** Bundle recipe changes after accepted order
- **THEN** old composition/cost persists; local component count does not prove China availability or marketplace stock.

#### Scenario: S06.01c Bundle version and channel cross-stage boundary
- **WHEN** Two kits require two notebooks and four card packs; only notebooks arrive
- **THEN** zero complete kits received; retain actual partial component events; no duplicate costs or stock.

### Requirement: S06.01d Material revisions and safe restoration
Catalog MUST retain material revision IDs/actor/time/reason/before-after or reference/source evidence; unchanged polling updates freshness without false material revision. Restore via new authorized revision after current evidence, margin, permissions and media checks; no historical accepted/actual financial rewrite.

#### Scenario: S06.01d Material revisions and safe restoration acceptance
- **WHEN** Owner restores old price while upstream changed
- **THEN** revalidate before publication; no stale unpublish/republish bypass or historical order/QR/reference corruption.

### Requirement: S06.01e Minimal exact matching
Intake MUST check existing catalog, attach exact source to existing SKU, add genuine variant to existing Product or create truly new Product/SKU. Ambiguity owner resolves; use basic constraints/idempotency and existing search, no independent matching engine or mandatory review loop.

#### Scenario: S06.01e Minimal exact matching acceptance
- **WHEN** Same photo/source submitted twice with mismatched pack evidence
- **THEN** no duplicate SKU; preserve draft and ask necessary clarification only; exact variant evidence remains required.

### Requirement: S06.02a Verified intake evidence
Intake MUST verify owner channel, source rights/access, exact SKU/pack/quantity, genuine non-discounted normally payable supplier price/currency/time, specifications/media, availability and cargo cost. Temporary/personal/conditional discounts separate; listing floor or unverified crossed-out price is not cost evidence. Hold unsupported costing. LakLak stock verified independently.

#### Scenario: Missing supplier evidence
- **WHEN** source search or inspection fails
- **THEN** provide copyable Chinese search keywords to the owner, request only missing URL or screenshots, validate returned evidence and resume the same task.

#### Scenario: S06.02a Owner-assisted supplier search boundary
- **WHEN** Agent cannot locate or inspect a product through permitted source access
- **THEN** supply Chinese search keywords and request only missing evidence; owner returns link or screenshots; agent validates exact non-discounted SKU/quantity facts and continues calculations/draft/authorized actions in the same checkpoint; ask only for unresolved material facts, no unsupported commitment or new workflow.

#### Scenario: S06.02a Verified intake evidence acceptance
- **WHEN** Only discounted listing floor or unverified reference price is visible
- **THEN** hold affected costing and request exact variant non-discounted evidence; no guessed price, stock or duplicate listing.

### Requirement: S06.03a Scoped autonomous publication
Authorized agent MUST prepare bilingual TJ/RU copy/media and validated eligible website offer after explicit channel selection and deterministic identity, evidence, price/margin, permission and halal checks. Routine conforming publication needs no owner approval; LakLak price read-only, no spend.

#### Scenario: S06.03a Scoped autonomous publication acceptance
- **WHEN** Website publish succeeds but social dispatch fails
- **THEN** persist separate outcomes, reuse stable URL and safe social retry; no duplicated product/post or false social success; preserve audit, dry-run bulk and kill switch.

### Requirement: S06.03b Evidence-based offer value
Existing catalog workflow MUST assess desired outcome, obstacles, time/effort and evidence-backed solutions; optional useful verified guide/QR/bundle only within rights, actual access, costs, margin and current authority. No compulsory bonus, false discount, unsupported outcome, entitlement or new physical spend.

#### Scenario: S06.03b Evidence-based offer value acceptance
- **WHEN** No useful verified enhancer exists or proposed bonus needs paid entitlement
- **THEN** publish eligible base item without delay; new commitment requires existing owner authority; digital benefit is not physical inventory.

### Requirement: S06.04a Periodic verification and quote evidence
Monitoring MUST support owner-configurable 12/24h with verified runner/source, runs/evidence and deduped failures. Use verified non-discounted exact-SKU basis; temporary coupon changes alone do not establish durable source price change. Use S06.02a owner-assisted search/evidence when blocked; resume same job. Unsupported quote stays inquiry/hold; manual continuation available. Exact freshness/default/timezone open.

#### Scenario: S06.04a Periodic verification and quote evidence acceptance
- **WHEN** Temporary coupon disappears or source is unavailable
- **THEN** do not treat coupon change alone as durable price change; use sufficient verified exact-SKU evidence or hold; verify actual payable terms before purchase.

#### Scenario: S06.04a critical boundary
- **WHEN** A monitored offer is stale or upstream access is unavailable and another source has sufficient verified evidence
- **THEN** revalidate only what is needed; no invented sellable availability or mandatory redundant agent call; hold unsupported commitments

### Requirement: S06.05a Media accuracy and provenance
Catalog MUST use genuine matching square 1:1 clean centered SKU images, WebP optimized, localized alt text, verified rights and versioned source associations; AI cleanup cannot change appearance/spec/qty/contents. Social derivative reuses authorized source.

#### Scenario: S06.05a Media accuracy and provenance acceptance
- **WHEN** AI edit adds accessory or source rights unknown
- **THEN** block misleading/unlicensed asset; no fake included content or inflated image count; exact compression limits remain open.

### Requirement: S06.06 Explicit intake mode
Owner intake MUST create one draft from photos/link via agent or existing admin and require explicit LakLak/China choice, validate domain/source/mode, show completion or actionable exception; no silent mode inference.

#### Scenario: S06.06 Explicit intake mode acceptance
- **WHEN** Repeated submission has same source/variant or inconsistent selected mode
- **THEN** update/flag existing draft, ask correction for mismatch; no duplicate SKU or mixed stock authority.

### Requirement: S06.07 Provider-independent entrypoint
Compatible agents MUST use same current repository operating rules and persisted job state from existing chat/workspace, not specific chat memory; no dedicated owner Telegram-agent interface or permanent AI server. Thin provider adapters may link one canonical entrypoint.

#### Scenario: S06.07 Provider-independent entrypoint acceptance
- **WHEN** Owner switches Codex to another authorized compatible client
- **THEN** resume same domain job and verified evidence; no duplicated rulebook or required provider-specific backend.

### Requirement: S06.07a Ordered runner selection
Existing dispatcher MUST try configured eligible primary then ordered backups on known failure/quota/start/interruption; verify actual trigger, entitlement, permissions and source capability. No paid fallback, indefinite retries or provider switch for unresolved business authorization.

#### Scenario: S06.07a Ordered runner selection acceptance
- **WHEN** Primary quota exhausted; backup fails to start; third eligible succeeds
- **THEN** same job resumes safely; fence old lease; no duplicate external effect. If none eligible, one actionable Telegram escalation with attempted runners and blocker.

### Requirement: S06.07a Task priority and fairness
Dispatcher MUST prioritize paid obligations/urgent exceptions, new order/quote tasks, price/availability checks, intake, then marketing/analysis. Dependent source checks inherit actual obligation priority. Ensure fair lower-priority progress without interrupting irreversible effects or blocking deterministic jobs.

#### Scenario: S06.07a Task priority and fairness acceptance
- **WHEN** Paid-order source check and routine catalog intake are ready
- **THEN** paid dependency dispatches first; lower-priority eligible work does not starve; no second queue.

### Requirement: S06.07a Partial owner continuation
All agent-assisted business tasks MUST allow authenticated owner takeover at any point through existing records. Save partial structured drafts, evidence, remaining work and verified effects; atomically fence conflicting agent execution. Same task supports manual finish or handback without AI or re-entry. For supplier search alone accept owner evidence and agent continuation under S06.02a without requiring full takeover.

#### Scenario: S06.07a Partial owner continuation acceptance
- **WHEN** AI is disconnected during half-prepared product, Custom quote or marketing draft
- **THEN** owner sees saved fields/evidence, completes permitted remaining work, stale agent denied; later handback resumes same record.

#### Scenario: S06.07a critical boundary
- **WHEN** A primary runner fails mid-job, source revision changes, and all AI becomes unavailable
- **THEN** eligible runners resume the same checkpoint with fenced leases and current rules; owner can continue partially filled fields without AI; no duplicate external effect or bypass of money authority

### Requirement: S06.07a Revision and uncertainty
Owner and agent commits MUST verify current policy/config/entity revisions. Recalculate affected uncommitted outputs only, retain unaffected checkpoints and binding terms. Reconcile genuinely uncertain external effects under domain rules; B is manually verified by owner outside Shop with existing Finance recording only, no added retry lock or special control.

#### Scenario: S06.07a Revision and uncertainty acceptance
- **WHEN** Margin changes while a runner is preparing an unbound proposal
- **THEN** only affected draft calculations revalidate; concluded prices, actual financial facts and saved evidence stay unchanged.

### Requirement: S06.07a Runner acceptance evidence
Agent-operation acceptance MUST prove two compatible subscription-first clients, REST/MCP equivalent scope and idempotency, actual triggers/failover, revoke/pause denial, all-unavailable alert and owner fallback; test shared Mac/network/source-account failure. No permanent AI server or mandatory metered model API.

#### Scenario: S06.07a Runner acceptance evidence acceptance
- **WHEN** Two clients share the same failed machine or source account
- **THEN** do not assert independent infrastructure; verified manual path or truthful blocked state, deterministic backend continues.

### Requirement: S06.07b Verified shared experience
Agents MUST load current canonical rules and relevant verified lessons plus D1 checkpoints. Reusable lessons require actual cause, tested fix and concise evidence reference in existing repository; use regression safeguards where appropriate. No secrets/PII in Git, private memory server or unapproved rule/permission changes.

#### Scenario: S06.07b Verified shared experience acceptance
- **WHEN** Second agent encounters previously resolved failure
- **THEN** reuse verified lesson/checkpoint without repeating completed effect; unresolved hypothesis stays untrusted; stale lesson corrected through review and CI/main.

