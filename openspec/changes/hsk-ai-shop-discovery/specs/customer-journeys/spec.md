## ADDED Requirements

### Requirement: Truthful shopping journey
Customer screens MUST expose verified offers, variant, quantity, eligible total and fulfillment, safe custom requests and independent LakLak routing. No launch cart or client-authoritative totals.

#### Scenario: Truthful shopping journey acceptance
- **WHEN** A customer changes variant or delivery locality
- **THEN** the server revalidates the supported offer and only presents eligible accepted terms

### Requirement: Private customer actions
Orders, favorites, returns, payments, support, addresses, settings and notifications MUST respect account ownership, saved screen state and meaningful loading/error/retry states.

#### Scenario: Private customer actions acceptance
- **WHEN** A customer retries a slow submit or navigates back
- **THEN** the same intent and context are preserved without duplicate order or access to another account

### Requirement: Decision S04.01a
Shop MUST apply the complete approved decision [S04.01a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L60), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): from top to bottom, compact header with original Shop logo, language selector and notifications entry; search field; horizontally scrollable category chips including All and approved S01.02 categories; verified available LakLak goods first; personalized/contextual recommendations beneath using the single shared ranking engine S03.02; persistent three-destination bottom navigation Home/Order/Profile.

Source acceptance (verbatim): header/search/chips/available-first/recommendations/bottom nav in order; no large banners; first product discovery unobstructed, category controls and source labels accurate, all applicable states under S03.03b/S03.04 tested.

#### Scenario: S04.01a source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01b
Shop MUST apply the complete approved decision [S04.01b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L61), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): Back arrow and X must never perform the same action on the same screen.

Source acceptance (verbatim): Back and clear have distinct semantics and accessible labels; clearing leaves user in search ready to type, does not navigate or reset source; field uses remaining width with inline X; no overlap/clipping at supported widths.

#### Scenario: S04.01b source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01c
Shop MUST apply the complete approved decision [S04.01c](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L62), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): one canonical product-detail component/template for both independent channel offers S01.03, not duplicate pages or product records.

Source acceptance (verbatim): both channel-specific presentations, source-specific CTA routing, fixed accessible action bar, shared cards, actual variant-image-price changes, quantity/total correctness, missing/saved address path, valid/invalid combinations, independent offer stockout, no Shop LakLak checkout, no unauthorized payment/order.

#### Scenario: S04.01c source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01d
Shop MUST apply the complete approved decision [S04.01d](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L63), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): compact heading, one visually focused China custom-order marketing block with short localized text and primary CTA, followed by eligible popular/recommended products using shared cards and the contextual ranking engine S03.02; persistent three-tab navigation.

Source acceptance (verbatim): focused CTA, separate form, query-prefill entry, shared product grid below, no permanent form clutter, both normal and search-origin flows, no loss of draft on return.

#### Scenario: S04.01d source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01e
Shop MUST apply the complete approved decision [S04.01e](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L64), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): separate request screen entered from Order CTA or automatically from no-match search with prefilled query per S04.01d.

Source acceptance (verbatim): required/optional field behavior, prefilled search entry, draft recovery, secure customer verification, idempotent submission, no premature address requirement/payment, quote visible on site and notification attempted via bot, missing delivery data collected at acceptance.

#### Scenario: S04.01e source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01f
Shop MUST apply the complete approved decision [S04.01f](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L65), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): preserve compact marketplace-style design S03.02b: heading and settings gear, account/avatar and display name with truthful verified account indication when authenticated; guest sign-in CTA offers Telegram initially per S03.02c; no inactive Google/Apple buttons.

Source acceptance (verbatim): both verified and guest profile states, six shortcuts with correct routes, settings access, real authentication and intended destination restoration, addresses reused safely at checkout, recommendations below controls and no functional dead ends.

#### Scenario: S04.01f source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01g
Shop MUST apply the complete approved decision [S04.01g](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L66), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back and heading, three internal tabs Active / Requests / History, not additional main navigation.

Source acceptance (verbatim): three internal tabs with accurate partition and states, distinct details/quote actions, verified milestones, no fabricated LakLak status, independently loaded available/recommended product continuation beneath each list including empty state, and preserved task priority.

#### Scenario: S04.01g source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01h
Shop MUST apply the complete approved decision [S04.01h](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L67), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back control, heading and truthful total saved-product count; internal source filters All / In stock / From China; shared two-column product cards per S03.03a with filled heart for saved items.

Source acceptance (verbatim): all three filters, accurate count, heart removal, updated price/stock, retained out-of-stock saves, cross-session ownership, distinct empty/error states, available/recommended product continuation below list.

#### Scenario: S04.01h source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01i
Shop MUST apply the complete approved decision [S04.01i](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L68), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back control and heading; two internal tabs Active / History.

Source acceptance (verbatim): both tabs, correct order linkage, eligibility, truthful status, actual refund verification, external LakLak handoff, product continuation beneath list, secure ownership and no duplicate request/refund.

#### Scenario: S04.01i source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01j
Shop MUST apply the complete approved decision [S04.01j](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L69), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back and heading, three internal filters All / Payments / Refunds, chronological history grouped by month using actual transaction dates.

Source acceptance (verbatim): three filters, correct month grouping, signed amount and pending status, real detail/receipt availability, no wallet controls, secure ownership and verified product continuation.

#### Scenario: S04.01j source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01k
Shop MUST apply the complete approved decision [S04.01k](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L70), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back and heading, compact help introduction, one primary Contact via Telegram CTA to the single Shop Telegram bot, then expandable localized FAQ entries covering ordering, delivery, payment and returns; answers open within site and reflect verified policies, not invented guarantees.

Source acceptance (verbatim): public FAQ and support entry, correct bot route, secure order-context linkage, no duplicate chat infrastructure, accessible FAQ and available/recommended goods continuation.

#### Scenario: S04.01k source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01l
Shop MUST apply the complete approved decision [S04.01l](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L71), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back and heading; compact list of saved addresses with user-defined label, delivery location, recipient and masked contact preview, edit control and default-address selector.

Source acceptance (verbatim): multiple addresses, single default, add/edit/remove, empty and failed-save states, correct default at checkout, ownership isolation, unchanged historical snapshots and product continuation below list.

#### Scenario: S04.01l source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01m
Shop MUST apply the complete approved decision [S04.01m](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L72), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back and heading; compact grouped rows for Account (personal data, truthful linked Telegram status), General (Tajik/Russian language selector, separate order-notification and promotional-notification controls), Information (privacy policy, terms of use, about store), distinct sign-out and account deletion actions.

Source acceptance (verbatim): both languages, independent notification controls and marketing default off, accurate Telegram state, working information links, separate safe sign-out/deletion, no recommendation grid or dark-mode toggle.

#### Scenario: S04.01m source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.01n
Shop MUST apply the complete approved decision [S04.01n](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L73), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): accessible Back and heading, All / Orders / Offers internal filters, mark-all-read action, chronological messages grouped by actual date, per-message icon, concise localized title/body, actual timestamp and unread indicator.

Source acceptance (verbatim): three filters, truthful event/date/unread state, mark-all-read and bell count synchronization, secure destination routing, deduplicated website/Telegram events, marketing opt-in and product continuation.

#### Scenario: S04.01n source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.02a
Shop MUST apply the complete approved decision [S04.02a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L75), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): no cart tab, cart icon, Add to cart action, saved cart checkout or multi-product cart workflow in initial release.

Source acceptance (verbatim): no dead cart controls, direct route for each channel, correct variant quantity and totals, no duplicate order, clear distinction between Favorites and checkout.

#### Scenario: S04.02a source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.02b
Shop MUST apply the complete approved decision [S04.02b](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L76), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): returning from a product restores previous list scroll position; search return restores query, source mode, filters and results context; each main tab retains its own navigation/scroll state.

#### Scenario: S04.02b source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S04.02c
Shop MUST apply the complete approved decision [S04.02c](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L77), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): applies to every applicable screen and agent; reuse common states/components per S03.03b and preserve state per S04.02b.

#### Scenario: S04.02c source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN

### Requirement: Decision S04.03a
Shop MUST apply the complete approved decision [S04.03a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L79), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): dedicated accessible Back and heading; review/edit recipient and necessary contact or delivery details (reuse a valid saved address if applicable; do not require a residential delivery address for cargo-warehouse pickup per S07.01a), actual selected product image/title/SKU/variant/quantity, verified international cargo fulfillment and estimated range, disclosed optional last-mile delivery terms per S07.01a, fixed delivered Salam total including mandatory international cargo to the agreed pickup place, exact TJS payable amount and definite delivery deadline; Custom agency shows separately agreed fee, authorized actual expense basis and terms under S01.03/S01.04; separate later verified carrier-operated delivery fee only after explicit acceptance, paid directly to the carrier driver/taxi upon receipt (not a Shop payment) per S07.01e–g; clear localized order/return terms accessible before consent; one primary Proceed to payment CTA showing server-confirmed total.

Source acceptance (verbatim): editable address when applicable, no mandatory residential address for warehouse pickup, exact item and quantity, verified final totals, visible delivery estimate and optional last-mile terms, no recommendations, real payment pending state, verified owner confirmation before procurement, safe retry and no duplicate charges.

#### Scenario: S04.03a source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

### Requirement: Decision S04.04a
Shop MUST apply the complete approved decision [S04.04a](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/blob/5e8411e22581dc77cdd9993603db69651e52de25/PLAN.md#L81), including all operative clauses, owner corrections, exclusions, evidence conditions and referenced decisions. OPEN facts remain unresolved; the source remains controlling during migration.

Source focus (verbatim): Pinduoduo-inspired visual shipment tracking, not a copy of its assets or promotional UI. (1) Top map with shipment route and vehicle marker; use actual confirmed carrier GPS when available and authorized, otherwise last confirmed logistics checkpoint with timestamp and clearly labeled schematic/estimated remaining route, no fabricated live position or actual driven path.

Source acceptance (verbatim): real owner-entered carrier code and copy, separate order reference, accurate verified event history, distinguish real GPS from checkpoint/estimated route, truthful percentage or unknown fallback, changed ETA, privacy, receipt and eligible actions, and continued recommendations.

#### Scenario: S04.04a source contract acceptance
- **WHEN** the affected customer-journeys behavior, negative case or approval gate is evaluated
- **THEN** demonstrate the applicable source decision's complete acceptance and exclusions with exact evidence; unverified cases remain OPEN; include the source acceptance above

