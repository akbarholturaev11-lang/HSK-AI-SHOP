## ADDED Requirements

### Requirement: Decision-oriented facts
Analytics MUST use canonical events/ledger, aggregate only when justified, distinguish external clicks from actual sales and unknown from zero, and separate Shop from parent learning cohorts.

#### Scenario: Decision-oriented facts acceptance
- **WHEN** Source coverage is missing
- **THEN** the report shows the limitation without fabricating conversion or profit

### Requirement: Reports and alerts
Backend MUST send concise factual daily/weekly/monthly reports and actionable deduplicated owner Telegram alerts independent of AI; agent analysis is optional.

#### Scenario: Reports and alerts acceptance
- **WHEN** AI is unavailable during scheduled reporting
- **THEN** factual reporting and critical alerts remain available through verified channel

### Requirement: Resource policy
Operational changes MUST use verified cost and business value, no unnecessary paid or always-on infrastructure, with actual monitoring and owner authorization.

#### Scenario: Resource policy acceptance
- **WHEN** A proposed service incurs additional cost
- **THEN** it remains unactivated without applicable approval and evidence

### Requirement: S16.01a Decision-oriented metrics
Analytics MUST reuse canonical events/ledger with explicit grain/source/window/numerator/denominator/dedupe/unknown handling. Separate web/Telegram, external click vs verified sale, funds vs valid contract, agency outcomes/fee, parent QR/PRO and three-direction economics; no duplicate telemetry or raw learner data.

#### Scenario: S16.01a Decision-oriented metrics acceptance
- **WHEN** Source incomplete or verified funds exist without valid contract
- **THEN** label partial, do not count as sale or principal funds as revenue; analytics failure not block commerce.

### Requirement: S16.01b Learning impact evaluation
Parent analytics MUST distinguish Shop-origin verified accounts, activation/first lesson, matured D1/D7/D30, PRO and supported outcomes; compare eligible comparable cohorts, exposure vs assignment, randomized where approved/feasible, observational descriptive. Preserve privacy and parent revenue authority, learning guardrails.

#### Scenario: Account entry and optional delivery
- **WHEN** a buyer resumes and confirms a purchase but skips Shop bot connection
- **THEN** count the successful return and purchase once. Record a separate skip without learner activation, failed checkout, raw account or chat details.

#### Scenario: S16.01b Learning impact evaluation acceptance
- **WHEN** Small immature cohort or material adverse learning signal
- **THEN** no causal/winner claim; review/pause affected recommendations without blocking learning; exact thresholds open.

### Requirement: S16.01c Derived aggregate integrity
Analytics MUST retain necessary authoritative events and use simple queries or justified daily/weekly/monthly derived aggregates with metric version/grain/timezone/freshness/completeness. Rebuild/update idempotently for late corrections; unique counts/rates/retention require valid source denominators.

#### Scenario: S16.01c Derived aggregate integrity acceptance
- **WHEN** Late refund or overlapping weekly distinct users
- **THEN** reconcile affected aggregate, do not blindly sum distinct counts or average rates; preserve unknown and privacy retention.

### Requirement: S16.02a Deterministic reports
Backend MUST send authorized Telegram factual daily sales/revenue/net/order/action/issues, weekly demand/stock/reorder and monthly finance/growth independently of AI; agent optional analysis/manual fallback. Prompt material alerts, evidence/period/freshness, three-direction and matched contribution/hour where supported.

#### Scenario: S16.02a Deterministic reports acceptance
- **WHEN** AI unavailable or financial inputs incomplete
- **THEN** send factual report with unknown/missing labels, no invented analysis or spend; critical problem not delayed to digest.

### Requirement: S16.03a Owner Telegram alerts only
Owner notifications MUST use existing verified Telegram destination with concise safe authenticated canonical action links, material urgent prompt, routine digest, dedupe/bounded retry and nonurgent quiet hours. No Push/Inbox addition; unknown delivery distinct, dismissal not resolution.

#### Scenario: S16.03a Owner Telegram alerts only acceptance
- **WHEN** Owner reads payment alert or Telegram send fails
- **THEN** actual task remains until canonical resolution; no unauthenticated approval or duplicate spam, failure visible in admin.

### Requirement: S16.04a Business-value-first monitoring
Existing monitoring MUST track measured Worker/D1/storage/latency/errors/jobs/source/backup/agent health and alert before limits. Useful approved features and reliability outweigh arbitrary cost saving; propose measured upgrade for owner approval, temporary safe restriction only real capacity/safety issue. No new monitoring server.

#### Scenario: S16.04a Business-value-first monitoring acceptance
- **WHEN** Free quota approaches hard limit
- **THEN** show actual cost/impact and simple remedy; preserve obligations/security, no automatic spend or discretionary quality reduction.

