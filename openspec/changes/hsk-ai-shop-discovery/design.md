## Context

[PLAN.md v1.167](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md) is the approved business source. Source-bound technical drafts remain applicable: [logical ERD](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L340-L440), [field dictionary](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L441-L585), [state/transition matrix](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L586-L745), [REST/MCP and UI control trace](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L746-L858), [packages and readiness](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L310-L336). These are not physical migrations or implemented endpoints.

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

[PLAN §3A](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L866) governs P3 customer identity independently of the P7 business bridge. Use the existing parent backend as the sole issuer, Shop as a confidential client and separate host sessions. An opaque global mapping never authorizes a request. Verified Telegram remains a local route during an outage. Account linkage, login, notification permission and learner enrollment have different evidence. A non-Telegram buyer can use verified Web Push for new orders. Inbox and existing cases remain accessible even if both delivery methods fail. The [C11 decision table](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L892) governs Google and Telegram choice, direct HSK AI entry and draft return. Current Shop terms and privacy evidence are checked independently. A valid HSK AI session can require a new Shop acknowledgement without another sign-in.

For Telegram, authenticate with the HSK AI bot and require proof returned to the initiating browser. Do not chain a second bot into login. Before a new inquiry or checkout require verified Shop Web Push or Shop bot updates under C14.5. C14.6 covers installation and browser handoff. A private verified destination with explicit delivery consent grants only messages. Keep the web Inbox and order status available on refusal or failure.

Task 2.7 has one contract, one test matrix and one acceptance record. See [HSK AI and Shop responsibilities](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L980). HSK AI resolves the person before deciding whether a learner profile is needed. A Shop entry can create an account without a learner, referral, trial or learning event. An explicit request to start learning creates at most one membership or resumes existing progress. The same account must survive concurrent login, method changes and product-specific deletion within the approved scope.

Migrate verified provider links before enabling issuance. Keep legacy clients on compatible reads and one authoritative writer. Shop maps a client-scoped opaque subject to its existing customer key. Unknown or conflicting ownership stops private access until verified. Retain migration and revocation history through rollback. P6 reuses both repositories’ test results and repeats the real customer journeys.

### How to use one change

[Tasks](tasks.md) is the only execution checklist. The package number in PLAN identifies a business outcome. The new step ID identifies a unit of work or evidence. Never use OpenSpec's generated row ordinal as a stable ID. Each direct dependency must be evidenced for the selected scope or the step remains open. Check the associated gate rows in the [register](open-decisions-register.md) only where relevant. Changing the scope invalidates only affected evidence.

| Previous task IDs at v1.165 | Current groups | Shared work and boundary |
|---|---|---|
| 1.1–1.3 | 1 | One source and design review for each applicable scope. Reuse shared baseline approval. |
| 2.1–2.3 | 2–3 | Single workspace, shared actor policies, guarded writes, job leases, common dispatch and recovery. |
| 2.4–2.6 | 4–6 | The same SKU and offer serve admin, evidence intake and public screens. No inventory mutation from browsing. |
| 2.7 | 7 | Both repositories share the same fixtures. 7.17 is the only joint acceptance. Earlier steps cannot activate SSO. |
| 2.8–2.10 | 8–9 | Reuse group 7 contact state and a single order intent. Payment UI consumes the guarded group 10 contract. |
| 2.11–2.12 | 10 | One ledger, one owner funding policy and one immutable receiving revision per instruction. Tariff configuration moves ahead of pricing. |
| 2.13–2.15 | 10.3 and 11–12 | Carrier setup is shared. Actual custody controls returns. Separate refund obligations from voluntary buyout. |
| 2.16–2.17 | 13–14 plus 4.5 | One queue and finance projection. Marketplace and direct facts are independent consumers. |
| 2.18–2.21 | 15–16 | Build runner selection on group 3, use the same outbox for verified organic dispatch and avoid a second tracking system. |
| 2.22–2.24 and 3.1 | 17 | Separate actual walkthroughs, shared regression evidence. Unit and negative checks travel with the producing step. |
| 2.25–2.27 | 18 | Commercial integration remains independently disabled. Reuse the verified identities only. |
| 2.28 and 3.2 | 19 | One revision-specific release decision and one handoff for each released slice. |

### First implementation after approval

The current Shop tree is a planning tree. The paths in tasks are proposed targets, not proof that any runtime exists. Start at 2.1 only after 1.8 for this scope. Recheck the tree for intervening implementations before creating files. Do not initialize another OpenSpec project or create a second package manager lockfile.

| Step | Minimum deliverable | Boundary to preserve |
|---|---|---|
| 2.1 | Root package and locked workspaces, strict TypeScript configuration, local React/Vite/Tailwind shell, Hono entry, importable shared contract and a smoke test for each entry. Document chosen commands. | No service account, cloud mutation, runtime secrets, application features or invented branding. |
| 2.2–2.4 | Isolated binding validator, local health response schema and router. Proposed first read is GET /api/v1/health. Return a small non-sensitive response checked against the reviewed schema. | Fail closed on private namespaces by default. Do not fetch HSK AI, suppliers or production storage for a health response. |
| 2.5–2.6 | Test the guarded-write primitive against local D1 seeded with an old revision, a stale competing write and an empty state. Document migration, restoration and runner setup. | A transaction that commits zero guarded rows must not commit dependent writes. Do not assume SQL behavior from an unrelated mock database. |

Proposed npm scripts for 2.1 are `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (non-interactive Vitest), `npm run build` and, when browser flows exist, `npm run test:e2e` (Playwright). Install dependencies under the repository's approved tooling. These are future commands to define and verify, not evidence of a passing application today.

#### First local test cases

These proposed names and payloads are an implementation starting point for G1 review. Reuse a compatible existing contract if one appears before coding. The response is a local process check only. Provider readiness needs separate evidence.

| Test | Setup and action | Expected result |
|---|---|---|
| 2.1 shell | In a clean checkout install once from the lockfile, run lint, types, tests and build with provider credentials absent. Import the same test contract in both workspaces. | All five commands exit zero. A temporary missing export fails type checking. Restore the fixture before commit. |
| 2.2 isolation | Supply only test bindings and a fabricated non-local target, then remove a required binding. | Reject unsafe or missing bindings before access. A local fixture opens with no calls to parent services. |
| 2.3–2.4 contract | Use a local test client with no session. GET /api/v1/health twice, then POST to it. | GET 200 with JSON {"status":"ok"}. POST 405 with {"error":{"code":"method_not_allowed"}} and Allow GET. No credentials, binding names, stack traces, cookies or database writes in either path. |
| 2.5 race | Seed one disposable test row revision 4. Send two different operation IDs against that revision from independent clients. Replay the winner when 3.4 lands. | One row at revision 5. Only the winning operation has an effect. The losing operation leaves no side effect. A replay adds nothing. |
| 2.6 regression | Introduce a failing contract check in an isolated fixture, run the same CI commands and remove the failure. | The failing run blocks the dependent build or merge. A clean rerun passes on the recorded head. |

### Common implementation contract

- Each mutation validates the authenticated principal and field permissions before returning even a cached result. Validate the target, current revision or lease, payload and idempotency key. A repeat returns its prior result only to an authorized caller. A changed payload conflicts. Commit the business fact, audit and deduplicated outbox effect together. Fence rejected writes. Reconcile unknown outcomes before external retry.
- Use one reviewed operation definition per action across the API, authorized agent adapter, bot and UI. Derive input names and effects from the linked PLAN tables. For each changed contract bind request and response examples, required fields, owner, public/private projection, conflict and retry cases to its step test. Reads need no artificial write key. Never let an agent spend or confirm actual money.
- Test new fields with a clean database, upgrade and isolated restore. Retain historical references and protected evidence. Use reversible flags and compatible reads. Never use destructive rollback for payments, receipts or identity history. Review irreversible or ambiguous migration choices before execution.
- Every customer-facing control maps to the approved editable board, breakpoint and TJ/RU variant, normal and adverse state, authorized operation or local transition, return target and a test. Include keyboard, safe area, Back, failure and resume. Source inventory **HSK_AI_SHOP_ALL_SCREENS_v1.165.md** has 79 IDs. It specifies intended behavior, not DG approval. Parent H01.2–4 designs remain conditional.
- Aim for one small verified change at a time. The acting model may implement a reviewed interface or isolated fixture. It must surface a missing contract, operator authority, money rule, unique-owner conflict or external capability rather than improvise. No substitute provider or paid fallback. Batch adjacent low-risk steps in one PR where appropriate. Do not use a large model merely to wait for CI.

### Release selection

Use the task helper with a step ID for one assignment. Add --source for source lines. Add --scope catalog,agents --path for the ordered prerequisites of a catalog release with agent assistance. Other base scopes are custom, laklak and organic. Include every selected option as a comma-separated key in the same argument. The helper does not record approvals. A dependency list is a planning aid, never a launch decision.

| Key in tasks.md | Include when |
|---|---|
| buyout, agents, qr, feedback, reports | Voluntary Custom buyout, an agent-assisted step, public QR, abandoned-case feedback or reporting is in scope, respectively. Automatic dependencies stay included. |
| p7 | Include in a release with the parent commercial bridge, plus the applicable features below. A standalone commerce scope is required. |
| placements, campaigns, units, milestones, finance | Parent recommendation placement, campaign policy, unit claim, learner milestone or parent finance projection. Unit and milestone flows depend on campaign policy. |

A release uses the dependency closure of its actual scope. In particular, standard catalog and custom agency walkthroughs use the same code where the domain is shared. They have different formation, custody and settlement checks. Running a shared contract test does not require activation of both commercial paths.

| Scope | Walkthrough before 17.5 | Conditional evidence |
|---|---|---|
| China catalog | 17.1 | Actual approved formation and carrier evidence. Include public QR, stock or automation only when used. |
| Custom | 17.2 | Verified agency authority, fee and expense settlement. Include 12.5 and relevant stock and provider evidence if B is enabled. |
| LakLak | 17.3 | Actual seller, lawful ownership, verified inventory, external listing, cost and settlement terms. No dependency on customer login, carrier checkout or Shop bank collection for an external listing. |
| Organic marketing | 17.4 | Actual channel and job evidence. 16.5 only if approved and enabled. Publishing alone cannot unlock P7. |

Include 15.2 for each enabled agent-assisted operation, 16.1 for public QR, 16.4/16.7 for applicable analytics and monitoring, and the full relevant custody, payment, support and recovery evidence. Do not postpone a required capability by classifying it as optional. Only confirmed scope decisions may exclude work. 17.5 cannot be satisfied solely by 3.8. Group 18 requires a standalone commerce walkthrough and 17.5. The commercial switch never gates authentication.

### LakLak offer verification contract (tasks 1.6–1.7, scope laklak)

Proposed 2026-12-17 for G1 review. Sources: PLAN S13.02 catalog and stock operations, the `offers` row of the S13.01 data dictionary, S07.04a, S09.04a/b, S11.02a and task 13.3. Names, paths and types are proposals, not approved contracts.

Operation `offer.verify_laklak`. Proposed route `POST /api/v1/admin/offers/{offer_id}/laklak-verification`; the admin screen calls the same domain service. No MCP tool in this slice, because agent scope is not selected.

| Part | Contract |
|---|---|
| Actor | Owner signed in to Shop admin. No customer, agent or system actor in this slice. |
| Request | `operation_key` (client UUID), `expected_revision` (integer ≥ 1), `listing_url` (https on a LakLak-owned host; exact host list OPEN), `price_tjs_minor` (integer > 0, or null when LakLak shows none), `availability_state` (`verified_available`, `verified_unavailable` or `unknown`), `available_qty` (integer ≥ 0, only with `verified_available`), `observed_at` (UTC instant, not in the future), `evidence_note` (optional short text). |
| Allowed response | 200 with the public projection: offer id, new revision, price, availability state, `observed_at`, `stale_after` and destination. An exact replay returns the same body. |
| Side effects | One D1 batch: advance the `offers` row, insert one `operation_journal` row and one audit event. No outbox effect in this slice. |
| Denials, all without side effects | 401 no session. 403 not owner. 404 unknown offer or channel other than LakLak. 422 invalid field (non-https or foreign host, price ≤ 0, quantity without `verified_available`, future `observed_at`). 409 `revision_conflict` for a stale revision. 409 `operation_key_reused` for a known key with a different payload. |
| Retry and unknown result | The client keeps its `operation_key` and retries after a timeout. A committed first attempt returns `replayed`; an uncommitted one applies once. The operation calls nothing external, so no external effect needs reconciliation. |
| Projection rules | `verified_unavailable` removes the in-stock claim and the LakLak button. `unknown` or stale is never shown as zero. No China fallback in this slice, because S11.02a needs an eligible China offer. A click on the LakLak link is not a sale. |

Allowed: owner, revision 3, new key, price 3900, `verified_available`, observed 2026-12-17T09:00Z → 200, revision 4. Denied: the same body after another write moved the offer to revision 4 → 409 `revision_conflict`; the row stays at 4 with no new journal or audit row.

Proposed store for the same operation (no migration in this step):

| Column of `offers` | Type and rule |
|---|---|
| `id` | TEXT primary key |
| `sku_id` | TEXT NOT NULL, foreign key to `skus`, ON DELETE RESTRICT |
| `channel` | TEXT, CHECK in (`laklak`, `china_catalog`); UNIQUE (`sku_id`, `channel`) |
| `status` | TEXT, CHECK in (`active`, `paused`, `archived`); offers are archived, never deleted |
| `price_tjs_minor` | INTEGER NULL, CHECK > 0 |
| `availability_state` | TEXT NOT NULL, CHECK in the three states above |
| `available_qty` | INTEGER NULL, CHECK ≥ 0 and NULL unless `verified_available` |
| `destination_ref` | TEXT NULL, the verified listing URL |
| `source_ref` | TEXT NOT NULL, `manual` in this slice |
| `observed_at` | TEXT NULL, UTC ISO instant |
| `revision`, `last_operation_key` | INTEGER ≥ 1 and TEXT, required by `guardedWrite` in `backend/src/db.ts` |

Concurrency probe, local Miniflare D1 only: seed one LakLak offer at revision 3. Send two different keys against revision 3 → one row at revision 4, one `conflict`, exactly one journal row and one audit row. Replay the winner → `replayed`, no new rows. Reuse the winning key with a new price → `key_reused`, no rows. The generic primitive already passes this shape in the 2.5 backend tests; the offer probe runs with tasks 4.x and 13.3.

Recovery: LakLak stays the authority. After a restore, every LakLak offer observed before the restore point shows as `unknown` until the owner verifies it again; no stock claim survives the restore unverified.

Open for G1: freshness threshold, exact LakLak host list, the physical `audit_events` schema, the `skus` table from tasks 3.x, and D1 batch atomicity on a real Cloudflare database (only local Miniflare is tested).

### Custom request submission contract (tasks 1.6–1.7, scope custom)

Proposed 2026-12-18 for G1 review, after the owner widened the first release to `laklak,custom`. Sources: PLAN S04.01e (C05.1 form, C05.2 searching), the commercial order table in S13.01 (DRAFT → REQUESTED), the `orders` row of the S13.01 data dictionary, S07.02a/b, S15.03a and tasks 9.1–9.2. Names, paths and types are proposals, not approved contracts.

Operation `order.submit_custom_request`. Proposed route `POST /api/v1/orders/custom-requests`; the browser and the Mini App call the same domain service. No MCP tool for customers. This is not a sale: no price, payment, address or locality is taken here (S04.01e).

| Part | Contract |
|---|---|
| Actor | Authenticated owning customer (C) with one currently verified reachable channel (task 9.2). A guest may draft locally, but submission needs real sign-in (ID-02). No owner, agent or system actor submits for a customer. |
| Request | `intent_key` (client UUID, kept across browser and Mini App and across sign-in), `request_text` (nonblank after trim, product name or description; length cap OPEN), `request_quantity` (integer ≥ 1, default 1), `request_preferences` (optional short text), `request_source_url` (optional https link), `request_media_refs` (optional list of upload IDs from the authorized upload step; count cap OPEN). |
| Allowed response | 201 with `public_ref`, order state `REQUESTED`, `revision` 1 and the request fields as stored. My Orders and Inbox show it as "searching" (C05.2). An exact replay returns 200 with the same body. |
| Side effects | One D1 batch: insert one `orders` row (`kind` = `custom`), one `operation_journal` row, one audit event and one outbox event that starts the sourcing check. No `quote_revisions` or `order_items` row, no ledger row, no payment instruction. |
| Denials, all without side effects | 401 no session. 403 `channel_unverified` when no currently verified channel exists; this blocks only new requests, never reading existing ones (task 9.1). 403 `account_deletion_pending` (S15.03a blocks new commitments). 422 blank `request_text`, quantity < 1 or not an integer, non-https link, or a media ref that is missing, not finished, or owned by another account. 409 `intent_reused` when the same `intent_key` arrives with a different payload. |
| Retry and unknown result | The client keeps `intent_key` and retries after a timeout or a lost response. UNIQUE (`customer_id`, `intent_key`) makes the first commit win; a later identical submit returns the stored order. Two hosts submitting the same intent at once leave one order (S07.02a scenario). The operation itself calls nothing external; the sourcing check runs later from the outbox and has its own unknown-result handling (task 9.3). |
| Projection rules | Once the sourcing check issues a supported quote, the found notice opens C06 checkout directly (PLAN v1.167, no separate price-check screen). Not found, unsupported or expired shows C05.4 with a support path. No placeholder controls (owner, 2026-12-18). |

Allowed: signed-in customer with a verified Telegram channel, new `intent_key` K1, text "Тетради для иероглифов, клетка 1 см", quantity 3 → 201, order `REQUESTED`, revision 1. Denied: the same customer sends K1 again with quantity 5 → 409 `intent_reused`; still one order with quantity 3, one journal row, one outbox event.

Proposed store for the same operation (no migration in this step). Only the columns this operation writes are listed; the rest of the `orders` row stays as the data dictionary drafts it.

| Column of `orders` | Type and rule |
|---|---|
| `id` | TEXT primary key |
| `customer_id` | TEXT NOT NULL, foreign key to the shared customer principal from task 7.2, ON DELETE RESTRICT |
| `public_ref` | TEXT NOT NULL UNIQUE, short customer-facing reference |
| `intent_key` | TEXT NOT NULL; UNIQUE (`customer_id`, `intent_key`) |
| `kind` | TEXT NOT NULL, CHECK in (`catalog`, `custom`); never changes after insert |
| `commercial_state` | TEXT NOT NULL, CHECK in the proposed set DRAFT, REQUESTED, QUOTED, ACTIVE, EXPIRED, CANCELLATION_PENDING, CANCELLED, COMPLETED |
| `request_text` | TEXT NULL, CHECK nonblank when `kind` = `custom` |
| `request_quantity` | INTEGER NULL, CHECK ≥ 1 |
| `request_preferences`, `request_source_url` | TEXT NULL |
| `request_media_refs` | TEXT NULL, JSON list of upload IDs owned by `customer_id` (ownership checked in the service, not by SQL) |
| `created_at`, `updated_at` | TEXT NOT NULL, UTC ISO instants |
| `revision`, `last_operation_key` | INTEGER ≥ 1 and TEXT, as `guardedWrite` expects |

Orders are never hard-deleted (S13.01 order notes). Account deletion keeps the order under S15.03a retention.

Guard gap: `guardedWrite` in `backend/src/db.ts` only advances an existing row. Submission creates the row, so it needs a guarded create: one batch that inserts the order with `INSERT ... ON CONFLICT (customer_id, intent_key) DO NOTHING`, then writes the journal, audit and outbox rows with `INSERT ... SELECT ... WHERE EXISTS` on the new row's id and `last_operation_key`. A losing insert must leave no journal, audit or outbox row. This is a proposal for task 9.1; it is not written yet.

Concurrency probe, local Miniflare D1 only: one verified customer. Send the same `intent_key` and payload twice at once → one order, one journal row, one outbox event; the second gets the stored order. Send the same key with a changed quantity → 409, no new rows. Send two different keys → two orders (two real requests are allowed). Runs with task 9.1.

Recovery: a request committed after the backup point is lost by a restore. The customer's retry with the same `intent_key` creates it again; an outbox event that already started a sourcing check before the restore is reconciled by its operation key before any new check runs, so no duplicate quote is issued (S13.04a).

Open for G1: length and count caps, the media upload contract (task 9.2), the customer principal table (task 7.2), the `public_ref` format, the physical `audit_events` and outbox schema, and D1 batch atomicity on a real Cloudflare database.

### Evidence

Use the existing PR or test report. Keep a single row for a shared proof and reference it from consuming steps. A task ID, test name and scope together identify the case. A case is open until it has an actual result. Do not put secrets, raw customer data or protected evidence in repository files.

| Step and scope | Setup and action | Expected and negative | Actual, environment, exact SHA | Evidence, approval and recovery |
|---|---|---|---|---|
| 2.5 · illustrative only | Local D1 fixture, submit two writes against revision 4 | One advances to 5. Loser emits no event. | NOT RUN · no runtime | Attach result and restore proof in implementation PR. |

Before merge, rerun mandatory CI/S1 on the exact relevant heads. Before release, attach applicable device and provider evidence. Neither implementation nor activation is authorized by planning checks.

### Checklist transition

The current discovery verifier rejects completed boxes. Preserve that safeguard during planning. With explicit implementation authorization for the affected scope, update that planning-only guard in the same reviewed change as the first closure. Require concrete task evidence, reviewed dependencies and scope for every checked step. Preserve all source, coverage and strict checks. An agent may never bypass a failing check to report progress.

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
