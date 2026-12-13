## 1. Discovery and applicable design gates

- [ ] 1.1 Complete independent clause-level reconciliation of individual requirements, exclusions and cross-stage dependencies against pinned PLAN; refine decision-specific scenarios into executable acceptance cases before affected implementation.
- [ ] 1.2 Resolve G0 evidence and financial settings for affected scope; verify legal/Sharia and actual provider constraints; keep unknown facts open. Continue the existing G0-01–07 register; documentation and repository evidence pass recorded, actual evidence still open. Use existing PLAN C01–C15/B01/A01–A07/Q01–02/H01 inventory for independent non-production design preparation; do not finalize affected flows before their evidence gates.
- [ ] 1.3 Approve shared Penpot baseline and complete scope-specific DG; align OpenSpec, revalidate and obtain separate implementation authorization.

## 2. Scope contracts and implementation packages (not authorized)

- [ ] 2.1 P1 Shared foundation: S02, S03 identity dependencies, S05, S13, S15. Deliver minimal shared durable job/outbox, operation identity, evidence references, fencing/recovery and scoped API authorization before dependent P2/P3/P4 operations (PLAN L329–331); P5 extends, not replaces, foundation. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.
- [ ] 2.2 P2 Catalog and admin: S01, S03–S04, S06, S11; shared product/offer/source evidence and owner takeover. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.
- [ ] 2.3 P3 Order and quote: S03–S05, S07, S08; verified identity, deadlines, consent and receipt routing. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.
- [ ] 2.4 P4 Finance, procurement, custody and stock: S07–S09, S11, S13; independent China and LakLak activation gates. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.
- [ ] 2.5 P5 Agent interoperability, QR, organic marketing and analytics: S06, S10, S12, S16; only applicable dependencies before each release. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.
- [ ] 2.6 P6 Scope acceptance: applicable S17/S18, real-device, legal/provider, finance, recovery and CI evidence. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.
- [ ] 2.7 P7 Deferred parent integration: S03.02f/g, S10, S12, S14; separate parent PR and bridge OFF. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.
- [ ] 2.8 P8 Separate authorized release and operational handoff: S16–S18. Refine exact source contracts, dependency, negative cases and tests before authorized work; record tested SHA and evidence.

## 3. Acceptance and release

- [ ] 3.1 Run applicable CI/S1, invariant/concurrency/failure, security, migration/recovery, visual/accessibility and real-device tests; do not mark unrun tests complete.
- [ ] 3.2 Obtain separate owner release approval for each ready scope; keep unready features and bridge disabled.
