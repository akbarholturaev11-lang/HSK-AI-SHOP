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

### Requirement: S05.01a Standalone transactional bot
Shop bot MUST share Worker/D1 and verified account/order state with web and separate admin roles. Bot distinct from learning bot/marketing channel; Zernio not identity/payment authority. Verify actual token/handle/webhook/owner recipient; no automatic owner finance action.

#### Scenario: S05.01a Standalone transactional bot acceptance
- **WHEN** Telegram blocked or unavailable
- **THEN** website status/inbox remains authoritative; record actual delivery failure without duplicate order or false state.

### Requirement: Decision S05.01a
Shop MUST apply the complete approved decision [S05.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L87), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.01a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S05.02a Bot menu and callbacks
Bot MUST offer localized /start with Open store plus My Orders, Order a product, Support, Settings; route context to shared web workflows, not duplicate catalog/cart/chat checkout. Validate callback ownership/expiry/replay and dedupe updates.

#### Scenario: S05.02a Bot menu and callbacks acceptance
- **WHEN** Old keyboard callback or repeated update is received
- **THEN** safe authorized destination/recovery; no second order/payment or stale auth bypass.

### Requirement: Decision S05.02a
Shop MUST apply the complete approved decision [S05.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L89), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.02a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S05.03a Committed notification triggers
Shared outbox MUST emit localized verified quote, funds, purchase, dispatch, delay, readiness and actual refund events; owner receives new request/payment review/ready purchase/low-stock/material exceptions. One recipient/event/channel dedupe; private previews redacted, promotional opt-in, no fabricated exactly-once delivery.

#### Scenario: S05.03a Committed notification triggers acceptance
- **WHEN** An estimated arrival or approved-but-unpaid refund exists
- **THEN** no false arrival/refund message; actual pickup instructions and verified optional delivery terms/reminders only when eligible.

### Requirement: Decision S05.03a
Shop MUST apply the complete approved decision [S05.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L91), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.03a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S05.03b Independent delivery records
One logical notification MUST have separate permitted inbox and Telegram dispatch states; read/unread separate. Confirmed channel never resent due to other failure; unknown external result reconciled before retry. Owner alert policy Telegram only; no extra Push provider.

#### Scenario: S05.03b Independent delivery records acceptance
- **WHEN** Inbox available and Telegram send outcome unknown
- **THEN** inbox remains; unknown recorded, no blind resend or inferred read.

### Requirement: Decision S05.03b
Shop MUST apply the complete approved decision [S05.03b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L92), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.03b source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

### Requirement: S05.04a Shared web and verified Mini App
Browser and Mini App MUST use one frontend/release and shared account/order/favorite/address/settings state. Mini App server verifies cryptographic launch data freshness/replay, never initDataUnsafe; browser uses verified Telegram handoff. Adapt host back/viewport/safe area/keyboard only as needed.

#### Scenario: S05.04a Shared web and verified Mini App acceptance
- **WHEN** Invalid or replayed launch proof then browser fallback
- **THEN** deny private state; safe retry preserves allowed intent; same customer resolves same server data after verified auth.

### Requirement: Decision S05.04a
Shop MUST apply the complete approved decision [S05.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L94), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

#### Scenario: S05.04a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the exact source acceptance in the decision traceability register

