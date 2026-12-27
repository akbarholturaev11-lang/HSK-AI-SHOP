# Owner-only remote MCP OAuth (not activated)

MCP URL: `https://shop.hskai.app/api/v1/agent/mcp`. Existing raw Bearer credentials continue unchanged. The owner OAuth lane supports only `catalog.prepare` and `jobs.run`, with no publication or payment rights. A direct owner Passkey and a second native step-up authorize an exact client, callback, PKCE challenge, resource, and scopes.

## Verified public client identities

| Host | Pre-pinned public ID | Exact callback |
|---|---|---|
| ChatGPT/OpenAI | `https://chatgpt.com/oauth/client.json` | `https://chatgpt.com/connector_platform_oauth_redirect` |
| Claude | `https://claude.ai/oauth/mcp-oauth-client-metadata` | `https://claude.ai/api/mcp/auth_callback` |
| Antigravity | `https://antigravity.google/oauth/client-metadata.json` | `https://antigravity.google/oauth-callback` |
| Antigravity Remote | `shop-antigravity-remote` | `https://antigravity.google.com/oauth/callback` |

Published Claude metadata endpoint `https://claude.ai/api/oauth/mcp-oauth-client-metadata` returned HTTP 200 with the exact ID and callback above; OpenAI and Antigravity published client JSON/documents corroborate their entries. The server never resolves or fetches caller-supplied metadata URLs. Restricted registration returns a fixed public ID for one exact callback; it does not create arbitrary registration records. These IDs are not proof of owner identity. Real host integration remains unverified.

Sources: [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [OpenAI auth](https://developers.openai.com/plugins/build/auth), [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [Antigravity MCP](https://antigravity.google/docs/build-mcp-servers/).

## Photos and screenshots

The agent calls `evidence_upload`; you do nothing.

- In a ChatGPT conversation it passes the photo you attached. The Shop fetches it from OpenAI's file domain only.
- Everywhere else it gets a one-time address for one file, valid 10 minutes, and sends the file from its own shell. The environment it runs in must allow `shop.hskai.app`. A chat without a shell cannot do this: attach the photo in the admin panel instead.
- The 12/24-hour source checks need a new screenshot, so the agent uploads it first and then takes the job.

## Rollout gates (not completed)

1. Independent security review, exact-head CI and release approval.
2. Apply and verify additive D1 migration 0098 before activating OAuth. Legacy raw credentials do not query the OAuth tables.
3. Verify the production account supports Cloudflare Workers rate limiting with no additional subscription or cost. Account subscription details returned HTTP 403 (Billing Read missing); the worker settings only returned usage model standard, which does not prove pricing tier. Free zone WAF includes one rate limit but available expression fields do not include Host; never create a zone-wide path-only rule. If a zone rule is used, its expression must match `http.host eq shop.hskai.app` and exact OAuth paths, not other services.
4. A separate reviewed rollout may provision Worker-only `SHOP_MCP_OAUTH_IP_LIMIT` (e.g. 30/60s) and `SHOP_MCP_OAUTH_GLOBAL_LIMIT` (e.g. 300/60s), each distinct validated namespace ID, using Wrangler `ratelimits` and the production-config allowlist. [Cloudflare binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) requires Wrangler >=4.36 (repo has 4.175). [WAF fields](https://developers.cloudflare.com/waf/rate-limiting-rules/) depend on plan. This commit does not add production bindings, publish configuration or buy anything. They count the sign-in routes only, never an agent's own work. The OAuth switch is ineffective without both bindings; budget denial returns 429, binding failure returns 503, legacy auth unaffected. Rate counters are approximate and per data center, so the global key is not a strict worldwide cap. Root must validate actual cold start and abuse protection in staging before production.
5. Enable `agent.mcp_oauth` only after gates and test the real private connectors. On the consent page choose 90 days for an agent that has to work without you, or 15 minutes for one try (the default). The long term rotates refresh tokens and ends after 90 days; reuse later than 60 seconds after a rotation revokes the family and all access credentials. Consent/revocation are owner-only. Do not send or copy token values into chat.
6. Confirm initialize/protocol compatibility. Current existing MCP adapter supports legacy `2025-06-18`, returns `-32601` for `server/discover`, and does not claim `2026-07-28`. Official SDK automatic negotiation can fall back ([JS SDK versions](https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions)); pinned modern-only host would need separate adapter work. Test real ChatGPT, Claude and both Antigravity modes with owner-present Passkey, read-only tool listing/run, 15m refresh and revoke. Do not create live orders or public offers during testing.
7. On rollback, keep OAuth flag off; owner revocation uses the direct owner session. A restore that does not restore OAuth grants fails closed, requiring a fresh owner authorization rather than reviving prior tokens.

No current production OAuth credentials or configuration have been created.


### Candidate Wrangler configuration (documentation only)

After account/plan verification, choose two distinct, unused numeric namespaces and review the production-config checker to allow just these bindings. Example with placeholder namespace IDs (not deployable as-is):

```jsonc
"ratelimits": [
  {"name":"SHOP_MCP_OAUTH_IP_LIMIT","namespace_id":"<reviewed unique numeric ID>","simple":{"limit":30,"period":60}},
  {"name":"SHOP_MCP_OAUTH_GLOBAL_LIMIT","namespace_id":"<different reviewed unique numeric ID>","simple":{"limit":300,"period":60}}
]
```

Do not add this to production config or toggle the flag based solely on local mocks. Verify live binding operation in an isolated environment and ensure no additional charges or upgrade.

Useful follow-up behavior retained: a remote agent gets catalog.source_check only by id and after it has uploaded a screenshot for it, new unpublished variants remain hidden, and replayed authorization codes with correct PKCE verifier end the family. Narrower token scopes persist in the family and never re-expand. The owner can choose the 90-day term for every host; the default UI is 15 minutes. A direct owner can list/revoke only their own grants. Claude Code loopback OAuth remains unapproved; do not activate it.
