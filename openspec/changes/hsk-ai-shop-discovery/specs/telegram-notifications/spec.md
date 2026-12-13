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

Source focus (verbatim): one standalone Shop bot and website are two customer interfaces to the same Shop Cloudflare Worker backend/API and authoritative production D1; the Admin Panel uses the same backend with separately authorized roles.

Source acceptance (verbatim): both interfaces resolve same verified customer and order, same backend and authoritative D1, owner admin access separate, no duplicate order or notification, and failure of Telegram delivery does not fabricate state or corrupt website data.

#### Scenario: S05.01a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S05.02a
Shop MUST apply the complete approved decision [S05.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L89), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): localized /start greeting with short store introduction and one primary Open store action opening the shared Shop web interface, plus four compact entries My Orders, Order a product (custom request), Support and Settings (language/notification preferences).

Source acceptance (verbatim): /start and all five menu actions resolve correct destination, both languages, shared account/order state, safe stale callbacks and recovery, no duplicate catalog or cart.

#### Scenario: S05.02a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S05.03a
Shop MUST apply the complete approved decision [S05.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L91), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): use one authoritative event/outbox mechanism for website inbox and Telegram per S04.01m/n and S05.01a, not independent order status or duplicate dispatch systems.

Source acceptance (verbatim): each listed event maps to the correct audience and committed state, truthful ETA/refund/payment messaging, secure destination, idempotent retry, no unauthorized promotions or duplicate logical event, and visible website state during Telegram failure.

#### Scenario: S05.03a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S05.03b
Shop MUST apply the complete approved decision [S05.03b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L92), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): persist one logical notification per eligible recipient and committed business event, with separate delivery records/state for the permitted website inbox and Telegram channels, reusing the existing shared event/outbox under S05.03a/S04.01m/n.

Source acceptance (verbatim): one canonical recipient-event notification, independent channel delivery, Telegram failure leaves authorized website inbox intact, successful channel is not resent, unknown delivery remains explicit, no unauthorized recipient or duplicated business event.

#### Scenario: S05.03b source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S05.04a
Shop MUST apply the complete approved decision [S05.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L94), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): use one frontend codebase, design system, deployment and shared authoritative Worker API/D1, with environment-specific adapters only where necessary.

Source acceptance (verbatim): one frontend release serves both surfaces, real verified session for same customer, shared order/favorite/address state, deep link and back navigation, safe-area/keyboard on supported mobile devices, invalid/replayed auth rejected, failed auth recovery and no duplicate transactions.

#### Scenario: S05.04a source contract acceptance
- **WHEN** the affected telegram-notifications behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

