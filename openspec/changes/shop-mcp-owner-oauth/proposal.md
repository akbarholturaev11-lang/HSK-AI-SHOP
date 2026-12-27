## Why
The owner approved universal remote MCP for Shop on 2026-12-27. Cloud ChatGPT, Claude and Antigravity must not depend on the owner's computer or shared long-lived bearer secrets. PLAN S06.07a/b, S13.02b and S15.02b retain the existing single canonical job/credential contract.

## What Changes
- Optional owner-only OAuth authorization-code + S256 PKCE at the existing HTTPS MCP resource. Discoverable resource and AS metadata, exact registered callbacks, owner passkey consent, no customer identity dependency.
- Short access token and bounded rotating refresh family. Owner can inspect/revoke grants; use existing guarded operations and stable agent principal for lease fencing. OAuth access cannot use other REST APIs or publish. A connected agent can add photos and screenshots through `evidence_upload`, one file per short permit.
- Keep legacy digest-based agent credentials and existing MCP tool contracts intact. Dedicated switch `agent.mcp_oauth`, on in the production descriptor by owner approval of 2026-12-27.

## Capabilities
- New: mcp-owner-oauth.

## Impact
D1 additive auth tables, isolated HTTP metadata/token/consent routes, authorization middleware, existing Shop owner settings link. No new services, paid providers, production keys, merchant access, customer IDs, real writes or deployment changes. Independent QA, all CI and separately approved D1 migration verification/live connector tests before activation.
