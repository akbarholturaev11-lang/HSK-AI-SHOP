## ADDED Requirements

### Requirement: Bounded bridge
P7 MUST use separate authority and minimum authenticated, replay-safe data exchange; no raw learner data, shared database or per-lesson network dependency. Default OFF until accepted.

#### Scenario: Bounded bridge acceptance
- **WHEN** Either service or integration is unavailable
- **THEN** the other remains independently operational without fabricated eligibility

### Requirement: Platform compatibility
Parent integration MUST preserve shared ranking policy and platform-specific eligibility for Android Direct/Play, iPhone PWA and Telegram Mini App; Desktop remains unchanged and Shop-only identity is excluded from learner cohorts.

#### Scenario: Platform compatibility acceptance
- **WHEN** A Shop customer obtains a Global ID without learning enrollment
- **THEN** learner registration and conversion denominators are unchanged

### Requirement: S14.01a Scoped parent data authority
The P7 business bridge MUST exchange only verified milestone proof/scoped identity, eligible catalog/claims and parent confirmation, necessary admin entry/alerts/aggregates and S12.04d signals. Parent owns raw learning, PRO and ranking; Shop owns commerce; LakLak external authority. No shared DB or per-lesson request.

#### Scenario: S14.01a Scoped parent data authority acceptance
- **WHEN** Shop unavailable or parent rejects claim
- **THEN** learning continues, no local entitlement grant; standalone Shop and authorized existing service remain independent.

### Requirement: S14.02a Interservice authentication
Bridge MUST use verified compatible HTTPS server-held scoped directional credentials, sender/recipient/expiry/replay and account binding, rotation/revocation, durable idempotency; no client secrets or custom crypto scheme. Parent admin entry only after verified auth compatibility.

P3 MUST use HSK AI as sole customer issuer. Use code, S256 PKCE, authenticated exchange, exact redirect, state and nonce. Verify signature, issuer, audience, subject, expiry and owner per PLAN §3A.

#### Scenario: ID-03 Reject invalid exchange and replay
- **WHEN** callback races a duplicate or presents a substituted issuer, owner, return target, state, PKCE proof, expired code or invalid signature
- **THEN** only customer proof qualifies, never service, admin, linking, QR or P7 tokens. At most one correctly bound exchange succeeds and no invalid exchange can change customer, grant admin or mutate an order

#### Scenario: ID-07 Browser and native continuity
- **WHEN** Safari, installed PWA, Telegram WebView or Android Direct or Play cannot establish initiator continuity
- **THEN** no secret crosses the URL, no attacker browser is authorized, interactive authentication remains available and desktop learner behavior is unchanged

#### Scenario: ID-07 Parent sessions and platform entry
- **WHEN** the existing HSK AI browser, Telegram or Android path opens a Shop destination
- **THEN** check the original actor, purpose and session. A learner-only handoff, deep link or generic registration cannot issue Shop access. Preserve existing learner routes, verify each host and require interactive proof where continuity fails.

#### Scenario: ID-07 Supported Google context
- **WHEN** Google cannot be used in the Instagram browser
- **THEN** start and finish in a supported browser with only public product selection transferred. Preserve Shop purpose. No cross-browser session, private draft in URL or forced Telegram login.

#### Scenario: S14.02a Interservice authentication acceptance
- **WHEN** Credential revoked or replayed milestone proof
- **THEN** deny affected operation, no duplicate grant or cross-account access; independent workflows continue.

### Requirement: S14.03a Asynchronous sync and recovery
P7 business bridge MUST default OFF, use bounded asynchronous versioned eligible snapshots, freshness, durable pending events and owner kill switch. Suppress stale offers, defer dependent claims on outage. P3 identity reconciliation pauses independently on issuer outage; recover idempotently and reconcile unknown/conflicts before retry.

#### Scenario: ID-05 Partial outage and rollback
- **WHEN** the issuer is unavailable, revocation freshness expires or P7 is switched off
- **THEN** P7 alone cannot disable login, stale federated proof cannot grant access, eligible verified local service continues and recovery cannot reissue a session from a mapping event

#### Scenario: S14.03a Asynchronous sync and recovery acceptance
- **WHEN** Either system fails then recovers
- **THEN** core learning and Shop continue independently; no duplicate identity/grant/order or silent mapping overwrite.

### Requirement: S14.04a Parent client parity
One parent ranking policy MUST cover iPhone PWA, Telegram Mini App, Android Play/Direct with shared account caps/dismissal/source flags; Desktop unchanged. Platform-specific destinations require actual verified rules. Reconcile current parent NXT and auth/promo/checkout/learning contracts before separate approved integration.

#### Scenario: S14.04a Parent client parity acceptance
- **WHEN** Android Play disallows affected outbound action
- **THEN** disable only unsupported action; preserve learning and cross-device cap; no parent mutation without approval/CI.

