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

### Requirement: S05.02a Bot menu and callbacks
Bot MUST offer localized /start with Open store plus My Orders, Order a product, Support, Settings; route context to shared web workflows, not duplicate catalog/cart/chat checkout. Validate callback ownership/expiry/replay and dedupe updates. Primary sign-in uses the HSK AI bot. Shop bot pairing MUST be separate from login and is optional when Web Push is verified.

#### Scenario: ID-03 Shop verification in the HSK AI bot
- **WHEN** a Shop challenge, plain start command or forwarded link reaches the learning bot
- **THEN** route a valid Shop purpose before generic learner onboarding. Never grant a browser session from a plain start or forwarded link, create a learner from a Shop proof or infer outreach permission.

#### Scenario: ID-03 Telegram return and forwarding
- **WHEN** an Instagram buyer chooses Telegram and confirms in the HSK AI bot
- **THEN** require proof returned to the original browser. Start or polling approval alone cannot finish login. Reject swapped purposes, expired codes and forwarded links. No Shop bot prerequisite.

#### Scenario: S05.02a Bot menu and callbacks acceptance
- **WHEN** Old keyboard callback or repeated update is received
- **THEN** safe authorized destination/recovery; no second order/payment or stale auth bypass.

### Requirement: S05.03a Committed notification triggers
A price and a payment MUST require one verified Web Push or Shop bot destination; a request does not. Shared outbox MUST emit localized verified quote, funds, purchase, dispatch, delay, readiness and actual refund events; owner receives new request/payment review/ready purchase/low-stock/material exceptions. One recipient/event/channel dedupe; private previews redacted, promotional opt-in, no fabricated exactly-once delivery.

#### Scenario: ID-05 One verified route before a price
- **WHEN** a request is sent, or a checkout is opened, without a verified active channel
- **THEN** accept the request and offer the Shop bot as its one next step, with one button (owner, 2026-12-29); send no price, open no payment and give an agent no pricing work until a channel is connected. Reuse a verified route, never require both and never auto-submit.

#### Scenario: ID-07 Web Push device readiness
- **WHEN** a browser offers installation or the user grants permission
- **THEN** require authenticated subscription and test receipt at the selected device. Exercise Android without installation, iPhone Home Screen, embedded browser exit, denial, timeout and Telegram fallback.

#### Scenario: ID-06 Device changes
- **WHEN** an endpoint expires, the user signs out on that device, switches accounts or replaces the selected route
- **THEN** suppress stale sends, isolate the new owner and keep Inbox independent. Recheck ownership on notification tap. Do not treat a provider acknowledgement as a read.

#### Scenario: S05.03a Committed notification triggers acceptance
- **WHEN** An estimated arrival or approved-but-unpaid refund exists
- **THEN** no false arrival/refund message; actual pickup instructions and verified optional delivery terms/reminders only when eligible.

### Requirement: S05.03b Independent delivery records
One logical notification MUST have automatic Inbox and separate selected Web Push or Telegram dispatch states; read/unread separate. Confirmed channel never resent due to other failure; unknown external result reconciled before retry. Owner alerts stay Telegram-only.

#### Scenario: ID-06 Authorize the delivery destination
- **WHEN** a customer selects Connect or a revoked recipient still has messages queued
- **THEN** require a verified private Shop bot sender, matching owner, correct purpose and explicit delivery choice. The Shop's button and Start in the owner's own verified Telegram are that choice; an owner without a Telegram sign-in answers one question in the chat, with a link that works once, for half an hour, while its browser session is live (owner, 2026-12-29). /stop ends notices. Refuse stale, forwarded, duplicate or conflicting changes. Stop queued sends after revocation without affecting sign-in.

#### Scenario: Replace a device during dispatch
- **WHEN** Telegram pairing fails while Push is active, succeeds on retry and a worker still holds the prior destination revision
- **THEN** retain Push until verified replacement, invalidate the old queued target, keep one Inbox record and never silently send an old event to both destinations.

#### Scenario: S05.03b Independent delivery records acceptance
- **WHEN** Inbox available and Telegram send outcome unknown
- **THEN** inbox remains; unknown recorded, no blind resend or inferred read.

### Requirement: S05.04a Shared web and verified Mini App
Browser and Mini App MUST use one frontend/release and shared account/order/favorite/address/settings state. Mini App server verifies cryptographic launch data freshness/replay, never initDataUnsafe; browser uses HSK AI SSO with verified Telegram fallback. Bot delivery requires verified permitted chat access, independent of sign-in. Without it, preserve website status, cases and Inbox. Adapt host back/viewport/safe area/keyboard only as needed.

#### Scenario: S05.04a Shared web and verified Mini App acceptance
- **WHEN** Invalid or replayed launch proof then browser fallback
- **THEN** deny private state; safe retry preserves allowed intent; same customer resolves same server data after verified auth.

