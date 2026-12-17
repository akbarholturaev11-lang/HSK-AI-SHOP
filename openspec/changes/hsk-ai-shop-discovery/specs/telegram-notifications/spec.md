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
Bot MUST offer localized /start with Open store plus My Orders, Order a product, Support, Settings; route context to shared web workflows, not duplicate catalog/cart/chat checkout. Validate callback ownership/expiry/replay and dedupe updates. Primary sign-in uses the HSK AI bot. Shop bot updates MUST remain optional and separate.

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
Shared outbox MUST emit localized verified quote, funds, purchase, dispatch, delay, readiness and actual refund events; owner receives new request/payment review/ready purchase/low-stock/material exceptions. One recipient/event/channel dedupe; private previews redacted, promotional opt-in, no fabricated exactly-once delivery.

#### Scenario: ID-05 One invitation after confirmed purchase
- **WHEN** the first eligible direct purchase has verified funds and confirmed formation or agency authority
- **THEN** offer Connect or Later once on an authenticated C08 view, including delayed confirmation. Suppress for pending review, cancelled orders, LakLak, prior dismissal and connected buyers.

#### Scenario: S05.03a Committed notification triggers acceptance
- **WHEN** An estimated arrival or approved-but-unpaid refund exists
- **THEN** no false arrival/refund message; actual pickup instructions and verified optional delivery terms/reminders only when eligible.

### Requirement: S05.03b Independent delivery records
One logical notification MUST have separate permitted inbox and Telegram dispatch states; read/unread separate. Confirmed channel never resent due to other failure; unknown external result reconciled before retry. Owner alert policy Telegram only; no extra Push provider.

#### Scenario: ID-06 Authorize the delivery destination
- **WHEN** a customer selects Connect or a revoked recipient still has messages queued
- **THEN** require a verified private Shop bot sender, matching owner, correct purpose and explicit delivery choice. Pair a Google-only owner with a separate one-use code in the signed-in browser. Refuse stale, forwarded, duplicate or conflicting changes. Stop queued sends after revocation without affecting sign-in.

#### Scenario: S05.03b Independent delivery records acceptance
- **WHEN** Inbox available and Telegram send outcome unknown
- **THEN** inbox remains; unknown recorded, no blind resend or inferred read.

### Requirement: S05.04a Shared web and verified Mini App
Browser and Mini App MUST use one frontend/release and shared account/order/favorite/address/settings state. Mini App server verifies cryptographic launch data freshness/replay, never initDataUnsafe; browser uses HSK AI SSO with verified Telegram fallback. Bot delivery requires verified permitted chat access, independent of sign-in. Without it, preserve website status, cases and Inbox. Adapt host back/viewport/safe area/keyboard only as needed.

#### Scenario: S05.04a Shared web and verified Mini App acceptance
- **WHEN** Invalid or replayed launch proof then browser fallback
- **THEN** deny private state; safe retry preserves allowed intent; same customer resolves same server data after verified auth.

