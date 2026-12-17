## Why

Move Shop planning into scoped, durable OpenSpec artifacts without losing approved business decisions. Canonical source: [PLAN.md v1.162](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/8cdada924b1264cb84fe7811ff0da08657179416/PLAN.md).

## What Changes

- **BREAKING** for the draft login contract: [customer SSO](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/8cdada924b1264cb84fe7811ff0da08657179416/PLAN.md#L866) moves to P3. Existing HSK AI customers can enter Shop without registering again. A first-time Shop buyer needs no learning membership. P7 remains independently gated.

- 18 scoped capability drafts: 188 decision-specific contracts mapped to 157 approved decisions, 50 cross-cutting requirements and the phased execution contract; 25 original critical boundary scenarios retained.
- Direct source acceptance and specific critical negative cases; preserve all source clauses and exclusions by reference.
- One blocker register and one scoped task list. No application code or production action.

## Capabilities

### New Capabilities

- business-scope: S01 and individually linked decisions.
- shop-foundation: S02 and individually linked decisions.
- design-and-identity: S03 and individually linked decisions.
- customer-journeys: S04 and individually linked decisions.
- telegram-notifications: S05 and individually linked decisions.
- catalog-and-agents: S06 and individually linked decisions.
- orders-and-quotes: S07 and individually linked decisions.
- payments-and-finance: S08 and individually linked decisions.
- procurement-cargo-inventory: S09 and individually linked decisions.
- qr-and-rewards: S10 and individually linked decisions.
- admin-workflows: S11 and individually linked decisions.
- marketing-recommendations: S12 and individually linked decisions.
- data-api-recovery: S13 and individually linked decisions.
- parent-integration: S14 and individually linked decisions.
- security-privacy: S15 and individually linked decisions.
- analytics-operations: S16 and individually linked decisions.
- quality-and-release: S17 and individually linked decisions.
- phased-readiness: S18 and individually linked decisions.

### Modified Capabilities

None; standalone Shop runtime is not implemented.

## Impact

Proposed Shop frontend, Worker/D1/R2, Telegram, agent operations, finance and deferred parent bridge. No parent runtime change. Source text remains controlling until independent clause-level reconciliation; a strict pass is structural, not semantic or runtime acceptance.
