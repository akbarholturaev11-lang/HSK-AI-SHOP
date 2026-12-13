#!/usr/bin/env python3
"""Build a source-linked, planning-only OpenSpec draft using official CLI paths."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

ROOT = Path.cwd().resolve()
CHANGE = "hsk-ai-shop-discovery"
EVIDENCE = Path(os.environ["RUNNER_TEMP"]) / "shop-openspec-evidence"
EVIDENCE.mkdir(exist_ok=True)
plan = ROOT / "PLAN.md"
assert plan.is_file()
raw = plan.read_bytes()
lines = raw.decode("utf-8").splitlines()
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
source = f"https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/{sha}/PLAN.md"
ids = {}
for n, line in enumerate(lines, 1):
    m = re.match(r"^(S\d{2}\.\d{2}[a-z]*) — APPROVED", line)
    if m:
        assert m[1] not in ids
        ids[m[1]] = n
assert len(ids) == 157, f"Approved decisions changed: {len(ids)}; review the mapping explicitly"
assert "implementation NOT authorized" in lines[2]

# First-pass normative draft. The exact source remains controlling until semantic
# review of all clauses and exclusions. These are not completed implementation tests.
DATA = {
"S01": ("business-scope", [
("Independent sales contracts", "Shop MUST distinguish ordinary LakLak sales, fixed delivered-price catalog Salam and authorized Custom agency, with lawful goods, actual authority and funds; no customer-owned resale, interest or disguised seller cost.", "A customer selects a supported China or external LakLak offer", "the applicable contract, price, liability and fulfillment path are distinct and unsupported commitments are blocked"),
("Regional eligibility", "Shop MUST display TJS prices in Tajik/Russian, support public browsing and restrict actual delivery to supported Tajikistan addresses; parent account is not required.", "A visitor browses outside Tajikistan", "browsing is available but an unsupported delivery address cannot form an order"),
("Accepted terms", "Concluded Salam price and delivery term MUST remain binding; actual freight overrun is seller exposure; Custom expenses require authorized sufficient principal funds and agreed fee.", "Actual supplier or freight cost rises after valid formation", "seller cannot surcharge Salam; Custom changes require renewed authorization and funding")]),
"S02": ("shop-foundation", [
("Independent authorities", "Shop MUST use its own Worker/D1 and isolated resources; parent Railway/PostgreSQL and LakLak retain their respective authorities. No shared database, duplicate checkout or permanent extra staging stack.", "Shop becomes unavailable", "parent learning and downloads remain independent and external LakLak facts are not fabricated"),
("Resource isolation", "Deployments MUST use only authorized Shop bindings and protect parent DNS, release objects, credentials and download URLs; verify actual provider limits and cost before provisioning.", "A deployment attempts to bind a parent release bucket", "the change is denied and parent downloads remain unchanged")]),
"S03": ("design-and-identity", [
("Shared design gate", "Each release scope MUST use one approved versioned Penpot design system and complete applicable prototype before implementation, with TJ/RU, Inter, accessible states and responsive navigation.", "A scope has unapproved material UI behavior", "its implementation is blocked without blocking an independently approved scope"),
("Independent customer identity", "Shop MUST preserve a stable verified internal customer identity with minimal progressive data, safe Telegram handoff and independent parent association; Shop-only Global ID MUST NOT enroll a learner.", "A forwarded login link is opened by someone other than its initiating customer", "the link alone cannot authorize an attacker session"),
("Canonical navigation", "Customer interfaces MUST retain Home, Order and Profile, verified LakLak preference and supported China offers, without an extra cart tab.", "The preferred LakLak offer is unverified", "the UI suppresses the unsupported stock claim and offers only eligible alternatives")]),
"S04": ("customer-journeys", [
("Truthful shopping journey", "Customer screens MUST expose verified offers, variant, quantity, eligible total and fulfillment, safe custom requests and independent LakLak routing. No launch cart or client-authoritative totals.", "A customer changes variant or delivery locality", "the server revalidates the supported offer and only presents eligible accepted terms"),
("Private customer actions", "Orders, favorites, returns, payments, support, addresses, settings and notifications MUST respect account ownership, saved screen state and meaningful loading/error/retry states.", "A customer retries a slow submit or navigates back", "the same intent and context are preserved without duplicate order or access to another account")]),
"S05": ("telegram-notifications", [
("Shared customer channels", "Browser, Mini App and transactional Telegram bot MUST share one backend and customer/order authority, with verified initData, secure session handoff and authenticated webhooks.", "A forged or replayed webhook or initData arrives", "the request is denied without account or order mutation"),
("Canonical notification", "Each notification MUST use one logical event with channel-specific delivery evidence and consent; retries MUST NOT resend confirmed channels.", "Telegram delivery fails while the in-app notice succeeds", "the in-app notice remains visible and only eligible unresolved delivery is retried")]),
"S06": ("catalog-and-agents", [
("Canonical catalog", "Product, SKU, channel Offer, verified sources, versioned bundle components and material revisions MUST preserve stable identity, historical accepted orders and media rights.", "A second supplier or a bundle component changes", "the existing SKU is reused and prior accepted snapshots remain unchanged"),
("Verified agent intake", "Authorized agents MUST verify price, availability, provenance and publication claims; configurable 12/24-hour monitoring requires actual supported runners and sources. Unknown data MUST NOT become sellable stock.", "Source verification fails", "affected offer remains unverified and owner can finish the same draft using actual evidence"),
("Shared durable execution", "Agents MUST use one leased job/checkpoint and scoped REST/MCP authority, prioritize paid obligations with fair progress, revalidate current revisions, automatically fail over eligible runners and allow owner takeover without AI.", "Primary runner fails after partial output or the policy changes", "the same job and evidence survive; stale writes are denied and only affected uncommitted outputs are recalculated"),
("Actual runner proof", "Agent acceptance MUST demonstrate two compatible subscription-first clients, verified trigger/failover and common dependency failures, without mandatory paid model API or permanent AI server.", "All eligible runners or their common source access fail", "one actionable escalation and safe manual continuation or truthful blocker remain")]),
"S07": ("orders-and-quotes", [
("Stable order lifecycle", "Order payment, procurement, logistics and customer summary MUST remain independently evidenced. One durable intent survives retries, quote revisions and channel handoff.", "A customer submits the same order concurrently", "one canonical intent survives with no duplicated reservation or payment"),
("Quote expiry", "Direct China quotes MUST use the issued deadline (24h default, configurable), same-order eligible renewal ON/OFF, no acceptance reset and no resurrection of closed or paid obligations.", "An unpaid quote expires while payment is uncertain", "funds/reservation evidence is preserved and no automatic renewal or new commitment occurs"),
("Carrier handover", "Actual affected units MUST use verified carrier custody, one pickup/delivery intent, separate optional delivery fee and genuine handover evidence; reminders MUST NOT mark receipt.", "Delivery request outcome is unknown or receipt reminder fires", "no competing dispatch or fabricated handover occurs"),
("External LakLak evidence", "LakLak stock, sales and settlement MUST remain external authoritative facts, with verified manual projections and actual zero distinguished from unknown.", "LakLak sales evidence becomes stale", "unsupported stock or profit is not shown as verified")]),
"S08": ("payments-and-finance", [
("Actual funds verification", "Owner MUST confirm unique actual received funds and correct order, amount and currency; screenshot alone is insufficient. Preserve partial, excess, late or uncertain receipts and historical receiving details.", "Two customers submit the same amount or screenshot", "only uniquely reconciled actual transactions settle the relevant intent"),
("Lawful refund", "Refund and cancellation MUST follow actual contract formation, entitlement, custody and legal rights; valid Salam rescission repays remaining capital; agency unused funds and entitled refunds are preserved.", "An unrelated purchase remains uncertain", "undisputed due refunds are not delayed by that uncertainty"),
("Atomic capacity", "New commitments MUST apply owner-set target/minimum margins, verified budget and fixed reserve A=max(0,B-R-C), without duplicated or unrelated principal funds. Existing obligations MUST survive settings changes.", "Two proposals compete for the same discretionary funds", "capacity cannot be double allocated and owed refunds remain payable"),
("Financial facts and reporting", "Finance MUST use append-only corrections, actual attributed costs/settlements, separate agency principal and fees, verified owner time and distinct Shop/consolidated reporting; unknown data remains unknown.", "A cost correction or reserve stress scenario is recorded", "historical facts are preserved, totals reconcile and no fictitious profit or recovery is reported")]),
"S09": ("procurement-cargo-inventory", [
("Verified procurement", "Owner MUST purchase only authorized goods/funds; actual external purchase facts are recorded even on discrepancy, with reconciliation rather than invented permission or price change.", "Supplier price rises or an out-of-policy purchase is discovered", "actual evidence is retained and applicable seller/agency obligations are reconciled"),
("Custody and quantity", "Cargo MUST retain independent item/parcel identities, actual custody, attributable billable costs and complete bundle quantities; tracking estimates cannot masquerade as real events.", "Only some bundle components arrive", "the complete kit is not marked received or sellable"),
("Ownership and inventory", "Inventory MUST distinguish own sellable, reserved, inbound, damaged and customer-owned units; no second LakLak stock authority or sale of customer-owned goods.", "A customer requests return or optional buyout after verified carrier acceptance", "supplier return A is unavailable; B requires verified lawful possession/title, eligibility, owner approval and independent customer consent"),
("Replenishment", "Backend MUST calculate stock risk from verified sales/availability; owner spending and capacity guards remain, optional first shipment strategy is not mandatory.", "Sales or inventory inputs are unknown", "the recommendation is qualified or unavailable rather than an invented purchase")]),
"S10": ("qr-and-rewards", [
("Stable public QR", "Product/batch QR MUST use allowlisted stable first-party destinations, print export and attribution without secrets, personal data or entitlement grants.", "A QR destination changes", "existing QR remains valid only through the authorized route"),
("Parent-authoritative reward", "Premium per-unit claims, eligible learner milestone coupons and promotion budgets MUST rely on parent authority, unique claims and verified eligibility; no gambling or fabricated grants.", "Two devices claim the same code or the bridge is disabled", "at most one authorized grant occurs; otherwise no claim is activated")]),
"S11": ("admin-workflows", [
("Four sections", "Admin MUST use Products, Orders/Batches, Finance and Demand/Recommendations/Analytics with one owner attention queue and existing domain actions, truthful counters and no duplicate authority.", "An overdue refund and routine product task are ready", "the urgent obligation is visible first and each action links to its canonical record"),
("Owner authority", "Admin MUST enforce owner-only finance, spending, refunds, settings and pause controls; agents use scoped preparation and same-record handoff.", "An agent attempts to confirm an actual payment or change reserve", "server denies the unauthorized action and preserves audit evidence")]),
"S12": ("marketing-recommendations", [
("Verified publication", "Shop MUST reuse authorized content workflows and destinations, truthful product claims, actual receipts and deduplication, without uncontrolled agent writes or invented Telegram analytics.", "A queued post's price, consent or eligibility changes", "dispatch revalidates current facts and blocks the affected post"),
("Attribution and research", "Stable short links MUST retain privacy-safe source attribution; abandonment feedback and customer motivation research must follow consent and approved bounded outreach.", "A referral lacks verified conversion evidence", "the click is not counted as a sale or entitlement"),
("Useful recommendation", "Recommendations MUST use eligible verified offers, minimal allowed signals, independent channel switches and NO_SHOW fallback; no speculative fixed weights or required parent dependency.", "The parent bridge or relevant data is unavailable", "standalone Shop continues and unsupported parent recommendations are suppressed")]),
"S13": ("data-api-recovery", [
("Shared domain services", "D1, versioned REST/OpenAPI and lightweight Remote MCP MUST share server-side authority, scoped auth, constraints, operation identity and atomic supported state/event/outbox writes.", "A guard fails or a stale lease tries to commit", "dependent writes cannot occur and no external effect is replayed"),
("Deterministic backend", "Timers, financial calculations, factual reports and notifications MUST run independently of AI through the existing job/outbox foundation.", "All AI clients are offline", "eligible deterministic actions continue without inventing agent work"),
("Recovery and evidence", "Recovery MUST reconcile actual post-backup effects, deletion/consent/revocation, D1/R2 integrity, missing and orphan objects; verify RPO/RTO and protected access against common Cloudflare failures.", "Restore precedes an actual bank transfer or revoked account", "affected access/writes remain blocked until reconciled, without duplicate transfer or resurrected access")]),
"S14": ("parent-integration", [
("Bounded bridge", "P7 MUST use separate authority and minimum authenticated, replay-safe data exchange; no raw learner data, shared database or per-lesson network dependency. Default OFF until accepted.", "Either service or integration is unavailable", "the other remains independently operational without fabricated eligibility"),
("Platform compatibility", "Parent integration MUST preserve approved Android/PWA/Mini App parity, desktop unchanged, and exclude Shop-only identity from learning cohorts.", "A Shop customer obtains a Global ID without learning enrollment", "learner registration and conversion denominators are unchanged")]),
"S15": ("security-privacy", [
("Core security", "Shop MUST enforce HTTPS, server authorization, ownership, parameterized data access, safe rendering, redirect/webhook/session protections and least-privilege revocable agent credentials.", "Cross-account access, unsafe content or revoked credential is submitted", "the request is denied and private evidence is not exposed"),
("Account lifecycle", "Verified Shop deletion MUST stop new commitments/outreach and preserve active obligations with minimal lawful retention; deletion MUST NOT affect parent account.", "Deletion arrives during an unresolved paid order", "new orders and outreach stop while necessary service and due refunds remain accessible")]),
"S16": ("analytics-operations", [
("Decision-oriented facts", "Analytics MUST use canonical events/ledger, aggregate only when justified, distinguish external clicks from actual sales and unknown from zero, and separate Shop from parent learning cohorts.", "Source coverage is missing", "the report shows the limitation without fabricating conversion or profit"),
("Reports and alerts", "Backend MUST send concise factual daily/weekly/monthly reports and actionable deduplicated owner Telegram alerts independent of AI; agent analysis is optional.", "AI is unavailable during scheduled reporting", "factual reporting and critical alerts remain available through verified channel"),
("Resource policy", "Operational changes MUST use verified cost and business value, no unnecessary paid or always-on infrastructure, with actual monitoring and owner authorization.", "A proposed service incurs additional cost", "it remains unactivated without applicable approval and evidence")]),
"S17": ("quality-and-release", [
("Planning authority", "PLAN MUST remain the canonical approved business record; scoped OpenSpec requirements/tasks require semantic source traceability, official CLI validation and explicit implementation authorization after applicable DG.", "Strict validation passes but legal/design evidence is absent", "implementation or launch is not marked authorized"),
("Acceptance evidence", "Implemented behavior MUST pass applicable CI/S1, isolated invariant/concurrency/failure tests, visual/accessibility and real-device checks, recovery and legal/provider gates with exact SHA.", "A test is unrun or a provider outcome is unverified", "the affected acceptance remains open and no release is claimed"),
("Marketing quality", "Marketing MUST use the verified archives and existing approved positioning, voluntary sharing and evidence-led improvement; no misleading claims or unnecessary parallel content system.", "A proposed campaign uses unsupported discount or outcomes", "it is blocked or corrected before eligible publication")]),
"S18": ("phased-readiness", [
("Independent scope gates", "Shared foundation MUST precede dependent scopes; LakLak target is 15–18 January 2027, not mandatory first. Each commerce/marketing/parent scope requires its own applicable design, authorization and release evidence.", "China commerce is independently ready before LakLak", "it can proceed only through its own accepted gates without waiting for LakLak"),
("Operational walkthrough", "Before affected release, acceptance MUST verify representative business walkthroughs, actual provider constraints, qualified Sharia/legal review and funding stress evidence; no real spend without separate approval.", "A walkthrough cannot prove carrier or contract feasibility", "the affected activation remains blocked, not marked successful")])
}

def cli(*args):
    return subprocess.check_output(["openspec", *args], cwd=ROOT, text=True)

def capture(name, *args):
    s = cli(*args)
    (EVIDENCE / (name + ".json")).write_text(s, encoding="utf-8")
    return json.loads(s)

def instructions(kind, expected):
    info = capture("instructions-" + kind, "instructions", kind, "--change", CHANGE, "--json")
    assert info["artifactId"] == kind and info["changeName"] == CHANGE
    assert info.get("template") and not info.get("skipped"), info
    assert info["outputPath"] == expected, info["outputPath"]
    assert Path(info["changeDir"]).resolve() == change_dir
    return info

assert (ROOT / "openspec/config.yaml").is_file(), "CLI init/config required"
capture("context", "context", "--json")
change_dir = ROOT / "openspec/changes" / CHANGE
assert not change_dir.exists(), "Existing change must be reviewed, not overwritten"
cli("new", "change", CHANGE)
capture("initial-status", "status", "--change", CHANGE, "--json")
instructions("proposal", "proposal.md")
capabilities = "\n".join(f"- {name}: draft requirements for {stage} in PLAN.md." for stage,(name,_) in DATA.items())
(change_dir / "proposal.md").write_text(f"""## Why

Move the approved Shop planning baseline into scoped technical draft artifacts without reopening business decisions. The source remains [PLAN.md]({source}) (v1.158 at the initial handoff).

## What Changes

- Draft capability requirements and acceptance scenarios for the 18 existing stages.
- Preserve all 157 approved decision IDs, with exact source links and explicit semantic-review status.
- Keep unresolved design, legal/Sharia, funding, provider, runtime and integration gates visible.
- No application implementation, spending, deployment, merge or release authorization.

## Capabilities

### New Capabilities

{capabilities}

### Modified Capabilities

None: Shop runtime does not exist in this planning change.

## Impact

Proposed Shop frontend, Worker API, D1/R2, Telegram, agent operations, finance and deferred parent bridge. No existing parent runtime changes. The current PLAN controls all details until clause-by-clause review.
""", encoding="utf-8")
instructions("design", "design.md")
(change_dir / "design.md").write_text(f"""## Context

Canonical decisions and source evidence: [PLAN.md]({source}). Logical ERD, data dictionary, state transitions and operation inventory remain draft source contracts; no physical schema or implemented endpoint is asserted.

## Goals / Non-Goals

- One independent Shop Worker/D1, shared domain services and canonical customer/admin interfaces.
- Reuse existing job/outbox, evidence, deterministic backend and owner controls.
- Preserve all approved business, financial, Sharia, security and privacy boundaries.
- No new permanent staging/AI server, parallel database, premature implementation, or live parent bridge.

## Decisions

- Scope and authority follow S01–S02; design/identity/customer channels S03–S05.
- Catalog/agents S06; order and money S07–S08; custody/stock S09.
- QR, admin, marketing S10–S12; shared data/API and recovery S13.
- Parent integration remains deferred under S14; S15–S17 security/operations/acceptance.
- S18 controls independent release sequencing and LakLak January target. Scope-specific DG precedes its implementation.

## Risks / Trade-offs

- Actual provider, carrier, bank, seller, supplier and runner evidence remains open.
- Shared Cloudflare account and runner dependencies require recovery/independence tests.
- D1/R2 external effects are not atomic; evidence/reconciliation and privacy restoration are mandatory.
- Draft stage-level mapping is not proof of complete semantic equivalence. Retain the source unchanged until review.

## Migration Plan

First reconcile scoped specs against source clauses and exclusions, resolve applicable blockers, align with approved Penpot design, obtain explicit implementation authorization, and only then implement/test scope packages. No merge or deploy authorized here.

## Open Questions

See the generated evidence blocker register, canonical readiness matrix and exact decision sources. Unknown evidence is not treated as resolved.
""", encoding="utf-8")
instructions("specs", "specs/**/*.md")
trace = {}
for stage, (cap, requirements) in DATA.items():
    d = change_dir / "specs" / cap
    d.mkdir(parents=True, exist_ok=True)
    stage_ids = [i for i in ids if i.startswith(stage + ".")]
    out = ["## ADDED Requirements", ""]
    for title, requirement, when, then in requirements:
        assert len(requirement) <= 500
        out.extend([f"### Requirement: {title}", requirement, "", f"#### Scenario: {title} acceptance", f"- **WHEN** {when}", f"- **THEN** {then}", ""])
    (d / "spec.md").write_text("\n".join(out), encoding="utf-8")
    for decision in stage_ids:
        trace[decision] = {"capability": cap, "spec": f"specs/{cap}/spec.md", "source": f"{source}#L{ids[decision]}", "semantic_review": "OPEN"}
assert set(trace) == set(ids)
(EVIDENCE / "decision-traceability.json").write_text(json.dumps({"commit":sha,"plan_sha256":hashlib.sha256(raw).hexdigest(),"mapping_kind":"stage-level draft; not clause-level equivalence","decisions":trace},indent=2),encoding="utf-8")
instructions("tasks", "tasks.md")
tasks = ["## 1. Discovery and applicable design gates", "", "- [ ] 1.1 Review each of the 157 decision links and all operative clauses/exclusions; split and refine normative requirements and acceptance scenarios until semantic coverage is demonstrated.", "- [ ] 1.2 Resolve relevant G0 provider, legal/Sharia and funding evidence and applicable DG; align validated artifacts and obtain separate implementation authorization.", "", "## 2. Scope implementation contracts (not authorized)", ""]
for n, (stage, (cap, _)) in enumerate(DATA.items(), 1):
    tasks.append(f"- [ ] 2.{n} Refine and verify {cap} contracts against {stage} and the linked PLAN cross-references; record applicable dependencies, negative cases, actual test evidence and exact revision before marking complete.")
tasks += ["", "## 3. Acceptance and release", "", "- [ ] 3.1 Run applicable CI/S1, invariant/failure, security, recovery and real-device acceptance with actual evidence.", "- [ ] 3.2 Obtain separate owner release authorization for each accepted scope; keep unready features and parent bridge disabled."]
(change_dir / "tasks.md").write_text("\n".join(tasks)+"\n", encoding="utf-8")
# Derive one initial blocker register directly from canonical readiness matrix.
start = next(i for i,s in enumerate(lines) if s.startswith("#### S18 readiness matrix"))
end = next(i for i in range(start+4,len(lines)) if not lines[i].startswith("|") and lines[i].strip())
matrix = "\n".join(s for s in lines[start:end] if s.startswith("|"))
assert "| G0" in matrix or "| P0 design preparation / G0" in matrix
(EVIDENCE / "open-decisions-register.md").write_text("# Initial blocker register\n\nSource: "+source+"\n\n"+matrix+"\n\nClause-level reconciliation and deduplication remain OPEN; this extraction is not an exhaustive independent review.\n",encoding="utf-8")
status = capture("populated-status", "status", "--change", CHANGE, "--json")
assert status.get("isComplete") or status.get("isPlanningComplete"), status
print(f"Draft: {len(DATA)} capabilities; {sum(len(v[1]) for v in DATA.values())} requirements; {len(trace)} decision links. Semantic review OPEN.")
validation = subprocess.run(["openspec", "validate", CHANGE, "--strict", "--json"], cwd=ROOT, text=True, capture_output=True)
(EVIDENCE / "strict-validation.json").write_text(validation.stdout, encoding="utf-8")
print(validation.stdout, flush=True)
print(validation.stderr, flush=True)
validation.check_returncode()
print("Strict validation completed for populated draft only; no implementation, legal, provider or release acceptance.")
