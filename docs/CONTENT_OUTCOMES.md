# Content and commerce evidence

The existing owner session can read `GET /api/v1/owner/reports/campaign-outcomes/{experimentId}`. This returns only the product aggregate consumed by Kantent. An approved published material version, a single unchanged public link, an actual publication receipt, recorded costs and a reconciled period aggregate must agree. Missing evidence stays null or incomplete. Request-to-order conversion (`convertedRequests`) is populated only when authenticated orders carry verified append-only rows in `order_acquisition_bindings` (`migrations/0103_order_acquisition_binding.sql`) matching the campaign's active first-party public link and a verified sale; otherwise it remains null. These reads do not change prices, stock, publication or customer access.

`GET /api/v1/owner/analytics/funnel-sources?from=<UTC>&until=<UTC>` reports source milestones separately (including `boundOrders` from `order_acquisition_bindings`). It uses the same owner authentication and returns no order, customer, evidence or account identifiers. It does not attribute the source totals to a campaign.

| Milestone | Existing source and writer |
| --- | --- |
| Short-link visit and QR scan | `links/service.ts`, `public_link_events`. The resolver now records the matching canonical fact atomically. A duplicate visit produces one source event and one fact. Paused links do not produce a visit fact. |
| Product view | `analytics/product-view.ts` called via `waitUntil` from `GET /api/v1/catalog/products/:slug` (`surface=shop`) and direct SSR `/p/:slug` (`/ru/p/:slug`). Filters bots and prefetch headers and deduplicates per product/day with a one-way daily visitor hash (zero raw IP or PII stored). Manual analytics writes cannot use the reserved `product-view:` prefix. |
| Request | `orders/intent.ts`, `orders.created_at` and the order material event |
| Quote | `quotes/issue.ts`, issued `quote_versions`, distinct by order |
| Checkout consent | `quotes/customer-checkout.ts`, the exact `quote_accepted` material event |
| Funds receipt | `payments/commit.ts`, append-only `payment_receipt_commits`. Funds remain separate from a sale. |
| Recognized sale | The evidence-backed finance ledger's original recognized revenue or agency fee posting. Corrections suspend the sale count for reconciliation. Principal is not agency revenue. |
| Fulfillment | `logistics/receipt.ts`, complete undisputed receipt and its recorded event. Partial receipt is not full fulfillment. |
| Refund | `refunds/owner-reviewed.ts`, `owner_actual_refund_transfers`. A refund request is not a completed transfer. |

The public link resolver and the storefront product-detail route (`waitUntil`, non-blocking, zero PII) are the canonical source writers for visits, QR scans, and verified product views. The owner-only canonical analytics writer retains its existing authority and cannot forge reserved `product-view:` source keys. Other source milestones are read without changing business state. A future acquisition binding must connect the actual authenticated order to its allowed source before campaign conversion can be stated. This change grants no new public write access.

Integration tests use a disposable D1 database and actual short-link resolution, simultaneous replay, approved version and receipt reconciliation, and the authenticated HTTP readers. Negative margin, missing costs, principal refunds, delayed refunds and changed links remain covered by the existing experiment tests. Production sales and external marketplace coverage require real source evidence.
