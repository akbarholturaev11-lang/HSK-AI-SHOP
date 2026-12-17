## ADDED Requirements

### Requirement: Shared design gate
Each release scope MUST use one approved versioned Penpot design system and complete applicable prototype before implementation, with TJ/RU, verified licensed Inter or explicitly approved accessible alternative, accessible states and responsive navigation.

#### Scenario: Shared design gate acceptance
- **WHEN** A scope has unapproved material UI behavior
- **THEN** its implementation is blocked without blocking an independently approved scope

### Requirement: Independent customer identity
Shop MUST preserve a stable verified internal customer identity with minimal progressive data, safe Telegram handoff and independent parent association; an HSK AI account opened through Shop MUST NOT enroll a learner.

#### Scenario: Independent customer identity acceptance
- **WHEN** A forwarded login link is opened by someone other than its initiating customer
- **THEN** the link alone cannot authorize an attacker session

### Requirement: Canonical navigation
Customer interfaces MUST retain Home, Order and Profile, verified LakLak preference and supported China offers, without an extra cart tab.

#### Scenario: Canonical navigation acceptance
- **WHEN** The preferred LakLak offer is unverified
- **THEN** the UI suppresses the unsupported stock claim and offers only eligible alternatives

### Requirement: S03.01 Brand source and review
Design MUST reuse parent hsk-ai-ui reference, original verified Shop logo and measured semantic palette; light neutral mobile-first surfaces, concise copy and functional motion. Inspiration is not asset-copying authority. Owner reviews shared baseline and material flows, not every repeated control.

#### Scenario: S03.01 Brand source and review acceptance
- **WHEN** Placeholder color or copied commercial artwork is offered as final brand
- **THEN** reject until actual asset/provenance, tokens, contrast and applicable rights verified.

### Requirement: S03.02 Navigation and contextual discovery
Shop MUST retain exactly Home/Order/Profile; Home verified LakLak first; search LakLak default or verified China catalog, not live upstream search. Verified no-match CTA preserves query into Custom. One contextual ranking engine with nonpersonal fallback; no wallet or separate cart/order tab.

#### Scenario: S03.02 Navigation and contextual discovery acceptance
- **WHEN** Search source fails or filter returns empty
- **THEN** distinguish error/filter-empty from verified no-match; retain mode/query; never fabricate availability or interrupt checkout with recommendations.

### Requirement: S03.02a Custom assortment exception
Individual Custom requests MUST allow eligible educational and noneducational goods only after lawful/Sharia, safety, transport, customs and actual source checks; unclear eligibility stays pending without payment. Public educational catalog and parent recommendation scope are unchanged.

#### Scenario: S03.02a Custom assortment exception acceptance
- **WHEN** Customer requests a prohibited or unsupported noneducational product
- **THEN** reject or hold affected quote with truthful explanation; no payment, purchase or automatic catalog entry.

### Requirement: S03.02b Telegram browser handoff
Private Shop actions MUST use a verified customer session under PLAN §3A. Reuse eligible HSK AI sign-in, including accounts without Telegram. Offer Google and Telegram through HSK AI on one sheet. Keep verified Shop Telegram fallback for outages. Short-lived single-use proof binds initiating browser session and actual Telegram user; prevent replay and attacker-initiated forwarded-link takeover. Guest browsing remains; contact data is not auth. Verify the design before DG.

#### Scenario: ID-01 Existing HSK AI session or first use
- **WHEN** an eligible HSK AI owner arrives or a guest signs in
- **THEN** skip the chooser for a verified owner. Otherwise use one method for lookup or verified first creation. Never require a second bot Start. Show only outstanding acknowledgements when the owner is known.

#### Scenario: S03.02b Telegram browser handoff acceptance
- **WHEN** A forwarded, expired or replayed login token is used
- **THEN** deny takeover, preserve permissible original draft/destination and safe retry; no unauthenticated fallback.

#### Scenario: S03.02b Telegram browser handoff cross-stage boundary
- **WHEN** An attacker initiates login in their own browser and sends its bot link to another customer
- **THEN** opening the link alone cannot authorize the attacker's browser; require evidence of a safe verified handoff before accepting the design.

### Requirement: S03.02c Stable local identity
All customer commerce records MUST reference provider-independent local ID; verified Telegram identity uniquely resolves same customer across browser/Mini App. Bind the HSK AI client subject without rekeying. No automatic merge.

Shop MUST use the same logical HSK AI account both ways with isolated sessions and guest browsing. Shop entry MUST NOT require a course profile, Telegram for verified HSK AI customers or native install.

#### Scenario: ID-01 First entry from either product
- **WHEN** an eligible HSK AI session without Telegram opens Shop or a new buyer starts in Shop then enters learning in the same issuer browser
- **THEN** resume the verified account without a second routine login, keep Inbox accessible, use verified Push for a new order without Telegram and create a learner only on intentional learning enrollment

#### Scenario: ID-01 One sign-in action for first and return visits
- **WHEN** a buyer continues with a verified provider through HSK AI for the first time and later uses the same identity from a new device
- **THEN** resolve the existing owner before any create. Confirm again when needed. Preserve the same Shop history and avoid learner onboarding, trial activation, reminders and referral events until explicit learning entry.

#### Scenario: ID-02 Restore only the intended action
- **WHEN** login returns to a changed quote or abandoned private draft
- **THEN** revalidate terms and ownership, never auto-submit or reset a deadline, and clear previous private state on account change

#### Scenario: S03.02c Stable local identity acceptance
- **WHEN** Repeated login or different customer with same display name
- **THEN** same verified identity resolves same history; other account denied; direct Shop Google/Apple adapters remain deferred and no parent DB credential used.

### Requirement: S03.02d Global ID is correlation only
Ecosystem Global ID MUST be opaque stable correlation, never auth or proof itself. Preserve independent internal keys, separate databases and verified ownership association; no merge by matching contact/name or equal numeric local IDs.

#### Scenario: S03.02d Global ID is correlation only acceptance
- **WHEN** Two users share email/name or local numeric ID
- **THEN** no automatic merge, rekey or cross-product access; only approved verified mapping can correlate authorized data.

### Requirement: S03.02e One brand independent domains
Shop and learning MUST support one coherent brand/business and authorized consolidated analytics without sharing domain databases, runtime or unrestricted personal records. Parent authority and default-OFF bridge preserved; no standalone identity server.

#### Scenario: S03.02e One brand independent domains acceptance
- **WHEN** One module is offline while other has an existing verified user
- **THEN** core operation continues independently; no duplicate identity claim, learner history clone or mandatory parent dependency.

### Requirement: S03.02f Parent-issued Global identity
Parent MUST be sole canonical Global ID issuer under P3 independent of P7; local verified Telegram account and commerce remain independent. Offline/disabled/unresolved mapping stays pending, never independently mint canonical ID; reconcile idempotently after recovery.

#### Scenario: ID-04 First learning entry after shopping
- **WHEN** a Shop buyer opens a learning link twice concurrently or an existing learner returns from Shop
- **THEN** create at most one learner on explicit enrollment. Keep prior progress and eligibility, count only real learner entries and grant no additional trial for shopping.

#### Scenario: S03.02f Parent-issued Global identity acceptance
- **WHEN** New verified Shop account registers while parent unavailable
- **THEN** local purchase possible; later request canonical issuance without learner enrollment; conflicts stay pending without local rekey or unauthorized access.

#### Scenario: S03.02f critical boundary
- **WHEN** HSK AI creates a shared account for a Shop buyer before learner signup
- **THEN** the identity association does not create learner enrollment, activity, audience membership or alter conversion denominators

### Requirement: S03.02g Verified automatic association
The Telegram path MUST associate only unambiguous server-verified same actual Telegram account ownership in both systems, without redundant routine confirmation. Use scoped inter-service proof, unique mapping, consent and revocation; conflict needs verified resolution.

#### Scenario: S03.02g Verified automatic association acceptance
- **WHEN** Two simultaneous association requests or mismatch between verified identities
- **THEN** one canonical mapping for same verified identity; mismatch/conflict never overwrites or merges; association alone issues no session and grants no data export.

### Requirement: S03.02h Progressive customer data
Shop MUST assign local ID, verified provider identity, registration and necessary activity timestamp; collect language and only necessary recipient name/phone/address progressively. Pickup needs no residential address. No birthdate, gender or email at initial sign-in; preserve submitted snapshots.

#### Scenario: S03.02h Progressive customer data acceptance
- **WHEN** Guest signs in or selects a warehouse pickup locality
- **THEN** minimal account created; locality may be saved without home address; later profile edits never rewrite accepted order details.

### Requirement: S03.03a Shared product card
Every product list MUST use shared minimal card, two-column mobile grid, square image, TJS price, name, truthful offer status and independent favorite heart; no visible hashtag clutter or duplicate cards.

#### Scenario: S03.03a Shared product card acceptance
- **WHEN** Tap heart then card on dual-offer product
- **THEN** heart does not navigate; saved state requires real ownership; card opens canonical detail with independent offers.

### Requirement: S03.03b Shared interaction states
UI MUST reuse canonical components, one dominant primary action where applicable, subordinate alternatives, toast for nonblocking feedback, explicit confirmation for important/irreversible action, geometry-matched local skeletons and reduced motion. All controls define focus/pressed/loading/disabled/error/success states.

#### Scenario: S03.03b Shared interaction states acceptance
- **WHEN** Local fetch fails or submit is double-tapped
- **THEN** unaffected UI stays usable; retry preserves safe intent; no false success or dead controls; review visual/accessibility evidence before acceptance.

### Requirement: S03.03c Light theme only
Launch MUST use shared semantic tokens and verified original logo, light theme only. No theme toggle or guessed brand HEX values; dark mode deferred.

#### Scenario: S03.03c Light theme only acceptance
- **WHEN** Unverified placeholder palette or dark-mode switch is introduced
- **THEN** block deviation pending approved actual brand evidence; test contrast in supported light theme.

### Requirement: S03.03d Baseline design dimensions
Shared tokens MUST use type 24/20/16/14/12 CSS px, spacing 4/8/12/16/24/32, mobile padding 16, grid gap 12, radii 8/12/16, button 48, touch target at least 44x44, images 1:1, icons 24. Verify Inter license and TJ/RU glyphs; no rigid clipping.

#### Scenario: S03.03d Baseline design dimensions acceptance
- **WHEN** Text scaling or Cyrillic font coverage fails
- **THEN** preserve accessibility; reconcile exception or licensed alternate with owner; no silent substitute or invented brand HEX.

### Requirement: S03.03e Scope design approval
Each implementation scope MUST obtain owner approval of versioned common design system and complete clickable prototype including shared dependencies and all material customer/operator flows, roles, locale/responsive and applicable states. Later scope need not block earlier approved scope; no implementation including backend before its DG.

#### Scenario: S03.03e Scope design approval acceptance
- **WHEN** A shared component is approved but a material payment/consent path is not
- **THEN** affected scope remains blocked; routine repeated control uses common contract once; new material deviation requires owner approval.

#### Scenario: S03.03e critical boundary
- **WHEN** An independently releasable scope has approved design but a later scope remains unapproved
- **THEN** only the first scope may advance through aligned OpenSpec and explicit implementation authorization; complete design coverage of later scopes remains required

### Requirement: S03.03e Local Penpot handoff evidence
Design workflow MUST use one editable local Penpot project on existing Mac/Docker. Verify actual official MCP access by Codex, Claude Code and Antigravity, controlled component/token/prototype edit, cross-client readback and portable export/backup. Sequential edits, no competing copies or public tunnel/paid service.

#### Scenario: S03.03e Local Penpot handoff evidence acceptance
- **WHEN** A cloud client cannot reach localhost or a client cannot edit a prototype
- **THEN** record actual unsupported capability/manual fallback; do not claim roundtrip or DG pass from protocol alone.

### Requirement: S03.04 Accessible real-device acceptance
Shop MUST support Android/iPhone browser, tablet/desktop, complete TJ/RU without clipping; visible focus, semantic labels, screen-reader announcements, alt text, resize/reduced motion, keyboard/safe area, local slow-network recovery. CI and real-device evidence required.

#### Scenario: S03.04 Accessible real-device acceptance acceptance
- **WHEN** Slow connection and enlarged text on iPhone or Android
- **THEN** primary tasks remain accessible, preserve draft/back state; missing applicable real-device evidence blocks acceptance.

