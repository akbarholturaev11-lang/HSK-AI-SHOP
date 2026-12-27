# Remote agents over OAuth

MCP address for every host: `https://shop.hskai.app/api/v1/agent/mcp`

A cloud agent signs in through the browser and the owner approves it with the passkey. It then works without the owner's computer. It can take catalog jobs, add photos, finish intakes and prepare products and sources. It cannot publish on the site or see orders, payments, customers or admin data. Design and security: `openspec/changes/shop-mcp-owner-oauth/design.md`.

API-key agents (`docs/shop-catalog-agent-access.md`) are unchanged and need no OAuth.

## Connect

| Host | Where | What to choose |
|---|---|---|
| ChatGPT, Dots | Plugins → Add → Add custom MCP server | the address above, authentication OAuth, client registration CIMD if asked |
| Claude, Duet | Settings → Connectors → Add custom connector | the address above, nothing under advanced settings |
| Claude Code | an API key; or the connector added in Claude | its own OAuth sign-in is not accepted |
| Antigravity, on the computer | `~/.gemini/config/mcp_config.json`: `{"mcpServers":{"hsk-shop":{"serverUrl":"<address>"}}}` | sign in when asked |
| Antigravity Remote Agents | the MCP settings of Remote Agents, separate from the computer's file | sign in when asked |

Then on the Shop page: sign in, check the host's name and the callback address, and choose the term. 90 days is for an agent that has to work without you; 15 minutes, the default, is for one try. Approve only what you started yourself a moment ago.

Menu names follow the hosts' documentation on 2026-12-27 and may move. Which plans allow custom servers is decided by each host.

## Disconnect

Admin → Settings → "ChatGPT, Claude ва Antigravity уланишлари" → "Узиш". It takes effect at once, for that connection only, and only the owner who approved it can do it. Look there too after a lost phone or a removed passkey: an approval given with that passkey stays until you end it.

## Photos and screenshots

The agent calls `evidence_upload`; you do nothing.

- In a ChatGPT conversation it passes the photo you attached. The Shop fetches it from OpenAI's file domain only.
- Everywhere else it gets a one-time address for one file, valid 10 minutes, and sends the file from its own shell. The environment it runs in must allow `shop.hskai.app`. A chat without a shell cannot do this: attach the photo in the admin panel instead.
- The 12/24-hour source checks need a new screenshot, so the agent uploads it first and then takes the job.

## Verified public client identities

| Host | Pre-pinned public ID | Exact callback |
|---|---|---|
| ChatGPT/OpenAI | `https://chatgpt.com/oauth/client.json` | `https://chatgpt.com/connector_platform_oauth_redirect` |
| Claude | `https://claude.ai/oauth/mcp-oauth-client-metadata` | `https://claude.ai/api/mcp/auth_callback` |
| Antigravity | `https://antigravity.google/oauth/client-metadata.json` | `https://antigravity.google/oauth-callback` |
| Antigravity Remote | `shop-antigravity-remote` | `https://antigravity.google.com/oauth/callback` |

Published Claude metadata endpoint `https://claude.ai/api/oauth/mcp-oauth-client-metadata` returned HTTP 200 with the exact ID and callback above; OpenAI and Antigravity published client JSON/documents corroborate their entries. The server never resolves or fetches caller-supplied metadata URLs. Restricted registration returns a fixed public ID for one exact callback; it does not create arbitrary registration records. These IDs are not proof of owner identity. Real host integration remains unverified.

Sources: [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [OpenAI auth](https://developers.openai.com/plugins/build/auth), [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [Antigravity MCP](https://antigravity.google/docs/build-mcp-servers/).

## Limits to know

- Sign-in calls are limited to 30 per address and 300 together per minute, approximate and per Cloudflare location. An agent's own work is not counted. Without both limits in the production descriptor the switch opens nothing.
- A host that loses the answer of a token refresh has to be approved again.
- The Shop speaks MCP 2025-06-18. The official SDK falls back to it; a client that only speaks a newer revision cannot connect.
- Never copy a token into a chat. For a live test use `initialize`, `tools/list` and `job_list` only.

## Turn it off

Set `agent.mcp_oauth` to `false` in `backend/wrangler.production.jsonc` and release. Existing connections stop at once, API keys keep working, and the owner can still end connections in the list. After a database restore without these rows, connect again.
