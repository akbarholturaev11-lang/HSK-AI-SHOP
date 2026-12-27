## Why
The owner approved universal remote MCP for Shop on 2026-12-27. Cloud ChatGPT, Claude and Antigravity must not depend on the owner's computer or shared long-lived bearer secrets. PLAN S06.07a/b, S13.02b and S15.02b retain the existing single canonical job/credential contract.

## What Changes
- Optional owner-only OAuth authorization-code + S256 PKCE at the existing HTTPS MCP resource. Discoverable resource and AS metadata, exact registered callbacks, owner passkey consent, no customer identity dependency.
- Short access token and bounded rotating refresh family. Owner can inspect/revoke grants; use existing guarded operations and stable agent principal for lease fencing. OAuth access cannot use other REST APIs or publish. A connected agent can add photos and screenshots through `evidence_upload`, one file per short permit.
- Keep legacy digest-based agent credentials and existing MCP tool contracts intact. Dedicated switch `agent.mcp_oauth`; on 2026-12-27 the owner asked for release and live proof on each host, so the production descriptor carries it on, and the deploy job refuses that release until the owner confirms migration 0098.

## Capabilities
- New: mcp-owner-oauth.

## Impact
D1 additive auth tables, isolated HTTP metadata/token/consent routes, authorization middleware, existing Shop owner settings link, one Workers rate-limit binding. No new services, paid providers, production keys, merchant access, customer IDs or real writes.
