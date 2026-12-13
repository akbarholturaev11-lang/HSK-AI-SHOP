## ADDED Requirements

### Requirement: Stable public QR
Product/batch QR MUST use allowlisted stable first-party destinations, print export and attribution without secrets, personal data or entitlement grants.

#### Scenario: Stable public QR acceptance
- **WHEN** A QR destination changes
- **THEN** existing QR remains valid only through the authorized route

### Requirement: Parent-authoritative reward
Premium per-unit claims, eligible learner milestone coupons and promotion budgets MUST rely on parent authority, unique claims and verified eligibility; no gambling or fabricated grants.

#### Scenario: Parent-authoritative reward acceptance
- **WHEN** Two devices claim the same code or the bridge is disabled
- **THEN** at most one authorized grant occurs; otherwise no claim is activated

### Requirement: S10.01a Public QR and print
Public product/batch QR MUST use stable allowlisted first-party managed destinations, no secrets/private data or entitlement; export genuine PNG/SVG/batch, approved two-sided branded CTA/thanks card, verify physical decoding/contrast/quiet zone and packaging permission.

#### Scenario: S10.01a Public QR and print acceptance
- **WHEN** Public QR scanned or destination changed
- **THEN** track scan not purchase/entitlement; stable code routes only to authorized target, no reprint needed for eligible change.

### Requirement: S10.02a Per-unit claim
Premium per-unit QR MUST be opaque random code with configured benefit/eligibility/deadline/budget. Scan alone does not consume; authenticate eligible parent account, reserve idempotently and consume only confirmed parent-authoritative successful claim. Pending/unknown/expired/revoked/claimed distinct.

#### Scenario: S10.02a Per-unit claim acceptance
- **WHEN** Concurrent scan/claim on two devices or parent timeout
- **THEN** at most one confirmed grant; reconcile unknown before repeat, no scan-only consumption or Shop-local entitlement.

### Requirement: S10.03a Account-aware benefit
Parent verified entitlement MUST determine new/FREE/TRIAL/PRO offer eligibility; new registration, eligible FREE offer, compatible trial or next renewal benefit only as supported. Preserve current trial/PRO, disclose terms/expiry, no unapproved stacking/billing.

#### Scenario: S10.03a Account-aware benefit acceptance
- **WHEN** Active PRO or trial has incompatible benefit
- **THEN** no code consumption or entitlement reduction; explain unavailable/pending; exact values and provider terms open.

### Requirement: S10.04a Milestone coupon
Coupon MUST require parent-verified configured XP/Streak/level milestone, one grant per account/milestone, budget and actual LakLak valid code. Owner-managed verified pool fallback if no API; copy/click not redemption; no raw learner data.

#### Scenario: S10.04a Milestone coupon acceptance
- **WHEN** Same milestone claimed twice or code validity unknown
- **THEN** one eligible grant only; unknown suspended; verified redemption separate, learning unaffected.

### Requirement: S10.05a Campaign controls
Canonical campaigns MUST support per-unit PRO and milestone LakLak coupon types with configured benefit, eligibility, count, budget TJS, validity and lifecycle. Owner financial activation, actual provider/code evidence, atomic reservations, immutable accepted terms; no chance/gambling. Funnel separates scan/registration/lesson/PRO.

#### Scenario: S10.05a Campaign controls acceptance
- **WHEN** Campaign paused after valid grants or budget exhausted
- **THEN** preserve granted rights; no extra grants, fabricated redemption or conversion without comparable denominator.

