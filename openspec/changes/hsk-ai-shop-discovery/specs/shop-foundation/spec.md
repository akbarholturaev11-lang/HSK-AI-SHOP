## ADDED Requirements

### Requirement: Independent authorities
Shop MUST use its own Worker/D1 and isolated resources; parent Railway/PostgreSQL and LakLak retain their respective authorities. No shared database, duplicate checkout or permanent extra staging stack.

#### Scenario: Independent authorities acceptance
- **WHEN** Shop becomes unavailable
- **THEN** parent learning and downloads remain independent and external LakLak facts are not fabricated

### Requirement: Resource isolation
Deployments MUST use only authorized Shop bindings and protect parent DNS, release objects, credentials and download URLs; verify actual provider limits and cost before provisioning.

#### Scenario: Resource isolation acceptance
- **WHEN** A deployment attempts to bind a parent release bucket
- **THEN** the change is denied and parent downloads remain unchanged

### Requirement: Decision S02.01
Shop MUST apply the complete approved decision [S02.01](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L32), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): one independent Shop GitHub repository for code, canonical agent rules/tasks and CI/CD; one shared logical Cloudflare Worker backend in the existing HSK AI Cloudflare account owning hskai.app, using separate Shop resources per S02.01a serving website, customer Telegram bot and admin, with one authoritative production D1 database and isolated local/CI test data and secrets per S13.04a, no permanent staging server.

Source acceptance (verbatim): one canonical backend/production data authority, isolated test environment, media external to D1, scoped secrets, scheduled jobs, tested recoverability and quota alerts, no new load on parent except approved bounded integration, no unauthorized paid resource.

#### Scenario: S02.01 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S02.01a
Shop MUST apply the complete approved decision [S02.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L33), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): host Shop in the existing HSK AI Cloudflare account that owns hskai.app, with its own uniquely named Worker, D1 database, Shop-specific R2 bucket(s) and scoped bindings/secrets/CI deployment credentials.

#### Scenario: S02.01a source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S02.02
Shop MUST apply the complete approved decision [S02.02](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L34), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): authoritative data ownership: Shop D1 owns canonical catalog and channel-offer mappings, direct China orders, necessary customer data, Shop financial ledger and durable agent/job operation state; LakLak owns its own actual marketplace stock, listing price, sales, payment and payout facts; HSK AI parent owns learner identity, HSK level, PRO, XP, Streak and reward eligibility; GitHub owns code, canonical rules, skills, tasks and approved decisions (no customer data/secrets/runtime ledger); Zernio supplies publication receipts/status and available social analytics; China suppliers supply verified upstream product facts, variant price and availability.

Source acceptance (verbatim): one authority per field/action, source/time visible, conflicts and unavailable source tested, stale stock not advertised as available, duplicate imports/idempotency tested, no agent-specific private state required, no learner secrets or personal data in Git.

#### Scenario: S02.02 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S02.03
Shop MUST apply the complete approved decision [S02.03](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L35), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): HSK AI (Railway/PostgreSQL) and Shop (Cloudflare/D1) remain independently operational systems within one ecosystem, connected solely through bounded secure API contracts.

Source acceptance (verbatim): both-direction outage isolation, verified TJ feed with independent LakLak and China eligibility flags per S12.04a, no per-lesson network load, canonical admin entry, parent-authoritative rewards, scoped data and no learner-data clone, platform compatibility and rollback.

#### Scenario: S02.03 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S02.04
Shop MUST apply the complete approved decision [S02.04](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L36), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): target public hostname shop.hskai.app under existing hskai.app brand, without buying another domain, conditional on verified same-account Custom Domain/TLS support under S02.01a and no unapproved cost.

Source acceptance (verbatim): valid TLS, stable product/QR URLs and old redirects, channel attribution, private routes protected and non-indexed, isolated testing, existing parent site and app unaffected.

#### Scenario: S02.04 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S02.05
Shop MUST apply the complete approved decision [S02.05](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L37), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): initial stack React + Vite frontend (website and canonical admin), Tailwind CSS, TypeScript + Hono shared Worker backend, Cloudflare D1, R2 product media subject to S02.01 cost/capability gates, Cloudflare Cron, Telegram Bot API, Zernio API, Vitest + Playwright, GitHub Actions CI/CD.

Source acceptance (verbatim): one deployable logical backend, shared contracts, isolated environment config, no duplicated business logic, verified builds/tests/runtime compatibility and recoverable workflows.

#### Scenario: S02.05 source contract acceptance
- **WHEN** the affected shop-foundation behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

