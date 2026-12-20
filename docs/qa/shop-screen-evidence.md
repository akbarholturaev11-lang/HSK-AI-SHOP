# Shop screen acceptance evidence (draft PR #8)

Compared with the two assigned Penpot baselines: Shop for the public/customer boards, Admin PWA for the navy operator shell. This is evidence, not a parallel plan or production acceptance. The 25 previous flags were mapped individually; gated workflows were not represented as completed tests. "Fixture" below means actual built Shop UI in a local browser with synthetic transport, not real device, host or provider operation. "Worker" means the actual Hono entry point and isolated migrated D1, not production.

| Screen | Comparison and current result |
|---|---|
| A04.3 | Existing batch → parcel → verified handover route, checked in fixtures. No warehouse mutation. |
| A05.1 | Existing returns list → case detail, checked in fixtures. No unwarranted transfer/refund action. |
| A06.4 | Existing Expenses → verified LakLak facts, checked in fixtures. No invented Shop cash or profit. |
| C06.1-ok | Gated: current quote/route/recipient terms must be accepted under payment-authorized policy. No active nonworking acceptance button. |
| C06.2 | TJ/RU and alias search now uses the owner-managed active directory, not just saved addresses. Region disambiguation, transport error/retry and truncated no-match exercised. The bottom action applies a draft city; Back discards tentative changes and inactive city is invalidated. Penpot’s rate/ETA selector and order-destination commit still need verified service and quote. |
| C06.3 | Owned recipient and masked phone are visible in the pane; explicit choice returns a draft name only. Invalid choice is cleared on a fresh read. No accepted-order recipient snapshot, complete phone or residential address was persisted. |
| C07.3 | Distinct localized exact settled result opens, then returns to tracking. No result for unverified or ambiguous bank evidence. |
| C08.3 | History-only fixture and no leakage of Active order into History. |
| C08.4 | Tracking, carrier code in fixture, verified result and order-scoped return links. No invented live map or ETA. |
| C14.2 | Account page opens and leaves unconfirmed provider fields unconfirmed. Real provider ownership, global sign-out and account-switch host test are separate. |
| C14.3-L | About/installation guide opens from the shared storefront palette. Actual physical installation/device prompts not checked here. |
| B01.1 | Separately examined Worker bot menu transport in #6. Real /start and owner-visible replies remain separate acceptance. |
| B01.3 | Separately exercised synthetic pairing and browser binding in #6. Real selected recipient/device remains separate. |
| H01.1 | Parent issuer, original-browser return and cross-product real hosts are required; no fake session flow. |
| C05.1-ok | Inquiry → notifications → same draft after verified destination read → explicit retry with same intent key; no auto-submit. |
| C06.1 | Exact quote amount/deadline plus memory-only route/recipient draft choices. Closed/expired or different quotes do not carry the selection. No real payable terms or active consent without validated route. |
| C06.1-3 | Catalog item/quantity alone is not a contracted SKU, current stock/capacity or supported exact delivery total. |
| C07.2 | Authoritative pending, partial and exception reads show their own localized state with no paid card, duplicate pay prompt or invented receipt acknowledgement. Manual receipt entry/verification through an approved operator and actual bank evidence is not complete. |
| C10.3 | An owned order now opens a separate adaptive draft: actual receipt stage chooses the question set, Back retains that order’s draft, and no-photo help goes to the local support page. No upload, submit, established right determination or registration. |
| C10.4 | Tracking → order-scoped return → case detail. Unverified refund has no amount. |
| C15.2 | Payments filter and qualifying payment detail. |
| C15.3 | Penpot's Refunds filter works; exactly All, Payments, Refunds, no wallet/pending fourth tab. |
| C15.4 | Verified payment detail; no private receipt link/account/bank reference. |
| C15.4-R | Verified refund detail; no new payout. |
| B01.2 | #6 synthetic bot payload/delivery results do not prove actual Telegram send, device receipt or Inbox read. |

## C09 read-projection gate

The built UI and mounted Worker were exercised against isolated D1 with 55 migrations. Incomplete pickup identification, uncorroborated handover/receipt, unknown dispatch and invalid fee consent no longer produce positive display facts. Legitimate proven pickup, timestamped exact carrier consent, actual dispatch proof and corroborated full receipt still appear. Historical rows with incomplete evidence are shown as unconfirmed, not accepted or silently rewritten. C09.1–.3 remain read-only: no new QR, charge, dispatch, handover confirmation or provider operation was performed. Counts and proof are pinned in the source ledger.

## Running the evidence locally

Use Node 22 and the repository lockfile. Run npm ci, npm run build -w frontend and npm -w frontend exec -- vite preview --host 127.0.0.1 --port 5419 --strictPort. In another shell run SHOP_FIXTURE_ORIGIN=http://127.0.0.1:5419 node scripts/shop-browser-fixtures.mjs using an installed Playwright module and Chromium/WebKit binaries. Set PLAYWRIGHT_MODULE to an installed module's absolute path if it is not locally resolvable. The harness aborts non-loopback requests, uses no real token, and intercepts only synthetic APIs. Nothing is sent to a customer, payment provider or Telegram.

The raw results include browser, width, locale and exact asserted groups. The built local browser run passed 63/63 group checks across Chromium 390/TJ, Chromium 1280/RU and WebKit 390/RU. In a separate pass the built UI used the unmocked Worker and isolated D1; C06, C10.3 and C09 passed in both engines with no browser writes. These groups do not equal the OpenSpec scenario count: 21 entries carry scoped partial fixture evidence, 6 name a known device/operator gap, and 285 remain unverified. No complete, real-host end-to-end pass is claimed. Reproduce the 312-row inventory with node scripts/shop-scenario-inventory.mjs docs/qa/shop-scenario-evidence.json. Every mapped row pins the source revision and exact test/case; unmapped rows remain unverified.

## PLAN 2.7, both sides

Contract hsk-ai-shop-auth-contract/v1, fixture 2026-12-18.v1: exact fixture bytes match parent #465 merge 436dd5c3b6410593ee9b247ed24540d3f500e6e9 and this Shop candidate (SHA-256 b158953f3e3a28a908e2228511742681ea3cb907f31d4cdc1dcb00b2e4af8507). This is not joint release acceptance.

| ID | Synthetic evidence presently available | Unverified actual acceptance |
|---|---|---|
| ID-01 | Shop-only parent principal creates no learner; intentional enrollment once/PRO retained; local mapping. | Both live browser directions, existing Google/Telegram learners and current/revised acknowledgements. |
| ID-02 | Same inquiry intent preserved on Back/retry; guest/session guards. | Instagram/provider cancel and external-browser restore of SKU/qty/original tab without implicit order. |
| ID-03 | Client/origin, wrong purposes, forwarded state/replay, callback race; separate delivery-only pairing. | Joint live provider-to-parent-to-Shop return and actual two-bot wrong-purpose tests. |
| ID-04 | Local race maps once; no matching-contact merge; explicit switch; Google-only delivery link adds no login method. | Joined owner cases across live providers/hosts, including legacy account and another active browser account. |
| ID-05 | Issuer outage and idempotent recovery, monotonic rollback, P7 OFF, staged destinations, Inbox independence. | Isolated authorized integration outage/fallback and selected real destination delivery, denial and invalidation. |
| ID-06 | Local/global logout, monotonic revocation, last-method guard, domain deletion and queue fences. | Live scoped deletion and provider unlink/old pairing on both sides with retained duties and account history. |
| ID-07 | Worker validates signed Mini App launch/allowed destination; synthetic Push receipt and unknown-handoff rejection. | Actual iPhone Safari and installed PWA, Telegram/Instagram host, Android Direct/Play app links/certs, external Google return and real Push receipt/recovery. |
