# Content and commerce evidence

The existing owner session can read `GET /api/v1/owner/reports/campaign-outcomes/{experimentId}`. This returns only the product aggregate consumed by Kantent. An approved published material version, a single unchanged public link, an actual publication receipt, recorded costs and a reconciled period aggregate must agree. Missing evidence stays null or incomplete. Request-to-order conversion stays null because the current order contract has no verified acquisition binding. These reads do not change prices, stock, publication or customer access.

An independently authorized Kantent service can use the same reader through the fixed read-only endpoint `GET /internal/kantent/campaign-outcomes/{experimentId}` on the canonical Shop origin, without a browser owner session. It is closed by default: both `SHOP_KANTENT_OUTCOMES_TOKEN_SHA256` (lowercase 64-hex SHA-256 of a separately generated strong 32-byte base64url bearer) and `SHOP_KANTENT_OUTCOMES_EXPIRES_AT` (canonical ISO UTC expiration) are required. Only the fingerprint is stored by Shop; the bearer stays in the authorized Kantent service, not in this repo, browser, or owner token. Expired/missing/malformed settings close only this export. The fixed GET accepts the same bounded `exp_` identifier as the original owner read, no query/body, no cookie or other credentials. It returns the unchanged verified aggregate or a generic unavailable error, validates the existing schema and time order, and preserves incomplete/null outcomes. No new analytics, attribution, writes, costs, broader owner access, or deployment are authorized by this source.

`GET /api/v1/owner/analytics/funnel-sources?from=<UTC>&until=<UTC>` reports source milestones separately. It uses the same owner authentication and returns no order, customer, evidence or account identifiers. It does not attribute the source totals to a campaign.

| Milestone | Existing source and writer |
| --- | --- |
| Short-link visit and QR scan | `links/service.ts`, `public_link_events`. The resolver now records the matching canonical fact atomically. A duplicate visit produces one source event and one fact. Paused links do not produce a visit fact. |
| Product view | No verified view writer was found. A link open does not establish a product view. This field stays null. |
| Request | `orders/intent.ts`, `orders.created_at` and the order material event |
| Quote | `quotes/issue.ts`, issued `quote_versions`, distinct by order |
| Checkout consent | `quotes/customer-checkout.ts`, the exact `quote_accepted` material event |
| Funds receipt | `payments/commit.ts`, append-only `payment_receipt_commits`. Funds remain separate from a sale. |
| Recognized sale | The evidence-backed finance ledger's original recognized revenue or agency fee posting. Corrections suspend the sale count for reconciliation. Principal is not agency revenue. |
| Fulfillment | `logistics/receipt.ts`, complete undisputed receipt and its recorded event. Partial receipt is not full fulfillment. |
| Refund | `refunds/owner-reviewed.ts`, `owner_actual_refund_transfers`. A refund request is not a completed transfer. |

The existing public link resolver is the only new canonical writer in this change. It can emit visits and QR scans. The owner-only canonical analytics writer retains its existing authority. Other source milestones are read without changing business state. A future acquisition binding must connect the actual authenticated order to its allowed source before campaign conversion can be stated. This change grants no new public write access.

Integration tests use a disposable D1 database and actual short-link resolution, simultaneous replay, approved version and receipt reconciliation, and the authenticated HTTP readers. Negative margin, missing costs, principal refunds, delayed refunds and changed links remain covered by the existing experiment tests. Production sales and external marketplace coverage require real source evidence.
