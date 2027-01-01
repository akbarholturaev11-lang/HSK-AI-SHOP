# Open decisions and evidence gates

Canonical source: [PLAN.md v1.167 readiness matrix and execution packages](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L310-L336). This is the actionable projection of the canonical matrix, not new policy or a parallel roadmap. All entries below are OPEN or DEFERRED. Approved policies are not reopened.

| ID / status | Required evidence or remaining contract | Affected gate and next action |
|---|---|---|
| G0-01 OPEN | Authorized supplier access, exact SKU, actual price/availability, usable freshness, supported runner/trigger/fallback and quote turnaround (S06.04a/S06.07a/S07.02d). | China quote/checkout DG where affected. Verify actual read-only source access and sufficient-evidence/manual fallback; no purchase or mandatory paid API. |
| G0-02 OPEN | Carrier consignee/subparcel release, identifier, actual tariff/minimum/billable basis, route/deadline, claims/loss, optional delivery and storage terms; seller-paid Salam freight and authorized agency expense (S01.04/S07.01/S09.03/S08.03a). | Affected China fulfillment/pricing/Orders/Finance DG. Obtain carrier evidence; no mandatory additional Salam pickup fee. |
| G0-03 OPEN | LakLak seller terms, custody/intake, verified listing/stock/price/channel restrictions, sales/returns/payout evidence and commission basis (S07.04a/S09.04a/b/S11.02a). | LakLak affected DG/activation only. Target 15–18 January 2027, not a mandatory first release. |
| G0-04 OPEN | Lawful seller/merchant receiving method, registration/tax/fiscal requirements, usable bank evidence for unique receipt matching and customer-provided refund destination (S08.01–03). | Payment/refund/Finance DG. Manual transfer/owner verification already approved; no mandatory bank API. |
| G0-05 OPEN, no longer a gate for goods from China (owner, 2027-01-01, see "Launch") | Qualified muamalat scholar (preferably Hanafi) and Tajik legal review of actual Salam full capital/formation timing, fixed delivered price/deadline, agency fee/authority, title/qabd, return/buyout, noncollection and consumer remedies (S01.03–05/S08.03a/S09.04a; PLAN G0 references Tajik Civil Code Arts. 555, 566–568). | Resolve design-changing issues before affected DG; full applicable clearance before activation. No agent self-certification. |
| G0-06 OPEN | Verified usable funding/FX/remittance, owner actual procurement budget and fixed reserve, combined cost/FX/loss/refund stress evidence; owner capacity (S08.04b/S08.05a/S11.03a). | Affected Finance design inputs and commitments. Unset amounts not unlimited or zero; no new financial setting. |
| G0-07 OPEN | Original logo/assets, verified S17.03c marketing archives, licensed font/TJ-RU glyphs, actual local Penpot/MCP roundtrip/export; forwarded-link-safe browser login and owner auth/session/step-up/recovery and same-origin admin safety (S03.03e/S03.04/S11.06a/S15). | Independent design preparation can proceed; verify applicable assets/auth before affected DG. No assumed auth provider or admin-origin change. |
| G2 OPEN | Versioned common design system and complete applicable clickable prototype, control trace, principal journeys and localized/responsive/accessibility states; owner approval for each scope (S03.03e/S18.02a). | Affected implementation; no routine per-control reapproval. |
| G1 OPEN | Full clause-level/cross-stage reconciliation, physical SQL/guard atomicity, executable OpenAPI, MCP auth, roles/errors/retention, recovery, scoped task evidence and isolated fixtures (S13/S15/S17). | Implementation authorization after applicable DG and strict validation; P1 shared jobs/auth/outbox/minimal APIs precede dependent P2/P3/P4, P5 extends. |
| G3/G4 OPEN | Actual Cloudflare binding/privilege isolation, limits/DNS/TLS/download regression, transactional bot, applicable runner and two-client failover/manual takeover, publication, operational bank/carrier/supplier/LakLak evidence, configured finance, security/recovery/device tests and walkthroughs. | Affected P6 activation. Earlier design-changing evidence belongs in G0; exact SHA, mandatory CI and owner release/spend approval. No real transaction implied. |
| G5 P3 customer access OPEN | [§3A](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L866) ID-01 to ID-07. Verify a supported issuer, actual callbacks, isolated browser continuity and Telegram proof, Android associations, conflict recovery, Instagram browser transfer, Google and HSK AI bot return, current acknowledgements, Push device receipt or Shop chat pairing, refusal and recovery, privacy, no learner inflation, revocation lag, capacity and rollback. | Task 2.7 stays open until one record links both reviewed revisions, both CI/S1 results, the shared contract and device evidence. P6 verifies release readiness. Hold any unproven shortcut. Public Shop stays independent. |
| G5 P7 commercial bridge DEFERRED | Scoped recommendations, claims, coupons, store compatibility and actual parent regressions. | Separate P7 approval/PR/CI. OFF independently of customer sign-in. |
| P8 OPEN | Accepted scope, monitoring/backup/incident recovery and handoff, exact release evidence and owner authorization. | No release based on planning CI. |


## Launch — 2026-12-28

The owner opened the shop and asked to remove every limit that only meant "not launched yet". This section wins over older lines here that say the flags stay off, nothing is deployed or a flow is only a fixture.

| Part | State | Why |
|---|---|---|
| Catalog with LakLak goods, search, HSK pages, favourites | Open | |
| Sign-in with the HSK AI account, addresses, support, inbox | Open | |
| Request for goods from China, with up to 8 photos | Open | Photos opened on this date. The buyer's browser makes them small and removes the place they were taken; the Shop keeps them 180 days, only for that request. |
| Home delivery by the same carrier | Open | Opened on this date. The buyer sees it once the owner has recorded the carrier's own offer for that parcel. |
| Agents finish LakLak products, and take one off sale when the owner asks | Open | `docs/shop-mcp-owner-oauth.md` |
| Buying a China product straight from the catalog | Open (request flow) | `catalog.china` shows approximate TJS prices from China sellers with short variant names; a buyer sends a custom request straight from the product card, and payment opens only after the buyer accepts an exact price and the contract terms. |
| From a request to the handover: exchange rate, price, purchase, shipment | Built 2026-12-29 | One test takes an order from the request to the handover through the real routes. Before that a confirmed payment opened no purchase, and nobody could record a rate, a purchase or a shipment. |
| Contract terms the buyer accepts | Waits for the owner to record them | Owner, 2027-01-01: the scholar and the lawyer have not answered, and the Shop goes on with the terms it wrote itself (PLAN S01.03; text and open questions: `docs/handoff/china-order-terms-draft.md`). The owner records them in the admin panel, Созламалар, «Хитой буюртмаси шартлари»: the text in Tajik and Russian, a document and a passkey. The record says whether a scholar and a lawyer reviewed them; without a review the document is the one the text rests on, with one it is their conclusion. The seller's document is optional and the record says when there is none. Until terms are recorded no price from China can be sent, no money is taken and an agent is not asked for prices. |
| The account the buyer pays to | Waits for the owner to open it | Owner, 2027-01-01: a paper from the bank is optional; without it the record and the panel say that there is none (migration `0105_terms_without_review.sql`). The name on the account has to be the seller's name in the terms, and the owner checks the bank and the number. |
| After the handover and after a purchase: reminders to confirm receipt, paying back an unused difference, an extra payment or a return | Built 2026-12-29 | Collection reminders run in the scheduled buyer notice turn (`remindBuyersToCollect`); paying back an unused difference, extra payment, or return is wired via `refund.record_payback` and migration `0100_money_owed_to_buyer.sql` (needs `SHOP_REFUND_DESTINATION_HMAC_KEY`). |
| Clean-up and the hourly catalogue for HSK AI | Open | The schedule (Cron) runs: HSK AI received the catalogue at 10:00 UTC on this date, with the first product's price and photo. Buyers' Telegram notices were found switched off on 2026-12-29; from the next release they leave right after the write, and the schedule repeats what failed. |
| A product's screen after a lesson in HSK AI | Trial account only | Tried on the owner's account in Telegram and the iPhone app. The owner opens it for learners in Tajikistan in the HSK AI admin panel, "Дўкон тавсиялари". |
| Pro discount by a QR code in a Shop kit; LakLak coupon for an achievement | Built (off by default) | Shop campaign governance, opaque per-unit PRO QR codes, and verified milestone LakLak coupon pools (`0104_p7_reward_campaigns_and_claims.sql`) stay off until `p7.rewards` is enabled, parent claim authority is connected, and the owner loads printed kits or LakLak coupon codes. |
| Posts to Instagram and Telegram | Built (off by default) | Zernio REST V2 adapter, scheduled isolated dispatch, and `routine.work` `post_list`/`post_save` re-check price and stock before posting and hold out-of-stock posts; stays off until `marketing.posts` is enabled, `SHOP_ZERNIO_API_KEY` is set, and the owner names verified accounts. |
| Owner admin panel (`shop.hskai.app/admin/*` vs `hskai.app/admin/`) | Standalone Shop admin frozen (owner, 2026-12-30) | Do not develop `frontend/src/admin/*` (`shop.hskai.app/admin/*`) further — once the connected HSK AI Admin Panel (`hskai.app/admin/`) covers all owner workflows, the Shop's standalone admin UI will be closed (only agent connections stay in the Shop). Before starting any task, always check what already exists in both `HSK AI SHOP` and `HSK-AI` so nothing is duplicated. |

These are rules, not launch limits, and stay: payment is confirmed by the owner alone; nothing says that a scholar, a lawyer or the bank approved something when they did not (the rule that their review comes before payment was lifted by the owner on 2027-01-01); a photo is shown only with the right to use it; a buyer connects one notification channel before a price is sent, so the answer reaches them; customer data is seen only by those who carry out the order.

## G0 read-only evidence pass — 2026-12-13

Evidence levels: DOC = provider documentation/public statement, REPO = exact repository evidence, ACTUAL = account/device/contract-specific proof. DOC and REPO do not imply ACTUAL acceptance. The preceding gate table is authoritative for unresolved dependencies; this section records evidence and the minimum remaining checks against those same IDs.

| Gate | Confirmed limited evidence | Remaining proof / next check |
|---|---|---|
| G0-01 | OWNER CONFIRMED (2026-12-13): 1688, Taobao and Pinduoduo are the primary supplier sources; owner permits agent use of the owner's authorized platform accounts for permitted read-only product verification. This is permission, not proof of access, platform authorization, supported runner or actual SKU availability; no purchase, credential disclosure or access-control bypass. DOC: [Claude Code cloud scheduled tasks](https://code.claude.com/docs/en/routines) describes schedule/API/GitHub triggers, cloud execution independent of laptop, subscription usage and separate limits. The feature is research preview; metered overage may apply with usage credits enabled. PLAN L851/854 already records candidate runner and supplier API limitations. | Account-specific eligibility, no metered overage, allowed network/source access, one authorized exact SKU read with variant/pack/quantity/actual price/China freight and timestamp, source freshness, trigger/result evidence, then second-client failover and manual continuation under S06.07a. Do not assume Codex/Antigravity automatic invocation or create a paid runner. |
| G0-02 | OWNER CONFIRMED (2026-12-13): AMIR KARGO and Eascargo are known providers. Owner reports dissatisfaction with Eascargo and is unlikely to continue cooperation; exclude it from the active shortlist unless owner reconsiders. Prefer quality, reliable service and technically mature integration over cheapest tariff. AMIR remains a candidate, not an approved partner. Additional public-documentation candidates: [CHAQQON](https://chaqqon.com/) (China cargo, Telegram tracking, domestic delivery and business service), [Kayhon](https://apps.apple.com/ru/app/kayhon-cargo/id6817037995) (app, personal QR, tracking, cost calculator), [Hamroh](https://apps.apple.com/tj/app/hamroh-cargo/id6781751670) (app, tracking, QR). Prioritize exploring AMIR and CHAQQON; no provider selected, API/webhook or service quality verified. Confirm commercial partner terms, actual parcel-specific release to authorized customer without Shop employee, freight prepayment, actual tariff, supported route/claims and optional delivery. Owner clarification (2026-12-13): no mandatory carrier API/webhook or integration. A usable carrier app with parcel-specific tracking and actual customer-handover notification/status is sufficient, provided the owner can verify and record it through the existing Shop workflow; warehouse arrival is not customer handover. Validate that authorized customer release can be distinguished from arrival, including parcel identity and evidence. Existing optional integration may be considered only if useful; no new connector/service or automatic status assumption. Owner confirmation (2026-12-13): individual parcel release to another authorized customer is supported according to owner's experience; provider-specific documentary/operational evidence remains pending. Main outstanding question: can the carrier receive one consolidated shipment containing individually packed and labeled customer orders, separate them at the destination warehouse, release each to its corresponding authorized recipient independently, and expose each handover status/notification in its existing app? Verify labeling/identifier requirements, acceptance of consolidated shipment, per-subparcel release and evidence, fees/minimum billing and storage/claims terms. No need for mandatory API. Actual consolidated shipment handling and app notification/handover evidence remain unverified.  DOC: [Amir Cargo official website](https://www.amircargo.tj/) and [iOS listing](https://apps.apple.com/ru/app/amir-cargo/id6756896591) describe China warehouse intake, unique personal customer code/address, parcel tracking and QR pickup. This does not establish release of individual customer parcels under Shop's account, remote freight settlement or actual tariff. Eascargo exact provider identity not independently verified. PLAN defines parcel release, route, storage and seller/agency responsibilities; no carrier-specific verified contract or tariff obtained this pass. | Obtain actual carrier terms for one representative eligible route: separate consignee/parcel identity and release, minimum/chargeable weight, delivery deadline basis, seller-paid freight, optional local delivery, storage and claims. No contacted carrier or real consignment. |
| G0-03 | OWNER CONFIRMED (2026-12-13): existing LakLak seller account is fully activated and ready to submit goods, with no known account activation issue. Owner confirmation is not independent dashboard, contract, intake or settlement evidence. DOC: [LakLak official seller site](https://seller.laklakmarket.tj/ru) describes electronic shipment invoice, delivery to LakLak warehouse, stock acceptance before listing, storage, fulfillment, returns and seller sales/finance dashboard. This supports the custody handover model, not account-specific sale or ownership. Site advertises zero commission/free storage; [seller channel announcement](https://t.me/s/laklakseller?before=323) limits that promotion to the end of 2026. | [Seller offer](https://seller.laklakmarket.tj/agreement) returned no readable terms; [manual](https://seller.laklakmarket.tj/manual) inaccessible during this inspection. Obtain actual accepted seller terms and one redacted seller dashboard/intake/sale/settlement example. Verify 2027 fees, price/link restrictions, actual custody/title, payout and returns. Owner reports an Instagram announcement may extend zero commission until March 2027; exact end date and storage scope unverified. Public LakLak Seller channel evidence checked 2026-12-13 confirms zero commission and storage fees only through end-2026 ([announcement](https://t.me/s/laklakseller?before=323)). Do not price January launch using assumed zero commission. Owner confirms use of existing admin-managed fee settings; apply verified applicable terms prospectively, retain historical actual fees and settlement facts. No new settings/workflow or fixed future tariff inferred. |
| G0-04 | OWNER CONFIRMED (2026-12-13): Alif Bank and Dushanbe City are the initial intended payment receiving channels. Preserve the existing manual verification workflow; no mandatory bank API, no acceptance of customer screenshots alone as actual receipt proof. Owner confirms intended receipt via card-number transfers (2026-12-13); whether the cards are personal or business and whether recurring commercial receipts are permitted under bank and Tajik legal/fiscal requirements remain OPEN. Verify actual incoming transaction identification, lawful merchant receiving eligibility and refund evidence; no account details or credentials recorded. REPO: PLAN L156 explicitly approves manual actual bank verification and customer-provided verified refund destination. Parent workflow experience is not evidence of Shop merchant status. | Actual lawful receiving method, redacted bank evidence distinguishing identical-amount transactions, usable destination verification, legal/fiscal requirements. No bank credentials requested or transfer initiated. |
| G0-05 | OWNER CONFIRMED (2026-12-13): no qualified review obtained yet; owner is studying in China and does not have an identified specialist. Potential remote referral: [Islamic Center of Tajikistan official question form](https://shuroiulamo.tj/ru/faq/ask) and [contacts](https://shuroiulamo.tj/ru/contacts), verified public pages. Request a qualified muamalat/Hanafi specialist for the paid purchasing-agency terms; since 2026-12-29 every order from China, the catalog included, uses only them (PLAN S01.03), so no Salam review is needed for launch. Owner located official Tajik question form; Tajik and English inquiry drafts prepared for independent Hanafi review (also Darul Fiqh/Amanah Intelligence as potential referral routes). Actual submission and responses not confirmed; no specialist appointed or acceptance inferred. Separate Tajik legal/fiscal review remains necessary. Unaffected preparation may continue under existing phased gates. REPO: PLAN L308/315 contains preliminary Tajik legal references and approved contract-specific boundaries. | Obtain qualified review of actual electronic acceptance/receipt/formation sequence, Salam fixed terms, agency fee/funding, carrier release, title/qabd, remedies and fiscal/legal implications. No claim of legal or Sharia certification. |
| G0-06 | OWNER REPORTED (2026-12-13): 600 TJS total starting capital, confirmed by owner; protected reserve amount and discretionary allocation remain OPEN. A proposed 150 TJS reserve / 450 TJS remaining before existing commitments was not approved. Do not treat as authorized spend or independently verified cash. REPO: approved formula, unset budget/reserve and stress test in S08.05a. | Actual usable liquid funds, FX/remittance, verified landed costs and combined timing scenarios; owner sets existing budget/reserve only. No fabricated amounts or automatic spending. |
| G0-07 | REPO: current tree contains both unchanged original skill archive blobs, 9ef244256a309dcc5483092f49604f55c3662cbf and 906718f9261b45a2141a89f9e4db382cec773bcb, matching PLAN L281. DOC: [Penpot MCP](https://help.penpot.app/mcp/) describes local MCP, plugin bound to active file/browser, HTTP localhost endpoint, Codex and Claude Code setup, read/write/export capabilities. [Self-hosting](https://help.penpot.app/technical-guide/getting-started/) supports local deployment. | Archive blob identity verified; not a fresh full archive-content/copy review. No original standalone logo file found in current tree; recover approved source without substitution. Owner Mac/Docker inaccessible in this session; verify local installation, client roundtrip (Codex/Claude Code/Antigravity), shared component/token edit/readback and portable export. Local MCP is not authenticated as remote Shop API: keep loopback-only, no public tunnel or secrets. Start read-only; no assumed client compatibility. Confirm actual secure handoff and owner auth. |

### G0 evidence update — LakLak slice, task 1.2, 2026-12-17

Scope `laklak` selected by owner 2026-12-17. Applicable rows: G0-03, G0-06, G0-07. Other G0 rows do not gate this slice.

| Gate | Source and date | Level | Verified result | Still missing |
|---|---|---|---|---|
| G0-03 | [LakLak Seller channel](https://t.me/s/laklakseller), posts 328 and 329, read 2026-12-17 (post dates not shown on the page) | DOC | LakLak announces that zero commission and free warehouse storage for sellers are extended to 1 July 2027. Earlier post 321 said end of 2026. No 2027 tariff is published. | Account-specific confirmation that the extension applies to the owner's store; fees after 1 July 2027; accepted seller terms; one redacted intake, sale, return and payout example. |
| G0-03 | [Seller offer](https://seller.laklakmarket.tj/agreement), read 2026-12-17 | DOC | Page returns no readable terms. | Same as above. |
| G0-06 | No new evidence 2026-12-17 | — | 600 TJS owner-reported total stays unverified; reserve unset. | Usable funds and reserve before first LakLak stock purchase (10.2, 10.5). |
| G0-07 | Owner Penpot export `HSK AI SHOP 1.penpot`, sha256 fe5c02c894f93b8253e4e7d8414f210dfe45f6123bd7070fe79f87718cb89d2f, Penpot 2.18.6, received 2026-12-17 | ACTUAL (design file) | One page, 35 phone boards (392×852), one flow `HSK AI SHOP · TJ`. All text Tajik, font Inter only. Brand appears as text, no logo asset; one demo product image. | Original logo file, Inter licence and TJ/RU glyph check, RU walkthrough, admin boards, MCP round trip. |

Owner decision 2026-12-17: the Shop uses the HSK AI knot mark. Master vector: HSK-AI-Bot `branding/hsk-ai-logo.svg` at main d9ad36149942ed744b2e42c01ad8a9899980f351, blob 171a49f9093367cc88d3a81b83133a85e8bb4be9; colors per its README (ground #F0614C → #C02F32, gold #F7C948 → #D9920F). The owner's 639px JPEG is a cropped raster of the same mark and is not a design source.

| Gate | Source and date | Level | Verified result | Still missing |
|---|---|---|---|---|
| G0-07 font | Inter 4.001 from npm `@fontsource/inter` 5.3.2 (OFL-1.1), cmap read 2026-12-17 | DOC | All 12 Tajik letters (Ғ ғ Ӣ ӣ Қ қ Ӯ ӯ Ҳ ҳ Ҷ ҷ) and all 66 Russian letters present. | Rendering check for clipping on real boards in TJ and RU. |
| G0-07 color | HSK-AI-Bot `app/static/course_v3_data/design-tokens.css` at d9ad361 compared with every color in the owner's Penpot export (boards and library components) | REPO | The live boards use 13 solid colors and no gradients, and each one equals a parent token: #211D17 ink, #665D50 ink-secondary, #FFFFFF paper-raised, #B23530 cinnabar-dark, #FBF6ED card-surface, #175B3A jade-ink, #725000 gold-ink, #EAE0CC divider, #FDEBE7 cinnabar-soft, #E3F4EA jade-soft, #FAF0D3 gold-soft, #2E86C1 blue, #E8F2FA blue-soft. The off-token values (for example #211C19, #635550, #27634A, #F7F4F1, #C02F32) occur only inside the 28 library components marked deleted, which no board uses. Correction 2026-12-18: the earlier line here said about ten board colors were off-token; that count came from the deleted components. | Owner decision 2026-12-18: the Shop keeps the Penpot palette. On the live boards that palette is the 13 parent token values above, so nothing is snapped. The logo gradient stays inside the master SVG only. When the shared library is rebuilt in 1.3, the deleted components are not restored and new components use only these 13 values. |
| S17.03c archives | Commit 3805ef61c9880f3824342af0a807947789f2288b, read 2026-12-17 | REPO | Both blobs present with the recorded sizes (5348652 and 25679 bytes) and SHA-256. They are not in the current main tree. The repository is now public, so both archives are downloadable from that commit. | Owner decision on the archives' public availability against "no wider distribution". |

~~Owner decision 2026-12-17: in the LakLak slice, a true no-match search (C02.3, task 6.3) shows the custom order entry as "coming soon" and it opens nothing until the custom order flow is in scope.~~

Owner decision 2026-12-18 (supersedes the line above): no screen shows a "coming soon" or disabled placeholder; every control that is shown must work. Resolved the same day: the owner widened the first release to include the working custom order flow (see "Release scope update" below). C02.3 opens the real custom request entry (tasks 6.5 and 9.2).

### Release scope update — LakLak plus Custom, task 1.1, 2026-12-18

Owner decision 2026-12-18: the first release includes the working custom order flow next to LakLak. Scope keys `laklak,custom`; no optional keys (`buyout`, `agents`, `qr`, `feedback`, `reports`, `p7`). Buyout stays out unless the owner adds it (it would add 12.5).

| Item | LakLak only (2026-12-17) | LakLak plus Custom (2026-12-18) |
|---|---|---|
| `shop-task.py 17.5 --path` | 49 steps | 93 steps |
| Added steps | none | 6.5, 7.1–7.17, 8.1–8.4, 9.1–9.7, 10.3, 10.4, 10.6–10.8, 11.1–11.5, 12.1, 12.3, 12.4, 14.4, 17.2 |
| Screens | 17 | 67 |
| In the owner Penpot export | 6 customer boards (C04.1 only for China items) | 27 boards; C05.1 still shows the price request step removed in v1.167 |
| Missing boards | 10 admin, all RU | 40: A01–A06 (18), B01.1, B01.2, C08.4, C09.1–C09.3, C10.1–C10.4, C11.2, C13.1, C13.2, C14.1–C14.3, C15.1–C15.5, H01.1; plus every RU version |
| Customer sign-in (G5) | not needed | needed: 7.1–7.17 close PLAN 2.7 jointly with the parent HSK AI login (H01.1 lives in HSK-AI-Bot) |
| Shop collects money | no | yes: manual bank transfer with owner matching (10.6, 10.7) |

Gates that now apply in addition to the LakLak ones. None is closed by this decision:

| Gate | Why Custom needs it | Blocks |
|---|---|---|
| G0-01 | Supplier access and quote evidence for the found offer | 9.3, 11.1 |
| G0-02 | Carrier release, tariff and authorized agency expense | 10.3, 10.4, 11.2–11.5 |
| G0-04 | Lawful receiving method and bank evidence for matching | 10.6, 10.7, 12.4 |
| G0-05 | Qualified review of agency fee, authority and expense scope; none obtained yet | 9.3–9.5, 12.3, 17.2 |
| G0-06 | Funds and reserve for supplier purchases (600 TJS reported, reserve OPEN) | 10.8, 11.1 |
| G5 | Shop customer sign-in with the parent HSK AI issuer; touches parent login code and needs its own owner approval before any HSK-AI-Bot change | 7.1–7.17, 8.x, 9.x |

The LakLak release no longer stands alone: 17.5 now needs both the 17.2 and 17.3 walkthroughs. The LakLak target of 15–18 January 2027 stays a planning window (S18.02a).

### Design gate check — task 1.5, scope `laklak,custom`, 2026-12-18

Source: owner Penpot export `HSK AI SHOP 1-3.penpot`, sha256 a71e89c9c548daa9b080e2efe4bd5eeee29b448fe3437de9d6af680700452f35, Penpot 2.18.6, received 2026-12-18 (ACTUAL, design file; not committed). Two pages: `1` (67 phone boards 392×852, flows `HSK AI SHOP · TJ`, `Kirish · TJ`, `Telegram · Bot`, `QR · Mahsulot`, `QR · LakLak`, `QR · Premium`, `HSK AI · Dars`, `HSK AI · Mustaqil mashq`) and `08 · Operator` (27 desktop boards 1360×900, flow `Operator · TJ`). Checked by reading the file's objects and prototype links; the owner's localhost links were not opened.

What matches the plan:

| Check | Result |
|---|---|
| Screen IDs | All 79 IDs of the v1.165 inventory are present, plus 12 extra states (C02.1 CN, C02.1 ∅, C03.1 1, C03.1 CN, C03.1 3, C04.1 3, C05.1 ✓, C06.1 ✓, C06.1 3, C14.3 L, C14.3 P, C15.4 R). All 67 screens of `laklak,custom` are drawn. |
| Prototype links | 631 interactions (566 navigate, 61 back, 4 open-url previews from admin to customer boards). No link points to a missing board. Every scope screen is reachable from C01.1 or A01.1, except H01.1, which opens from the parent HSK AI flow. |
| Custom flow (v1.167) | C02.3, C02.1 CN and C04.2 open C05.1; C05.1 checks the channel in C14.5 before sending; C05.2 searching; C05.3 found opens C06.1 checkout; C06.1 → C07.1–C07.3 → C08.4 → C09.x. No separate price-check screen. The checkout offer deadline is shown (C05.3, C06.1). |
| No placeholders (owner 2026-12-18) | No "coming soon" or similar text. "Ғайрифаъол" and "Ҳанӯз дастрас нест" appear only as status values in admin boards A04.1, A04.3, A06.5 and out-of-scope Q02.2/Q02.3, not as inert controls. |
| Language | Tajik only; no Uzbek text. |
| Color and type | 14 solid colors, each a parent token: the 13 of row G0-07 plus #FDF9F0 (`--hsk-paper`). Inter, with Noto Sans SC only for Chinese characters. |

What keeps 1.5 open:

| # | Finding | Where | Needed |
|---|---|---|---|
| 1 | Dead control: "Харидан дар LakLak" has no link. This is the main LakLak action. | C03.1, C03.1 1 | Link to the LakLak listing (external) in the prototype. |
| 2 | C05.4 shows only the expired offer. Not found and unsupported are missing (PLAN C05 row). | C05.4 | Two more states, or one board covering all three. |
| 3 | No RU version of any board. | all 79 | TJ/RU walkthrough (S03.03e, design.md L76). 2026-12-18: RU draft of all 829 TJ strings in `copy-tj-ru.md` (INFERRED, not reviewed); RU boards in Penpot, review and 392 px fit still open. |
| 4 | Customer boards exist at phone size only; admin at desktop only. | all | Tablet/desktop customer layout or a recorded responsive rule (S03.03e). 2026-12-18: rule recorded in `responsive-and-states.md` §1–4 (PROPOSED, agent under S03.03e simplification); owner accepts it with item 10. |
| 5 | Header shows "HSK AI SHOP" as text; no logo asset in the file. | C01.1 and others | Place the approved HSK AI knot logo (owner decision 2026-12-17). |
| 6 | No live shared components: the 28 library components are all marked deleted. | library | Task 1.3 shared light components. |
| 7 | Three operator boards are duplicated; the copies have no links and nothing links to them. | A02.3, A02.4, A03.1 | Delete the stray copies. |
| 8 | Loading, offline and error/retry states are mostly not drawn. | most boards | Define once per shared component (S03.03e owner simplification) or mark N/A. 2026-12-18: defined once per shared component in `responsive-and-states.md` §5–6, with TJ/RU text (PROPOSED); owner accepts it with item 10. |
| 9 | Copy question: C05.1 is titled "Дархости нарх" with button "Нархро фаҳмидан", and C02.3/C02.1 CN/C04.2 say "нарх пурсидан" / "Дархости нарх". The PLAN C05 row says one Order CTA. | C05.1, C02.3, C02.1 CN, C04.2 | Owner picks the wording; TJ and RU. 2026-12-18 DECIDED by owner: «Фармоиш додан» (RU «Заказать»), matching the PLAN C05 single Order CTA. New TJ/RU for the 7 affected strings in `copy-tj-ru.md` (‡); Penpot boards still show the old text. |
| 10 | Principal journey not yet exercised against real constraints from 1.2 (G0-01, -02, -04, -05, -06 open); no owner acceptance recorded. | G2 | Owner acceptance with design version after items 1–9. |

Result: coverage of screens and links is complete for `laklak,custom`; G2 stays OPEN for this scope until items 1–10 are closed and the owner records acceptance.

### Implementation decision — task 1.8, scope `laklak,custom`, 2026-12-18

| Field | Record |
|---|---|
| Authority | Owner, in the project chat, 2026-12-18 05:09Z: «Кодга рухсат !» (explicit permission to start code). Recorded as owner authority, not inferred from CLI or CI status. |
| Design fixes | Owner, 2026-12-18 05:10Z: «кайта макетларни ясаш шартмас тузатишлар кода хисобланип кета веради бошка мажбурият булмасин канпанетларни ясашда». The 1.5 fixes are made in code, not redrawn in Penpot, and Penpot shared components are no longer required. |
| Scope | `laklak,custom` (67 customer and operator screens, see the 1.5 check above). |
| Exact SHA | Planning state at ca48429f (branch `p1/shop-skeleton`, PR #2). Code commits follow on the same branch. |
| Design reference | Owner Penpot export `HSK AI SHOP 1-3.penpot`, sha256 a71e89c9…452f35, plus `copy-tj-ru.md` and `responsive-and-states.md`. Where these differ from the boards, the documents win. |
| Planning checks | `verify-openspec-trace.py`: 18 capabilities, 239 requirements. `shop-task.py --check`: 116 steps, 239 linked requirements, 312 scenarios, 79 screen IDs. CI planning-gate and app-checks green on ca48429f. |
| Order | Plan path order from `shop-task.py --path --scope laklak,custom`: groups 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, then 17. |

How each open 1.5 item is handled now:

| # | Handled in code |
|---|---|
| 1 | The LakLak buy button opens the listing URL stored on the product by the operator; the button is hidden, not shown dead, when no URL is stored. |
| 2 | C05.4 is one screen with three states: expired, not found, unsupported. |
| 3 | RU strings come from `copy-tj-ru.md`; no RU Penpot boards. RU review and 392 px fit are checked in the built screens. |
| 4, 8 | Built as written in `responsive-and-states.md`. |
| 5 | The header uses the approved HSK AI knot logo as an SVG asset. |
| 6 | Shared components live in the frontend code, using the 13 parent token colors of row G0-07 plus `--hsk-paper`. |
| 7 | Each operator screen is built once; the stray Penpot copies are ignored. |
| 9 | «Фармоиш додан» / «Заказать» and the other ‡ strings from `copy-tj-ru.md`. |
| 10 | Owner design acceptance (G2) is still OPEN. Code started before it on the owner's explicit permission; any screen can still change after acceptance. |

Unchanged by that decision until the launch of 2026-12-28: all release flags stay `false`; no live credentials, provisioning, paid service, real order, deploy or merge; no change to the HSK-AI-Bot repository without asking; G0 evidence gates keep blocking activation of the flows they affect.

### Reversible local defaults — Custom handoff (S04.01e, S07.02a–e, tasks 9.1–9.5)

- The local Worker creates one internal sourcing outbox event in the winning order/journal/audit transaction. The verified owning operator can materialize its one existing agent_jobs record. The outbound dispatcher skips this internal event; the manual adapter acknowledges it only after the order-bound job exists. A lost acknowledgment retries the same business key. The job uses the existing service lane; no new agent scope, runner, provider, notification or scheduler is enabled.
- The local wire contract retains the canonical S07.02b item row and current API error envelope. The customer can view the current issued Custom TJS quote in C06 or the C05.4 expired fallback while keeping the original request. Checkout cannot issue payable instructions. Same-tab draft and retry state work without automatic submission; cross-host persistence through the real identity issuer is still unverified.
- Existing owner sections show authorized redacted records. Quote issuance requires supported exact sourcing and immutable verified commercial/route evidence, not UI-asserted booleans; until that contract is accepted and proven, live quote issue/acceptance, dispatch, settlement/reconciliation, and refund mutations are not exposed by these adapters. Existing deterministic domain routines can be exercised with isolated synthetic evidence.
- Owner-approved C07 correction (2026-12-20): the local domain issues an **unpaid** instruction on the existing order, accepted TJS quote, original deadline, versioned receiving account, and evidenced Custom terms/route. There is no reserve, allocation or owner-funded advance at issue. A customer screenshot only holds reconciliation. An exact, on-time same-order owner-verified bank match protects the full received amount as a liability and can atomically reserve only the approved expense; the agreed unearned fee remains protected. Partial, excess, late, disputed or otherwise unapproved receipts do not allocate new capital in this path. The existing procurement row remains prepared, not authorized to spend. No new public write or payable-instructions route, provider, bank setting, or release flag is enabled.
- Pending before C07 activation: approved exact customer agreement and buyer flow for route/terms consent and revision recovery, actual verified merchant/bank matching evidence plus bound owner passkey approval, private receipt storage/retention, G0 readiness and G1/G5 authorization. Reissuing a renewed quote after a historical instruction, resolving combined or held payments, and lifting procurement preparation to spend are not implemented by this first-payment correction.
- This is code-level local behavior, not approval or closure of G1, G2, G5 or G0 commercial/provider evidence. The selected release remains disabled pending the corresponding gates.

### Owner decision — product video for the HSK AI limit window, 2026-12-24

Owner's words after the plan and the admin mockup: «Ҳа, код ёз». The rule is PLAN S12.04g. This opens only that part of P7 for code (Shop side of 18.2); P7 as a whole stays DEFERRED (G5) and everything new is closed by default.

| # | Default | Why |
|---|---|---|
| 1 | Only the owner uploads a video. An agent cannot. | Accepted with the plan; agent upload can be added later. |
| 2 | Limits are 20 MB and 5–120 seconds. | Accepted with the plan. 120 seconds is also what HSK AI accepts. |
| 3 | A clip with no sound track is accepted; a sound track that exists must be AAC. | A silent clip plays everywhere. |
| 4 | Production sends LakLak only, by the same rule as the storefront (official product links). China stays off. | Production opens LakLak only for guests, so the plain parent switch would send an empty catalog. |
| 5 | The browser names the file's SHA-256 and storage checks it. | A cut upload is refused and the Worker never holds the file in memory. |
| 6 | After any refusal the next hourly turn sends a fresh snapshot; nothing is repeated inside a turn. | Sending recovers by itself once a setting is corrected on either side. |
| 7 | Cron is not configured. Its approval is a separate step. | The same schedule would also start planned customer Telegram notices if their settings are present. |

### Owner decision — connect HSK AI and the Shop, 2026-12-24

Owner's words: «HSK AI Tomonlari xamasi tayor bulgan ularni ulash qolgan birdan ulabxam qoy». It covers the owner bridge (step 4.5), customer sign-in (PLAN §3A) and the catalog snapshot (S12.04g). The code reads the settings of all three in production; a missing or damaged setting closes that connection only.

- `parent.snapshot` is on in the production configuration. It sends nothing without its key, address and Cron, which the owner adds.
- `customer.signin` stays off. PLAN §3A asks for final terms and privacy texts before release; the TJ and RU drafts wait for the owner's approval.
- Unchanged: migrations, secrets, Cron and settings are the owner's steps, and no payment, China or learner data opens with any of this.

### Owner decision — customer sign-in legal text, 2026-12-27

Owner approved the versioned `2026-12-17` TJ/RU terms and privacy wording
conditionally on actual operations matching it. Keep `customer.signin` off
until independent acceptance of the shared issuer, verified migration/backfill,
provider login, Mini App canonical alias, and CI gates. No text version change.
The issuer now returns the Shop-scoped Telegram pseudonym only after explicitly
verified Telegram sign-in, never Google or an existing learner session. Mini App
resolves an existing local owner from the same confidential issuer alias only
after signed Shop-bot proof and replay protection; an unavailable issuer is
guest-only. Notification pairing remains separate. A legal decision is not
acceptance of merchant payment, dispatch or data-retention implementation.

### Implementation defaults — tasks 3.1 and 3.2, 2026-12-18

Decided by default by the agent under the owner's instruction of 2026-12-18 04:54Z to pick logical defaults instead of asking. Each line can be reversed by the owner. Evidence (tests, SHA, environment, result) is in PR #2.

| # | Default | Why |
|---|---|---|
| 1 | Operator sign-in uses discoverable passkeys with user verification, mirroring the HSK AI admin at HSK-AI-Bot d9ad361: 2 min single-use challenge, 8 h session in an HttpOnly `__Host-` cookie, SameSite=Strict, same-origin writes only. | G0-07 asks for owner auth without an assumed provider; this reuses the pattern the owner already runs. |
| 2 | A passkey is added only from a single-use link (3 min) made by the local command `npm run operator:grant`, which refuses anything but local D1. | No password, no public sign-up, no live credential in the repo. |
| 3 | Pausing is immediate; resuming needs a fresh passkey confirmation bound to that exact request, valid 60 s and used once inside the same write. Finance actions (payment receipt, refund) are marked for the same confirmation. | S11.06a "authenticated resume/revalidation"; stopping must never be slowed down. |
| 4 | Two pause scopes: new orders, and agent or service work. Paid orders, support, refunds and important notices continue in both. | S11.06a "no blanket stop". |
| 5 | A customer asking for another customer's record gets "not found", not "forbidden". | Does not confirm that the record exists. |
| 6 | Sign-out and passkey revocation write the credential rows directly, not through the revision-guarded write. | They only ever move a credential to revoked and are safe to repeat; every business state change still uses the guarded write. |
| 7 | No sign-in rate limit yet; the audit trail of these actions arrives with task 3.4. | Kept to the plan order. |
| 8 | A01.2 shows only what works today: access control, the pause controls, sign-in and sign-out, and the shop status. History, services and notifications appear with the tasks that build them; no empty tabs or "coming soon". | Owner rule of 2026-12-18: nothing that does not work. |
| 9 | New A01.2, sign-in and enrollment strings are agent wording in TJ and RU, marked ‡ in `frontend/src/admin/access/copy.ts`, not yet reviewed by the owner. | No board draws these states. |

### Implementation defaults — task 3.3, 2026-12-18

Decided by default under the same owner instruction of 2026-12-18 04:54Z. Each line can be reversed by the owner. Evidence is in PR #2.

| # | Default | Why |
|---|---|---|
| 1 | Evidence belongs to whoever uploaded it. The owner sees all evidence; a customer or an agent sees only its own. A foreign or unknown id answers "not found" and is written to the audit trail as denied. | S15.02a private evidence; does not reveal that a record exists. |
| 2 | Upload kinds by actor: customer — payment receipt; agent with the catalog scope — listing capture and supplier document; owner — all four kinds, including delivery proof. Service credentials have no evidence route. | Each role files only what its flow needs. |
| 3 | Accepted files: JPEG, PNG, WebP and PDF up to 10 MB. The declared type must match the bytes. Image metadata (EXIF, GPS, XMP, comments, text chunks) and bytes after the image end are removed before storage. A PDF with active content (JavaScript, launch actions, embedded files, forms) is refused; other PDFs are stored as sent. | S15.02a type/size validation; metadata can hold location or injected instructions. The PDF check is a marker check, not a full parser. |
| 4 | No original file name is stored or returned; the storage key is random and never leaves the server. | Names can hold personal data or instructions. |
| 5 | Content is fetched with a ticket valid 60 seconds, used once, bound to the credential that asked. It is served with a sandbox CSP, `nosniff` and `no-store`; images inline, PDFs as a download. | S15.02a short-lived authorized retrieval. |
| 6 | A receipt upload is not stopped by the new-orders pause (it serves an existing order); agent uploads stop under the automation pause. | S11.06a: obligations continue, automation stops. |
| 7 | The audit table is created in 3.3 for evidence access and is append-only at the database level. Its detail holds only allowlisted values built by the server (kind, type, size). Task 3.4 adds the row for every guarded write. | S15.01a redacted, attributable history. |
| 8 | A stored object whose database row did not commit is deleted at once; if that delete fails, the orphan is cleaned by the 3.8 reconciliation. | Bytes are never visible without a row. |

### Implementation defaults — task 3.4, 2026-12-18

Decided by default under the same owner instruction of 2026-12-18 04:54Z. Each line can be reversed by the owner. Evidence is in PR #2.

| # | Default | Why |
|---|---|---|
| 1 | An operation key is bound to actor, action, payload hash, resource and expected revision. Reusing it with any of these changed is refused with no effect. | 3.4 check: a changed payload under the same key fails. |
| 2 | The result of the first call is stored with the operation and returned unchanged to every retry, even after later changes to the same record. | "Store the result for retries"; a retry must not show a newer state as its own result. |
| 3 | Every business write goes through one operations layer that adds one audit row and its outbox events to the same batch. A write whose action has no audit allowlist entry cannot run. | One path, so no write can skip audit. |
| 4 | Outbox events hold one logical event per operation and event type, with allowlisted server-built values only. Recipients, channels, retries and reconciliation belong to 3.5. | Keeps 3.4 and 3.5 apart in plan order. |
| 5 | Credential revocation, sign-out and ticket issue stay outside the guarded write (register 3.1–3.2 #6, 3.3 #5); they are access records, not business facts. | They only move access toward closed and are safe to repeat. |

### Owner decision — one admin panel for HSK AI and the Shop, 2026-12-18

Owner's words (2026-12-18, timeline): "админ панел бита булади факат переключател оркалие алмашалинади". There is one admin panel; the owner switches between HSK AI and HSK AI SHOP with a switcher. This replaces the "separate canonical Shop admin" reading of S02.03 used earlier the same day, and matches the core of parent D27 / NXT-018 and parent task 5.7 (S41 "safe context switch").

Design chosen by default (reversible; each line says what it changes):

| # | Decision | Effect on the Shop work |
|---|---|---|
| 1 | The one panel is the parent Admin PWA at `hskai.app` (the V10 shell that PR #462 extends). The switcher shows HSK AI and HSK AI SHOP. | No second admin app. Shop admin screens are built as the Shop context of that shell, with its components, in the HSK-AI-Bot part of the plan (task group 7.x / S14 and parent task 5.7). |
| 2 | One sign-in: the owner's existing parent passkey (relying party `hskai.app`) and parent session. | The Shop's own operator passkey sign-in and enrollment (3.2, routes under `/api/v1/operator-auth`, screens in `frontend/src/admin/access`) stop being the owner's entry once the switcher exists. Until then they stay as the working local path and are turned off when the Shop context ships. Shop frontend stays customer-only (website and Mini App). |
| 3 | The Shop stays an independent system (S02.01a, S14.01a): its data stays in Shop D1, and every Shop admin call is still checked by the Shop Worker (policy, guarded writes, revocation, pauses, audit). | Unchanged: credentials, policy, guarded writes, step-up receipts, audit, jobs (3.1–3.6). |
| 4 | The parent session reaches the Shop API through a short-lived signed owner assertion from the parent backend, on a key pair used only for this bridge: the parent holds the private key, the Shop holds only the public key. The Shop verifies it and issues its own short-lived, revocable owner credential bound to the operator. | New Shop endpoint and verifier in the bridge task. No parent secret, token, database or Worker is shared. CORS on the Shop API allows exactly `https://hskai.app` with credentials. |
| 5 | Money actions in the Shop context use the parent's passkey step-up, carried in the signed assertion and bound to the exact Shop action and payload hash; the Shop consumes it once as its step-up receipt. | Shop step-up rule (owner-only, exact request, single use) unchanged; only the proof source moves. |
| 6 | Shop context sections follow the Shop PLAN, because the Shop owns its orders (S14.01a) and the owner chose a working China custom order on 2026-12-18. | Parent D27's exclusion of order and checkout management in the Shop context needs updating. That is an HSK-AI-Bot change, made only when the plan reaches that part and with the owner's yes. |

Open for the owner: building the Shop context needs code in HSK-AI-Bot (its own PR there, separate from Shop PR #2). Asked in the report of 2026-12-18.

2026-12-28, approved by the owner with the panel plan (HSK-AI-Bot, `shop-workspace-and-agent-delegation`, decision 3): the panel's sign-in counts as the owner's, so the Shop stops turning the panel away from its owner sections. Texts, photos, stock, carriers and tracking need no second passkey. Row 5 covers money, limits, receiving accounts, publishing and removal. Agent connections stay in the Shop's own settings.

### Implementation defaults — task 4.4, 2026-12-18

Decided by default under the owner instruction of 2026-12-18. Each line can be reversed by the owner. Evidence is in PR #2.

| Default | Why |
|---|---|
| The public card lists, per active SKU, its offers with price, availability (`in_stock`, `out_of_stock`, `unknown`), quantity only with fresh verified stock, observed time, stale-after time, who sells it (`laklak` or `hsk_ai_shop`), China ETA and the action (`link_out` to LakLak or `preorder`). Nothing else: no cost, supplier source, evidence, actor, revision or internal status. | S13.02 public catalog row: no private cost or source evidence. |
| Facts are fresh only between `observed_at` and `expires_at`. A stale LakLak offer shows `unknown` with its action off and triggers no routing. | Unknown and stale are not zero (S11.02a); stale stock disables its action only (6.2). |
| Fresh LakLak stock with a price and a link is primary. Verified LakLak zero (out of stock, or in stock with quantity 0) turns its action off and makes the same SKU's China offer primary with reason `local_stockout`; a fresh restock makes LakLak primary again. Another SKU is never used. | S01.03 and S11.02a stockout fallback; same SKU only. |
| A China offer shows only when published, its channel is on, new orders are not paused, its supplier availability is fresh and verified in stock, and it has a price and an ETA. Otherwise it is left out entirely. | No disabled China offer and no fabricated offer. |
| Channel switches are release flags `catalog.laklak` and `catalog.china`; the parent HSK AI app also needs `parent.china` for China. Production initially had only `catalog.laklak` on, for guests and direct LakLak links (updated 2026-12-29: `catalog.china` is also on in `wrangler.production.jsonc` for approximate prices and custom requests; see Launch table above). | Other channel flags stay false; parent China gated independently (S01.03). |
| Migration 0012 adds `offers.destination_ref`: an https link, LakLak offers only. The exact LakLak host list stays OPEN for G1. | The Shop links out to LakLak and never recreates its checkout. |
| Offer facts are seeded directly in tests; the operations that write them come with the editor (4.6) and LakLak intake (13.3). No public route yet. | Keeps 4.4 to the projection the plan names. |

### Implementation defaults — task 4.3, 2026-12-18

Decided by default under the owner instruction of 2026-12-18. Each line can be reversed by the owner. Evidence is in PR #2.

| Default | Why |
|---|---|
| A kit is a canonical SKU with `bundle_components` rows per composition version (exact component SKU, whole quantity 1..1000, up to 20 components). `skus.bundle_version` names the current version and moves under the SKU's revision guard. | Versioned composition as S06.01c and the S13.01 row ask, with one guarded write per change. |
| Kits are one level deep: a component is never a kit, and a SKU that has been a component never becomes a kit. The database repeats the rule. | Rules out self-reference and every cycle without a graph search. Nested kits can be added later if a real product needs them. |
| Each change is a new version; older versions are append-only. An unchanged list, a repeated SKU, the kit itself, a zero or fractional quantity, an empty list, or one component with quantity 1 is refused. | Accepted orders keep the composition and cost they were accepted with; a single unit is the SKU itself, not a kit. |
| Possible assembly is min over components of floor(free units / units needed), computed from a free-unit lookup. Unknown free count gives unknown, not zero. It writes nothing. | Planning figure only; stock and packed kits come with the inventory journal (13.1, 13.2). |
| Owner and agents with `catalog.prepare` keep compositions (S13.02); the automation pause stops agents. No routes yet. | Deny by default until the editor (4.6). |

### Implementation defaults — task 4.2, 2026-12-18

Decided by default under the owner instruction of 2026-12-18. Each line can be reversed by the owner. Evidence is in PR #2.

| Default | Why |
|---|---|
| `supplier_sources` follows the S13.01 row: identity (`provider`, `listing_ref`, `exact_variant_ref`, unique together), link, origin (ISO country plus optional region), verified terms (price with currency, MOQ, availability, quantity, weight, dimensions, quality notes), evidence reference and evidence time. Identity never changes; a source is retired, never deleted. | One SKU, many independent sources; no cloned Product, SKU or Offer when the seller changes (S06.01b). |
| A source attaches only when the listing's own pack and attributes normalize to the SKU's `variant_key`. Otherwise it is refused as `variant_mismatch` and nothing is written. | No silent pack substitution and no duplicate SKU. |
| Two counters: `revision` (concurrency, every guarded write) and `material_revision` (only when a material term changes). | A freshness poll moves observed_at, expires_at and evidence only; it never fabricates a material revision (S06.01d). |
| Material changes write an immutable `catalog_revisions` row (entity, number, actor, time, kind, reason, changed fields, before and after values, evidence). The table already allows product, SKU and offer rows; their edit operations write there when those edits land (offer facts 4.4/13.3, editor 4.6). | One revision store for the catalog instead of one per table. |
| Restore is owner-only, copies an older revision's terms into a new revision, and leaves the source unverified until a fresh observation with a matching variant and current evidence confirms it. Older revision rows never change. | Restored old price cannot go live while upstream moved on; accepted history and order snapshots stay intact. |
| An observation needs listing or supplier evidence that the caller may use, a time not in the future, and must not be older than the stored one. Expiry defaults to 72 hours after the observation, at most 30 days. | Freshness threshold is still OPEN for G1; 72 h is a cautious placeholder. |
| A source is usable only when active, verified and not expired. Ranking by total attributable cost waits for the tariff and cargo inputs. | Stale is never shown as current; no lowest-price-only choice. |
| Agents with `catalog.prepare` attach, observe and retire sources; only the owner restores. No routes yet; each function checks the policy itself. | Matches S13.02 catalog operations; deny by default. |

### Implementation defaults — task 4.1, 2026-12-18

Decided by default under the owner instruction of 2026-12-18. Each line can be reversed by the owner. Evidence is in PR #2.

| Default | Why |
|---|---|
| A SKU's identity is `variant_key`: `pack=N` plus the variant attributes sorted by name, each value NFKC-normalized, trimmed, spaces collapsed, lower-cased and percent-encoded. Unique per product; a barcode, when given, is unique across the catalog. | Two sources for the same exact pack land on one SKU; a different pack is a different SKU; a value cannot forge a separator. |
| Matching is the simple check of S06.01e: an exact key or barcode reuses the SKU; a clear conflict on a shared attribute or on the pack creates a genuine new variant; a missing pack, a missing attribute that fits more than one SKU, or a barcode that points elsewhere is ambiguous. | No matching engine; only what is certain is decided automatically. |
| An ambiguous match writes nothing and returns the candidates. The caller keeps its draft: an agent job saves it as a checkpoint and blocks with code `ambiguous_match` until the owner settles it. No separate review table. | Reuses the 3.6 job states instead of a new review loop (S06.01e "no mandatory review loop"). |
| Categories are a table seeded with the four approved ones (Хат/Письмо, Ҳифз/Запоминание, Китобҳо/Книги, Маҷмуаҳо/Наборы, labels from copy-tj-ru.md). Products keep `category_ids` under the revision guard; each change appends to `product_category_sets`, whose trigger keeps the `product_categories` join table in step. | Extensible taxonomy, multi-category products, a history of category changes, and one guarded write per change. |
| A product has scope `educational` (needs at least one active category) or `custom` (a Custom order exception item: no category, never published). Publishing needs an educational product, an active category and an active SKU; a database trigger and check repeat the rule. | Public retail stays limited to Chinese-learning goods (S01.02). |
| Agents with `catalog.prepare` may create draft products, resolve SKUs and open draft offers; only the owner changes categories, publishes or ~~unpublishes~~ (changed on 2026-12-29, see under this table). Agent writes stop under the automation pause. | Matches S06.01e "owner or scoped agent" and keeps publication with the owner. |
| Offers: one per SKU and channel (`laklak`, `china`), created as drafts with unknown availability and no price. A stored count needs a known availability state. Verified facts and publication come in 4.2, 4.4 and 4.6. | Channels never share facts; unknown is not zero. |
| Products, SKUs and offers are unpublished or retired, never deleted (triggers refuse a delete). | Accepted order snapshots and history keep their references. |
| No catalog route yet: the admin editor (4.6) and the agent intake tools add routes in their own steps. Each catalog function checks the policy itself. | Deny by default until each caller has its step. |

Owner decision 2026-12-29 (supersedes "unpublishes" in the agents row above): an agent with the routine-work right (`routine.work`) takes a LakLak product off sale when the owner asks it to. It is a mark of its own with a reason in `product_save`, not a new meaning of `publish: false`. The owner gets a notice each time, agents take off at most 20 products a day, and only the owner puts a product back. Connections that already have the right get it without a new approval. Details: `docs/shop-mcp-owner-oauth.md`.

Owner request 2026-12-30: variant names on the page are short and uniform. A SKU may carry one short name per attribute in Tajik and Russian (`skus.variant_names`, action `sku.edit_names`, `variant_names` in `product_save`); buyers read it in place of the value. By default, reversible: `variant_key` and `variant_attributes` never change, so sources, orders and history keep their references (S06.01e), and the choice of a variant still goes by the exact values (S04.01c); a variant without a short name shows its values; two choices of one product cannot share a name. The owner's panel shows the exact values as before and has no editor for the names.

Owner request 2026-12-30: a buyer reaches every variant on sale from any other. The picker disables only a choice no variant on sale has. When a tapped choice goes with another pack or value, that other choice moves with it: the variant that keeps most of the current choices, then the nearest pack. This narrows "disabled invalid combinations and no silent substitutions" (S04.01c) and does not lift it: the pressed choices, the name of the chosen variant in the sheet, the photo and the price all change in view, and price and stock are checked again before Continue.

Owner request 2026-12-30: photos of other variants carry no "another variant" label on the page, in full screen or in the picker.

Owner request 2026-12-30 (supersedes the closed description of #51): the product page shows the first four lines of the description. A tap on the text or its heading opens the rest and folds it back; a text that fits in four lines has nothing to open.

### Implementation defaults — task 3.8, 2026-12-18

Decided by default under the owner instruction of 2026-12-18. Each line can be reversed by the owner. Evidence is in PR #2.

| Default | Why |
|---|---|
| The fixture is a JSON document `hsk-ai-shop/fixture` version 1: rows of the durable tables in foreign-key order, the applied migration list, a manifest (row counts, a SHA-256 digest per table, evidence object references, outstanding jobs and deliveries, revoked credentials) and one SHA-256 over the canonical head. Restore refuses any count, digest or head mismatch. | Versioned and protected without a signing key; tampering with a row or the manifest is caught. |
| Login challenges, evidence tickets and step-up receipts are left out of the fixture. Credentials keep only token digests. | Single-use, short-lived material must not come back; no token is ever in a fixture. |
| Balances join the manifest when the money tables arrive; today there is no ledger to balance. | Nothing to count yet; the ledger step adds its totals to the same manifest. |
| Restore runs only into an isolated copy: same migration list, every fixture table empty, pauses at defaults, no earlier restore. | A restore can never overwrite live state. |
| A restore creates a LOCKED run first. While locked, no job is claimed and no new send starts; reconciliation of UNKNOWN sends and lease expiry continue. The owner unlocks only after every unknown external effect of the run is reconciled. | Workers do not repeat or skip a write whose outcome is unknown. |
| Quarantine is per item and lifted only when the real state proves it: media is back with the same size and hash; a job effect is settled; a delivery is no longer SENDING or UNKNOWN; a revoked credential is still revoked. Missing media, revoked-after-backup sessions and their held jobs, and unknown effects all stay out of use until then. | Words alone never release work. |
| Without current revocation evidence, every live restored credential is quarantined until the owner confirms or revokes it; the owner signs in afresh on the copy. | A restore never revives a session revoked after the backup. |
| Orphan R2 objects are deleted only when unreferenced, older than 24 hours, uploaded before the last backup point and with no restore locked. A dry run lists them first. | Delete only proven unreferenced objects under retention rules. |
| Tests live in `backend/test/restore.test.ts`, the existing test folder, instead of a new `tests/restore/` folder. | No new structure where one exists. |

### Implementation defaults — task 3.7, 2026-12-18

Decided by default under the owner instruction of 2026-12-18. Each line can be reversed by the owner. Evidence is in PR #2.

| Default | Why |
|---|---|
| REST at `/api/v1/agent/jobs` (claim, read, renew, checkpoint, release, complete) and Remote MCP at `/api/v1/agent/mcp`, both inside the agent route group and both calling one command function. | One policy, schema and error mapping; the MCP endpoint gets the same credential check as REST. |
| MCP transport: stateless Streamable HTTP, one JSON-RPC 2.0 request per POST, JSON answer, protocol `2025-06-18`; no session, no event stream, no batches. | PLAN S13.02b leaves the transport open and prefers a simple stateless one. |
| An agent needs the credential scope `jobs.run` to use the job API, and the job's own scope to see or claim a job. A job outside its scope answers not_found. | Job access is a separate grant from task work; jobs cannot be discovered by id. |
| Service runners use the job module inside the Worker; owner takeover and handback arrive with the Shop section of the single admin panel. No service or owner job route in 3.7. | Deny by default until each caller has its own step. |
| New error codes, all 409: `lease_lost` (fenced or expired lease), `state_conflict` (wrong state, unresolved external effect, committed output, duplicate), `recalculation_required` (output from an old policy revision). A refused MCP tool call returns the same code in `structuredContent.error.code` with `isError` true. | Agents can tell "stop, you lost the job" from "fix the state" from "recompute". |
| Current policy revisions are empty until pricing and eligibility settings are versioned. | Nothing to compare against yet; the settings step fills it in. |

### Implementation defaults — agent jobs over MCP, 2026-12-25

The owner asked on 2026-12-25 that MCP really works and that extra limits on taking, passing and doing jobs are removed. Each line can be reversed by the owner.

| Default | Why |
|---|---|
| The Passkey approval of a named client gives `catalog.prepare` and `jobs.run` together, for 1, 30 or 90 days as the owner chooses. | With `catalog.prepare` alone every job tool refused; 8 hours could not carry the 12 and 24 hour source checks (S06.04a). One common least-privilege set, no permission panel (S15.02b). |
| A claim may name one job; every claim first releases leases that ran out, and the scheduled turn does the same. | A job of a runner that died was never returned. |
| Products, intake, offers, photos and sources are MCP tools too, through the same commands as REST. Social posting is not. | S13.02b: the same authorized capabilities on both. |
| Evidence linked to an agent job may be read and cited by any agent with that job's scope; linking stays with its uploader and the owner. | The next runner has to see the photo it works from. |
| An intake changes only through its own commands, never through `job_checkpoint` or `job_complete`. | A general write could erase its facts or close it without an offer. |
| Unblocking and an owner's hand back give the job its full number of attempts again. | Its cause was resolved. |
| The owner takes over, hands back, unblocks, cancels, completes and settles an unknown effect in «Агент вазифалари». | S06.07a makes takeover mandatory; until now it had no route or button. |

### Owner decision — HSK-AI-Bot draft PR for the Shop admin section, 2026-12-18

Owner answered "Ha, PR ochsin" at 06:29Z. When the plan reaches the Shop section of the single admin panel, a separate draft PR is opened in HSK-AI-Bot for that section's code and the D27 update. It is never merged, and it stays limited to the Shop panel section and D27; anything beyond that is asked first.

### Implementation defaults — task 3.6, 2026-12-18

| Default | Why |
|---|---|
| Lease 10 minutes for agents and services (renewable, 30 s to 1 h); the owner's takeover holds until handback. | PLAN leaves exact lease settings open; the owner may work slowly by hand. |
| Fairness by aging: every class except paid obligations rises one class per 10 minutes since creation, never above class 1. | Paid work always first, other work never starves, still one queue. |
| Backoff reuses the dispatch queue schedule (30 s doubling, cap 1 h), 5 attempts by default. | One retry policy. |
| An effect PENDING when a holder leaves becomes UNKNOWN and the job waits as BLOCKED `effect_uncertain` until a holder records the outcome. | No blind replay of an uncertain external effect. |
| Outputs are append-only versions; a committed output is final; an output computed from an older policy revision is refused and flagged for recalculation. Current policy revisions are passed in by the caller until settings exist (8.x). | Only uncommitted outputs are recalculated. |
| The lease sweep runs during an automation pause. | It only fences and preserves state. |

### Alignment with parent Admin PWA work (HSK-AI-Bot PR #462), 2026-12-18

Owner asked on 2026-12-18 that Shop work must not conflict with the admin panel built in parallel (#462). Read-only review of HSK-AI-Bot PR #462 at head `c5635e9` against the Shop code in PR #2. Nothing in HSK-AI-Bot was changed.

| # | Finding | Shop side |
|---|---|---|
| 1 | PR #462 changes the parent Admin PWA (Python admin API, `admin-pwa` static app, styles, tests, planning document). It changes no WebAuthn, session or cookie file and no Shop code. | No code overlap. Nothing to change in PR #2. |
| 2 | Its planning table keeps "J1 Shop context switch" and "J2 Shop recommendations" as missing and gated, and says not to borrow Shop screens or add placeholders. | Shop adds nothing to the parent admin. The parent entry into Shop admin stays in task group 7.x / S14, which needs the owner's yes before any HSK-AI-Bot change. |
| 3 | Parent admin roles start with `owner` only; Shop-only roles need their own scope change and never imply HSK AI rights. | Shop owner sessions are Shop rows only (`auth_credentials`, `operators`) and grant nothing in HSK AI. |
| 4 | Parent passkeys use the parent admin origin. | Shop passkey relying party is the exact Shop host from `SHOP_ORIGIN` (`backend/src/env.ts`), so passkeys and sessions of the two admins never cross. Cookie `__Host-hsk_shop_owner` is host-only. |
| 5 | Open document conflict: parent D27 (owner decision 2026-12-05, already on parent main) puts Shop management inside the parent Admin PWA as four sections with the same session and passkey, and excludes cart, checkout and order management. Shop PLAN S02.03 and S14.01a (owner confirmation 2026-12-11) keep one canonical Shop admin in Shop, reached by a secure entry from the parent Admin PWA, and Shop owns orders and checkout. S02.03 asks to reconcile D27 before integration. | Superseded the same day by the owner decision "one admin panel, switched by a toggle" (section above). |

### Implementation defaults — task 3.5, 2026-12-18

Decided by default under the same owner instruction of 2026-12-18 04:54Z. Each line can be reversed by the owner. Evidence is in PR #2.

| # | Default | Why |
|---|---|---|
| 1 | Delivery steps (claim, complete, expire, settle) use a compare-and-set on the delivery's revision, and while sending on its claim token, instead of one guarded write with an operation journal row per attempt. The business operation that created the event already went through the guarded write in 3.4. | Delivery bookkeeping is not a business fact; a journal row per attempt would grow without bound. PLAN allows a fencing generation for lease-held work. |
| 2 | Channels allowed now: telegram, web, instagram. No sender is registered in 3.5; each channel's own task adds its sender and its recipients. Until then deliveries wait as PENDING. | No placeholder sends; nothing fake goes out. |
| 3 | At most 5 attempts; retry backoff 30 s doubling to a 1-hour cap; provider call timeout 10 s. | Bounded retry with a short first retry for brief provider errors. |
| 4 | A send stuck for more than 5 minutes, a timeout, or an exception after submission becomes UNKNOWN. UNKNOWN is settled only by asking the provider by the stable delivery key; an unclear answer keeps holding. It is never resent blindly. | 3.5 check: a timeout after submission enters reconciliation; restart cannot send a second success. |
| 5 | No scheduler (Cron Trigger) is wired yet; it comes with the first real channel. Pauses do not stop notices about facts already committed. | Nothing to send yet; notices are obligations. |

### G0-01 supplier comparison — Taobao, 2026-12-13

Owner-approved assisted sourcing (S06.02a/S06.04a/S06.07a): agent attempts permitted search first; if blocked, sends Chinese search keywords, owner returns only missing product link/screenshots, agent validates and finishes remaining authorized work in the same task. No full owner takeover required for this narrow evidence contribution. Test this simple fallback with actual evidence; independent unattended access and runner proof remain OPEN for capabilities that need them. No duplicate workflow or paid service.

Owner-approved clarification: use verified normally payable non-discounted exact variant/quantity price, not a temporary coupon or listing minimum. Example: selected variant displayed CNY 12 before discount and CNY 11 payable; 12 is the prospective basis only if the ordinary payable price is verified, 11 is actual cost only after evidenced purchase. Custom returns unused entrusted funds. See S01.04/S06.02a/S06.04a/S09.02b in v1.166. G0-01 remains open for actual exact-variant independent verification.

- Product 549038916673 ([listing](https://item.taobao.com/item.htm?id=549038916673)): external index reported CNY 6.60; direct listing access from assistant was unavailable. Owner's logged-in screenshots show matching product title, pre-discount listing floor CNY 6.60 and discounted floor CNY 5.10. Selected connected four-grid 19×76 cm option, quantity 1: payable displayed CNY 11, pre-discount CNY 12. Ten variant prices displayed, CNY 5.10–37; product page advertises free domestic delivery for displayed context. Product image says 80×20 cm while selected option label says 19×76 cm; verify exact dimensions before committing. No purchase made. Personal address and screenshots not stored in Git.
- Result: partial corroboration of listing identity and pre-discount floor, NOT independent exact-SKU price/access verification. Do not use index floor or personalized coupon as binding cost. Use existing S06.02a/S06.04a exact variant/quantity, verified payable terms, destination-specific freight and fresh evidence gates; unresolved dimensions or insufficient evidence remain hold/manual verification. Actual agent access and runner, stock and exact cargo-warehouse delivery price remain OPEN. Repeat with 1688/Pinduoduo and the actual authorized runner before applicable acceptance.

### Next permitted design preparation (existing P0 inventory)

Use [PLAN L810–841](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L810-L841) and [control/authorization trace L787–806](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/bd5a8363f304d9b4590f019d0c84d3c6fd322977/PLAN.md#L787-L806), rather than duplicate screen inventories. Verified 26 logical families in the existing table: C01–C15, B01, A01–A07, Q01–Q02 and H01; these are not 26 finished screens.

- Independent non-production design preparation: shared visual system, C01–C05 catalog/search/product/variant/inquiry, C11–C15 account/profile/favorites/addresses/settings/inbox/history/support/policies and A01/A02 shell/products. Only unaffected layouts and states may proceed; actual auth, quote/offer, legal and sensitive controls stay conditional on their G0 evidence. No final DG approval implied.
- Dependent flows: C06–C10, B01 and A03–A06 use actual quote, bank, contract, carrier and owner authority evidence before affected design acceptance. A07/Q01 and Q02/H01 follow their approved dependencies; no premature marketing/parent activation.
- Local evidence collection should use existing approved scope, isolated read-only probes and non-production design files only. Record source/date/version, observed result, remaining uncertainty and affected gate. Never commit secrets, private customer data, full bank details or real payment screenshots. No implementation spike, public exposure, paid service or real transaction authorized.

Current checkpoint at v1.167. [Tasks](tasks.md) now bind the 18 capabilities to scoped steps. First resolve the design-affecting evidence for the chosen slice, align its Penpot baseline and complete its source and technical checks at 1.1–1.7. Record the reviewed scope and authority in 1.8. The planning run for the exact PR revision supplies structural evidence only. Consult [PR checks](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/pull/1/checks) for the current result.

| Evidence to attach to the existing gate | Pass condition | Work that can continue while open |
|---|---|---|
| G0-07 and G2 · shared design | Board URL or private locator, immutable design version, approved owner scope, component and state coverage, TJ/RU walkthrough, editable backup and MCP round trip. Screen inventory alone does not qualify. | Source reconciliation, layout work and isolated design review. |
| G1 · affected operation | Map each actual field, actor, denial and conditional effect to a verified contract, migration, conflict case and replay outcome. Resolve retention and material choices. Record physical proof with the authorized implementation tests. | Work on independent contracts. No unreviewed production schema or provider behavior. |
| G5 · customer access | Review issuer feasibility and both actor paths before integration. At 7.17 attach the same ID-01–07 fixture version, both repository SHAs, real device evidence for each supported route and both CI results. | Public catalog and unconditional support design. The P7 switch stays independent. |
| G3/G4 · selected release | Link only relevant actual provider, legal, funding, delivery and recovery evidence to the selected walkthrough. Check active automation through 15.2. | An unrelated supplier, marketplace or parent feature stays disabled. |

## Migration and audit boundary

- All 157 approved decisions map to 188 explicit core contracts and 51 cross-cutting requirements (239 total); 25 original concrete boundary scenarios retained, plus cross-stage cases. PLAN remains intact.
- Cross-stage review clarified exclusive receipt matching, parcel handover, partial kits, external write scope, same-origin admin safety, forwarded-login abuse, bounded quote renewal, actual source freshness, shared deployment privilege and P1 job dependencies. Full clause-level reconciliation and exact implementation evidence remain OPEN.
- Prior audit proposals for mandatory original-payer refund, fixed renewal cap, cart expansion, new reserve percentage, new admin origin or mandatory paid hosting are not approved substitutions.
- No implementation, provisioning, spending, paid service, real order, merge or release authorized by this register or a green planning CI.

- S02.05/S13.04a future Railway portability approved 2026-12-14. Implementation-time evidence: minimal provider boundaries, D1 invariants and protected logical export/recovery fixture; actual future migration, PostgreSQL adapter, dry-run and cutover authorization remain deferred, not current launch dependencies.
