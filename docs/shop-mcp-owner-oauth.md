# Remote agents over OAuth

MCP address for every host: `https://shop.hskai.app/api/v1/agent/mcp`

A cloud agent signs in through the browser and the owner approves it with the passkey. It then works without the owner's computer. It can take and finish catalog jobs and prepare products, sources and photos. It cannot publish on the site or see orders, payments, customers or admin data. Design and security: `openspec/changes/shop-mcp-owner-oauth/design.md`.

API-key agents (`docs/shop-catalog-agent-access.md`) are unchanged and need no OAuth.

## Connect

| Host | Where | What to choose |
|---|---|---|
| ChatGPT, Dots | Plugins → Add → Add custom MCP server | the address above, authentication OAuth, client registration CIMD if asked |
| Claude, Duet | Settings → Connectors → Add custom connector | the address above, nothing under advanced settings |
| Claude Code | `claude mcp add --transport http hsk-shop <address>`, then `claude mcp login hsk-shop` | or the connector added in Claude, or an API key |
| Antigravity, on the computer | `~/.gemini/config/mcp_config.json`: `{"mcpServers":{"hsk-shop":{"serverUrl":"<address>"}}}` | sign in when asked |
| Antigravity Remote Agents | the MCP settings of Remote Agents, separate from the computer's file | sign in when asked |

Then on the Shop page: sign in, check the host's name and the callback address, choose 30 days or 15 minutes, approve. Approve only what you started yourself a moment ago.

Menu names follow the hosts' documentation on 2026-12-27 and may move. Which plans allow custom servers is decided by each host.

## Disconnect

Admin → Settings → "ChatGPT, Claude ва Antigravity уланишлари" → "Узиш". It takes effect at once, for that connection only.

## If a host cannot connect

- "Бу дастурни улаб бўлмайди" shows the callback the host asked for. If it really is the host's own, compare it with its documentation and add it to `backend/src/auth/mcp-oauth-clients.ts` through review. Never accept a pattern.
- An API key is the free alternative where the host lets you set an `Authorization: Bearer` header (Claude connectors, Claude Code, Antigravity). ChatGPT has no such field.

## Release

1. Migration `0098_mcp_owner_oauth.sql` is applied and the manifest pin replaced, step 4 of `docs/shop-production-release.md`. It only adds two tables, two indexes and two triggers; the running version does not use them.
2. The production descriptor carries the switch `agent.mcp_oauth` and the rate limit `SHOP_MCP_OAUTH_IP_LIMIT` (60 per address, route and minute). Without either, OAuth answers 404 and API keys keep working. Cloudflare's pricing page lists no charge for this binding.
3. After deployment check `/.well-known/oauth-protected-resource/api/v1/agent/mcp`, then connect each host once and call `job_list` only.

To turn it off: set `agent.mcp_oauth` to `false` and release.
