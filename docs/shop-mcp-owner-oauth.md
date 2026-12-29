# Remote agents over OAuth

MCP address for every host: `https://shop.hskai.app/api/v1/agent/mcp`

A cloud agent signs in through the browser and the owner approves it with the passkey. It then works without the owner's computer. It can take catalog jobs, add photos, finish intakes and prepare products and sources. With the routine-work right (`routine.work`) it also finishes LakLak products by itself. It also prepares orders from China, without learning who the buyer is. It cannot see payments, customers or admin data. Design and security: `openspec/changes/shop-mcp-owner-oauth/design.md`.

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

## Routine work: from a link to the website

A connection approved before 2026-12-28 only prepares. Connect again once and approve: the page names everything the right covers.

What you do: send the agent the photo and the LakLak link. What it does: looks at the page, writes the Tajik and Russian text, and calls `product_save` once. The server checks and publishes, or answers in plain words what is missing.

Goods from China work the same way: send the agent the photo and the seller's link (1688, Taobao, Tmall, JD or Pinduoduo). It reads the yuan price from the page; the server shows an approximate price in somoni from the yuan rate the Shop reads from Alif, or Dushanbe City when Alif does not answer, right before it counts. A buyer sends a request, and the exact price, your fee and the terms come before payment.

The server, not the agent, holds these rules:

- Price and stock come from the LakLak page with a new screenshot and count for 72 hours. LakLak blocks programs, so the agent needs a real browser; without one it asks you for a screenshot.
- A photo goes live without your approval, your own or the seller's (your word, 2026-12-29). It has to be a square WebP and show this exact item. The record keeps where it came from. A photo you blocked stays blocked.
- Banned goods, promises of results and false urgency are refused before anything is saved.
- At most 20 products go live in a day by agents. You have no limit.
- A price that moved more than 30 % takes the product off the website and you get one message. If the price is right, open the product and publish it. If the agent had misread it, the corrected price brings the product back by itself.
- What you take off the website stays off until you put it back.
- Ask an agent to take a product off sale and it sends `product_save` with the product and `take_off_sale`, which carries your reason. It is a mark of its own; `publish: false` only keeps a draft private. The server cannot see whether you asked, so every take-off leaves you a notice. The product leaves Home and search; its own link still opens the name and text, without price, photo or LakLak link, as after your own button. No agent can put it back, not even with a new price. At most 20 a day, counted apart from what goes live. When several variants are on sale, the agent has to name one.

A connection that already has the routine-work right can do this without a new approval (owner decision 2026-12-29).

Ask an agent for short variant names and it sends `product_save` with the variant's `sku_id` and `variant_names`, one name in Tajik and one in Russian for each attribute, such as «кабуд» and «голубой» for "голубой, 72 карточки в блоке". Buyers read them on the product page, in the choice of variants and on the order screen. A variant without them shows its attribute values. The exact variant, its price, photos and history stay as they are, and orders from China still show the agent the full values. The server refuses a name that another choice of the same product already has.

Each product that goes live is listed under Хабарлар with its price and a link. Each one an agent took off is listed there under Муҳим with the reason, until you close the notice or put the product back.

## Routine work: an order from China

`order_list` shows what waits for the agent, `order_get` one order, `order_save` saves one part of it.

| Step | Who | What happens |
|---|---|---|
| Price | Agent | Finds the exact goods and saves the link, the variant, the price of one piece and a screenshot. The server multiplies by your exchange rate and adds the fee you named. |
| Send | You | See the total and send it with the passkey. |
| Purchase | You | When the money is confirmed the order shows the supplier's link and the most the buyer agreed to. Buy, then write down the supplier's order number, the sum and a picture, with the passkey. |
| Shipment | Agent | At the carrier in China, on the way, in Tajikistan, at the pick-up warehouse: each step with the carrier's proof. |
| Handover | You | Confirm that it is ready and that the buyer took it. |

- The exchange rate is yours: panel, Молия, «Валюта курси», with a picture. It counts for three days; without it no price from China is prepared.
- The agent reads the request, its photos and the link. The buyer's name, phone, address, account and payment proof never reach it, and a phone number or account name written into the request is hidden.
- It cannot send a price, confirm money, buy or refund.
- If you are not sure that a purchase went through, press «Харид ўтгани аниқ эмас»: buying again stays closed until you say which it was. Until the goods are bought the buyer can still cancel and be paid back.
- No price can be sent, and none is asked of an agent, before you have recorded the reviewed contract terms: panel, Созламалар, «Хитой буюртмаси шартлари» (`openspec/changes/hsk-ai-shop-discovery/open-decisions-register.md`, "Launch").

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
