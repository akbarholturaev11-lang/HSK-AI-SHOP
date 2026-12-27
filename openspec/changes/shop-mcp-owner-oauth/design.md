## Context
Shop already has direct owner WebAuthn sessions, single-use step-up receipts, an operation journal and agent credentials. Remote hosts need OAuth, not a second identity system. Scope stays preparation-only and the existing job lease rules remain.

## Goals / Non-Goals
Let cloud agents of ChatGPT (including Dots), Claude (including Duet), Claude Code and Google Antigravity reach the Shop with explicit owner consent and without the owner's computer. No customer sign-in changes, no open client registration, no public publication, payment or admin scope, no fetch of caller-supplied metadata, no change to existing API-key agents.

## Decisions
- **One resource.** `https://shop.hskai.app/api/v1/agent/mcp` only. RFC 9728 resource metadata, RFC 8414 server metadata, RFC 9207 `iss` in every success and error response (ChatGPT uses its fixed callback only then). S256 only. An omitted `resource` means this one resource; any other value is refused.
- **Pinned clients.** Host identifiers and callbacks come from each host's documentation; nothing is fetched at run time. Registration is stateless and answers a fixed public ID for an allowed callback, replacing metadata we do not support as RFC 7591 allows. Antigravity Remote Agents do not use metadata documents and need this. Claude Code alone may use a loopback callback, `http://localhost|127.0.0.1:<port>/callback`, on any port (RFC 8252); no host with a web callback can be sent to loopback.
- **Consent.** The page names the host, the rights given and withheld, and the callback address, with a warning for loopback. The owner, not the host, chooses 30 days with renewal or 15 minutes: some hosts do not ask for `offline_access`, and OAuth leaves refresh issuance to the server. The approval is a direct passkey step-up bound to the exact client, callback, scopes, challenge, resource, state and operation key.
- **Tokens.** Code: 120 seconds, one use, five wrong verifiers end it; a code presented again with its verifier ends the whole approval (OAuth 2.1 §4.1.3). Access: 15 minutes. Refresh: rotating, 30-day hard limit, never more scope than approved. All are 256-bit random and stored only as SHA-256.
- **Rotation overlap (60 seconds).** Hosts refresh from several workers at once; with strict reuse detection each such race would end the approval and call the owner back to the passkey (documented for Claude Code in anthropics/claude-code#84440 and #85236). Within 60 seconds of a rotation the used refresh token is refused with 503 `temporarily_unavailable`; no token is issued for it, so a thief gains nothing. After that, reuse ends the approval and every token from it. The previous access token also ends within those 60 seconds, so running calls can finish.
- **Separate agents.** Each approval is its own principal `shop-mcp:<grant>`, stable across refreshes, so job leases, uploads and audit entries belong to one connection. A free or blocked intake stays in the shared queue, as before: any agent with the scope may continue it. Triggers revoke all its credentials when the approval is revoked or the owner is disabled; guarded writes see that at commit.
- **Confinement.** OAuth tokens work only on the MCP resource, never on REST, and `catalog_publish_offer` is neither listed nor callable. The public product page shows a variant only once an offer for it has passed the offer gate, so preparing one, by any agent, changes nothing in public. Uploads are REST only, so an unnamed `job_claim` skips `catalog.source_check` for these connections. API-key agents keep their 28 tools and never touch the new tables.
- **Abuse.** Anonymous OAuth calls pass one Workers rate-limit binding, 60 per address (IPv6: per /64), route and minute, approximate per Cloudflare location. Without the binding the feature stays closed. MCP calls are not counted: one host's agents share a few addresses. Anonymous calls write nothing except a failed-verifier counter.
- **Owners.** Like API keys, connections are visible to and can be ended by any owner; removing a passkey does not end approvals given with it. The audit entry says when access ended by itself: `code_reused`, `refresh_reused`, `host_request`.
- **Protocol.** The adapter speaks 2025-06-18; clients of newer revisions fall back to `initialize`.

## References
- https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- https://developers.openai.com/plugins/build/auth ; https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- https://claude.com/docs/connectors/building/authentication ; https://claude.ai/oauth/mcp-oauth-client-metadata ; https://claude.ai/oauth/claude-code-client-metadata
- https://antigravity.google/docs/build-mcp-servers/
- https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- RFC 6749, 7009, 7591, 7636, 8252, 8414, 8707, 9207, 9700, 9728

## Risks / Rollout
Tests with the hosts' published rules do not prove the hosts themselves: each real host still needs one owner-present connection and a read-only call. Migration 0098 must be in the production journal and its manifest pin replaced before the release that carries the switch; the deploy job refuses otherwise. Rollback: set `agent.mcp_oauth` to `false` and release, or disconnect one agent in the owner's list. A database restore without these rows only means connecting again.
