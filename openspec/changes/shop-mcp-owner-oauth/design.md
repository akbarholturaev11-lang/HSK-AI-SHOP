## Context
Shop already has direct owner WebAuthn sessions, single-use step-up receipts, an operation journal and agent credentials. Remote clients need OAuth, not a second identity system. Scope is preparation-only and existing job lease rules remain.

## Goals / Non-Goals
Permit private cloud OAuth clients with explicit owner consent. No customer sign-in changes, no unrestricted dynamic registration, no public publication/payment/admin scope, no arbitrary client metadata fetch, no legacy bearer changes.

## Decisions
- Canonical https://shop.hskai.app/api/v1/agent/mcp only; RFC9728 resource metadata and RFC8414 AS metadata, issuer response binding RFC9207. Exact resource on authorization and exchange, S256 only.
- Pin published client IDs/callbacks; no SSRF. Restricted registration endpoint returns exact pre-registered public IDs, not arbitrary redirects or confidential-client secrets. Antigravity Remote uses its separate callback. Unknown clients fail locally. Public IDs identify callbacks, not users; explicit owner login/step-up still required. Claude custom connector pre-registration/DCR fallback uses exact callback; preferred CIMD ID pinned from published metadata, real-host test remains mandatory.
- Authorization code is short single-use; code/access/refresh material random 256-bit, SHA-256 at rest. Consent displays exact client/task rights and 30-day refresh lifetime. Step-up receipt binds canonical client/redirect/scope/challenge/resource/state + operation key. D1 batch fences exchange, refresh rotation/reuse revocation, and old access. Refresh cannot expand scope; owner revokes a family, and disabled owner stops it. Five failed verifier attempts block the code; max 10000 rotations/family, 30 days hard expiry, 15 min access; public registration is stateless to avoid database abuse. Bounded input forms; no access tokens in URLs. No permissive cross-origin grant writes. No public code or refresh issued without owner.
- Distinct OAuth access prefix and stable family principal; restrict to exact MCP resource and validate active family at request and write commit. Preparation-only tools exclude website publication; legacy remains unchanged.
- No anonymous database registration; production flag agent.mcp_oauth stays OFF. Authorization UI uses same-origin native Passkey endpoints and restrictive CSP.

## References
- https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- https://developers.openai.com/plugins/build/auth ; https://chatgpt.com/oauth/client.json
- https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- https://antigravity.google/docs/build-mcp-servers/ ; https://antigravity.google/oauth/client-metadata.json
- https://datatracker.ietf.org/doc/html/rfc7636 ; https://www.rfc-editor.org/rfc/rfc9207

## Risks / Rollout
Client-side OAuth behavior and edge reachability are not proven by unit tests. Verify each real host with an owner-present Passkey, refresh/revoke, and only a non-mutating MCP read; do not claim live acceptance until verified. Security fail-closed on absent feature switch/unsupported redirect/client/PKCE. Existing Shop CI does not perform real migrations automatically: independently review/apply schema and migration SHA before production activation, then direct smoke and rollback switch. Do not share tokens or add external costs. Consider verified edge rate-limit settings before exposing public endpoints to hostile traffic.
