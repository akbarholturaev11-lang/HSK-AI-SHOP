## Context

[PLAN.md v1.165](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md) is the approved business source. Source-bound technical drafts remain applicable: [logical ERD](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L340-L440), [field dictionary](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L441-L585), [state/transition matrix](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L586-L745), [REST/MCP and UI control trace](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L746-L858), [packages and readiness](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L310-L336). These are not physical migrations or implemented endpoints.

## Goals / Non-Goals

- One independent Shop Worker/D1, shared frontend and backend domain authority; preserve parent Railway/PostgreSQL and external LakLak authority.
- Existing job/outbox/evidence, owner-controlled finance and deterministic backend independent of AI.
- No extra permanent servers, payment automation authority, duplicated inventory, unapproved features or premature parent bridge.

## Decisions

- S01–S02 business scope and isolation; S03–S05 design, identity and customer journeys; S06 catalog and agents; S07–S09 orders, finance, procurement and custody.
- S10–S12 QR, admin and marketing; S13 shared data/API/recovery; S14 separately gated parent integration; S15–S17 security, analytics, CI and release.
- Scope-specific DG precedes its implementation. S18.02a determines dependencies and flexible launch order, with LakLak target 15–18 January 2027.
- Each approved decision maps by stable ID to named technical contracts in [decision-traceability.json](decision-traceability.json), with exact pinned source references and excerpts. Reference-only requirements are consolidated; concrete critical boundary scenarios remain attached to applicable contracts. All operative source clauses, exclusions, owner corrections and OPEN facts remain controlling until complete semantic reconciliation; no summary supersedes them.

### Shared customer account

[PLAN §3A](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L866) governs P3 customer identity independently of the P7 business bridge. Use the existing parent backend as the sole issuer, Shop as a confidential client and separate host sessions. An opaque global mapping never authorizes a request. Verified Telegram remains a local route during an outage. Account linkage, login, notification permission and learner enrollment have different evidence. A non-Telegram HSK AI buyer can use web checkout, Inbox and existing cases. The [C11 decision table](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L892) governs Google and Telegram choice, direct HSK AI entry and draft return. Current Shop terms and privacy evidence are checked independently. A valid HSK AI session can require a new Shop acknowledgement without another sign-in.

For Telegram, authenticate with the HSK AI bot and require proof returned to the initiating browser. Do not chain a second bot into login. Before a new inquiry or checkout require verified Shop Web Push or Shop bot updates under C14.5. C14.6 covers installation and browser handoff. A private verified destination with explicit delivery consent grants only messages. Keep the web Inbox and order status available on refusal or failure.

Task 2.7 has one contract, one test matrix and one acceptance record. See [HSK AI and Shop responsibilities](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/f44616842911ad7c129d52ab670a6e05de87624f/PLAN.md#L980). HSK AI resolves the person before deciding whether a learner profile is needed. A Shop entry can create an account without a learner, referral, trial or learning event. An explicit request to start learning creates at most one membership or resumes existing progress. The same account must survive concurrent login, method changes and product-specific deletion within the approved scope.

Migrate verified provider links before enabling issuance. Keep legacy clients on compatible reads and one authoritative writer. Shop maps a client-scoped opaque subject to its existing customer key. Unknown or conflicting ownership stops private access until verified. Retain migration and revocation history through rollback. P6 reuses both repositories’ test results and repeats the real customer journeys.

## Risks / Trade-offs

- A central issuer increases outage and revocation impact. Bound federated session freshness, enforce local revocation and isolate optional host shortcuts. Never share cookies across subdomains. Unrelated unlinked accounts cannot be safely deduplicated without proof.

- Actual carrier release/tariffs, LakLak seller/custody/fees, bank/merchant, sourcing, funding and runner evidence remain open. Qualified Hanafi-oriented Sharia and Tajik legal review required where applicable.
- Shared Cloudflare and runner dependencies require recovery evidence; D1/R2 and external effects are not atomic. S02.05/S13.04a require minimal provider boundaries and portable recovery evidence now; future Railway/PostgreSQL move is separately authorized with a single writer/dispatcher, verified conversion and safe rollback. No second runtime now.
- Source linking and exact source excerpt checks are not independent semantic equivalence or implementation tests. Source remains intact until detailed migration review.

## Migration Plan

Use additive nullable bindings, audit legacy collisions, verify unique owners with fixtures and stage both issuer and client behind independent switches. Restore and reconcile revocations before enabling sessions. Rollback stops exchanges, invalidates affected sessions and keeps orders and verified local recovery intact. Follow §3A ID-01 through ID-07.

Review decision-specific requirements and linked technical contracts, resolve applicable blockers, align approved Penpot design, obtain explicit implementation authorization, and implement/test existing packages by dependency. CI validates checked-in draft artifacts; no automatic deployment or merge.

## Open Questions

See [open-decisions-register.md](open-decisions-register.md). No unknown item is treated as resolved.
