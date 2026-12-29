# Tasks

**Planning only.** Begin with 1.1 for one selected scope. [PLAN](../../../PLAN.md) owns decisions. [Design](design.md) maps old IDs and shared contracts. [Open evidence](open-decisions-register.md) controls what can proceed. No production, spend, merge or implementation authority follows from checking a box.

**Use one step at a time.** Run `python3 .github/scripts/shop-task.py 1.1` from the Shop root. It displays the check, proposed target, dependency status, applicable gate references, source locations and linked scenarios. Use the printed ID, not the CLI ordinal. Read the full applicable pinned source and exclusions. Recheck paths on the working head. HSK/ denotes the separate HSK-AI-Bot checkout. Never copy private Shop facts into that repository.

**Execution.** Complete group 1 for the affected scope before starting its code. After lists direct prerequisites. A term such as custom=9.2 applies when the named scope or feature is selected. See [scope names](design.md#release-selection). Unrelated routes need no placeholder work. For a shared step, record each applicable scope independently. Keep the checkbox open until every applicable case passes. Require a reviewer for unresolved owner, money, identity, provider, schema or security decisions. Continue authorized independent work when a dependency is missing.

**Finish each step.** Include its tests and affected contract updates in the same change. Exercise the positive and negative paths plus the linked scenarios that apply to this step. Use the step number as the test key. Record the actual SHA, environment, result, evidence link, required signoff and rollback in the existing PR per [acceptance rules](design.md#evidence). No fabricated run, silent feature cut or parallel tracker. Batch compatible small steps after their checks. One review can cover several steps.

**Conditional joins.** 7.17 closes PLAN 2.7 as a single paired outcome. 17.5 needs each selected walkthrough from 17.1–17.4 plus every enabled capability and its actual evidence. 18.1 needs verified standalone commerce. 18.7 requires the enabled members of 18.2–18.6. 19.1 includes 18.7 only for P7. See [release selection](design.md#release-selection).

**Кичик моделга бериладиган топшириқ**

> Мен берган қадам рақами ва йўналиш бўйича ишла. Аввал python3 .github/scripts/shop-task.py ID --source буйруғида ID ўрнига қадам рақамини қўй. Рухсат, боғлиқ ишлар, тегишли талаблар ва мавжуд файлларни текшир. Рухсат фақат режага берилган бўлса, дастур кодини ўзгартирма. Рухсат берилган иш учун аввал кутилган натижа ва хато ҳолатини белгила. Фақат шу қадамни бажар, мос тестларни ишга тушир. Натижада қадам рақами, ўзгарган файллар, синов буйруғи ва натижаси, қолган тўсиқ ва тиклаш усулини ёз. Далилсиз ёпма. Келишилмаган тўлов ёки хавфсизлик қарорини ўзинг чиқарма.

**Planning checks** from the repository root with @fission-ai/openspec 2.0.0 installed

    python3 .github/scripts/verify-openspec-trace.py
    openspec validate hsk-ai-shop-discovery --strict
    openspec instructions apply --change hsk-ai-shop-discovery --json > /tmp/shop-apply.json
    python3 .github/scripts/shop-task.py --check --apply /tmp/shop-apply.json
    python3 .github/scripts/shop-task.py 19.1 --scope laklak --path

## 1. P0 — Resolve one delivery scope and its design

Applicable gates: G0-01 G0-02 G0-03 G0-04 G0-05 G0-06 G0-07 G1 G2

Recovery: Keep unverified flows labelled and the last accepted design intact.

- [ ] 1.1 Run the trace check and select the requested release slice. List affected controls, exclusions and unresolved source clauses against the pinned decisions in the existing PR. **Check** — Every changed rule has a source and a test. Reject orphaned or conflicting terms, even if strict validation passes.
  - After: - · Target: `PLAN.md + OpenSpec trace`
  - Specs: [Planning authority](specs/quality-and-release/spec.md#L3) · [S17.01a Canonical planning gate](specs/quality-and-release/spec.md#L24) · [S18.02a phased execution order](specs/phased-readiness/spec.md#L17)
  - PLAN: [L310-337](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L310-L337)

- [ ] 1.2 Classify supplier, carrier, LakLak, registration, funding and scholar evidence per applicable G0 row. Record dated source, actual owner, verified result and what is missing. **Check** — An unavailable bank record blocks its payment path. An unknown LakLak commission cannot prevent independent design work on China search.
  - After: 1.1 · Target: `open-decisions-register.md`
  - Specs: [Independent scope gates](specs/phased-readiness/spec.md#L3)
  - PLAN: [L315-319](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L315-L319)

- [ ] 1.3 Verify original logo, typography and color sources. Build the shared light components at approved mobile and desktop sizes. Round-trip one editable board via local MCP and restore the export. **Check** — Both clients can reopen layers. Reject flattened assets, clipped TJ glyphs or guessed brand values.
  - After: 1.1 · Target: `Penpot / shared library`
  - Specs: [Shared design gate](specs/design-and-identity/spec.md#L3) · [S03.01 Brand source and review](specs/design-and-identity/spec.md#L24) · [S03.03c Light theme only](specs/design-and-identity/spec.md#L138) · [S03.03d Baseline design dimensions](specs/design-and-identity/spec.md#L145) · [S03.03e Local Penpot handoff evidence](specs/design-and-identity/spec.md#L163)
  - PLAN: [L810-843](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L810-L843)

- [ ] 1.4 Verify both archive blobs and apply the approved positioning to a TJ and RU product page. Map each benefit and CTA to evidence. **Check** — Both languages lead to the same available action. Remove unproved claims, countdowns and rejected lead funnels.
  - After: 1.1 · Target: `Penpot / copy`
  - Specs: [Marketing quality](specs/quality-and-release/spec.md#L17) · [S17.03b Original marketing skills copy review](specs/quality-and-release/spec.md#L49) · [S17.03f Specialist positioning](specs/quality-and-release/spec.md#L63)
  - PLAN: [L279-295](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L279-L295)

- [ ] 1.5 For one scope map every applicable screen below to editable boards, each action to a destination, error and return. Exercise the principal journey with actual constraints from 1.2 before signoff. **Check** — Record version and owner acceptance in G2. A dead control, missing exception or unsupported carrier assumption keeps that scope open.
  - After: 1.2 1.3 1.4 · Target: `Penpot / scoped flow`
  - Specs: [S03.03e Scope design approval](specs/design-and-identity/spec.md#L152)
  - PLAN: [L787-843](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L787-L843)

- [ ] 1.6 For one affected operation, bind the exact actor, request fields, response, side effects, permission denial, retries and unknown-result path. Resolve discrepancies against the named source and approved control. **Check** — A reviewer can derive both an allowed request and a denied request with no side effects. Do not assume unverified routes or privileges.
  - After: 1.1 · Target: `design.md + scoped spec`
  - Specs: [Shared domain services](specs/data-api-recovery/spec.md#L3) · [S13.02a Versioned unified API](specs/data-api-recovery/spec.md#L49)
  - PLAN: [L746-771](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L746-L771)

- [ ] 1.7 For the same operation map field types, uniqueness, deletion rules and guard to a proposed store. Specify a disposable concurrency probe and recovery procedure. Record unresolved D1 facts in G1. **Check** — A losing write must leave no ledger or outbox row. Keep unresolved database behavior open until tested. No production migration here.
  - After: 1.6 · Target: `design.md + scoped spec`
  - Specs: [S13.01a Atomic database guards](specs/data-api-recovery/spec.md#L24) · [S13.04a Restore and external effects](specs/data-api-recovery/spec.md#L70)
  - PLAN: [L433-439](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L433-L439) [L567-596](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L567-L596)

- [ ] 1.8 Reconcile the selected slice with approved boards and contracts, run the planning checks and record scope, exact SHA, evidence and implementation decision. **Check** — All applicable sources and G1/G2 are reconciled. Missing design evidence or explicit authority keeps code work blocked. Never infer approval from CLI status.
  - After: 1.5 1.7 · Target: `OpenSpec / PR`
  - Specs: [S17.05a Single acceptance and evidence matrix](specs/quality-and-release/spec.md#L91)
  - PLAN: [L274-276](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L274-L276) [L299-300](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L299-L300)

## 2. P1 — Isolated Shop workspace and persistence

Applicable gates: G1 G2

Recovery: Revert the isolated scaffold or restore the disposable database. Do not touch parent bindings.

- [ ] 2.1 Bootstrap one locked TypeScript workspace for React/Vite/Tailwind, Hono Worker and shared contracts. Add only local dev, tests, types, lint and build scripts. Document exact commands in AGENTS.md. **Check** — A clean locked install builds each entry offline after dependency install. Missing shared export fails typecheck. No credentials or production start needed.
  - After: 1.8 · Target: `package.json + frontend/ + backend/ + shared/`
  - Specs: [Independent authorities](specs/shop-foundation/spec.md#L3) · [S02.01 Single Shop deployment](specs/shop-foundation/spec.md#L17) · [S02.05 Shared technology contracts](specs/shop-foundation/spec.md#L56)
  - PLAN: [L329](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L329)

- [ ] 2.2 Declare local Shop binding types and isolated D1 and media fixtures with release flags disabled. Reject aliases to parent resources and missing required bindings. **Check** — A disposable Shop binding loads. A release bucket, duplicate environment or injected live token fails validation before I/O.
  - After: 2.1 · Target: `backend/wrangler.jsonc + backend/src/env.ts`
  - Specs: [Resource isolation](specs/shop-foundation/spec.md#L10) · [S02.01a Protect parent resources](specs/shop-foundation/spec.md#L24)
  - PLAN: [L306](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L306) [L329](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L329)

- [ ] 2.3 Define the v1 response and error envelope plus public health read. Specify field allowlists, typed errors, operation key for mutations and request correlation. **Check** — Schema accepts a redacted healthy response. A secret field or invalid input fails contract validation. Reads need no write key.
  - After: 2.1 · Target: `shared/src/api.ts + shared/openapi.yaml`
  - Specs: [S13.02a Versioned unified API](specs/data-api-recovery/spec.md#L49) · [S02.04 Stable routes and private access](specs/shop-foundation/spec.md#L49)
  - PLAN: [L746-770](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L746-L770)

- [ ] 2.4 Connect the health contract to the isolated Worker. Separate public, owner, customer, agent and webhook routes with deny-by-default policies. Do not call learning or market APIs on health. **Check** — Local health matches the schema with parent offline. Unknown private routes and wrong actors disclose no rows.
  - After: 2.2 2.3 · Target: `backend/src/index.ts + backend/src/health.ts`
  - Specs: [S02.02 External fact ownership](specs/shop-foundation/spec.md#L35) · [S02.03 Isolated ecosystem integration](specs/shop-foundation/spec.md#L42)
  - PLAN: [L750-764](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L750-L764)

- [ ] 2.5 Create the first additive local D1 migration and fixture runner for revision guards and operation uniqueness. Use integer minor units and stable keys. Verify actual D1 batch behavior. **Check** — Fresh and prior fixture upgrade pass. A losing conditional update produces zero dependent rows, including in the actual chosen D1 primitive.
  - After: 2.2 · Target: `migrations/ + backend/src/db.ts`
  - Specs: [S13.01a Atomic database guards](specs/data-api-recovery/spec.md#L24)
  - PLAN: [L445-451](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L445-L451) [L567-579](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L567-L579)

- [ ] 2.6 Wire locked lint, types, build, unit, contract, migration, secret and dependency checks into the existing CI policy. Keep planning checks separate and record exact scripts. **Check** — Deliberately break one local fixture to prove failure propagation then repair it. No release or parent deploy on PR.
  - After: 2.4 2.5 · Target: `.github/workflows/ + tests/`
  - Specs: [S17.02a Actual CI acceptance](specs/quality-and-release/spec.md#L35)
  - PLAN: [L275-276](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L275-L276)

## 3. P1 — One authorization layer, command journal and recovery

Applicable gates: G0-07 G1 G2

Recovery: Revoke affected credentials, fence writers and restore an isolated copy. Reconcile outstanding effects before replay.

- [ ] 3.1 Implement the actor, resource, action and field policy with customer ownership and separate operator, agent and service credentials. Check revision and revocation on writes. **Check** — Customer A reads A only. An agent may prepare but cannot confirm money. Forged role, expired session and extra field fail with no effect.
  - After: 2.6 · Target: `backend/src/auth/policy.ts`
  - Specs: [Core security](specs/security-privacy/spec.md#L3) · [S15.01a Mandatory core controls](specs/security-privacy/spec.md#L27) · [S15.02b Simple agent permission baseline](specs/security-privacy/spec.md#L41) · [S01.06 Owner agent system division](specs/business-scope/spec.md#L110)
  - PLAN: [L556-565](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L556-L565) [L768-771](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L768-L771)

- [ ] 3.2 Implement the reviewed independent operator login and scoped step-up, pause and revocation policy. Bind state changes to origin and validated session. A01.2 **Check** — A scoped pause blocks new writes in its scope, preserves existing obligations and denies stale sessions. A customer login never opens admin.
  - After: 3.1 · Target: `backend/src/auth/operator.ts + frontend/src/admin/access/`
  - Specs: [Owner authority](specs/admin-workflows/spec.md#L10) · [S11.06a Admin authority and stop](specs/admin-workflows/spec.md#L52)
  - PLAN: [L556-565](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L556-L565) [L801-804](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L801-L804)

- [ ] 3.3 Implement private evidence references with owner checks, type and size validation, short-lived authorized retrieval and redacted audit. Treat all supplier and model content as untrusted data. **Check** — A permitted receipt is private. A disguised executable, foreign evidence reference or embedded instruction cannot mutate state or appear in logs.
  - After: 3.1 · Target: `backend/src/evidence/ + migrations/`
  - Specs: [Recovery and evidence](specs/data-api-recovery/spec.md#L17) · [S15.02a Untrusted agent inputs](specs/security-privacy/spec.md#L34)
  - PLAN: [L556-565](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L556-L565)

- [ ] 3.4 Bind operation key to actor, action, payload hash and expected revision. Commit business fact, audit and outbox only for the winning guard. Store the result for retries. **Check** — Race identical requests and assert one effect and same result. Changed payload under the same key fails. Injected guard failure leaves no event.
  - After: 3.1 2.5 · Target: `backend/src/operations/ + migrations/`
  - Specs: [Deterministic backend](specs/data-api-recovery/spec.md#L10)
  - PLAN: [L590-596](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L590-L596)

- [ ] 3.5 Implement the shared dispatch queue with recipient/channel uniqueness, bounded retry, due indexing and explicit unknown result. Keep external calls outside the database transaction. **Check** — A timeout after external submission enters reconciliation. Restart cannot send a second success or scan the whole catalog.
  - After: 3.4 · Target: `backend/src/outbox/ + migrations/`
  - Specs: [Canonical notification](specs/telegram-notifications/spec.md#L10) · [S13.03a Runtime and cost controls](specs/data-api-recovery/spec.md#L63)
  - PLAN: [L534-542](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L534-L542) [L709-714](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L709-L714)

- [ ] 3.6 Implement claim, renew, fenced checkpoint, release, owner takeover and handback. Persist partial facts and evidence under one job ID. Apply priority with starvation protection. **Check** — Owner resumes partial SKU after lease loss. Late runner cannot overwrite. Policy revision recalculates only uncommitted outputs. Paid work stays first.
  - After: 3.3 3.4 · Target: `backend/src/jobs/ + migrations/`
  - Specs: [Shared durable execution](specs/catalog-and-agents/spec.md#L17) · [S06.07a Task priority and fairness](specs/catalog-and-agents/spec.md#L145) · [S06.07a Partial owner continuation](specs/catalog-and-agents/spec.md#L152) · [S06.07a Revision and uncertainty](specs/catalog-and-agents/spec.md#L163)
  - PLAN: [L513-521](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L513-L521) [L692-708](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L692-L708)

- [ ] 3.7 Expose one scoped job read and checkpoint mutation via REST and Remote MCP using identical policy and command code. Map validation errors consistently. **Check** — Claim on REST, retry the same write via MCP. One checkpoint results. A revoked agent is denied by both.
  - After: 3.6 · Target: `backend/src/adapters/ + shared/openapi.yaml`
  - Specs: [S13.02b REST and MCP authority parity](specs/data-api-recovery/spec.md#L56) · [S06.07 Provider-independent entrypoint](specs/catalog-and-agents/spec.md#L131)
  - PLAN: [L756](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L756) [L768-771](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L768-L771)

- [ ] 3.8 Export a versioned protected fixture including references, outstanding operations and revocations. Restore in isolation and reconcile unknown effects before unlocking workers. **Check** — Counts, balances and hashes match. Missing media, restored revoked sessions and an unresolved external write keep affected work quarantined.
  - After: 3.5 3.7 · Target: `backend/src/recovery/ + tests/restore/`
  - Specs: [S13.04a Restore and external effects](specs/data-api-recovery/spec.md#L70) · [S15.04a Security acceptance and incidents](specs/security-privacy/spec.md#L74)
  - PLAN: [L433-439](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L433-L439) [L567-579](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L567-L579) [L728-744](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L728-L744)

## 4. P2 — Product, SKU, offers and owner controls

Applicable gates: G0-01 G0-03 G0-07 G1 G2

Recovery: Unpublish the affected offer only. Restore through a new revision and preserve accepted snapshots.

- [ ] 4.1 Model Product, exact SKU and independent channel offers. Normalize exact pack and variant identity. Restrict public categories to approved educational goods. **Check** — Two sources for one exact pack resolve one SKU. A different pack remains distinct. Ambiguous match waits for review.
  - After: 3.8 · Target: `backend/src/catalog/ + migrations/`
  - Specs: [Canonical catalog](specs/catalog-and-agents/spec.md#L3) · [S06.01a Catalog field authority](specs/catalog-and-agents/spec.md#L31) · [S06.01e Minimal exact matching](specs/catalog-and-agents/spec.md#L70) · [S01.02 Public educational taxonomy](specs/business-scope/spec.md#L35)
  - PLAN: [L452-465](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L452-L465)

- [ ] 4.2 Attach source listings, origins, evidence time and verified terms to exact variants. Write material changes as revisions. Restore as a new revision. **Check** — A freshness poll alone does not bump material revision. A price change or restoration never edits an accepted order snapshot.
  - After: 4.1 · Target: `backend/src/catalog/sources.ts`
  - Specs: [S06.01b Multiple exact sources](specs/catalog-and-agents/spec.md#L38) · [S06.01d Material revisions and safe restoration](specs/catalog-and-agents/spec.md#L63)
  - PLAN: [L452-465](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L452-L465) [L755](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L755)

- [ ] 4.3 Validate versioned bundle definitions and component quantities. Calculate possible assembly separately from physically packed units. **Check** — With 5 A and 2 B, a kit requiring 2 A and 1 B has potential 2. It creates no stock. Reject self-reference and zero quantities.
  - After: 4.1 · Target: `backend/src/catalog/bundles.ts`
  - Specs: [S06.01c Bundle stock and cost](specs/catalog-and-agents/spec.md#L45) · [S06.01c Bundle version and channel](specs/catalog-and-agents/spec.md#L52)
  - PLAN: [L452-465](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L452-L465) [L686-691](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L686-L691)

- [ ] 4.4 Return a public projection with verified price, stock, source and freshness per offer. Route verified local zero to the eligible identical China SKU only. **Check** — Fresh local stock wins. Unknown is not zero. No disabled China offer, private cost or unverified availability leaks.
  - After: 4.2 4.3 · Target: `backend/src/catalog/offers.ts`
  - Specs: [S01.03 Independent offer authority](specs/business-scope/spec.md#L42) · [S11.02a Stockout fallback](specs/admin-workflows/spec.md#L24)
  - PLAN: [L752](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L752) [L777](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L777)

- [ ] 4.5 Draw A01.1 with exactly the approved four sections and shared owner queue slot. Connect freshness and permission states to real projections as each module lands. **Check** — One authorized path per action. Unavailable counts show unknown, never fake zero. No extra carrier or QR top-level section.
  - After: 3.2 4.4 · Target: `frontend/src/admin/shell/`
  - Specs: [Four sections](specs/admin-workflows/spec.md#L3) · [S11.01a Four admin sections](specs/admin-workflows/spec.md#L17)
  - PLAN: [L801-804](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L801-L804)

- [ ] 4.6 Build A02.1 A02.2 product list and offer editor on the same domain services. Preserve pending evidence and detect stale edits. **Check** — Save two offers for one SKU. A stale admin edit returns a conflict and no stock mutation on LakLak.
  - After: 4.5 · Target: `frontend/src/admin/products/ + backend/src/catalog/admin.ts`
  - Specs: [S06.01a Catalog field authority](specs/catalog-and-agents/spec.md#L31) · [S11.02a Stockout fallback](specs/admin-workflows/spec.md#L24)
  - PLAN: [L755](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L755) [L801](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L801)

## 5. P2 — Verified intake, media and publication eligibility

Applicable gates: G0-01 G0-07 G1 G2

Recovery: Keep partial drafts and evidence. Pause the affected publication and reconcile any external result.

- [ ] 5.1 A02.3 accepts an owner-selected channel and photos or approved links. Reuse the existing product search, job and partial editor. Record missing fields for manual continuation. **Check** — An owner screenshot completes a previously started job. Missing channel or ambiguous pack stays draft. No scrape or auto-purchase.
  - After: 4.6 3.7 · Target: `backend/src/intake/ + frontend/src/admin/intake/`
  - Specs: [Verified agent intake](specs/catalog-and-agents/spec.md#L10) · [S06.02a Verified intake evidence](specs/catalog-and-agents/spec.md#L77) · [S06.06 Explicit intake mode](specs/catalog-and-agents/spec.md#L124)
  - PLAN: [L755-756](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L755-L756) [L801](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L801)

- [ ] 5.2 Bind original evidence and rights to each SKU. Generate optimized square WebP and localized alt text only for approved images. **Check** — Approved exact color survives processing. A mismatched or unlicensed image blocks public rendering without losing the original.
  - After: 5.1 · Target: `backend/src/media/ + frontend/src/admin/media/`
  - Specs: [S06.05a Media accuracy and provenance](specs/catalog-and-agents/spec.md#L117)
  - PLAN: [L452-465](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L452-L465) [L801](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L801)

- [ ] 5.3 Select verified normally payable non-discounted cost for exact quantity with currency, time and MOQ. Schedule supported 12/24h checks through existing jobs. **Check** — A CNY 12 variant with temporary coupon 11 uses 12. Listing minimum alone, expired evidence or unsupported source yields pending.
  - After: 5.1 · Target: `backend/src/pricing/source.ts`
  - Specs: [S06.04a Periodic verification and quote evidence](specs/catalog-and-agents/spec.md#L106) · [S01.04 Quote pricing evidence](specs/business-scope/spec.md#L92)
  - PLAN: [L452-465](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L452-L465) [L755](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L755)

- [ ] 5.4 Validate localized claims, lawful goods, rights, channel, availability and reviewed price policy before website publication. Inject a fail-closed price check until the real margin policy is wired. **Check** — Synthetic eligible draft publishes once in isolation. Missing margin or revoked rights blocks it. No marketplace write or paid action.
  - After: 5.2 5.3 · Target: `backend/src/catalog/publication.ts`
  - Specs: [S06.03a Scoped autonomous publication](specs/catalog-and-agents/spec.md#L92) · [S06.03b Evidence-based offer value](specs/catalog-and-agents/spec.md#L99)
  - PLAN: [L686-691](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L686-L691) [L801](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L801)

## 6. P2 — Customer catalog and public navigation

Applicable gates: G0-07 G1 G2

Recovery: Revert components to the approved library baseline. Keep unavailable offers non-actionable.

- [ ] 6.1 Build shared card, navigation, locale, loading, error, empty and retry states against the approved boards. Test keyboard, contrast, Back and safe areas. **Check** — A failed block alone retries. TJ and RU long labels fit. Navigation restores scroll and no private state crosses users.
  - After: 4.4 1.5 · Target: `frontend/src/ui/ + frontend/src/locales/`
  - Specs: [Canonical navigation](specs/design-and-identity/spec.md#L17) · [S03.02 Navigation and contextual discovery](specs/design-and-identity/spec.md#L31) · [S03.03a Shared product card](specs/design-and-identity/spec.md#L124) · [S03.03b Shared interaction states](specs/design-and-identity/spec.md#L131) · [S04.02b Preserve allowed interaction state](specs/customer-journeys/spec.md#L152) · [S04.02c Independent loading and error recovery](specs/customer-journeys/spec.md#L159)
  - PLAN: [L793-794](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L793-L794) [L816-819](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L816-L819)

- [ ] 6.2 Implement C01.1 in the approved content order with channel-aware cards, language and authenticated Inbox entry. Use TJS. Keep guest discovery public. **Check** — A foreign visitor can browse. Delivery eligibility follows actual supported Tajik destination, not IP. Stale stock disables its CTA only.
  - After: 6.1 · Target: `frontend/src/catalog/home/ + backend/src/catalog/list.ts`
  - Specs: [Truthful shopping journey](specs/customer-journeys/spec.md#L3) · [S04.01a Home content order](specs/customer-journeys/spec.md#L17) · [Regional eligibility](specs/business-scope/spec.md#L10) · [S01.01 Market and language](specs/business-scope/spec.md#L24)
  - PLAN: [L752](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L752) [L793](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L793)

- [ ] 6.3 Implement C02.1 C02.2 C02.3 search, filters, sort and no-match continuation. Preserve query and source on Back. **Check** — Clear removes the query only as specified. Retry a failed search without displaying no-match. A true empty result pre-fills Custom.
  - After: 6.2 · Target: `frontend/src/catalog/search/`
  - Specs: [S04.01b Search control semantics](specs/customer-journeys/spec.md#L24)
  - PLAN: [L793](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L793) [L817](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L817)

- [ ] 6.4 C03.1 C03.2 C04.1 share one product and exact variant state. Bind image, availability, quantity and amount. Use verified external destination for LakLak. **Check** — Switch variant and quantity, close and reopen. Invalid combinations cannot continue. One SKU only. No local marketplace checkout or cart.
  - After: 6.2 · Target: `frontend/src/catalog/product/`
  - Specs: [S04.01c Canonical product details](specs/customer-journeys/spec.md#L31) · [S04.01c Direct order sheet](specs/customer-journeys/spec.md#L38) · [S04.02a Single SKU checkout boundary](specs/customer-journeys/spec.md#L145)
  - PLAN: [L794](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L794) [L818-819](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L818-L819)

- [ ] 6.5 C04.2 opens the custom request draft through one entry, including retained no-match text. Keep order history separate and wire protected submission only in group 9. **Check** — A new visitor sees the request action, not an empty order list. Unapproved goods never become public items.
  - After: 6.3 6.4 · Target: `frontend/src/catalog/order-entry/`
  - Specs: [S03.02a Custom assortment exception](specs/design-and-identity/spec.md#L38) · [S04.01d Custom entry screen](specs/customer-journeys/spec.md#L49)
  - PLAN: [L795](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L795) [L819-820](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L819-L820)

## 7. P3 — Shared HSK AI account and reachability · PLAN 2.7

Applicable gates: G0-07 G1 G2 G5

Recovery: Keep issuance off. Stop new exchanges, preserve old reads, revocations and local orders. Reconcile both repositories before resuming.

- [ ] 7.1 Freeze one versioned synthetic fixture set for both repositories. Include returning learner, Google-only, Telegram-only, first buyer, deleted owner, collision, two browsers and revoked epoch. Verify compatible issuer, callback and key handling before coding adapters. **Check** — Both sides agree on subject, audience, purpose, errors and expected outcomes. An unsupported issuer or ambiguous owner cannot be accepted.
  - After: 6.3 6.4 5.4 · Target: `shared/auth/ + tests/auth/`
  - Specs: [Independent customer identity](specs/design-and-identity/spec.md#L10) · [S03.02d Global ID is correlation only](specs/design-and-identity/spec.md#L81) · [S03.02e One brand independent domains](specs/design-and-identity/spec.md#L88) · [S13.04a Shared account recovery](specs/data-api-recovery/spec.md#L81)
  - PLAN: [L866-890](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L866-L890) [L938-969](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L938-L969) [L980-1010](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L980-L1010)

- [ ] 7.2 Review the actual migration directory. Add a shared principal with optional learner and unique verified provider binding. Dry-run additive migration with nullable Telegram IDs, tombstones, duplicates and rollback. **Check** — Replay the backfill twice. Existing users.id and provider ownership remain stable. Conflicts stay quarantined and no placeholder learner appears.
  - After: 7.1 · Target: `HSK/app/db/models/ + HSK/alembic/`
  - Specs: [S03.02c Stable local identity](specs/design-and-identity/spec.md#L60) · [S03.02f Parent-issued Global identity](specs/design-and-identity/spec.md#L95)
  - PLAN: [L938-950](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L938-L950) [L984-985](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L984-L985) [L992](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L992)

- [ ] 7.3 Resolve verified sign-in before creating anything. Separate Shop-only purpose from learning, linking or deletion. Put first intentional enrollment behind one guarded membership write. **Check** — A new Google buyer creates no learner, trial, referral or reminder. Two intentional concurrent enrollments produce one learner. Existing PRO and progress remain.
  - After: 7.2 · Target: `HSK/app/services/identity_link_service.py + HSK/app/services/native_oauth_service.py`
  - Specs: [S03.02f Parent-issued Global identity](specs/design-and-identity/spec.md#L95) · [S03.02h Progressive customer data](specs/design-and-identity/spec.md#L117)
  - PLAN: [L984-986](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L984-L986) [L990-994](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L990-L994)

- [ ] 7.4 Implement the reviewed HSK AI customer issuer over existing login. Retain current owner checks and account-only sessions. Pin HTTPS redirects and separate customer code exchange from service credentials. **Check** — Valid code, client and S256 verifier succeed once. Wrong client, state, audience or reused code fails. Optional P7 switch cannot break login.
  - After: 7.3 · Target: `HSK/app/api/pwa_auth.py + HSK/app/services/pwa_auth_service.py`
  - Specs: [S14.02a Interservice authentication](specs/parent-integration/spec.md#L24)
  - PLAN: [L952-965](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L952-L965) [L986](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L986)

- [ ] 7.5 Dispatch Shop-purpose Telegram challenge before ordinary onboarding. Check private sender, context, expiry and one-use return proof to the initiating browser. **Check** — Try confirming a challenge forwarded from browser A to another user in B. A receives no login. Plain Start cannot enroll a learner or pair order messages.
  - After: 7.3 · Target: `HSK/app/bot/handlers/ + HSK/app/services/desktop_auth_service.py`
  - Specs: [S03.02b Telegram browser handoff](specs/design-and-identity/spec.md#L45) · [S05.02a Bot menu and callbacks](specs/telegram-notifications/spec.md#L24)
  - PLAN: [L908](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L908) [L958](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L958) [L966](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L966) [L987](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L987)

- [ ] 7.6 Implement Shop start, callback, session lookup and rotation. Resolve issuer and independently verified Telegram subjects to the existing local owner in one guarded mapping operation. **Check** — Two callbacks create one local owner. Foreign active session requires explicit switch. Matching phone or email never merges buyers.
  - After: 7.4 7.5 · Target: `backend/src/auth/exchange.ts + migrations/`
  - Specs: [S03.02c Stable local identity](specs/design-and-identity/spec.md#L60) · [S03.02g Verified automatic association](specs/design-and-identity/spec.md#L110) · [S14.02a Interservice authentication](specs/parent-integration/spec.md#L24)
  - PLAN: [L466-475](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L466-L475) [L947-949](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L947-L949) [L958-963](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L958-L963)

- [ ] 7.7 During issuer outage allow independently verified local Telegram access. Store pending linkage, recheck fresh proof and reconcile revisions through the existing outbox. **Check** — Parent-only access cannot bootstrap offline. Recovery maps once without moving orders or creating sessions. A revoked mapping stays revoked.
  - After: 7.6 · Target: `backend/src/auth/reconcile.ts`
  - Specs: [S14.03a Asynchronous sync and recovery](specs/parent-integration/spec.md#L49) · [S03.02f Parent-issued Global identity](specs/design-and-identity/spec.md#L95) · [S03.02g Verified automatic association](specs/design-and-identity/spec.md#L110)
  - PLAN: [L941-950](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L941-L950) [L972-975](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L972-L975)

- [ ] 7.8 C11.2 shows Google and Telegram once or only missing acknowledgements for a known owner. Bind two unchecked document versions to the verified owner. Restore the allowed draft. **Check** — Existing HSK AI session skips provider choice. Missing terms or an altered callback blocks new private action. Instagram external Google return preserves only safe public state. No order auto-submit.
  - After: 7.6 · Target: `frontend/src/account/entry/ + backend/src/auth/terms.ts`
  - Specs: [S03.02h Progressive customer data](specs/design-and-identity/spec.md#L117) · [Private customer actions](specs/customer-journeys/spec.md#L10) · [S15.03a Pending deletion obligations](specs/security-privacy/spec.md#L48)
  - PLAN: [L892-908](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L892-L908) [L826](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L826)

- [ ] 7.9 Validate Shop Mini App launch with the correct bot proof and restore approved destinations via the shared frontend. Handle browser fallback, Back and signed-out state. **Check** — A valid user sees the same owner history. Wrong bot, expired launch, untrusted client identity and replay expose no private fields.
  - After: 7.6 · Target: `backend/src/bot/launch.ts + frontend/src/hosts/`
  - Specs: [Shared customer channels](specs/telegram-notifications/spec.md#L3) · [S05.04a Shared web and verified Mini App](specs/telegram-notifications/spec.md#L73)
  - PLAN: [L966-968](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L966-L968) [L800](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L800)

- [ ] 7.10 Implement H01.1 parent switch via verified continuity. Preserve existing handoff allowlist and native wake-up semantics. Use the standard browser route whenever native continuity is unproven. **Check** — Exercise Direct, Play, Safari and installed PWA separately. A custom URI alone cannot sign in. Recheck the initiating owner on return.
  - After: 7.8 7.9 · Target: `HSK/android/ + HSK/app/services/pwa_auth_service.py`
  - Specs: [S14.02a Interservice authentication](specs/parent-integration/spec.md#L24) · [S03.02c Stable local identity](specs/design-and-identity/spec.md#L60)
  - PLAN: [L965-968](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L965-L968) [L988](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L988)

- [ ] 7.11 Define one server guard for the active verified destination and binding revision. Store device and chat evidence separately from login identities. Switch only after successor verifies. **Check** — Race two switches. Only one revision wins. Login, phone, permission and Inbox alone fail readiness. A stale queued recipient cannot receive a new owner's event.
  - After: 7.6 3.5 · Target: `backend/src/notifications/channels.ts + migrations/`
  - Specs: [S05.03a Committed notification triggers](specs/telegram-notifications/spec.md#L39) · [S05.03b Independent delivery records](specs/telegram-notifications/spec.md#L58)
  - PLAN: [L475](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L475) [L534-542](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L534-L542) [L910-922](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L910-L922)

- [ ] 7.12 B01.3 pairs a private Shop chat with explicit consent, same-owner proof and confirmation. For Google-only owners return a separate pairing code to the original signed-in Shop context. **Check** — Confirmed destination works without adding a login method. Reject plain Start, occupied chat, replay and a sign-in code used for delivery. (Owner, 2026-12-29: one answer in the chat replaces the return code; PLAN S05.02a.)
  - After: 7.11 7.9 · Target: `backend/src/bot/pair.ts + frontend/src/account/pair/`
  - Specs: [S05.01a Standalone transactional bot](specs/telegram-notifications/spec.md#L17) · [S05.02a Bot menu and callbacks](specs/telegram-notifications/spec.md#L24) · [S05.03b Independent delivery records](specs/telegram-notifications/spec.md#L58)
  - PLAN: [L920-922](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L920-L922) [L831](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L831)

- [ ] 7.13 Implement C14.6 manifest, safe public shell, scoped worker and install guidance. Detect supported Android prompt, iPhone Home Screen and restricted WebViews. Keep private routes out of caches. **Check** — Android can proceed without install when supported. Unsupported contexts expose browser or Telegram recovery. Installing alone never passes the channel guard.
  - After: 7.11 · Target: `frontend/public/ + frontend/src/pwa/`
  - Specs: [S05.03a Committed notification triggers](specs/telegram-notifications/spec.md#L39)
  - PLAN: [L910-918](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L910-L918) [L829](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L829)

- [ ] 7.14 Request Push on user gesture. Validate the destination, protect keys and confirm with a bound one-use device receipt or verified tap. Invalidate expired endpoints and suppress stale recipients. **Check** — Permission or provider acceptance alone stays pending. Wrong device and replay fail. A 410 invalidates the binding. No secrets in a lock-screen preview.
  - After: 7.13 · Target: `backend/src/notifications/push.ts + frontend/src/pwa/subscription.ts`
  - Specs: [S05.03a Committed notification triggers](specs/telegram-notifications/spec.md#L39) · [S05.03b Independent delivery records](specs/telegram-notifications/spec.md#L58) · [S15.01a Mandatory core controls](specs/security-privacy/spec.md#L27)
  - PLAN: [L914-918](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L914-L918)

- [ ] 7.15 C14.5 offers either verified route. Return from Back or failure without losing drafts. Surface denial, timeout, retry, replace and revoke. Keep promotional consent off. **Check** — Either one verified route resumes the same draft. With neither route, a new submission is denied. No Later bypass, prompt loop or automatic purchase.
  - After: 7.12 7.14 7.8 · Target: `frontend/src/account/channel/`
  - Specs: [S05.03a Committed notification triggers](specs/telegram-notifications/spec.md#L39) · [S04.01m Settings and deletion UI](specs/customer-journeys/spec.md#L127)
  - PLAN: [L910-936](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L910-L936)

- [ ] 7.16 Separate Shop logout, global logout, method unlink and membership deletion. Carry monotonic revocations, invalidate affected device bindings and keep the final sign-in method recoverable. **Check** — Late event or restored session cannot resurrect access. Removing learning leaves retained commerce recoverable. Shop deletion does not remove parent PRO.
  - After: 7.7 7.11 · Target: `backend/src/auth/revoke.ts + HSK/app/services/account_deletion_service.py`
  - Specs: [Account lifecycle](specs/security-privacy/spec.md#L14) · [S15.03a Pending deletion obligations](specs/security-privacy/spec.md#L48) · [S15.03a Completion and re-registration](specs/security-privacy/spec.md#L63) · [S13.04a Shared account recovery](specs/data-api-recovery/spec.md#L81)
  - PLAN: [L972-975](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L972-L975) [L989](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L989)

- [ ] 7.17 Close PLAN 2.7 only on one joint ID-01–07 record using the same fixture version, minimal destinations, both SHAs and both CI results. Test issuer outage, recovery, rollback and host fallback with P7 off. **Check** — Neither repository closes this alone. No duplicate orders, enrollment or automatic purchase. An unproven shortcut remains disabled. P6 retests full journeys.
  - After: 7.10 7.15 7.16 · Target: `tests/auth/ + HSK/tests/`
  - Specs: [S14.02a Interservice authentication](specs/parent-integration/spec.md#L24) · [S14.03a Asynchronous sync and recovery](specs/parent-integration/spec.md#L49) · [S03.02c Stable local identity](specs/design-and-identity/spec.md#L60)
  - PLAN: [L980-1010](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L980-L1010)

## 8. P3 — Account, saved data, support and messages

Applicable gates: G0-07 G1 G2 G5

Recovery: Stop affected dispatch and revoke unsafe sessions. Never remove customer obligations or Inbox history as rollback.

- [ ] 8.1 Build C11.1 C12.1 C13.1 C13.2 on owner-scoped reads and writes. Preserve six shortcuts, product-level saves and a single default locality or saved address where applicable. **Check** — Double save creates one favorite. Competing default edits leave one winner. Editing a saved address cannot mutate accepted orders.
  - After: 7.17 · Target: `frontend/src/profile/ + backend/src/profile/`
  - Specs: [S04.01f Profile shortcuts](specs/customer-journeys/spec.md#L74) · [S04.01h Favorites state](specs/customer-journeys/spec.md#L92) · [S04.01l Saved address and locality](specs/customer-journeys/spec.md#L120)
  - PLAN: [L466-475](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L466-L475) [L799](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L799)

- [ ] 8.2 Build C14.1 C14.2 C14.3. Route settings to existing channel and session controls. Stop new activity on deletion, retain restricted service and finish automatically when obligations clear. **Check** — A pending refund keeps minimal access. Completion revokes bindings. Fresh re-registration cannot view retained history. Recheck with actual P4 case events.
  - After: 8.1 · Target: `frontend/src/settings/ + backend/src/account/deletion.ts`
  - Specs: [S04.01m Settings and deletion UI](specs/customer-journeys/spec.md#L127) · [S15.03a Pending deletion obligations](specs/security-privacy/spec.md#L48) · [S15.03a Completion and re-registration](specs/security-privacy/spec.md#L63)
  - PLAN: [L799](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L799) [L829](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L829) [L975](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L975)

- [ ] 8.3 Map committed events to C14.4 and B01.2 via one outbox. Keep read state, bell count and external delivery independent. Protect destinations on open. **Check** — One ready quote produces one Inbox entry and at most one selected external dispatch. A blocked bot cannot erase Inbox or mark it read.
  - After: 7.17 · Target: `backend/src/notifications/events.ts + frontend/src/inbox/`
  - Specs: [Canonical notification](specs/telegram-notifications/spec.md#L10) · [S05.03a Committed notification triggers](specs/telegram-notifications/spec.md#L39) · [S05.03b Independent delivery records](specs/telegram-notifications/spec.md#L58) · [S04.01n Notification inbox controls](specs/customer-journeys/spec.md#L138)
  - PLAN: [L534-542](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L534-L542) [L709-714](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L709-L714) [L761](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L761)

- [ ] 8.4 Build C15.5 and B01.1 with localized links to existing workflows. Keep FAQ public, scope private support by current ownership and provide web access when chat fails. **Check** — Open an old keyboard as another owner. No order leaks. Duplicate webhook creates no case or payment. A guest still sees support.
  - After: 8.3 · Target: `frontend/src/support/ + backend/src/bot/menu.ts`
  - Specs: [S04.01k Support ownership](specs/customer-journeys/spec.md#L113) · [S05.02a Bot menu and callbacks](specs/telegram-notifications/spec.md#L24)
  - PLAN: [L798-800](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L798-L800)

## 9. P3 — One inquiry, quote, checkout and order timeline

Applicable gates: G0-01 G0-02 G0-05 G1 G2 G5

Recovery: Disable new submissions or payable instructions only. Keep accepted terms, uncertain funds, receipts and deadlines.

- [ ] 9.1 Create the guarded single-item order or inquiry command. Require current reachability for a fresh submission, exact quantity and ownership. Use one logical intent across browser and Mini App. **Check** — Submit concurrently from both hosts. One intent and item survive. A stale channel rejects a new request, never access to an existing one. (Owner, 2026-12-29: a request for goods from China needs no channel; PLAN S05.02a.)
  - After: 8.2 8.3 5.4 · Target: `backend/src/orders/intent.ts + migrations/`
  - Specs: [Stable order lifecycle](specs/orders-and-quotes/spec.md#L3) · [S07.01h Independent lifecycle dimensions](specs/orders-and-quotes/spec.md#L96) · [S07.02a Order intent and consent](specs/orders-and-quotes/spec.md#L114) · [S07.02b Order item foundation](specs/orders-and-quotes/spec.md#L121) · [S04.01e Custom inquiry form](specs/customer-journeys/spec.md#L56)
  - PLAN: [L477-487](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L477-L487) [L598-615](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L598-L615) [L754](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L754)

- [ ] 9.2 Build C05.1 C05.2 with description, positive quantity and authorized optional photo. Validate at submission, not while drafting. Route to Requests once. **Check** — Missing description and foreign attachment fail. A new quote request needs one verified channel but no address, delivery phone or payment.
  - After: 9.1 6.5 · Target: `frontend/src/inquiry/ + backend/src/inquiry/`
  - Specs: [S04.01e Custom inquiry form](specs/customer-journeys/spec.md#L56) · [S03.02a Custom assortment exception](specs/design-and-identity/spec.md#L38)
  - PLAN: [L795](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L795) [L820](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L820)

- [ ] 9.3 A03.2 builds a verified proposal from supplier evidence or the same partial draft. Bind channel, contract, costs, SKU, quantity and revision. Keep unsupported inputs pending. **Check** — Unverified cost blocks issue. Owner completes a partial draft after runner loss. Material change creates a new version without spending.
  - After: 9.1 5.3 · Target: `backend/src/quotes/issue.ts + frontend/src/admin/quotes/`
  - Specs: [S07.02c Order material audit](specs/orders-and-quotes/spec.md#L128) · [Independent sales contracts](specs/business-scope/spec.md#L3) · [S01.03 Principal and halal eligibility](specs/business-scope/spec.md#L60) · [S01.04 Quote pricing evidence](specs/business-scope/spec.md#L92)
  - PLAN: [L598-615](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L598-L615) [L795](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L795) [L802](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L802)

- [ ] 9.4 Compute the seller-configured deadline at issue. Renew an eligible expired unpaid offer under the ON policy or wait for manual continuation under OFF. Hold any unresolved funds. **Check** — Issue 10:00 UTC for 24h, accept at 22:00. Expiry stays 10:00 next day. Two renewal workers create at most one revision. Late actual funds stop renewal.
  - After: 9.3 · Target: `backend/src/quotes/expiry.ts + tests/quotes/`
  - Specs: [Quote expiry](specs/orders-and-quotes/spec.md#L14) · [S07.02d Expiry renewal controls](specs/orders-and-quotes/spec.md#L135) · [S07.02d Same-order reissue](specs/orders-and-quotes/spec.md#L146) · [S07.02e One unpaid deadline](specs/orders-and-quotes/spec.md#L153)
  - PLAN: [L598-615](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L598-L615) [L620-627](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L620-L627)

- [ ] 9.5 C06.1 C06.2 C06.3 review exact offer, route, phone, consent and deadline. For Custom, C05.3 opens this checkout directly with no separate price screen and C05.4 shows not found, unsupported or expired offer. Reuse C14.5. Block payable actions until P4 confirms capacity and lawful contract prerequisites. **Check** — Changed terms require fresh approval. Unsupported locality, revoked channel or missing phone cannot start new payment instructions. No home address for pickup.
  - After: 9.4 custom=9.2 · Target: `frontend/src/quotes/ + frontend/src/checkout/`
  - Specs: [S04.01e Custom found to checkout](specs/customer-journeys/spec.md#L67) · [S04.03a Checkout routing and commitment](specs/customer-journeys/spec.md#L166) · [S04.03a Payment and contract boundaries](specs/customer-journeys/spec.md#L177) · [Accepted terms](specs/business-scope/spec.md#L17) · [S01.05 Delivery and buyer remedies](specs/business-scope/spec.md#L99)
  - PLAN: [L793-797](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L793-L797) [L820-822](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L820-L822)

- [ ] 9.6 Build C08.1 C08.2 C08.3 C08.4 as projections of verified facts. Preserve tabs and repair a lost channel without gating existing service. **Check** — Partial receipt never completes the order. Unknown ETA stays unknown. A pending case outranks routine progress without hiding actual payment.
  - After: 9.1 8.4 · Target: `frontend/src/orders/ + backend/src/orders/summary.ts`
  - Specs: [S04.01g Orders tabs and continuation](specs/customer-journeys/spec.md#L85) · [S04.04a Tracking and handover UI](specs/customer-journeys/spec.md#L184) · [S07.01h Independent lifecycle dimensions](specs/orders-and-quotes/spec.md#L96)
  - PLAN: [L719-726](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L719-L726) [L796](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L796)

- [ ] 9.7 C07.1 C07.2 C07.3 C15.1 C15.2 C15.3 C15.4 use private upload and receipt history. Bind existing intent and receiving revision. Show only verified instructions from the P4 contract. **Check** — Uploading twice yields one pending review, no payment recognition. Losing Push cannot block an existing receipt. No instruction when the gate is unavailable.
  - After: 9.5 9.6 · Target: `frontend/src/payments/ + backend/src/payments/evidence.ts`
  - Specs: [S04.01j Payment filters and buyout](specs/customer-journeys/spec.md#L106) · [S08.01a Manual payment screen](specs/payments-and-finance/spec.md#L31)
  - PLAN: [L616-627](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L616-L627) [L797](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L797)

## 10. P4 — Shared cash controls, carrier tariffs, pricing and actual receipts

Applicable gates: G0-01 G0-02 G0-04 G0-05 G0-06 G1 G2

Recovery: Pause new commitments. Preserve deposits, holds and owed refunds. Correct posted facts by linked entries only.

- [ ] 10.1 Create append-only ledger entries for evidenced cash, advances, principal, expenses and recognition. Bind currency, actor, evidence, original and correction reason. **Check** — Reversing a mistaken posting preserves its history and is not a real refund. An advance increases cash and liability, not earned revenue.
  - After: 4.5 3.4 · Target: `backend/src/finance/ledger.ts + migrations/`
  - Specs: [Financial facts and reporting](specs/payments-and-finance/spec.md#L24) · [S08.04a Recognition and cash separation](specs/payments-and-finance/spec.md#L125) · [S08.04e Posted correction audit](specs/payments-and-finance/spec.md#L160)
  - PLAN: [L488-500](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L488-L500) [L759](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L759)

- [ ] 10.2 A06.5 versions owner-only budget, protected reserve and margin thresholds. Calculate available funds from verified unrestricted balances only. **Check** — B=1000 R=200 C=300 gives 500. Missing funding holds new exposure. A fully funded eligible agency expense is not blocked solely by owner liquidity.
  - After: 10.1 · Target: `backend/src/finance/capacity.ts + frontend/src/admin/finance/settings/`
  - Specs: [Atomic capacity](specs/payments-and-finance/spec.md#L17) · [S08.05a Reserve inputs and capacity](specs/payments-and-finance/spec.md#L174) · [S08.05a Owner settings and stress test](specs/payments-and-finance/spec.md#L192)
  - PLAN: [L488-500](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L488-L500) [L561](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L561) [L803](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L803)

- [ ] 10.3 A04.1 configures verified carrier services, pickup points, deadlines, locality and free or paid storage days. Expose the eligible route projection to pricing and checkout. **Check** — One eligible route needs no selector. Missing locality or tariff cannot silently choose another warehouse. Never invent a storage fee.
  - After: 4.5 · Target: `backend/src/carriers/ + frontend/src/admin/carriers/`
  - Specs: [S09.03a Carrier and locality configuration](specs/procurement-cargo-inventory/spec.md#L56) · [S09.03a Storage fields and cutoff evidence](specs/procurement-cargo-inventory/spec.md#L74)
  - PLAN: [L501-512](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L501-L512) [L781](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L781)

- [ ] 10.4 Connect the shared pre-contract margin guard to verified FX, fees, route, tariff and exact cost. Return a fixed delivered total for Salam and separate authorized Custom components. **Check** — Missing tariff blocks a fixed offer. An FX rise on a concluded Salam order changes seller exposure only. Never issue revised debt.
  - After: 10.2 5.3 10.3 · Target: `backend/src/pricing/quote.ts`
  - Specs: [S01.04 Delivered price and agency freight](specs/business-scope/spec.md#L67) · [S01.04 Quote pricing evidence](specs/business-scope/spec.md#L92) · [S09.02b Precontract versus binding exposure](specs/procurement-cargo-inventory/spec.md#L45)
  - PLAN: [L598-615](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L598-L615) [L757](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L757)

- [ ] 10.5 Use one transaction for conditional reserve, applicable single-use order capital and intention. Release only after actual disposition. Use the same guard for stock-funded work. **Check** — Race two new 400 exposures against 500 free. Only one wins. Retry does not hold twice. Expiry with uncertain funds cannot release.
  - After: 10.2 · Target: `backend/src/finance/reserve.ts`
  - Specs: [S08.05a Atomic reservation and funded orders](specs/payments-and-finance/spec.md#L185)
  - PLAN: [L616-630](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L616-L630) [L757](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L757)

- [ ] 10.6 Connect C06 and C07 to versioned lawful receiving details under existing Finance settings. Recheck consent, eligibility, exact amount, destination, deadline and active channel before first issue. **Check** — A rotated account leaves historical instructions traceable. Missing active method or a losing reserve emits no payable details. No bank API.
  - After: 10.5 10.4 9.7 · Target: `backend/src/payments/instructions.ts + frontend/src/admin/receiving/`
  - Specs: [S08.01a Manual payment screen](specs/payments-and-finance/spec.md#L31) · [S08.01b Receiving method configuration](specs/payments-and-finance/spec.md#L42) · [S01.03 Salam formation gate](specs/business-scope/spec.md#L49)
  - PLAN: [L490-495](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L490-L495) [L620](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L620) [L797](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L797)

- [ ] 10.7 A06.2 lets only the owner match actual bank evidence by unique reference, currency, intent and amount. Handle late, partial, rejected, duplicate and uncertain receipts. **Check** — For 100 due and 70 verified, preserve 70 with a 30 difference. At 110 verified, record excess 10 separately. One transaction never settles two intents.
  - After: 10.6 · Target: `backend/src/payments/reconcile.ts + frontend/src/admin/payments/`
  - Specs: [Actual funds verification](specs/payments-and-finance/spec.md#L3) · [S08.02a Owner receipt verification](specs/payments-and-finance/spec.md#L49) · [S08.02b Shortfall and excess](specs/payments-and-finance/spec.md#L71)
  - PLAN: [L616-630](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L616-L630) [L779](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L779)

- [ ] 10.8 Connect ledger and outbox to matched receipts. Prepare one purchase task only with sufficient verified funds plus reviewed valid formation or agency authority and actual item eligibility. **Check** — Concurrent confirmations record one fact. Verified funds lacking formation remain protected and produce no ready purchase. No automated spend.
  - After: 10.7 · Target: `backend/src/payments/commit.ts`
  - Specs: [S08.02a Procurement task guard](specs/payments-and-finance/spec.md#L64) · [S01.03 Salam formation gate](specs/business-scope/spec.md#L49) · [S01.03 Principal and halal eligibility](specs/business-scope/spec.md#L60)
  - PLAN: [L624-626](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L624-L626) [L721](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L721)

## 11. P4 — Owner procurement and physical handover

Applicable gates: G0-01 G0-02 G0-05 G1 G2

Recovery: Hold disputed units and reconcile supplier or carrier facts. Preserve actual custody and outstanding remedies.

- [ ] 11.1 Build A03.3 for exact source comparison, revalidation and manual owner purchase. Save actual external facts. Earn agreed agency fee only after successful authorized purchase. **Check** — Race cancellation with purchase. A timeout stays unknown without second buy. An agent cannot spend or substitute. Unused principal funds stay owed.
  - After: 10.8 · Target: `backend/src/procurement/ + frontend/src/admin/purchase/`
  - Specs: [Verified procurement](specs/procurement-cargo-inventory/spec.md#L3) · [S09.01a Multi-source assisted buying](specs/procurement-cargo-inventory/spec.md#L31) · [S09.02a Procurement and actual facts](specs/procurement-cargo-inventory/spec.md#L38) · [S01.04 Agency fee entitlement](specs/business-scope/spec.md#L78) · [S07.03a Three routine owner actions](specs/orders-and-quotes/spec.md#L164)
  - PLAN: [L632-647](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L632-L647) [L780](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L780)

- [ ] 11.2 A04.2 ties actual batch and parcel evidence to item, component and affected quantity. Distinguish acceptance, dispatch, arrival, release and tracking timestamps. **Check** — One of two required parcels arrives. The complete kit stays pending. A carrier booking is not acceptance and an estimate is not GPS.
  - After: 10.3 11.1 · Target: `backend/src/logistics/batches.ts + frontend/src/admin/batches/`
  - Specs: [Custody and quantity](specs/procurement-cargo-inventory/spec.md#L10) · [S09.03a Verified tracking and route cost](specs/procurement-cargo-inventory/spec.md#L67) · [S09.03b Simple batch association](specs/procurement-cargo-inventory/spec.md#L81) · [S07.01a Warehouse lifecycle](specs/orders-and-quotes/spec.md#L35)
  - PLAN: [L648-668](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L648-L668) [L802](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L802)

- [ ] 11.3 C09.1 and A04.3 expose genuine carrier-required identification to authorized recipients only. Preserve seller responsibility for agreed Salam freight. **Check** — Release requires actual warehouse readiness. A missing carrier QR cannot be replaced by a Shop code. Another customer sees no pickup details.
  - After: 11.2 · Target: `backend/src/logistics/release.ts + frontend/src/orders/pickup/`
  - Specs: [Carrier handover](specs/orders-and-quotes/spec.md#L21) · [S07.01b Direct warehouse pickup](specs/orders-and-quotes/spec.md#L42) · [S07.01c Carrier identification](specs/orders-and-quotes/spec.md#L49)
  - PLAN: [L648-668](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L648-L668) [L781](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L781)

- [ ] 11.4 C09.2 uses the same handover intent for pickup or optional carrier delivery. Capture actual fee, explicit consent and authorized direct carrier collection. **Check** — Race delivery and pickup. Only one can proceed. Unknown dispatch blocks a duplicate. A changed fee needs consent and never becomes Shop revenue.
  - After: 11.3 · Target: `backend/src/logistics/delivery.ts + frontend/src/orders/delivery/`
  - Specs: [S07.01e Carrier-only local delivery](specs/orders-and-quotes/spec.md#L67) · [S07.01f Direct last-mile fee](specs/orders-and-quotes/spec.md#L74) · [S07.01g Manual delivery request](specs/orders-and-quotes/spec.md#L85)
  - PLAN: [L648-668](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L648-L668) [L781](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L781)

- [ ] 11.5 C09.3 records authorized handover evidence per unit. Schedule 24h reminder, 72h attention and storage notifications against actual triggering facts. **Check** — A timer cannot mark receipt or forfeiture. Duplicate confirmation does not reduce quantity twice. A partial handover keeps remaining items open.
  - After: 11.4 · Target: `backend/src/logistics/receipt.ts + frontend/src/orders/receipt/`
  - Specs: [S07.01d Common receipt authority](specs/orders-and-quotes/spec.md#L56) · [S07.01i Receipt and storage notices](specs/orders-and-quotes/spec.md#L103) · [S08.03a Storage responsibility](specs/payments-and-finance/spec.md#L118)
  - PLAN: [L648-668](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L648-L668) [L781](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L781)

## 12. P4 — Cancellation, return, refund and voluntary buyout

Applicable gates: G0-02 G0-03 G0-04 G0-05 G0-06 G1 G2

Recovery: Suspend uncertain transfers, preserve evidence and undisputed obligations. Do not cancel an existing remedy on feature rollback.

- [ ] 12.1 Connect C10.1 C10.2 C10.3 C10.4 and A05.1 to one case per eligible issue. Route by contract, actual formation, purchase and custody. Preserve fallback when evidence is unavailable. **Check** — Repeated submission opens the same case. A support-assisted complaint remains possible. No duplicate full refund or disclosure of private destination.
  - After: 11.1 9.6 · Target: `backend/src/cases/ + frontend/src/returns/`
  - Specs: [S04.01i Return case UI](specs/customer-journeys/spec.md#L99) · [S08.03a Cancellation reasons and legal fallback](specs/payments-and-finance/spec.md#L111)
  - PLAN: [L144](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L144) [L669-685](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L669-L685) [L798](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L798)

- [ ] 12.2 Compute approved Salam rescission from original capital, lawful allocation and prior refunds. Retain agreed price after formation and protect buyer remedies. **Check** — For full valid rescission of 100 with 30 already returned, 70 remains. Never deduct seller freight or resale loss.
  - After: 12.1 · Target: `backend/src/cases/salam.ts`
  - Specs: [Lawful refund](specs/payments-and-finance/spec.md#L10) · [S08.03a Salam rescission and delay](specs/payments-and-finance/spec.md#L82) · [S01.05 Delivery and buyer remedies](specs/business-scope/spec.md#L99)
  - PLAN: [L669-685](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L669-L685) [L736](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L736)

- [ ] 12.3 Reconcile authorized expense, earned fee, remaining principal and custody. Apply ordinary supplier-return cutoff at actual carrier acceptance per unit while preserving statutory remedies. **Check** — A booking alone does not close route A. Carrier acceptance prevents ordinary route A for those units. Unsold client goods never become Shop stock.
  - After: 12.1 11.2 · Target: `backend/src/cases/agency.ts`
  - Specs: [S08.03a Agency settlement and remedies](specs/payments-and-finance/spec.md#L93) · [S09.04a Custody and title boundaries](specs/procurement-cargo-inventory/spec.md#L88) · [S09.04a Supplier return cutoff](specs/procurement-cargo-inventory/spec.md#L95)
  - PLAN: [L144](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L144) [L669-685](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L669-L685)

- [ ] 12.4 Use the selected entitlement from 12.2 or 12.3. A06.3 records protected customer-supplied destination version, entitlement and actual manual transfer. Pay undisputed amounts independently and reconcile unknown effects. **Check** — Approval is not payout. A changed destination needs review. Duplicate transfer evidence posts once. Notify deletion workflow when obligations end.
  - After: 12.1 catalog=12.2 custom=12.3 · Target: `backend/src/refunds/ + frontend/src/admin/refunds/`
  - Specs: [S08.03a Refund evidence and partial disputes](specs/payments-and-finance/spec.md#L100)
  - PLAN: [L669-685](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L669-L685) [L759](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L759)

- [ ] 12.5 Evaluate B separately only after verified title, possession, condition, resale eligibility, demand, expenses and capacity. Preserve exact owner offer, disclosures and separate acceptance and payment. **Check** — Synthetic R=100 C=20 target=30% minimum=20% yields target 50 ceiling 60. No approved resale route or no consent means no buyout or inventory.
  - After: 12.3 10.5 · Target: `backend/src/cases/buyout.ts`
  - Specs: [S01.04 Buyout ceiling](specs/business-scope/spec.md#L85) · [S09.04a Voluntary buyout eligibility](specs/procurement-cargo-inventory/spec.md#L102) · [S09.04a Separate buyout payment](specs/procurement-cargo-inventory/spec.md#L113)
  - PLAN: [L669-685](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L669-L685) [L759](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L759)

## 13. P4 — Shop-owned stock, packing and independent LakLak facts

Applicable gates: G0-03 G0-05 G0-06 G1 G2

Recovery: Freeze disputed lots and reconcile movements. Never reverse a marketplace fact by editing its projection.

- [ ] 13.1 Post evidenced Shop-owned lots by SKU, location and custody. Reserve and consume available units once with FIFO provenance. Connect A02.4. **Check** — Two attempts against the last unit yield one movement. Missing title, unconfirmed B and principal-owned goods stay excluded.
  - After: 10.5 4.3 · Target: `backend/src/stock/lots.ts + migrations/`
  - Specs: [Ownership and inventory](specs/procurement-cargo-inventory/spec.md#L17) · [S09.04a Shop-owned resale and FIFO](specs/procurement-cargo-inventory/spec.md#L120) · [S09.04b Shared stock update paths](specs/procurement-cargo-inventory/spec.md#L127)
  - PLAN: [L501-512](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L501-L512) [L686-691](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L686-L691)

- [ ] 13.2 Convert exact eligible components to physical kits in one atomic movement with cost conservation. Bind component version for later returns. **Check** — Packing one 2A+1B kit consumes exactly those units once. Missing B leaves all counts unchanged. Potential kits cannot also be sold.
  - After: 13.1 · Target: `backend/src/stock/packing.ts`
  - Specs: [S06.01c Bundle stock and cost](specs/catalog-and-agents/spec.md#L45) · [S06.01c Bundle version and channel](specs/catalog-and-agents/spec.md#L52)
  - PLAN: [L501-512](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L501-L512) [L737](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L737)

- [ ] 13.3 Ingest verified manual intake, listing, stock, sale, return, fee and settlement evidence under stable external keys. Preserve original channel and event time. **Check** — Duplicate sale imports once. A payout settles receivable without a second sale. Unknown fee leaves profit pending. No Shop checkout or marketplace mutation.
  - After: 13.1 4.4 · Target: `backend/src/laklak/ + frontend/src/admin/marketplace/`
  - Specs: [External LakLak evidence](specs/orders-and-quotes/spec.md#L28) · [S07.04a Manual marketplace and commission](specs/orders-and-quotes/spec.md#L171)
  - PLAN: [L686-691](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L686-L691) [L755](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L755)

- [ ] 13.4 Suggest replenishment from in-stock days, verified net sales, ETA, MOQ, existing reservations and owner capacity. Keep initial kit optional. **Check** — 10 net units over 10 available days, 15 sellable and 5 inbound gives ROP 37, target 44 and suggestion 24 before constraints. Zero observed days is unknown. No auto-buy.
  - After: 13.3 · Target: `backend/src/stock/replenish.ts`
  - Specs: [Replenishment](specs/procurement-cargo-inventory/spec.md#L24) · [S09.05a Replenishment formulas](specs/procurement-cargo-inventory/spec.md#L138) · [S09.05b Optional first shipment](specs/procurement-cargo-inventory/spec.md#L145)
  - PLAN: [L501-512](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L501-L512) [L755](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L755)

## 14. P4 — Shared owner queue and traceable finance

Applicable gates: G0-04 G0-06 G1 G2

Recovery: Rebuild projections from source facts. Do not edit history or replace missing costs with zero.

- [ ] 14.1 Allocate evidenced costs in minor units by approved billing basis, keeping direction and lot identity. Preserve unallocated exceptions for A06.4. **Check** — Allocate 101 over three equal units with deterministic remainder. Allocations sum to 101. A missing invoice stays unknown.
  - After: 10.1 4.5 · Target: `backend/src/finance/allocation.ts`
  - Specs: [S08.04a Direction and lot economics](specs/payments-and-finance/spec.md#L132) · [S08.04f Cost attribution](specs/payments-and-finance/spec.md#L167)
  - PLAN: [L488-512](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L488-L512) [L759](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L759)

- [ ] 14.2 Build A06.1 on verified facts by channel and period. Include optional owner time once, separate cash, liabilities, receivables, recognized profit and authorized exports. **Check** — Hours 2 at 30 reduce economic profit by 60 only if absent from costs. No denominator means unavailable metric. Redact sensitive export fields.
  - After: 14.1 · Target: `backend/src/finance/reports.ts + frontend/src/admin/finance/`
  - Specs: [S11.04a Finance dashboard](specs/admin-workflows/spec.md#L38) · [S08.04b Owner time economics](specs/payments-and-finance/spec.md#L139) · [S08.04c Metric definitions](specs/payments-and-finance/spec.md#L146)
  - PLAN: [L488-500](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L488-L500) [L803](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L803)

- [ ] 14.3 Build A03.1 as one projection of distinct actionable IDs ordered by urgency and age. Bind payment, procurement and exception actions only to accepted domain handlers. **Check** — Repeated events create one row. Failure retains it. Success advances once. No second financial authority in this screen.
  - After: 4.5 3.6 · Target: `backend/src/admin/queue.ts + frontend/src/admin/queue/`
  - Specs: [S11.03a One owner actionable queue](specs/admin-workflows/spec.md#L31) · [S07.03a Three routine owner actions](specs/orders-and-quotes/spec.md#L164)
  - PLAN: [L780-782](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L780-L782) [L802](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L802)

- [ ] 14.4 Wire confirmed receipt, owner purchase, partial handover, cancellation and refund facts into the shared queue and finance projection for China orders. Include a scoped pause and manual takeover. **Check** — One paid order produces one actionable task. Reject a competing purchase and duplicate refund. Settled obligations disappear without erasing original cash evidence.
  - After: 14.2 14.3 11.5 12.4 · Target: `tests/admin/direct/`
  - Specs: [S11.03a One owner actionable queue](specs/admin-workflows/spec.md#L31) · [S11.04a Finance dashboard](specs/admin-workflows/spec.md#L38) · [S08.04a Recognition and cash separation](specs/payments-and-finance/spec.md#L125)
  - PLAN: [L780-783](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L780-L783) [L802-803](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L802-L803)

- [ ] 14.5 Reconcile seller stock, actual sale and return to channel margin, queue exceptions and outstanding payout. Use confirmed channel terms independently of China checkout. **Check** — One sale followed by one payout creates one sale, not two. A return is traceable to original lot. Unsupported fee stays unknown.
  - After: 14.2 14.3 13.3 · Target: `tests/admin/laklak/`
  - Specs: [S11.02a Stockout fallback](specs/admin-workflows/spec.md#L24) · [S11.04a Finance dashboard](specs/admin-workflows/spec.md#L38) · [S08.04a Direction and lot economics](specs/payments-and-finance/spec.md#L132) · [S07.04a Manual marketplace and commission](specs/orders-and-quotes/spec.md#L171)
  - PLAN: [L755](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L755) [L803](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L803)

## 15. P5 — Agent continuation and provider failover

Applicable gates: G0-01 G1 G3/G4

Recovery: Pause dispatch, fence the old lease and keep the latest verified checkpoint for the owner.

- [ ] 15.1 Resolve approved primary and ordered independent backups, entitlement, source access, shared failures and exact trigger. Load current rules and evidenced lessons from the same job. **Check** — Exhausted quota moves to a capable backup only. A shared source outage yields one actionable alert. No paid API fallback or second scheduler.
  - After: 5.1 3.7 · Target: `backend/src/jobs/dispatch.ts + AGENTS.md`
  - Specs: [S06.07a Ordered runner selection](specs/catalog-and-agents/spec.md#L138) · [S06.07b Verified shared experience](specs/catalog-and-agents/spec.md#L177)
  - PLAN: [L513-521](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L513-L521) [L692-708](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L692-L708)

- [ ] 15.2 Interrupt a subscription client after partial evidence. Resume the same job from a second approved client through the other adapter. Verify owner takeover and handback without AI. **Check** — Show actual trigger, matching job ID, denied expired lease and no separate API charge. Simulated clients cannot satisfy actual acceptance. Repeat partial quote and publishing cases where enabled.
  - After: 15.1 3.8 · Target: `tests/agents/ + operator evidence`
  - Specs: [Actual runner proof](specs/catalog-and-agents/spec.md#L24) · [S06.07a Runner acceptance evidence](specs/catalog-and-agents/spec.md#L170)
  - PLAN: [L692-708](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L692-L708) [L738](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L738)

## 16. P5 — Public QR, organic publishing, demand and operations

Applicable gates: G0-07 G1 G2 G3/G4

Recovery: Pause affected publications, keep safe short links, reconcile external receipts. Keep analytics failure outside checkout.

- [ ] 16.1 Implement allowlisted first-party product and batch links, source attribution and Q01.1 Q01.2. Export approved two-sided print assets with genuine PNG and SVG. **Check** — Decode printed sample at intended size. Stable destination survives product edit. A paused link is safe. No scan grants entitlement or exposes secrets.
  - After: 4.4 3.5 · Target: `backend/src/links/ + frontend/src/qr/`
  - Specs: [Stable public QR](specs/qr-and-rewards/spec.md#L3) · [S10.01a Public QR and print](specs/qr-and-rewards/spec.md#L17) · [S12.03a Tracked links and funnel](specs/marketing-recommendations/spec.md#L56)
  - PLAN: [L522-533](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L522-L533) [L715-717](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L715-L717) [L805](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L805)

- [ ] 16.2 A07.3 ties bilingual creative versions and reusable product media to authorized Instagram and Telegram destinations. Separate channel identity from transactional bot. **Check** — A voluntary share contains no personalized identifier. Missing usage rights or an unapproved account blocks only its draft.
  - After: 5.4 16.1 · Target: `backend/src/marketing/materials.ts + frontend/src/admin/marketing/`
  - Specs: [S12.01a Authorized organic channels](specs/marketing-recommendations/spec.md#L24) · [S12.01b Extensible channel contracts](specs/marketing-recommendations/spec.md#L31) · [S12.02b Product-linked performance](specs/marketing-recommendations/spec.md#L49) · [S17.03g Voluntary organic sharing](specs/quality-and-release/spec.md#L70)
  - PLAN: [L522-533](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L522-L533) [L760](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L760)

- [ ] 16.3 Use existing jobs, outbox and authorized Zernio receipts. Revalidate stock, policy, pause and scope before each destination dispatch. Preserve partial owner continuation. **Check** — One confirmed and one unknown channel never cause duplicate publication. Pausing blocks direct agent writes. No live post from a test.
  - After: 16.2 3.6 · Target: `backend/src/marketing/publish.ts`
  - Specs: [Verified publication](specs/marketing-recommendations/spec.md#L3) · [S12.02a Automatic gated publishing](specs/marketing-recommendations/spec.md#L38)
  - PLAN: [L709-714](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L709-L714) [L760](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L760)

- [ ] 16.4 Use canonical facts for funnel and verified demand. Deduplicate campaign, source, first entry and actual sale separately. Keep learner cohorts isolated. **Check** — An external click is not a sale. Login is not enrollment. Unsupported analytics stay unknown. Rebuilding one period yields the same totals.
  - After: 16.1 · Target: `backend/src/analytics/events.ts`
  - Specs: [Decision-oriented facts](specs/analytics-operations/spec.md#L3) · [S16.01a Decision-oriented metrics](specs/analytics-operations/spec.md#L24) · [S16.01b Learning impact evaluation](specs/analytics-operations/spec.md#L31) · [S16.01c Derived aggregate integrity](specs/analytics-operations/spec.md#L42)
  - PLAN: [L543-555](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L543-L555) [L762](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L762)

- [ ] 16.5 Implement the separately enabled neutral feedback episode only for eligible authorized abandonments. Keep OFF by default. Track actual attempts and suppress after reply, completion, opt-out or deletion. **Check** — Check 5–10 min, 2–3 h and 24 h windows, at most three in 48 h. A retry or missed window never resets the episode or sends a burst.
  - After: 16.4 9.1 · Target: `backend/src/feedback/`
  - Specs: [Attribution and research](specs/marketing-recommendations/spec.md#L10) · [S12.03b Bounded abandonment research](specs/marketing-recommendations/spec.md#L63) · [S12.03c Evidence-based customer needs](specs/marketing-recommendations/spec.md#L70)
  - PLAN: [L218](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L218) [L760](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L760)

- [ ] 16.6 A07.1 A07.2 show evidence by period and source. Rank only eligible complementary items using approved qualitative signals and exclusions. No secondary personalization control. **Check** — A single view never becomes a confirmed need. No unavailable offer or recommendations in checkout. Unknown eligibility returns NO_SHOW.
  - After: 16.4 6.4 · Target: `backend/src/recommendations/ + frontend/src/admin/demand/`
  - Specs: [Useful recommendation](specs/marketing-recommendations/spec.md#L17) · [S12.04b Complementary recommendation](specs/marketing-recommendations/spec.md#L84) · [S12.04e Discovery without new settings](specs/marketing-recommendations/spec.md#L105) · [S12.04f Qualitative interest evidence](specs/marketing-recommendations/spec.md#L112) · [S11.05a Demand and operational dashboard](specs/admin-workflows/spec.md#L45)
  - PLAN: [L543-555](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L543-L555) [L804](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L804)

- [ ] 16.7 A07.4 renders factual daily, weekly and monthly reports, quota and operational exceptions. Send authorized owner alerts via Telegram with dedupe and cooldown. **Check** — AI unavailable still produces factual reports. Acknowledged is not resolved. No customer Push or Inbox for owner alerts. No repeated unknown sends.
  - After: 16.4 14.2 · Target: `backend/src/reports/ + frontend/src/admin/alerts/`
  - Specs: [Reports and alerts](specs/analytics-operations/spec.md#L10) · [Resource policy](specs/analytics-operations/spec.md#L17) · [S16.02a Deterministic reports](specs/analytics-operations/spec.md#L49) · [S16.03a Owner Telegram alerts only](specs/analytics-operations/spec.md#L56) · [S16.04a Business-value-first monitoring](specs/analytics-operations/spec.md#L63)
  - PLAN: [L762](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L762) [L804](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L804)

- [ ] 16.8 Compare one approved artifact revision with verified attribution and bounded costs. Record actual outcome or unknown and a supported next adjustment. **Check** — Unsupported reach or a click cannot justify a sale. No automatic spend, B2B outreach or deferred standalone lead magnet.
  - After: 16.3 16.4 · Target: `tests/marketing/ + existing report`
  - Specs: [S17.03d Phased growth experiments](specs/quality-and-release/spec.md#L56) · [S17.03i Evidence-led marketing iteration](specs/quality-and-release/spec.md#L77)
  - PLAN: [L279-296](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L279-L296)

## 17. P6 — Independent scope walkthroughs and release evidence

Applicable gates: G0-01 G0-02 G0-03 G0-04 G0-05 G0-06 G3/G4 G5

Recovery: Disable failing scope only. Preserve paid obligations, ongoing service and actual external effects.

- [ ] 17.1 Prove one fixed-price catalog order through confirmed full receipt, seller-funded freight, release and lawful remedy using approved evidence. Exercise interrupted quote and partial fulfillment. **Check** — Formation is independently confirmed. Late funds never silently reprice. No live spend without authorization.
  - After: 14.4 12.2 · Target: `tests/e2e/salam/`
  - Specs: [Independent sales contracts](specs/business-scope/spec.md#L3) · [S01.03 Salam formation gate](specs/business-scope/spec.md#L49) · [S01.04 Delivered price and agency freight](specs/business-scope/spec.md#L67) · [S01.05 Delivery and buyer remedies](specs/business-scope/spec.md#L99)
  - PLAN: [L598-648](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L598-L648) [L732-736](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L732-L736)

- [ ] 17.2 Run the separate Custom inquiry, reviewed expense limit, supplier purchase, fee recognition, cancellation and principal settlement. Exercise B only if enabled and supported. **Check** — No unauthorized substitution or principal resale. Unknown external purchase remains held. An unready optional buyout does not remove lawful remedies.
  - After: 14.4 9.2 12.3 buyout=12.5 · Target: `tests/e2e/custom/`
  - Specs: [S01.03 Principal and halal eligibility](specs/business-scope/spec.md#L60) · [S01.04 Agency fee entitlement](specs/business-scope/spec.md#L78) · [S08.03a Agency settlement and remedies](specs/payments-and-finance/spec.md#L93)
  - PLAN: [L632-685](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L632-L685) [L734-736](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L734-L736)

- [ ] 17.3 Walk verified ownership, intake, listing, external checkout, fee, sale, return and payout with actual seller evidence. Check local-first SKU routing and cost allocation. **Check** — No dependence on China checkout. A stale listing cannot produce a sale. No double revenue or funds from unreceived payout.
  - After: 6.3 6.4 5.4 13.2 13.4 14.5 · Target: `tests/e2e/laklak/`
  - Specs: [External LakLak evidence](specs/orders-and-quotes/spec.md#L28) · [S07.04a Manual marketplace and commission](specs/orders-and-quotes/spec.md#L171) · [S09.04b Shared stock update paths](specs/procurement-cargo-inventory/spec.md#L127)
  - PLAN: [L686-691](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L686-L691) [L737](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L737)

- [ ] 17.4 For organic publishing verify rights, authorized accounts, source attribution, consent and a controlled partial response without a live public write. Check agent handoff when enabled. **Check** — Unknown result stays pending. A confirmed channel is not retried. No publication without separate authority.
  - After: 16.3 16.4 16.8 · Target: `tests/e2e/publishing/`
  - Specs: [Verified publication](specs/marketing-recommendations/spec.md#L3) · [S12.02a Automatic gated publishing](specs/marketing-recommendations/spec.md#L38) · [S17.03d Phased growth experiments](specs/quality-and-release/spec.md#L56)
  - PLAN: [L709-714](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L709-L714) [L739](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L739)

- [ ] 17.5 For the selected branch combine its walkthrough with real host, network, locale, accessibility, security, recovery, quota, TLS and old-download regression. Attach enabled agent, marketing, public QR and joint identity evidence as applicable. **Check** — One scope per record. A missing relevant result stays open. No unrelated scope can force a launch or block an independent one. Require reviewed heads and S1.
  - After: 3.8 catalog=17.1 custom=17.2 laklak=17.3 organic=17.4 agents=15.2 qr=16.1 feedback=16.5 reports=16.7 · Target: `tests/release/ + scoped CI evidence`
  - Specs: [Acceptance evidence](specs/quality-and-release/spec.md#L10) · [S17.03a Device acceptance evidence](specs/quality-and-release/spec.md#L42) · [S03.04 Accessible real-device acceptance](specs/design-and-identity/spec.md#L170) · [Operational walkthrough](specs/phased-readiness/spec.md#L10)
  - PLAN: [L273-300](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L273-L300) [L314-320](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L314-L320) [L728-744](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L728-L744)

## 18. P7 — Separate HSK AI business bridge, ranking and rewards

Applicable gates: G0-03 G1 G2 G5

Recovery: Switch off only the commercial bridge. Preserve P3 access, outstanding grants and standalone service. Reconcile uncertain claims.

- [ ] 18.1 After applicable standalone acceptance, implement separate scoped snapshot exchange, minimal fields, freshness, revocation and independent pause. Verify current Android Direct, Play, Mini App and PWA contracts. **Check** — Expired or forged snapshot is rejected. P7 off does not disable P3. No raw learning data or lesson-time network dependency. Desktop unchanged.
  - After: 7.17 17.5 · Target: `backend/src/bridge/ + HSK/app/services/`
  - Specs: [Bounded bridge](specs/parent-integration/spec.md#L3) · [Platform compatibility](specs/parent-integration/spec.md#L10) · [S14.01a Scoped parent data authority](specs/parent-integration/spec.md#L17) · [S14.02a Interservice authentication](specs/parent-integration/spec.md#L24) · [S14.03a Asynchronous sync and recovery](specs/parent-integration/spec.md#L49) · [S14.04a Parent client parity](specs/parent-integration/spec.md#L60) · [S12.04c Cross-product recommendation authority](specs/marketing-recommendations/spec.md#L91) · [S12.04d Minimal recommendation exchange](specs/marketing-recommendations/spec.md#L98)
  - PLAN: [L763](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L763) [L806](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L806) [L841](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L841)

- [ ] 18.2 Apply one parent policy for H01.2 H01.3 H01.4 only after design approval. Give learning help first, then optional eligible recommendation with shared caps and dismissal. **Check** — Weak, resolved or stale evidence gives NO_SHOW. A prohibited store route is hidden only there. Switching devices does not reset the cap.
  - After: 18.1 16.6 · Target: `HSK/app/services/ad_placement_service.py + HSK/app/services/course_learning_loop_result_service.py`
  - Specs: [S12.04a Learning-first recommendation](specs/marketing-recommendations/spec.md#L77) · [S14.04a Parent client parity](specs/parent-integration/spec.md#L60)
  - PLAN: [L241](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L241) [L806](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L806) [L841](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L841)

- [ ] 18.3 Q02.3 allows owner-approved version, budget, duration, eligibility and pause. Enforce shared atomic capacity for enabled reward kinds. **Check** — A missing limit holds issuance. Two concurrent reservations cannot consume the last benefit twice. Public QR cannot be converted into a claim.
  - After: 18.1 16.1 10.5 · Target: `backend/src/campaigns/ + frontend/src/admin/campaigns/`
  - Specs: [Parent-authoritative reward](specs/qr-and-rewards/spec.md#L10) · [S10.05a Campaign controls](specs/qr-and-rewards/spec.md#L45)
  - PLAN: [L543-555](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L543-L555) [L715-717](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L715-L717)

- [ ] 18.4 Q02.1 validates opaque per-unit claim, account status and actual parent outcome. Retain pending on uncertainty. Preserve existing trial and PRO rules. **Check** — Scanning does not consume. Two devices claim once. A lost parent response cannot issue the grant again.
  - After: 18.3 · Target: `backend/src/rewards/unit.ts + HSK/app/services/`
  - Specs: [S10.02a Per-unit claim](specs/qr-and-rewards/spec.md#L24) · [S10.03a Account-aware benefit](specs/qr-and-rewards/spec.md#L31)
  - PLAN: [L715-717](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L715-L717) [L740](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L740)

- [ ] 18.5 Q02.2 verifies milestone and assigns one actual eligible LakLak coupon per owner and milestone through the approved source or verified pool. **Check** — Exhausted pool blocks new grants. Retried milestone returns the same result. A copy action never counts as redemption.
  - After: 18.3 · Target: `backend/src/rewards/milestone.ts + HSK/app/services/`
  - Specs: [S10.04a Milestone coupon](specs/qr-and-rewards/spec.md#L38)
  - PLAN: [L715-717](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L715-L717) [L740](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L740)

- [ ] 18.6 Expose bounded, authorized aggregates to existing parent Admin only. Check period, currency, shared cost and owner-time attribution before consolidation. **Check** — Misaligned periods or FX stay separate. Consolidated totals count each shared expense once. No raw ledger transfer.
  - After: 18.1 14.2 · Target: `backend/src/bridge/finance.ts + HSK/app/admin_api/`
  - Specs: [S08.04d Consolidated management reporting](specs/payments-and-finance/spec.md#L153)
  - PLAN: [L759](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L759) [L763](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L763)

- [ ] 18.7 For enabled P7 features pair the accepted evidence from 18.2–18.6 with separate parent CI, store-policy review, recovery and exact revision checks. Keep all other flags off. **Check** — Simulate outage, stale snapshots and unknown claims. No activation with missing relevant evidence. P3, learning and Shop survive rollback.
  - After: 18.1 placements=18.2 campaigns=18.3 units=18.4 milestones=18.5 finance=18.6 · Target: `tests/bridge/ + HSK/tests/`
  - Specs: [Bounded bridge](specs/parent-integration/spec.md#L3) · [S14.04a Parent client parity](specs/parent-integration/spec.md#L60) · [Acceptance evidence](specs/quality-and-release/spec.md#L10)
  - PLAN: [L319](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L319) [L335](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L335)

## 19. P8 — One release and handoff per approved scope

Applicable gates: G3/G4

Recovery: Stop new exposure in the affected scope and keep recovery, open obligations and evidence available.

- [ ] 19.1 For the selected release only, verify pinned CI/S1, environment, secrets, actual provider readiness, restoration, alert owner and tested rollback. Require 18.7 if commercial bridge enabled. **Check** — A changed SHA invalidates stale approval evidence. No release by date alone. Missing owner release decision leaves scope off.
  - After: 17.5 p7=18.7 · Target: `release PR + existing operations record`
  - Specs: [S17.04a Production gate](specs/quality-and-release/spec.md#L84) · [S17.05a Single acceptance and evidence matrix](specs/quality-and-release/spec.md#L91) · [Independent scope gates](specs/phased-readiness/spec.md#L3)
  - PLAN: [L298-300](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L298-L300) [L336-337](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L336-L337)

- [ ] 19.2 After separate release authority record verified smoke results, monitoring, outstanding liabilities, recovery contact and rollback outcome for the activated scope. **Check** — Confirm the owner can reach an affected order and restore service with automation down. Keep unresolved records open. No automatic spend or merge.
  - After: 19.1 · Target: `existing release record`
  - Specs: [S17.04a Production gate](specs/quality-and-release/spec.md#L84) · [S16.04a Business-value-first monitoring](specs/analytics-operations/spec.md#L63)
  - PLAN: [L320](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L320) [L336-337](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L336-L337)
