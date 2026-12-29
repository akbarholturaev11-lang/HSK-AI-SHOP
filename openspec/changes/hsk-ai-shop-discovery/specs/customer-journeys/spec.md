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

### Requirement: S04.01a Home content order
Home MUST present compact logo/language/notification header, search, horizontal All/category chips, verified available LakLak first, then eligible recommendations and persistent three-tab nav. Shared cards, no large blocking ad banner or invented popularity/stock; public browse available.

#### Scenario: S04.01a Home content order acceptance
- **WHEN** No verified local stock exists
- **THEN** show honest empty/stale state and eligible alternatives; never fake stock or duplicate SKU; private bell requires account.

### Requirement: S04.01b Search control semantics
Search MUST show accessible Back and inline trailing X that clears only text, hidden when empty, at least 44x44 target. Back navigates; preserve source/query/filter/scroll when returning, LakLak default and verified China mode, price/category/availability filters and relevance/price sort.

#### Scenario: S04.01b Search control semantics acceptance
- **WHEN** User switches source, clears query, then returns from product
- **THEN** clear stays in search with selected source; Back restores context; error or filter-empty is not verified no-match; CTA prefills genuine no-match query.

### Requirement: S04.01c Canonical product details
One product detail MUST show gallery, share/back, actual selected offer price/availability, variant/spec/ETA, shared recommendations and one primary channel CTA with separate favorite. LakLak routes to verified external listing only; China opens variant/quantity sheet. Invalid combinations disabled, image/price/total tied to exact SKU.

#### Scenario: S04.01c Canonical product details acceptance
- **WHEN** Local offer unavailable but eligible China exists; user changes variant
- **THEN** only eligible offer actions available; actual variant image/total update, no silent substitution, no unsupported LakLak deep link or duplicate checkout.

### Requirement: S04.01c Direct order sheet
China order sheet MUST preserve selected variant/quantity, show saved fields only to the verified owner, ask only for missing required recipient/contact/locality and reuse the server total. Approximate price labeled; the sheet leads to a request without payment, and the exact price, fee, freight, warehouse and terms come before acceptance (owner, 2026-12-29). No home address for pickup.

#### Scenario: ID-02 Resume a guest selection
- **WHEN** a guest selects a SKU and quantity in C04 and returns after verification
- **THEN** restore only the permitted selection. Reuse valid recipient and pickup details in C06, allow edits, revalidate changes and wait for explicit confirmation. No order is placed by signing in.

#### Scenario: S04.01c Direct order sheet acceptance
- **WHEN** User closes sheet, signs in and resumes
- **THEN** same allowed draft retained; Continue is not payment or supplier purchase; revalidate route, actual SKU and supported total.

### Requirement: S04.01d Custom entry screen
Order tab MUST show focused custom CTA then verified contextual products, separate request form rather than full embedded form. Genuine no-match search opens form with original query and existing draft context.

#### Scenario: S04.01d Custom entry screen acceptance
- **WHEN** User enters from no-match search then goes Back
- **THEN** preserve original draft/source; form is inquiry, not confirmed order or payment.

### Requirement: S04.01e Custom inquiry form
Custom form MUST require nonblank product name/description, positive integer qty default 1, optional photo/source/preferences; one Order action disabled on invalid required data; no price is asked for or shown on the form. Guest may draft; submit after real verified sign-in with ownership, attachment validation and idempotency.

#### Scenario: ID-02 Resume an inquiry
- **WHEN** a guest drafts a custom request in C05 and signs in
- **THEN** restore the permitted draft for the verified initiator. Recheck attachment ownership. Require deliberate submission once and no delivery address or payment to request a quote.

#### Scenario: S04.01e Custom inquiry form acceptance
- **WHEN** Guest fills request then signs in or retries upload
- **THEN** resume same draft safely; one request, no initial payment or compulsory recipient/address/locality field.

### Requirement: S04.01e Custom found to checkout
Verified inquiry MUST show searching/found/not-found/unsupported/expired in My Orders and Inbox, with bot notification only when permitted. No separate price-check or quote-review screen: the found notification and My Orders entry open checkout directly. At checkout show the exact price, deadline and terms, collect necessary recipient/contact/locality, supported route/timing and reviewed agency supplier expense, agreed service fee and funded freight authority, and take consent before payment.

#### Scenario: S04.01e Custom found to checkout acceptance
- **WHEN** Agent cannot source eligible goods or customer opens a found result
- **THEN** not-found or unsupported stays blocked with a support path and no invented price; a found result opens checkout with exact terms and proceeds through consent, owner actual funds verification and purchase rules.

### Requirement: S04.01f Profile shortcuts
Profile MUST support one HSK AI entry, resume a verified session without a second routine prompt, and show compact verified account/sign-in row, settings gear, exactly six shortcuts in three-column/two-row grid: Orders, Favorites, Returns, Payments, Support, Addresses; recommendations below. No inactive provider buttons or wallet; private shortcuts authenticate and resume intended action.

#### Scenario: ID-02 Return from Instagram
- **WHEN** a guest continues with a valid SKU and quantity, then signs in or cancels
- **THEN** show the shared C11 sheet directly when needed. Preserve public selection on cancellation. On success revalidate it and resume C06 without resubmission. Keep viewing and LakLak public.

#### Scenario: S04.01f Profile shortcuts acceptance
- **WHEN** Guest opens Addresses or Payments
- **THEN** real verified Shop sign-in required, restore destination; public support and nonpersonal recommendations available; no private data exposure.

### Requirement: S04.01g Orders tabs and continuation
My Orders MUST partition Active confirmed nonterminal orders, Requests custom inquiries/quotes, History terminal outcomes; show actual reference/status/item/amount/ETA and correct action. Verified products/recommendations follow each list including empty, independently loaded. LakLak history only authorized verified owned facts.

#### Scenario: S04.01g Orders tabs and continuation acceptance
- **WHEN** A refund remains unresolved or Telegram delivery fails
- **THEN** do not mark obligation complete or invent external LakLak status; show linked Returns case and actual authoritative order state.

### Requirement: S04.01h Favorites state
Favorites MUST show actual saved count, All/In stock/From China filters and shared cards. Retain out-of-stock saves; distinguish stale/unknown and empty/filter-empty. Separate heart removal from navigation; account-scoped confirmed save state across sessions and safe rollback. Recommendations follow list.

#### Scenario: S04.01h Favorites state acceptance
- **WHEN** Saved offer becomes unavailable or removal fails
- **THEN** keep saved product unless confirmed removal, disable impossible purchase; do not fabricate successful write or duplicate product.

### Requirement: S04.01i Return case UI
Returns MUST show Active/History, actual case/order/item/qty/reason/amount/status and detail. Requests originate from eligible order detail with adaptive reason/subquestion/evidence flow per S08.03a; legal/support fallback for unobtainable proof. Refund completion requires actual transfer evidence.

#### Scenario: S04.01i Return case UI acceptance
- **WHEN** User requests defect remedy before receiving goods or lacks obtainable photo
- **THEN** show applicable reason path only; preserve answers/retry; allow timely lawful support registration; no forced photo, duplicate refund or Shop LakLak return.

### Requirement: S04.01j Payment filters and buyout
Read-only Payments history MUST use exactly All/Payments/Refunds, actual dates grouped by month, signed customer TJS flow and truthful pending/failed/confirmed state. Separate B buyout appears in All only, positive confirmed customer inflow, original order plus separate reference. No wallet.

#### Scenario: S04.01j Payment filters and buyout acceptance
- **WHEN** Owner approves buyout but actual transfer is not verified
- **THEN** show actual pending state, not completed inflow; confirmed B never appears in original Payments/Refunds filters or as second ledger entry.

### Requirement: S04.01k Support ownership
Support MUST provide public localized FAQ, primary Telegram contact and existing single bot workflow, no separate live chat. An authenticated customer without Telegram retains web case access. Private bot context requires verified Telegram binding and a short-lived opaque reference after verified ownership; support details excluded from ranking/public analytics. Recommendations below FAQ, not during case action.

#### Scenario: S04.01k Support ownership acceptance
- **WHEN** Order support deep link expires or is forwarded
- **THEN** safe retry and original intent recovery, no order disclosure from reference alone or fabricated response promise.

### Requirement: S04.01l Saved address and locality
Verified customer MUST manage multiple saved addresses with at most one default, exactly one for ready nonempty list; add/edit/remove with actual confirmation. Shared searchable owner-managed city/district IDs, region disambiguation, TJ/RU aliases, valid default preselect; only local delivery requires detailed address.

#### Scenario: S04.01l Saved address and locality acceptance
- **WHEN** Default locality is disabled or saved address edited after order
- **THEN** require supported explicit new choice, preserve submitted historical snapshot; pickup may save locality alone; no address for LakLak or initial inquiry.

### Requirement: S04.01m Settings and deletion UI
Settings MUST include account/link status, TJ/RU, separate order and promo notifications (promo OFF/opt-in), verified legal pages, separate sign-out/deletion. No dark mode, recommendations or separate personalization toggle. Pending deletion displays obligations and retains necessary service; no repeated final confirmation.

#### Scenario: ID-05 Restore reachability
- **WHEN** the last external destination becomes invalid
- **THEN** keep order status and Inbox available. Preserve existing payments, refunds and support. A new request from China is still accepted; its price and payment wait for a connected destination, one tap away (owner, 2026-12-29). Allow repair, switching and revocation without marketing consent.

#### Scenario: S04.01m Settings and deletion UI acceptance
- **WHEN** Customer signs out or requests deletion with unpaid refund
- **THEN** sign-out revokes session/clears private state only; deletion restricts new commerce/marketing and shows actual pending reason, not parent deletion.

### Requirement: S04.01n Notification inbox controls
Inbox MUST show All/Orders/Offers, mark-all-read, actual timestamp/unread state and authorized target. Home bell count derives same confirmed read state, separate from Telegram delivery. Missing target safely recovers; recommendations follow lists without blocking tasks.

#### Scenario: S04.01n Notification inbox controls acceptance
- **WHEN** Telegram sends successfully but customer has not opened inbox
- **THEN** do not infer read; authorized mark-all updates actual inbox and bell, no duplicate event or cross-account disclosure.

### Requirement: S04.02a Single SKU checkout boundary
Launch MUST omit cart icon/tab/add-to-cart and multi-distinct-SKU checkout. A single selected SKU may have quantity >1; header/item model is future-compatible, not authorization for cart. LakLak external and Custom inquiry separate.

#### Scenario: S04.02a Single SKU checkout boundary acceptance
- **WHEN** Customer selects two distinct products
- **THEN** no combined cart/charge; separate canonical order intents; favorites is saving, not checkout.

### Requirement: S04.02b Preserve allowed interaction state
UI MUST retain tab navigation/scroll, search mode/filters/results, selected SKU/qty, allowed draft across sheet, login, refresh and temporary offline. Clear private data on sign-out/switch; background refresh never overwrites edited draft. Server idempotency and authoritative unknown-outcome reconciliation.

#### Scenario: S04.02b Preserve allowed interaction state acceptance
- **WHEN** Connection drops after order submit then customer retries
- **THEN** same intent resumes with real status; material price/availability changes explicitly revalidate before commitment; no cross-account draft or duplicate payment.

### Requirement: S04.02c Independent loading and error recovery
Each block MUST load independently with accessible local skeleton matching geometry; distinguish refresh/stale/offline/server error/actual empty/filter-empty/permission failure. Preserve allowed state and safe retry; recommendations never interrupt sensitive tasks or block primary work.

#### Scenario: S04.02c Independent loading and error recovery acceptance
- **WHEN** Recommendation request fails while checkout or private list loads
- **THEN** primary workflow remains usable, no fake zero results/stock or global blanking; unknown payment reconciles before retry.

### Requirement: S04.03a Checkout routing and commitment
China checkout MUST resolve configured locality, actual eligible ordinary/air service, warehouse, selected SKU/qty, exact server TJS total and definite deadline, visible estimates and consent/remedies. One supported service needs no selector; unsupported route blocks affected order; nearby pickup only explicit choice. No recommendations/cart.

#### Scenario: ID-02 Verified checkout and inquiry
- **WHEN** the buyer returns from C14.5 or C14.6
- **THEN** restore the authorized selection and revalidate the channel, quantity, terms, price and deadline before explicit submission. Collect the order phone once at checkout. Keep browsing, favorites and LakLak independent.

#### Scenario: S04.03a Checkout routing and commitment acceptance
- **WHEN** Customer changes locality before payment or selects unsupported route
- **THEN** recalculate supported total/terms, preserve selection; no forced residential address or silent alternate pickup; no payable instructions without supported terms.

### Requirement: S04.03a Payment and contract boundaries
Checkout MUST distinguish reviewed terms/consent, issued intent, submitted receipt, owner-confirmed actual funds and valid Salam formation or effective Custom authority. Owner purchase requires actual procurement prerequisites. Save carrier/service/tariff and destination snapshots; no post-formation surcharge.

#### Scenario: S04.03a Payment and contract boundaries acceptance
- **WHEN** Redirect or screenshot appears after payment submission
- **THEN** show pending, not paid/formed/procured; reconcile uncertain result; actual seller freight remains internal, optional carrier delivery separate.

### Requirement: S04.04a Tracking and handover UI
Tracking MUST display verified checkpoint/time, actual carrier code distinct from Shop ref with copy, genuine milestone history, clearly qualified schematic route/progress, unknown without dispatch/ETA evidence. Actual vehicle mode only for schematic; no invented GPS/code. Private details/support/eligible return, carrier pickup/delivery and receipt actions.

#### Scenario: S04.04a Tracking and handover UI acceptance
- **WHEN** Estimated progress finishes or carrier lacks last-mile support
- **THEN** no fabricated arrival/receipt; hide unsupported delivery; show actual code if issued, no QR unless issued; recommendations below functional order data only.

