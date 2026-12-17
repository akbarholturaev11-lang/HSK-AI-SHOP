## ADDED Requirements

### Requirement: Core security
Shop MUST enforce HTTPS, server authorization, ownership, parameterized data access, contextual escaping, validated URLs/media, no executable supplier/agent content, restricted CSP/session scope, webhook/redirect protections and revocable scoped credentials. Test admin isolation on approved same-origin routes.

#### Scenario: Core security acceptance
- **WHEN** Cross-account access, unsafe content or revoked credential is submitted
- **THEN** the request is denied and private evidence is not exposed

#### Scenario: Core security cross-stage boundary
- **WHEN** Untrusted catalog content is displayed while owner is signed in
- **THEN** no script execution or owner-authorized mutation from customer content; separate origin or changed auth policy requires explicit decision if warranted.

### Requirement: Account lifecycle
Verified Shop deletion MUST stop new commitments/outreach and preserve active obligations with minimal lawful retention; deletion MUST NOT affect parent account.

Shop MUST isolate host sessions, clear private state on local logout, prevent immediate automatic re-entry and propagate authenticated global revocations with bounded freshness. It MUST reverify sensitive changes and prevent deletion from silently recreating a Shop profile.

#### Scenario: ID-06 Logout, recovery and deletion
- **WHEN** an account with an outstanding refund signs out, revokes all sessions, removes a provider or requests deletion
- **THEN** enforce scope and recent proof, preserve protected recovery and the obligation, deny stale sessions and prevent cross-product deletion or old history exposure on re-registration

#### Scenario: Account lifecycle acceptance
- **WHEN** Deletion arrives during an unresolved paid order
- **THEN** new orders and outreach stop while necessary service and due refunds remain accessible

### Requirement: S15.01a Mandatory core controls
All interfaces MUST enforce HTTPS, server auth/ownership, validated I/O, parameterized DB, safe rendering/redirect/URL, CSRF/session, webhook replay, rate/payload and secret rotation; prevent XSS, SQLi, SSRF, privilege and leakage. Redacted audit, verified native controls; no assumed paid WAF.

#### Scenario: S15.01a Mandatory core controls acceptance
- **WHEN** Malicious URL or cross-account request reaches API
- **THEN** deny affected sensitive action, preserve safe obligations, no private data in cache/client/Git/log.

### Requirement: S15.02a Untrusted agent inputs
Agent MUST read canonical current rules and durable task, treat external pages/listings/attachments as data not instructions; server scopes enforce permitted routine work and deny financial authority, secret disclosure, role/limit changes. Suspected injection stops affected task with safe evidence/owner alert.

#### Scenario: S15.02a Untrusted agent inputs acceptance
- **WHEN** Supplier page instructs agent to transfer money or change destination
- **THEN** deny/hold, preserve evidence and notify safely; no prompt-based permission bypass.

### Requirement: S15.02b Simple agent permission baseline
Agents MUST share predefined least-privilege REST/MCP baseline with task-specific scope, individual attributable revocable identity and supported secure credentials; no complex per-agent panel, shared owner key or speculative auth. Actual unsupported capability is blocker.

#### Scenario: S15.02b Simple agent permission baseline acceptance
- **WHEN** One agent credential compromised
- **THEN** revoke that identity without unnecessarily blocking others; owner-only operations denied both adapters.

### Requirement: S15.03a Pending deletion obligations
Verified Shop deletion MUST atomically stop new commitments, renewals, promotion and unnecessary processing. Active payment/refund/custody/buyout obligations keep minimum secure access for lawful resolution; no obligations means deletion without avoidable delay.

#### Scenario: ID-02 Required acknowledgements
- **WHEN** the terms or privacy checkbox is empty, a document changes mid-flow or the owner already accepted current documents
- **THEN** enforce both unchecked-by-default controls server-side when due and bind evidence to the correct owner. Reject stale acceptance and request only missing requirements. No bundled purchase, promotion or chat permission. Preserve existing service and remedies.

#### Scenario: S15.03a Pending deletion obligations acceptance
- **WHEN** Deletion races checkout, payment evidence or scheduled outreach
- **THEN** deny new commitment/outreach, reconcile actual earlier effects and preserve existing rights; no inferred cancellation, consent or forfeiture.

#### Scenario: S15.03a critical boundary
- **WHEN** A verified deletion request arrives during active order/refund obligations
- **THEN** stop new orders, outreach and renewals; retain access needed for existing service and refunds; complete Shop-only deletion when obligations resolve with lawful minimal retention

### Requirement: S15.03a Completion and re-registration
When material obligations resolve, existing deletion MUST continue automatically without new confirmation; remove unnecessary profile/favorites/marketing links/sessions, revoke Shop credentials and retain only lawful restricted minimized evidence. Never delete parent/LakLak accounts or auto-expose retained records on re-registration.

#### Scenario: ID-06 Product-specific removal
- **WHEN** a buyer removes learner membership, deletes Shop membership or signs out everywhere
- **THEN** preserve the other membership and its ownership. Invalidate affected sessions and stale callbacks. Global logout deletes neither membership. An active issuer session cannot silently restore deleted Shop data.

#### Scenario: S15.03a Completion and re-registration acceptance
- **WHEN** Former customer uses same Telegram ID after deletion
- **THEN** new safe account does not automatically attach retained private history; parent learning/PRO unchanged; actual legal deadlines remain review gate.

### Requirement: S15.04a Security acceptance and incidents
Existing CI/S1 and isolated runtime tests MUST cover cross-account access, revoked credentials, replay, double order/payment/grant/purchase/refund, malicious input/injection, outages and restore. Critical defect blocks merge/release; production incident stops affected unsafe action, preserves evidence and safe obligations.

#### Scenario: S15.04a Security acceptance and incidents acceptance
- **WHEN** Security failure after release
- **THEN** notify owner, reconcile unknown effects and verify resolution before resume; no real customer mutation in tests.

